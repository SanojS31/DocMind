import mongoose from "mongoose";
import { RefreshToken } from "./models/refresh-token.js";
import { User } from "./models/user.js";
import { Document } from "./models/document.js";
import { IngestionRun } from "./models/ingestion-run.js";

export async function connectMongo(url: string): Promise<void> {
  await mongoose.connect(url, { serverSelectionTimeoutMS: 5000 });
  // Build indexes (unique email, token hash, TTL) before the app accepts traffic.
  await Promise.all([User.init(), RefreshToken.init(), Document.init(), IngestionRun.init()]);
}

export async function disconnectMongo(): Promise<void> {
  await mongoose.disconnect();
}

export async function pingMongo(): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB is not connected");
  await db.admin().ping();
}

/** Drops the connected database. Intended for throw-away test databases only. */
export async function dropDatabase(): Promise<void> {
  await mongoose.connection.dropDatabase();
}
