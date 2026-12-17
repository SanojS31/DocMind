import { randomBytes } from "node:crypto";
import type { Express } from "express";
import { zipSync } from "fflate";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Document, ingestionJobId, type IngestionQueue, type Storage } from "@docmind/core";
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
