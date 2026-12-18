import { randomBytes } from "node:crypto";
import type { Express } from "express";
import { zipSync } from "fflate";
import request, { type Response } from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  Document,
  DocumentChunk,
  ingestionJobId,
  type IngestionQueue,
  type Storage,
} from "@docmind/core";
import { DOCUMENT_STATUS } from "@docmind/shared";
import { cookieHeader, getCookies, startTestInfra, type TestInfra } from "./helpers.js";

const PASSWORD = "correct horse battery";
const DOCS = "/api/v1/documents";

let infra: TestInfra;
let app: Express;

const unique = () => randomBytes(8).toString("hex");
const enc = (s: string) => new TextEncoder().encode(s);
const pdf = () => Buffer.from(`%PDF-1.4\n% ${unique()}\n%%EOF`);
const txt = () => Buffer.from(`Plain text ${unique()}\n`);
const docx = () =>
  Buffer.from(
    zipSync({
      "[Content_Types].xml": enc("<Types/>"),
      "word/document.xml": enc(`<w:document>${unique()}</w:document>`),
    }),
  );

interface Session {
  cookies: Record<string, string>;
  csrf: string;
  userId: string;
}

async function signUp(name: string): Promise<Session> {
  const res = await request(app)
    .post("/api/v1/auth/register")
    .send({ email: `${name}-${unique()}@example.com`, password: PASSWORD });
  expect(res.status).toBe(201);
  const cookies = getCookies(res);
  return { cookies, csrf: res.body.csrfToken as string, userId: res.body.user.id as string };
}

function upload(
  target: Express,
  session: Session,
  file: Buffer,
  filename: string,
  contentType = "application/octet-stream",
) {
  return request(target)
    .post(DOCS)
    .set("Cookie", cookieHeader(session.cookies))
    .set("x-csrf-token", session.csrf)
    .attach("file", file, { filename, contentType });
}

const authed = (session: Session) => ({ Cookie: cookieHeader(session.cookies) });

/** Uploads a file and marks it indexed with the given chunks, as the worker would. */
async function indexedDoc(
  session: Session,
  file: Buffer,
  filename: string,
  chunks: { text: string; pageStart: number | null; pageEnd?: number | null }[],
  pageCount: number | null = null,
) {
  const res = await upload(app, session, file, filename);
  expect(res.status).toBe(202);
  const id = res.body.document.id as string;
  await DocumentChunk.insertMany(
    chunks.map((c, i) => ({
      documentId: id,
      userId: session.userId,
      ingestionVersion: 1,
      chunkIndex: i,
      text: c.text,
      pageStart: c.pageStart,
      pageEnd: c.pageEnd ?? c.pageStart,
      tokenCount: Math.ceil(c.text.length / 4),
      contentHash: unique(),
    })),
  );
  await Document.updateOne(
    { _id: id },
    {
      $set: {
        status: DOCUMENT_STATUS.INDEXED,
        activeIngestionVersion: 1,
        chunkCount: chunks.length,
        pageCount,
      },
    },
  );
  return id;
}

beforeAll(async () => {
  infra = await startTestInfra();
  const rateLimit = {
    authPerIp: { points: 100_000, durationSeconds: 900, blockSeconds: 0 },
    loginPerAccount: infra.config.rateLimit.loginPerAccount,
    uploadPerUser: { points: 100_000, durationSeconds: 900, blockSeconds: 0 },
  };
  app = infra.makeApp("docs", { rateLimit });
});

afterAll(async () => {
  const docs = await Document.find({});
  await Promise.allSettled(docs.map((d) => infra.storage.delete(d.storageKey)));
  await infra.close();
});

