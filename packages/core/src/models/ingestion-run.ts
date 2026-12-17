import { Schema, model } from "mongoose";
import { INGESTION_RUN_STATUS } from "@docmind/shared";

/** One document per indexing attempt. Lets us see history, retries and which version is which. */
const ingestionRunSchema = new Schema(
  {
    documentId: { type: Schema.Types.ObjectId, ref: "Document", required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    version: { type: Number, required: true },
    status: {
      type: String,
      enum: Object.values(INGESTION_RUN_STATUS),
      default: INGESTION_RUN_STATUS.QUEUED,
      required: true,
    },
    stage: { type: String, default: "QUEUED" },
    attempts: { type: Number, default: 0 },
    errorCode: { type: String, default: null },
    errorMessage: { type: String, default: null },
    chunkCount: { type: Number, default: null },
    embeddingModel: { type: String, default: null },
    embeddingDimensions: { type: Number, default: null },
    startedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

ingestionRunSchema.index({ documentId: 1, version: 1 }, { unique: true });

export const IngestionRun = model("IngestionRun", ingestionRunSchema);
