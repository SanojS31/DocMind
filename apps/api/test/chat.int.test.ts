import { randomBytes } from "node:crypto";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ChatEvent, Generator, Retriever } from "@docmind/ai-rag";
import { Document, newObjectId } from "@docmind/core";
import { DOCUMENT_STATUS } from "@docmind/shared";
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

function parseSSE(body: string): ChatEvent[] {
  return body
    .split("\n\n")
    .filter((block) => block.includes("data:"))
    .map((block) => {
      const dataLine = block.split("\n").find((l) => l.startsWith("data:"));
      return JSON.parse(dataLine!.slice(5)) as ChatEvent;
    });
}

const fakeRetriever: Retriever = {
  async retrieve() {
    return [];
  },
};

const fakeGenerator: Generator = {
  async *generate() {
    yield { type: "chunk", text: "mock answer" };
    yield { type: "sources", sources: [] };
    yield { type: "done" };
  },
};

beforeAll(async () => {
  infra = await startTestInfra();
  const rateLimit = {
    authPerIp: { points: 100_000, durationSeconds: 900, blockSeconds: 0 },
    loginPerAccount: infra.config.rateLimit.loginPerAccount,
    uploadPerUser: { points: 100_000, durationSeconds: 900, blockSeconds: 0 },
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
    const res = await request(app).post(CHAT).set("Cookie", cookieHeader(session.cookies)).send({});
    expect(res.status).toBe(400);
  });

  it("streams error for a non-existent document", async () => {
    const session = await signUp("chat-404");
    const res = await request(app)
      .post(CHAT)
      .set("Cookie", cookieHeader(session.cookies))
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
    const docId = newObjectId();
    await Document.create({
      _id: docId,
      userId: session.userId,
      fileName: "test.txt",
      sourceType: "txt",
      mimeType: "text/plain",
      sizeBytes: 10,
      fileHash: randomBytes(16).toString("hex"),
      storageKey: `users/${session.userId}/docs/${docId}/original`,
      status: DOCUMENT_STATUS.UPLOADED,
    });

    const res = await request(app)
      .post(CHAT)
      .set("Cookie", cookieHeader(session.cookies))
      .send({ documentId: docId, question: "hello?" });

    expect(res.headers["content-type"]).toContain("text/event-stream");
    const events = parseSSE(res.text);
    const errorEvent = events.find((e) => e.type === "error");
    expect(errorEvent).toBeDefined();
    if (errorEvent?.type === "error") {
      expect(errorEvent.message).toContain("not ready");
    }
  });
});