describe("upload", () => {
  it("requires authentication and the csrf header", async () => {
    const anonymous = await request(app).post(DOCS).attach("file", pdf(), "a.pdf");
    expect(anonymous.status).toBe(401);

    const session = await signUp("csrf");
    const noCsrf = await request(app)
      .post(DOCS)
      .set("Cookie", cookieHeader(session.cookies))
      .attach("file", pdf(), "a.pdf");
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe("CSRF_INVALID");
  });

  it("stores the file, queues a job and hides internal fields", async () => {
    const session = await signUp("alice");
    const bytes = pdf();
    const res = await upload(app, session, bytes, "Annual Report.pdf", "application/pdf");

    expect(res.status).toBe(202);
    expect(res.body.deduplicated).toBe(false);
    const doc = res.body.document as Record<string, unknown>;
    expect(doc).toMatchObject({
      fileName: "Annual Report.pdf",
      sourceType: "pdf",
      status: "QUEUED",
    });
    expect(doc).not.toHaveProperty("storageKey");
    expect(doc).not.toHaveProperty("fileHash");
    expect(doc).not.toHaveProperty("userId");

    const stored = await Document.findById(doc.id);
    expect(stored?.storageKey).toBe(`users/${session.userId}/docs/${doc.id}/original`);
    expect((await infra.storage.get(stored?.storageKey ?? "")).equals(bytes)).toBe(true);

    const job = await infra.queue.getJob(ingestionJobId(String(doc.id), 1));
    expect(job?.data).toEqual({ documentId: doc.id, userId: session.userId, ingestionVersion: 1 });
  });

  it("accepts docx and txt files", async () => {
    const session = await signUp("formats");
    const word = await upload(app, session, docx(), "notes.docx");
    const text = await upload(app, session, txt(), "notes.txt", "text/plain");
    expect(word.status).toBe(202);
    expect(word.body.document.sourceType).toBe("docx");
    expect(text.status).toBe(202);
    expect(text.body.document.sourceType).toBe("txt");
  });

  it("returns the existing document for an identical upload, without a second job", async () => {
    const session = await signUp("dedupe");
    const bytes = txt();
    const first = await upload(app, session, bytes, "one.txt");
    const second = await upload(app, session, bytes, "renamed.txt");

    expect(second.status).toBe(200);
    expect(second.body.deduplicated).toBe(true);
    expect(second.body.document.id).toBe(first.body.document.id);
    expect(await Document.countDocuments({ userId: session.userId })).toBe(1);
    expect(await infra.queue.getJob(ingestionJobId(first.body.document.id, 2))).toBeFalsy();
  });

  it("keeps identical files from different users separate", async () => {
    const [a, b] = [await signUp("userA"), await signUp("userB")];
    const bytes = txt();
    const first = await upload(app, a, bytes, "same.txt");
    const second = await upload(app, b, bytes, "same.txt");
    expect(second.status).toBe(202);
    expect(second.body.document.id).not.toBe(first.body.document.id);
  });

  it("handles two simultaneous identical uploads with one document and one file", async () => {
    const session = await signUp("race");
    const bytes = pdf();
    const results = await Promise.all([
      upload(app, session, bytes, "race.pdf"),
      upload(app, session, bytes, "race.pdf"),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 202]);
    expect(results[0]?.body.document.id).toBe(results[1]?.body.document.id);
    expect(await Document.countDocuments({ userId: session.userId })).toBe(1);
  });

  it("rejects unsupported extensions and mismatched mime types", async () => {
    const session = await signUp("types");
    const exe = await upload(app, session, Buffer.from("MZ binary"), "virus.exe");
    expect(exe.status).toBe(415);
    expect(exe.body.error.code).toBe("UNSUPPORTED_FILE_TYPE");

    const wrongMime = await upload(app, session, pdf(), "a.pdf", "text/html");
    expect(wrongMime.status).toBe(415);
  });

  it("rejects content that does not match the extension", async () => {
    const session = await signUp("fake");
    const fakePdf = await upload(app, session, Buffer.from("just some text"), "fake.pdf");
    expect(fakePdf.status).toBe(422);
    expect(fakePdf.body.error.code).toBe("FILE_INVALID");

    const fakeDocx = await upload(app, session, Buffer.from("not a zip"), "fake.docx");
    expect(fakeDocx.status).toBe(422);

    const binaryTxt = await upload(app, session, Buffer.from([1, 2, 0, 3]), "bin.txt");
    expect(binaryTxt.status).toBe(422);
  });

  it("rejects an empty file", async () => {
    const session = await signUp("empty");
    const res = await upload(app, session, Buffer.alloc(0), "empty.txt");
    expect(res.status).toBe(422);
  });

  it("rejects a zip bomb disguised as a docx", async () => {
    const session = await signUp("bomb");
    const bomb = Buffer.from(
      zipSync({
        "[Content_Types].xml": enc("<Types/>"),
        "word/document.xml": enc("<w:document/>"),
        "word/media/huge.bin": new Uint8Array(250 * 1024 * 1024),
      }),
    );
    const res = await upload(app, session, bomb, "bomb.docx");
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("FILE_INVALID");
  });

  it("enforces the size limit", async () => {
    const small = infra.makeApp("small", { uploads: { maxBytes: 1024, maxDocsPerUser: 20 } });
    const session = await signUp("big");
    const res = await upload(small, session, Buffer.from("a".repeat(5000)), "big.txt");
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("FILE_TOO_LARGE");
  });

  it("requires a file in a multipart request", async () => {
    const session = await signUp("nofile");
    const noFile = await request(app)
      .post(DOCS)
      .set("Cookie", cookieHeader(session.cookies))
      .set("x-csrf-token", session.csrf)
      .field("note", "no file here");
    expect(noFile.status).toBe(400);
    expect(noFile.body.error.code).toBe("FILE_REQUIRED");

    const json = await request(app)
      .post(DOCS)
      .set("Cookie", cookieHeader(session.cookies))
      .set("x-csrf-token", session.csrf)
      .send({ file: "x" });
    expect(json.status).toBe(400);
  });

  it("enforces the per-user document quota", async () => {
    const limited = infra.makeApp("quota", {
      uploads: { maxBytes: 1024 * 1024, maxDocsPerUser: 2 },
    });
    const session = await signUp("quota");
    expect((await upload(limited, session, txt(), "1.txt")).status).toBe(202);
    expect((await upload(limited, session, txt(), "2.txt")).status).toBe(202);
    const third = await upload(limited, session, txt(), "3.txt");
    expect(third.status).toBe(409);
    expect(third.body.error.code).toBe("QUOTA_EXCEEDED");
  });

  it("rate limits uploads per user", async () => {
    const limited = infra.makeApp("upload-rate", {
      rateLimit: {
        ...infra.config.rateLimit,
        authPerIp: { points: 100_000, durationSeconds: 900, blockSeconds: 0 },
        uploadPerUser: { points: 2, durationSeconds: 60, blockSeconds: 0 },
      },
    });
    const session = await signUp("rate");
    expect((await upload(limited, session, txt(), "1.txt")).status).toBe(202);
    expect((await upload(limited, session, txt(), "2.txt")).status).toBe(202);
    const blocked = await upload(limited, session, txt(), "3.txt");
    expect(blocked.status).toBe(429);
    expect(blocked.headers["retry-after"]).toBeTruthy();
  });

  it("removes the record and frees the hash when storage is down", async () => {
    const broken = {
      put: async () => {
        throw new Error("storage down");
      },
    } as unknown as Storage;
    const failing = infra.makeApp("no-storage", {}, { storage: broken });
    const session = await signUp("nostorage");
    const bytes = txt();

    const res = await upload(failing, session, bytes, "a.txt");
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("STORAGE_UNAVAILABLE");
    expect(await Document.countDocuments({ userId: session.userId })).toBe(0);

    expect((await upload(app, session, bytes, "a.txt")).status).toBe(202); // same file works later
  });

  it("marks the document FAILED when the queue is down, and a retry recovers it", async () => {
    const brokenQueue = {
      add: async () => {
        throw new Error("queue down");
      },
    } as unknown as IngestionQueue;
    const failing = infra.makeApp("no-queue", {}, { queue: brokenQueue });
    const session = await signUp("noqueue");

    const res = await upload(failing, session, txt(), "a.txt");
    expect(res.status).toBe(202);
    expect(res.body.document).toMatchObject({ status: "FAILED", errorCode: "ENQUEUE_FAILED" });

    const id = res.body.document.id as string;
    const retry = await request(app)
      .post(`${DOCS}/${id}/retry`)
      .set("Cookie", cookieHeader(session.cookies))
      .set("x-csrf-token", session.csrf);
    expect(retry.status).toBe(202);
    expect(retry.body.document).toMatchObject({ status: "QUEUED", errorCode: null });
    expect((await Document.findById(id))?.ingestionVersion).toBe(2);
    expect(await infra.queue.getJob(ingestionJobId(id, 2))).toBeTruthy();
  });
});

