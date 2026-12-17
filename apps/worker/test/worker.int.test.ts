import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Document, DocumentChunk, IngestionRun, type Storage } from "@docmind/core";
import { buildPdf } from "../../../packages/parsers/test/pdf-fixture.js";
import { createIngestionWorker } from "../src/worker.js";
import {
  ingestionJobId,
  seedDocument,
  startWorkerTestInfra,
  waitFor,
  type WorkerTestInfra,
} from "./helpers.js";

let infra: WorkerTestInfra;
let calls = 0;
let worker: ReturnType<typeof createIngestionWorker>;

const paragraph = Array.from(
  { length: 40 },
  (_, i) => `Sentence ${i + 1} gives one more detail about the topic.`,
).join(" ");

beforeAll(async () => {
  infra = await startWorkerTestInfra();
  // The first read of the "flaky" document fails once, to prove that BullMQ retries.
  const flaky = {
    get: async (key: string) => {
      if (key.includes("/flaky/")) {
        calls++;
        if (calls === 1) throw new Error("temporary storage error");
      }
      return infra.storage.get(key);
    },
  } as unknown as Storage;
  worker = createIngestionWorker({ config: infra.config, storage: flaky, logger: infra.logger });
});

afterAll(async () => {
  await worker.close();
  await infra.close();
});

describe("worker with a real queue", () => {
  it("picks up a queued document and chunks it", async () => {
    const seeded = await seedDocument(infra, { sourceType: "txt", bytes: Buffer.from(paragraph) });
    await infra.queue.add("ingest", seeded.data, { jobId: ingestionJobId(seeded.documentId, 1) });

    const run = await waitFor(async () =>
      IngestionRun.findOne({ documentId: seeded.documentId, stage: "CHUNKED" }).exec(),
    );
    expect(run.chunkCount).toBeGreaterThan(0);
    expect(await DocumentChunk.countDocuments({ documentId: seeded.documentId })).toBe(
      run.chunkCount,
    );
  });

  it("does not retry a permanent failure", async () => {
    const seeded = await seedDocument(infra, { sourceType: "pdf", bytes: buildPdf([[], []]) });
    const jobId = ingestionJobId(seeded.documentId, 1);
    await infra.queue.add("ingest", seeded.data, {
      jobId,
      attempts: 5,
      backoff: { type: "fixed", delay: 100 },
    });

    await waitFor(async () => (await Document.findById(seeded.documentId))?.status === "FAILED");
    const job = await infra.queue.getJob(jobId);
    expect(await job?.getState()).toBe("failed");
    expect(job?.attemptsMade).toBe(1); // BullMQ did not try again
    expect((await Document.findById(seeded.documentId))?.errorCode).toBe("SCANNED_PDF_UNSUPPORTED");
  });

  it("retries a temporary failure and then succeeds", async () => {
    const seeded = await seedDocument(infra, { sourceType: "txt", bytes: Buffer.from(paragraph) });
    // Rename the storage key so the flaky wrapper recognises this document.
    const flakyKey = `users/${seeded.userId}/flaky/${seeded.documentId}`;
    await infra.storage.put(flakyKey, Buffer.from(paragraph), "text/plain");
    await Document.updateOne({ _id: seeded.documentId }, { $set: { storageKey: flakyKey } });

    await infra.queue.add("ingest", seeded.data, {
      jobId: ingestionJobId(seeded.documentId, 1),
      attempts: 3,
      backoff: { type: "fixed", delay: 100 },
    });

    const run = await waitFor(() =>
      IngestionRun.findOne({ documentId: seeded.documentId, stage: "CHUNKED" }),
    );
    expect(run.attempts).toBe(2);
    expect(calls).toBe(2);
  });
});
