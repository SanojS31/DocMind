import { UnrecoverableError } from "bullmq";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Document, DocumentChunk, IngestionRun, newObjectId, type Storage } from "@docmind/core";
import { createProcessor } from "../src/processor.js";
import { DOCUMENT_STATUS, INGESTION_ERRORS, INGESTION_RUN_STATUS } from "@docmind/shared";
import { buildPdf, prose } from "../../../packages/parsers/test/pdf-fixture.js";
import { fakeJob, seedDocument, startWorkerTestInfra, type WorkerTestInfra } from "./helpers.js";

let infra: WorkerTestInfra;

const sentences = (count: number) =>
  Array.from(
    { length: count },
    (_, i) => `Sentence ${i + 1} gives one more detail about the topic.`,
  ).join(" ");
const shortText = Buffer.from(sentences(40));
const longText = Buffer.from(sentences(400));

function makeProcessor(storage: Storage = infra.storage) {
  return createProcessor({
    storage,
    logger: infra.logger,
    limits: infra.config.limits,
    chunk: infra.config.chunk,
  });
}

/** Storage whose reads always fail, like a temporary outage. */
const brokenStorage = {
  get: async () => {
    throw new Error("temporary storage error");
  },
} as unknown as Storage;

beforeAll(async () => {
  infra = await startWorkerTestInfra();
});

afterAll(async () => {
  await infra.close();
});

describe("processor: success", () => {
  it("chunks a document and records the progress", async () => {
    const seeded = await seedDocument(infra, { sourceType: "txt", bytes: shortText });
    const result = await makeProcessor()(fakeJob(seeded.data));

    expect(result.status).toBe("chunked");
    const doc = await Document.findById(seeded.documentId);
    const run = await IngestionRun.findOne({ documentId: seeded.documentId, version: 1 });
    expect(await DocumentChunk.countDocuments({ documentId: seeded.documentId })).toBe(
      doc?.chunkCount,
    );
    // The document only becomes INDEXED after embedding, so it is still PROCESSING here.
    expect(doc?.status).toBe(DOCUMENT_STATUS.PROCESSING);
    expect(doc?.errorCode).toBeNull();
    expect(run?.stage).toBe("CHUNKED");
    expect(run?.status).toBe(INGESTION_RUN_STATUS.PROCESSING);
    expect(run?.attempts).toBe(1);
    expect(run?.startedAt).toBeTruthy();
    expect((await Document.findById(seeded.documentId).lean())?.progress).toEqual({
      stage: "embedding",
      percent: 25,
    });
  });

  it("reports the parsing stage as soon as it starts", async () => {
    const seeded = await seedDocument(infra, { sourceType: "txt", bytes: shortText });
    let duringRead: unknown;
    const watching = {
      get: async (key: string) => {
        duringRead = (await Document.findById(seeded.documentId).lean())?.progress;
        return infra.storage.get(key);
      },
    } as unknown as Storage;

    await makeProcessor(watching)(fakeJob(seeded.data));
    expect(duringRead).toEqual({ stage: "parsing", percent: 5 });
  });

  it("tags every chunk with its owner, document and version and numbers them from zero", async () => {
    const seeded = await seedDocument(infra, { sourceType: "txt", bytes: longText });
    await makeProcessor()(fakeJob(seeded.data));

    const chunks = await DocumentChunk.find({ documentId: seeded.documentId }).sort({
      chunkIndex: 1,
    });
    expect(chunks.length).toBeGreaterThan(0);
    chunks.forEach((c, i) => {
      expect(c.chunkIndex).toBe(i);
      expect(String(c.userId)).toBe(seeded.userId);
      expect(c.ingestionVersion).toBe(1);
    });
  });

  it("stores which part of a chunk is on which page of a PDF", async () => {
    const bytes = buildPdf([prose(4, "first"), prose(4, "second")]);
    const seeded = await seedDocument(infra, { sourceType: "pdf", bytes });
    await makeProcessor()(fakeJob(seeded.data));

    const chunk = await DocumentChunk.findOne({ documentId: seeded.documentId }).lean();
    const parts = chunk?.pageSpans?.map((s) => [s.page, chunk.text.slice(s.start, s.end)]);
    expect(parts).toEqual([
      [1, expect.stringMatching(/^This is sentence 1 of the first .* count\.$/)],
      [2, expect.stringMatching(/^This is sentence 1 of the second .* count\.$/)],
    ]);
    expect(Object.keys(chunk?.pageSpans?.[0] ?? {})).toEqual(["page", "start", "end"]);
  });

  it("splits long text into several chunks", async () => {
    const seeded = await seedDocument(infra, { sourceType: "txt", bytes: longText });
    const result = await makeProcessor()(fakeJob(seeded.data));
    expect(result.status === "chunked" && result.chunkCount).toBeGreaterThan(1);
  });

  it("replaces the chunks when the same job runs again instead of duplicating them", async () => {
    const seeded = await seedDocument(infra, { sourceType: "txt", bytes: longText });
    const process = makeProcessor();
    await process(fakeJob(seeded.data));
    const first = await DocumentChunk.countDocuments({ documentId: seeded.documentId });
    await process(fakeJob(seeded.data, 1));
    const second = await DocumentChunk.countDocuments({ documentId: seeded.documentId });

    expect(first).toBeGreaterThan(0);
    expect(second).toBe(first);
  });

  it("keeps the chunks of an earlier version while a new version is processed", async () => {
    const seeded = await seedDocument(infra, { sourceType: "txt", bytes: longText });
    const process = makeProcessor();
    await process(fakeJob(seeded.data));
    const v1 = await DocumentChunk.countDocuments({
      documentId: seeded.documentId,
      ingestionVersion: 1,
    });

    await Document.updateOne({ _id: seeded.documentId }, { $set: { ingestionVersion: 2 } });
    await IngestionRun.create({ documentId: seeded.documentId, userId: seeded.userId, version: 2 });
    await process(fakeJob({ ...seeded.data, ingestionVersion: 2 }));

    expect(
      await DocumentChunk.countDocuments({ documentId: seeded.documentId, ingestionVersion: 1 }),
    ).toBe(v1);
    expect(
      await DocumentChunk.countDocuments({ documentId: seeded.documentId, ingestionVersion: 2 }),
    ).toBe(v1);
  });
});