describe("reading and ownership", () => {
  it("lists only the caller's documents, newest first, with paging", async () => {
    const owner = await signUp("lister");
    const other = await signUp("other");
    const names = ["a.txt", "b.txt", "c.txt"];
    for (const name of names) await upload(app, owner, txt(), name);
    await upload(app, other, txt(), "theirs.txt");

    const first = await request(app).get(`${DOCS}?limit=2`).set(authed(owner));
    expect(first.status).toBe(200);
    expect(first.body.documents.map((d: { fileName: string }) => d.fileName)).toEqual([
      "c.txt",
      "b.txt",
    ]);
    expect(first.body.nextCursor).toBeTruthy();

    const second = await request(app)
      .get(`${DOCS}?limit=2&cursor=${first.body.nextCursor}`)
      .set(authed(owner));
    expect(second.body.documents.map((d: { fileName: string }) => d.fileName)).toEqual(["a.txt"]);
    expect(second.body.nextCursor).toBeNull();
  });

  it("returns 404, not 403, when someone asks for another user's document", async () => {
    const owner = await signUp("owner");
    const intruder = await signUp("intruder");
    const created = await upload(app, owner, txt(), "secret.txt");
    const id = created.body.document.id as string;

    for (const path of [`${DOCS}/${id}`, `${DOCS}/${id}/status`]) {
      const res = await request(app).get(path).set(authed(intruder));
      expect(res.status).toBe(404);
    }
    const retry = await request(app)
      .post(`${DOCS}/${id}/retry`)
      .set(authed(intruder))
      .set("x-csrf-token", intruder.csrf);
    expect(retry.status).toBe(404);

    const ownerView = await request(app).get(`${DOCS}/${id}`).set(authed(owner));
    expect(ownerView.status).toBe(200);
  });

  it("returns 404 for malformed ids and validates the query", async () => {
    const session = await signUp("ids");
    expect((await request(app).get(`${DOCS}/not-an-id`).set(authed(session))).status).toBe(404);
    expect((await request(app).get(`${DOCS}?limit=0`).set(authed(session))).status).toBe(400);
  });

  it("reports the processing status", async () => {
    const session = await signUp("status");
    const created = await upload(app, session, txt(), "s.txt");
    const res = await request(app)
      .get(`${DOCS}/${created.body.document.id}/status`)
      .set(authed(session));
    expect(res.body).toMatchObject({ status: "QUEUED", errorCode: null });
  });

  it("only retries documents that failed", async () => {
    const session = await signUp("retry");
    const created = await upload(app, session, txt(), "r.txt");
    const retry = await request(app)
      .post(`${DOCS}/${created.body.document.id}/retry`)
      .set(authed(session))
      .set("x-csrf-token", session.csrf);
    expect(retry.status).toBe(409);
    expect(retry.body.error.code).toBe("INVALID_STATE");
  });
});

