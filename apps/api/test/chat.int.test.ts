import { randomBytes } from "node:crypto";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  streamWithCitations,
  type Generator,
  type RetrievedChunk,
  type Retriever,
} from "@docmind/ai-rag";
import { Document, newObjectId } from "@docmind/core";
import {
  DOCUMENT_STATUS,
  NO_ANSWER_TEXT,
  type ChatEvent,
  type DocumentStatus,
} from "@docmind/shared";
import { cookieHeader, getCookies, startTestInfra, type TestInfra } from "./helpers.js";

const PASSWORD = "correct horse battery";
const CHAT = "/api/v1/chat";

let infra: TestInfra;
let app: Express;

const unique = () => randomBytes(8).toString("hex");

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

const authed = (session: Session) => ({
  Cookie: cookieHeader(session.cookies),
  "x-csrf-token": session.csrf,
});

function parseSSE(body: string): ChatEvent[] {
  return body
    .split("\n\n")
    .filter((block) => block.includes("data:"))
    .map((block) => {
      const dataLine = block.split("\n").find((l) => l.startsWith("data:"));
      return JSON.parse(dataLine!.slice(5)) as ChatEvent;
    });
}

let retrieved: RetrievedChunk[] = [];
let modelOutput: string[] = [];

const fakeRetriever: Retriever = {
  async retrieve() {
    return retrieved;
  },
};

const fakeGenerator: Generator = {
  async *generate(_question, chunks, documentId) {
    const stream = (async function* () {
      yield* modelOutput;
    })();
    yield* streamWithCitations(stream, { chunks, documentId });
  },
};

async function createDocument(userId: string, status: DocumentStatus): Promise<string> {
  const docId = newObjectId();
  await Document.create({
    _id: docId,
    userId,
    fileName: "test.txt",
    sourceType: "txt",
    mimeType: "text/plain",
    sizeBytes: 10,
    fileHash: randomBytes(16).toString("hex"),
    storageKey: `users/${userId}/docs/${docId}/original`,
    status,
  });
  return String(docId);
}

beforeAll(async () => {
  infra = await startTestInfra();
  const rateLimit = {
    authPerIp: { points: 100_000, durationSeconds: 900, blockSeconds: 0 },
    loginPerAccount: infra.config.rateLimit.loginPerAccount,
    uploadPerUser: { points: 100_000, durationSeconds: 900, blockSeconds: 0 },
    chatPerUser: { points: 100_000, durationSeconds: 60, blockSeconds: 0 },
  };
  app = infra.makeApp(
    "chat",
    { rateLimit },
    { retriever: fakeRetriever, generator: fakeGenerator },
  );
});

afterAll(async () => {
  await infra.close();
});

