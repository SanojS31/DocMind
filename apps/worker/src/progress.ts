import { Document } from "@docmind/core";
import { DOCUMENT_STATUS, type IngestionStage } from "@docmind/shared";

/** Overall percent at which each stage starts. Embedding fills the range up to indexing. */
export const STAGE_START: Record<IngestionStage, number> = {
  parsing: 5,
  chunking: 20,
  embedding: 25,
  indexing: 95,
};

/** Only the attempt that currently owns the document may report progress on it. */
export async function setProgress(
  documentId: string,
  version: number,
  stage: IngestionStage,
  percent = STAGE_START[stage],
): Promise<void> {
  await Document.updateOne(
    { _id: documentId, ingestionVersion: version, status: DOCUMENT_STATUS.PROCESSING },
    { $set: { progress: { stage, percent: Math.round(percent) } } },
  );
}

export function embeddingPercent(done: number, total: number): number {
  const { embedding, indexing } = STAGE_START;
  return embedding + ((indexing - embedding) * done) / Math.max(total, 1);
}