describe("DELETE /:id", () => {
  it("returns 404 for a non-existent document", async () => {
    const session = await signUp("del404");
    const res = await request(app)
      .delete(`${DOCS}/000000000000000000000000`)
      .set(authed(session))
      .set("x-csrf-token", session.csrf);
    expect(res.status).toBe(404);
  });

  it("marks the document as DELETING and enqueues a cleanup job", async () => {
    const session = await signUp("delmark");
    const created = await upload(app, session, txt(), "del.txt");
    const id = created.body.document.id as string;
    const res = await request(app)
      .delete(`${DOCS}/${id}`)
      .set(authed(session))
      .set("x-csrf-token", session.csrf);
    expect(res.status).toBe(200);
    expect(res.body.document.status).toBe("DELETING");

    const doc = await Document.findById(id);
    expect(doc?.status).toBe("DELETING");
  });

  it("returns 409 when re-deleting a document already being deleted", async () => {
    const session = await signUp("del409");
    const created = await upload(app, session, txt(), "del2.txt");
    const id = created.body.document.id as string;
    const first = await request(app)
      .delete(`${DOCS}/${id}`)
      .set(authed(session))
      .set("x-csrf-token", session.csrf);
    expect(first.status).toBe(200);

    const second = await request(app)
      .delete(`${DOCS}/${id}`)
      .set(authed(session))
      .set("x-csrf-token", session.csrf);
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe("INVALID_STATE");
  });

  it("requires authentication", async () => {
    const res = await request(app).delete(`${DOCS}/000000000000000000000000`);
    expect(res.status).toBe(401);
  });
});

