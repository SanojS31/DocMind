import { Schema, Types, model } from "mongoose";
import { DOCUMENT_STATUS, SOURCE_TYPES } from "@docmind/shared";

const documentSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    fileName: { type: String, required: true },
    sourceType: { type: String, enum: SOURCE_TYPES, required: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    fileHash: { type: String, required: true },
    storageKey: { type: String, required: true },
    status: {
      type: String,
      enum: Object.values(DOCUMENT_STATUS),
      default: DOCUMENT_STATUS.UPLOADED,
      required: true,
    },
    errorCode: { type: String, default: null },
    errorMessage: { type: String, default: null },
    pageCount: { type: Number, default: null },
    chunkCount: { type: Number, default: null },
    /** Counter of indexing attempts. Each attempt writes under its own version number. */
    ingestionVersion: { type: Number, default: 0 },
    /** The version that is searchable right now. 0 means nothing is indexed yet. */
    activeIngestionVersion: { type: Number, default: 0 },
  },
  { timestamps: true },
);

// One copy of a given file per user; this is what makes duplicate and simultaneous uploads safe.
documentSchema.index({ userId: 1, fileHash: 1 }, { unique: true });
documentSchema.index({ userId: 1, _id: -1 });

export const Document = model("Document", documentSchema);

export function newObjectId(): string {
  return new Types.ObjectId().toHexString();
}
