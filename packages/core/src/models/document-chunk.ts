import { Schema, model } from "mongoose";

/**
 * The text chunks of one indexing attempt. MongoDB keeps the source of truth, so a document can be
 * re-embedded (new model, new index) without parsing the file again.
 */
const documentChunkSchema = new Schema({
  documentId: { type: Schema.Types.ObjectId, ref: "Document", required: true },
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  ingestionVersion: { type: Number, required: true },
  chunkIndex: { type: Number, required: true },
  text: { type: String, required: true },
  sectionTitle: { type: String, default: null },
  pageStart: { type: Number, default: null },
  pageEnd: { type: Number, default: null },
  tokenCount: { type: Number, required: true },
  contentHash: { type: String, required: true },
});

documentChunkSchema.index({ documentId: 1, ingestionVersion: 1, chunkIndex: 1 }, { unique: true });
documentChunkSchema.index({ userId: 1 });

export const DocumentChunk = model("DocumentChunk", documentChunkSchema);