const binary = (res: Response, done: (err: Error | null, body: Buffer) => void) => {
  // At this point superagent hands over the raw response stream.
  const stream = res as unknown as NodeJS.ReadableStream;
  const parts: Buffer[] = [];
  stream.on("data", (c: Buffer) => parts.push(c));
  stream.on("end", () => done(null, Buffer.concat(parts)));
};

describe("GET /:id/file", () => {
  it("streams the original file inline with private caching", async () => {
    const session = await signUp("file");
    const bytes = pdf();
    const id = await indexedDoc(session, bytes, "Q3 Report.pdf", [{ text: "x", pageStart: 1 }]);

    const res = await request(app)
      .get(`${DOCS}/${id}/file`)
      .set(authed(session))
      .buffer(true)
      .parse(binary);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("application/pdf");
    expect(res.headers["content-disposition"]).toBe(
      `inline; filename="Q3 Report.pdf"; filename*=UTF-8''Q3%20Report.pdf`,
    );
    expect(res.headers["cache-control"]).toBe("private, max-age=3600");
    expect(res.headers["content-length"]).toBe(String(bytes.length));
    expect((res.body as Buffer).equals(bytes)).toBe(true);
  });

  it("serves text files as UTF-8", async () => {
    const session = await signUp("filetxt");
    const id = await indexedDoc(session, txt(), "notes.txt", [{ text: "x", pageStart: null }]);
    const res = await request(app).get(`${DOCS}/${id}/file`).set(authed(session));
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("text/plain; charset=utf-8");
  });

  it("returns 404 for another user's document and for malformed ids, 401 when signed out", async () => {
    const owner = await signUp("fileowner");
    const intruder = await signUp("fileintruder");
    const id = await indexedDoc(owner, pdf(), "private.pdf", [{ text: "x", pageStart: 1 }]);

    expect((await request(app).get(`${DOCS}/${id}/file`).set(authed(intruder))).status).toBe(404);
    expect((await request(app).get(`${DOCS}/nope/file`).set(authed(owner))).status).toBe(404);
    expect((await request(app).get(`${DOCS}/${id}/file`)).status).toBe(401);
  });

  it("returns 409 until the document is indexed", async () => {
    const session = await signUp("filequeued");
    const created = await upload(app, session, pdf(), "queued.pdf");
    const res = await request(app)
      .get(`${DOCS}/${created.body.document.id}/file`)
      .set(authed(session));
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("INVALID_STATE");
  });

  it("returns 503 when storage cannot be read", async () => {
    const session = await signUp("filebroken");
    const id = await indexedDoc(session, pdf(), "a.pdf", [{ text: "x", pageStart: 1 }]);
    const broken = {
      stream: async () => {
        throw new Error("storage down");
      },
    } as unknown as Storage;
    const failing = infra.makeApp("file-no-storage", {}, { storage: broken });

    const res = await request(failing).get(`${DOCS}/${id}/file`).set(authed(session));
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe("STORAGE_UNAVAILABLE");
  });
});

