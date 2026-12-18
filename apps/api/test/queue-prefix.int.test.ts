import { randomBytes } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { EmbeddingProvider } from "@docmind/ai-rag";
import { createVectorStore, Document, type VectorStore } from "@docmind/core";
import { createCleanupWorker, createIngestionWorker } from "@docmind/worker/worker";
import { toWorkerConfig, type Config } from "../src/config.js";
import { createLogger } from "../src/lib/logger.js";
import {
  cookieHeader,
  createPrivateQueues,
  getCookies,
  startTestInfra,
  type TestInfra,
} from "./helpers.js";

const DOCUMENTS = "/api/v1/documents";
const DIMENSIONS = 64;

const fakeEmbedder: EmbeddingProvider = {
  model: "fake",
  dimensions: DIMENSIONS,
  embedDocuments: async (items) => items.map(() => Array<number>(DIMENSIONS).fill(0.125)),
  embedQuery: async () => Array<number>(DIMENSIONS).fill(0.125),
};

let infra: TestInfra;
let vectors: VectorStore;
let config: Config;
let queues: ReturnType<typeof createPrivateQueues>;
let workers: { close(): Promise<void> }[] = [];

beforeAll(async () => {
  infra = await startTestInfra();
  const runId = randomBytes(4).toString("hex");
  config = {
    ...infra.config,
    worker: { ...infra.config.worker, queuePrefix: `bull-custom-${runId}` },
  };
  vectors = createVectorStore({
    url: config.qdrant.url,
    apiKey: config.qdrant.apiKey ?? "",
    collection: `docmind_prefix_${runId}`,
    dimensions: DIMENSIONS,
  });
  await vectors.ensureCollection();

  // The same wiring as server.ts: queues from the config, workers from toWorkerConfig.
  queues = createPrivateQueues(config);
  const deps = {
    config: toWorkerConfig(config),
    storage: infra.storage,
    logger: createLogger(config),
    vectors,
  };
  workers = [createIngestionWorker({ ...deps, embedder: fakeEmbedder }), createCleanupWorker(deps)];
});

afterAll(async () => {
  await Promise.all(workers.map((w) => w.close()));
  for (const queue of [queues.queue, queues.cleanupQueue]) {
    await queue.obliterate({ force: true });
    await queue.close();
  }
  await vectors.dropCollection();
  await infra.close();
});

async function waitFor(check: () => Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error("Timed out: the job never reached the worker");
    await new Promise((r) => setTimeout(r, 100));
  }
}

it("ingests and cleans up a document when QUEUE_PREFIX is set", async () => {
  const app = infra.makeApp("prefix", {}, queues);
  const account = await request(app)
    .post("/api/v1/auth/register")
    .send({
      email: `prefix-${randomBytes(6).toString("hex")}@example.com`,
      password: "correct horse battery",
    });
  const headers = {
    Cookie: cookieHeader(getCookies(account)),
    "x-csrf-token": account.body.csrfToken as string,
  };

  const upload = await request(app)
    .post(DOCUMENTS)
    .set(headers)
    .attach("file", Buffer.from("Refunds are paid within 14 days of the request."), "policy.txt");
  expect(upload.status).toBe(202);
  const id = upload.body.document.id as string;
  expect(await queues.queue.getJobCountByTypes("waiting", "active", "completed")).toBe(1);

  await waitFor(async () => (await Document.findById(id))?.status === "INDEXED");

  const removal = await request(app).delete(`${DOCUMENTS}/${id}`).set(headers);
  expect(removal.status).toBe(200);
  await waitFor(async () => (await Document.findById(id)) === null);
});