describe("processor: skipped jobs", () => {
  it("skips a document that does not exist", async () => {
    const result = await makeProcessor()(
      fakeJob({ documentId: newObjectId(), userId: newObjectId(), ingestionVersion: 1 }),
    );
    expect(result).toEqual({ status: "skipped", reason: "document_missing" });
  });

  it("skips a document that belongs to another user", async () => {
    const seeded = await seedDocument(infra, { sourceType: "txt", bytes: shortText });
    const result = await makeProcessor()(fakeJob({ ...seeded.data, userId: newObjectId() }));
    expect(result).toEqual({ status: "skipped", reason: "document_missing" });
    expect(await DocumentChunk.countDocuments({ documentId: seeded.documentId })).toBe(0);
  });

  it.each([DOCUMENT_STATUS.DELETING, DOCUMENT_STATUS.DELETED])(
    "skips a document that is %s",
    async (status) => {
      const seeded = await seedDocument(infra, { sourceType: "txt", bytes: shortText });
      await Document.updateOne({ _id: seeded.documentId }, { $set: { status } });
      const result = await makeProcessor()(fakeJob(seeded.data));
      expect(result).toEqual({ status: "skipped", reason: "document_deleted" });
      expect(await DocumentChunk.countDocuments({ documentId: seeded.documentId })).toBe(0);
    },
  );

  it("skips a job for an older version", async () => {
    const seeded = await seedDocument(infra, { sourceType: "txt", bytes: shortText, version: 2 });
    const result = await makeProcessor()(fakeJob({ ...seeded.data, ingestionVersion: 1 }));
    expect(result).toEqual({ status: "skipped", reason: "stale_version" });
    expect(await DocumentChunk.countDocuments({ documentId: seeded.documentId })).toBe(0);
  });

  it("discards its output when the document is deleted while it works", async () => {
    const seeded = await seedDocument(infra, { sourceType: "txt", bytes: longText });
    // Simulates a delete request arriving right after the file has been read.
    const racing = {
      get: async (key: string) => {
        const bytes = await infra.storage.get(key);
        await Document.updateOne(
          { _id: seeded.documentId },
          { $set: { status: DOCUMENT_STATUS.DELETING } },
        );
        return bytes;
      },
    } as unknown as Storage;

    const result = await makeProcessor(racing)(fakeJob(seeded.data));
    expect(result).toEqual({ status: "skipped", reason: "superseded" });
    expect(await DocumentChunk.countDocuments({ documentId: seeded.documentId })).toBe(0);
  });
});