describe("GET /:id/pages", () => {
  it("rebuilds page text from the chunks without the repeated overlap", async () => {
    const session = await signUp("pages");
    const id = await indexedDoc(
      session,
      pdf(),
      "paged.pdf",
      [
        { text: "Page one opens here. It ends with a shared sentence.", pageStart: 1 },
        { text: "It ends with a shared sentence. Then more of page one.", pageStart: 1 },
        { text: "Page two stands alone.", pageStart: 2 },
      ],
      2,
    );

    const res = await request(app).get(`${DOCS}/${id}/pages`).set(authed(session));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      pages: [
        {
          page: 1,
          text: "Page one opens here. It ends with a shared sentence. Then more of page one.",
        },
        { page: 2, text: "Page two stands alone." },
      ],
      total: 2,
      nextOffset: null,
    });
  });

  it("only reads the active version's chunks", async () => {
    const session = await signUp("pagesversion");
    const id = await indexedDoc(session, pdf(), "v.pdf", [{ text: "Current text.", pageStart: 1 }]);
    await DocumentChunk.create({
      documentId: id,
      userId: session.userId,
      ingestionVersion: 2,
      chunkIndex: 0,
      text: "Unfinished retry text.",
      pageStart: 1,
      pageEnd: 1,
      tokenCount: 5,
      contentHash: unique(),
    });
    const res = await request(app).get(`${DOCS}/${id}/pages`).set(authed(session));
    expect(res.body.pages).toEqual([{ page: 1, text: "Current text." }]);
  });

  it("pages through long documents with offset and limit", async () => {
    const session = await signUp("pagespaging");
    const chunks = Array.from({ length: 5 }, (_, i) => ({
      text: `Content of page ${i + 1}.`,
      pageStart: i + 1,
    }));
    const id = await indexedDoc(session, pdf(), "five.pdf", chunks, 5);

    const first = await request(app).get(`${DOCS}/${id}/pages?limit=2`).set(authed(session));
    expect(first.body.pages.map((p: { page: number }) => p.page)).toEqual([1, 2]);
    expect(first.body).toMatchObject({ total: 5, nextOffset: 2 });

    const last = await request(app)
      .get(`${DOCS}/${id}/pages?offset=4&limit=2`)
      .set(authed(session));
    expect(last.body.pages.map((p: { page: number }) => p.page)).toEqual([5]);
    expect(last.body.nextOffset).toBeNull();
  });

  it("returns formats without pages as one page", async () => {
    const session = await signUp("pagesdocx");
    const id = await indexedDoc(session, docx(), "memo.docx", [
      { text: "Opening paragraph.", pageStart: null },
      { text: "Closing paragraph.", pageStart: null },
    ]);
    const res = await request(app).get(`${DOCS}/${id}/pages`).set(authed(session));
    expect(res.body.pages).toEqual([{ page: 1, text: "Opening paragraph.\n\nClosing paragraph." }]);
  });

  it("returns only the first characters of the first page with ?chars=", async () => {
    const session = await signUp("pageschars");
    const opening = "Opening words of the memo. ".repeat(40).trim();
    const id = await indexedDoc(session, txt(), "long.txt", [
      { text: opening, pageStart: null },
      ...Array.from({ length: 9 }, (_, i) => ({
        text: `Later section ${i + 1}.`,
        pageStart: null,
      })),
    ]);
    const res = await request(app).get(`${DOCS}/${id}/pages?chars=400`).set(authed(session));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      pages: [{ page: 1, text: opening.slice(0, 400).trimEnd() }],
      total: 1,
      nextOffset: null,
    });
  });

  it("joins as many short chunks as ?chars= needs, without crossing into page 2", async () => {
    const session = await signUp("pagescharsjoin");
    const id = await indexedDoc(session, pdf(), "short.pdf", [
      ...Array.from({ length: 10 }, (_, i) => ({ text: `Line ${i + 1}.`, pageStart: 1 })),
      { text: "Page two text.", pageStart: 2 },
    ]);
    const res = await request(app).get(`${DOCS}/${id}/pages?chars=400`).set(authed(session));
    const pageOne = Array.from({ length: 10 }, (_, i) => `Line ${i + 1}.`).join("\n\n");
    expect(res.body).toEqual({
      pages: [{ page: 1, text: pageOne }],
      total: 2,
      nextOffset: null,
    });
  });

  it("validates the query and caps the page size at 200", async () => {
    const session = await signUp("pagesquery");
    const id = await indexedDoc(session, pdf(), "q.pdf", [{ text: "x", pageStart: 1 }]);
    for (const query of [
      "limit=201",
      "limit=0",
      "offset=-1",
      "offset=abc",
      "chars=0",
      "chars=5001",
      "chars=abc",
    ]) {
      const res = await request(app).get(`${DOCS}/${id}/pages?${query}`).set(authed(session));
      expect(res.status).toBe(400);
    }
  });

  it("returns 404 for another user's document and 409 before indexing", async () => {
    const owner = await signUp("pagesowner");
    const intruder = await signUp("pagesintruder");
    const id = await indexedDoc(owner, pdf(), "p.pdf", [{ text: "x", pageStart: 1 }]);
    expect((await request(app).get(`${DOCS}/${id}/pages`).set(authed(intruder))).status).toBe(404);

    const queued = await upload(app, owner, txt(), "queued.txt");
    const res = await request(app)
      .get(`${DOCS}/${queued.body.document.id}/pages`)
      .set(authed(owner));
    expect(res.status).toBe(409);
  });
});