describe("POST /api/v1/chat", () => {
  it("returns 401 without authentication", async () => {
    const res = await request(app)
      .post(CHAT)
      .send({ documentId: "000000000000000000000000", question: "hello?" });
    expect(res.status).toBe(401);
  });

  it("returns 400 with missing fields", async () => {
    const session = await signUp("chat-val");
    const res = await request(app).post(CHAT).set(authed(session)).send({});
    expect(res.status).toBe(400);
  });

  it("rejects a question without a matching CSRF header, before streaming", async () => {
    const session = await signUp("chat-csrf");
    const body = { documentId: "000000000000000000000000", question: "hello?" };
    const cookie = cookieHeader(session.cookies);

    const missing = await request(app).post(CHAT).set("Cookie", cookie).send(body);
    const wrong = await request(app)
      .post(CHAT)
      .set({ Cookie: cookie, "x-csrf-token": "not-the-token" })
      .send(body);

    for (const res of [missing, wrong]) {
      expect(res.status).toBe(403);
      expect(res.headers["content-type"]).toContain("application/json");
      expect(res.body.error.code).toBe("CSRF_INVALID");
    }
  });

  it("limits questions per user with a 429 and Retry-After, before streaming", async () => {
    const limited = infra.makeApp(
      "chat-limit",
      { rateLimit: { chatPerUser: { points: 2, durationSeconds: 60, blockSeconds: 0 } } },
      { retriever: fakeRetriever, generator: fakeGenerator },
    );
    const [first, second] = [await signUp("chat-rate-a"), await signUp("chat-rate-b")];
    const ask = (session: Session) =>
      request(limited)
        .post(CHAT)
        .set(authed(session))
        .send({ documentId: "000000000000000000000000", question: "hello?" });

    expect((await ask(first)).status).toBe(200);
    expect((await ask(first)).status).toBe(200);
    const blocked = await ask(first);
    expect(blocked.status).toBe(429);
    expect(blocked.headers["content-type"]).toContain("application/json");
    expect(blocked.body.error.code).toBe("RATE_LIMITED");
    const retryAfter = Number(blocked.headers["retry-after"]);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(60);

    expect((await ask(second)).status).toBe(200);
  });

  it("streams error for a non-existent document", async () => {
    const session = await signUp("chat-404");
    const res = await request(app)
      .post(CHAT)
      .set(authed(session))
      .send({ documentId: "000000000000000000000000", question: "hello?" });

    expect(res.headers["content-type"]).toContain("text/event-stream");
    const events = parseSSE(res.text);
    const errorEvent = events.find((e) => e.type === "error");
    expect(errorEvent).toBeDefined();
    if (errorEvent?.type === "error") {
      expect(errorEvent.message).toContain("not found");
    }
  });

  it("streams error for a non-INDEXED document", async () => {
    const session = await signUp("chat-status");
    const docId = await createDocument(session.userId, DOCUMENT_STATUS.UPLOADED);

    const res = await request(app)
      .post(CHAT)
      .set(authed(session))
      .send({ documentId: docId, question: "hello?" });

    expect(res.headers["content-type"]).toContain("text/event-stream");
    const events = parseSSE(res.text);
    const errorEvent = events.find((e) => e.type === "error");
    expect(errorEvent).toBeDefined();
    if (errorEvent?.type === "error") {
      expect(errorEvent.message).toContain("not ready");
    }
  });

  it("streams verified citations and a grouped done event", async () => {
    const session = await signUp("chat-cite");
    const docId = await createDocument(session.userId, DOCUMENT_STATUS.INDEXED);
    retrieved = [
      {
        chunkId: "c1",
        chunkIndex: 0,
        text: "Refunds are paid within 14 days.",
        pageStart: 0,
        pageEnd: 0,
        score: 0.9,
      },
    ];
    modelOutput = ['Within 14 days [[1|"Refunds are ', 'paid within 14 days"]].'];

    const res = await request(app)
      .post(CHAT)
      .set(authed(session))
      .send({ documentId: docId, question: "When are refunds paid?" });

    expect(res.text).toContain("event: citation\n");
    expect(res.text).not.toContain("[[");
    const events = parseSSE(res.text);
    expect(events.map((e) => (e.type === "chunk" ? e.text : "")).join("")).toBe(
      "Within 14 days [1].",
    );
    expect(events.find((e) => e.type === "citation")).toEqual({
      type: "citation",
      index: 1,
      chunkId: "c1",
      documentId: docId,
      page: null,
      quote: "Refunds are paid within 14 days",
    });
    expect(events.at(-1)).toEqual({
      type: "done",
      citations: [
        {
          documentId: docId,
          page: null,
          indexes: [1],
          quotes: ["Refunds are paid within 14 days"],
        },
      ],
    });
  });

  it("says so when nothing relevant is retrieved", async () => {
    const session = await signUp("chat-empty");
    const docId = await createDocument(session.userId, DOCUMENT_STATUS.INDEXED);
    retrieved = [];

    const res = await request(app)
      .post(CHAT)
      .set(authed(session))
      .send({ documentId: docId, question: "hello?" });

    expect(parseSSE(res.text)).toEqual([
      { type: "chunk", text: NO_ANSWER_TEXT },
      { type: "done", citations: [] },
    ]);
  });
});