describe("processor: failures", () => {
  it("fails a scanned PDF permanently with a clear reason", async () => {
    const seeded = await seedDocument(infra, { sourceType: "pdf", bytes: buildPdf([[], []]) });
    await expect(makeProcessor()(fakeJob(seeded.data))).rejects.toBeInstanceOf(UnrecoverableError);

    const doc = await Document.findById(seeded.documentId);
    const run = await IngestionRun.findOne({ documentId: seeded.documentId, version: 1 });
    expect(doc?.status).toBe(DOCUMENT_STATUS.FAILED);
    expect(doc?.errorCode).toBe("SCANNED_PDF_UNSUPPORTED");
    expect(doc?.errorMessage).toBe(INGESTION_ERRORS.SCANNED_PDF_UNSUPPORTED);
    expect(doc?.progress).toBeNull();
    expect(run?.status).toBe(INGESTION_RUN_STATUS.FAILED);
    expect(run?.finishedAt).toBeTruthy();
    expect(await DocumentChunk.countDocuments({ documentId: seeded.documentId })).toBe(0);
  });

  it("fails a document with no readable text permanently", async () => {
    const seeded = await seedDocument(infra, { sourceType: "txt", bytes: Buffer.from("  \n \n ") });
    await expect(makeProcessor()(fakeJob(seeded.data))).rejects.toBeInstanceOf(UnrecoverableError);

    const doc = await Document.findById(seeded.documentId);
    expect(doc?.status).toBe(DOCUMENT_STATUS.FAILED);
    expect(doc?.errorCode).toBeTruthy();
    expect(doc?.errorCode).not.toBe("INGESTION_FAILED");
  });

  it("leaves the document processing after a temporary failure that will be retried", async () => {
    const seeded = await seedDocument(infra, { sourceType: "txt", bytes: shortText });
    const failure = makeProcessor(brokenStorage)(fakeJob(seeded.data, 0, 5));
    await expect(failure).rejects.toThrow("temporary storage error");
    await expect(failure).rejects.not.toBeInstanceOf(UnrecoverableError);

    const doc = await Document.findById(seeded.documentId);
    const run = await IngestionRun.findOne({ documentId: seeded.documentId, version: 1 });
    expect(doc?.status).toBe(DOCUMENT_STATUS.PROCESSING);
    expect(run?.status).toBe(INGESTION_RUN_STATUS.PROCESSING);
    expect(run?.attempts).toBe(1);
  });

  it("marks the document failed when the last attempt fails", async () => {
    const seeded = await seedDocument(infra, { sourceType: "txt", bytes: shortText });
    await expect(makeProcessor(brokenStorage)(fakeJob(seeded.data, 4, 5))).rejects.toThrow(
      "temporary storage error",
    );

    const doc = await Document.findById(seeded.documentId);
    const run = await IngestionRun.findOne({ documentId: seeded.documentId, version: 1 });
    expect(doc?.status).toBe(DOCUMENT_STATUS.FAILED);
    expect(doc?.errorCode).toBe("INGESTION_FAILED");
    expect(run?.status).toBe(INGESTION_RUN_STATUS.FAILED);
  });

  it("recovers on retry, clears the error and keeps the original start time", async () => {
    const seeded = await seedDocument(infra, { sourceType: "txt", bytes: shortText });
    await expect(makeProcessor(brokenStorage)(fakeJob(seeded.data, 0, 5))).rejects.toThrow();
    const firstRun = await IngestionRun.findOne({ documentId: seeded.documentId, version: 1 });

    const result = await makeProcessor()(fakeJob(seeded.data, 1, 5));
    expect(result.status).toBe("chunked");

    const doc = await Document.findById(seeded.documentId);
    const run = await IngestionRun.findOne({ documentId: seeded.documentId, version: 1 });
    expect(doc?.errorCode).toBeNull();
    expect(run?.attempts).toBe(2);
    expect(run?.stage).toBe("CHUNKED");
    expect(run?.startedAt?.getTime()).toBe(firstRun?.startedAt?.getTime());
  });
});