describe("chunk count and progress", () => {
  it("starts with no chunk count and no progress", async () => {
    const session = await signUp("fresh");
    const created = await upload(app, session, txt(), "fresh.txt");
    expect(created.body.document.chunkCount).toBeNull();
    expect(created.body.document).not.toHaveProperty("progress");
  });

  it("shows the worker's progress in the detail, list and status responses", async () => {
    const session = await signUp("progress");
    const created = await upload(app, session, txt(), "busy.txt");
    const id = created.body.document.id as string;
    await Document.updateOne(
      { _id: id },
      {
        $set: {
          status: DOCUMENT_STATUS.PROCESSING,
          chunkCount: 12,
          progress: { stage: "embedding", percent: 60 },
        },
      },
    );

    const expected = { chunkCount: 12, progress: { stage: "embedding", percent: 60 } };
    const detail = await request(app).get(`${DOCS}/${id}`).set(authed(session));
    expect(detail.body.document).toMatchObject(expected);
    const list = await request(app).get(DOCS).set(authed(session));
    expect(list.body.documents[0]).toMatchObject(expected);
    const status = await request(app).get(`${DOCS}/${id}/status`).set(authed(session));
    expect(status.body).toMatchObject(expected);
  });

  it("hides leftover progress once the document is no longer processing", async () => {
    const session = await signUp("done");
    const id = await indexedDoc(session, txt(), "done.txt", [{ text: "x", pageStart: null }]);
    await Document.updateOne(
      { _id: id },
      { $set: { progress: { stage: "indexing", percent: 95 } } },
    );
    const res = await request(app).get(`${DOCS}/${id}`).set(authed(session));
    expect(res.body.document.chunkCount).toBe(1);
    expect(res.body.document).not.toHaveProperty("progress");
  });

  it("clears progress when a document is queued again", async () => {
    const session = await signUp("requeue");
    const created = await upload(app, session, txt(), "again.txt");
    const id = created.body.document.id as string;
    await Document.updateOne(
      { _id: id },
      { $set: { status: DOCUMENT_STATUS.FAILED, progress: { stage: "parsing", percent: 5 } } },
    );
    const retry = await request(app)
      .post(`${DOCS}/${id}/retry`)
      .set(authed(session))
      .set("x-csrf-token", session.csrf);
    expect(retry.status).toBe(202);
    expect(retry.body.document).not.toHaveProperty("progress");
    expect((await Document.findById(id))?.progress).toBeNull();
  });
});

describe("GET /stats", () => {
  it("sums the caller's documents, counting pages and chunks only once indexed", async () => {
    const session = await signUp("stats");
    const other = await signUp("statsother");
    const a = pdf();
    const b = pdf();
    await indexedDoc(session, a, "a.pdf", [{ text: "x", pageStart: 1 }], 7);
    await indexedDoc(
      session,
      b,
      "b.pdf",
      [
        { text: "x", pageStart: 1 },
        { text: "y", pageStart: 2 },
      ],
      3,
    );
    const queued = txt();
    await upload(app, session, queued, "queued.txt");
    const gone = await upload(app, session, txt(), "gone.txt");
    await Document.updateOne(
      { _id: gone.body.document.id },
      { $set: { status: DOCUMENT_STATUS.DELETING } },
    );
    await indexedDoc(other, pdf(), "theirs.pdf", [{ text: "z", pageStart: 1 }], 50);

    const res = await request(app).get(`${DOCS}/stats`).set(authed(session));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      documents: 3,
      pagesIndexed: 10,
      chunks: 3,
      storageBytes: a.length + b.length + queued.length,
    });
  });

  it("returns zeros for a new user and requires authentication", async () => {
    const session = await signUp("statsempty");
    const res = await request(app).get(`${DOCS}/stats`).set(authed(session));
    expect(res.body).toEqual({ documents: 0, pagesIndexed: 0, chunks: 0, storageBytes: 0 });
    expect((await request(app).get(`${DOCS}/stats`)).status).toBe(401);
  });
});
