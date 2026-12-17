import { createHash } from "node:crypto";
import { QdrantClient } from "@qdrant/js-client-rest";

/** What we store next to each vector. The text itself stays in MongoDB, the source of truth. */
export interface ChunkPayload {
  userId: string;
  documentId: string;
  ingestionVersion: number;
  chunkIndex: number;
  /** The MongoDB _id of the chunk, so search results can be turned back into text and citations. */
  chunkId: string;
  pageStart: number | null;
  pageEnd: number | null;
  sectionTitle: string | null;
  tokenCount: number;
  contentHash: string;
}

export interface VectorPoint {
  id: string;
  vector: number[];
  payload: ChunkPayload;
}

export interface SearchResult {
  id: string;
  score: number;
  payload: Record<string, unknown>;
}

export interface SearchOptions {
  userId: string;
  documentId?: string;
  ingestionVersion?: number;
  topK?: number;
}

export interface VectorStoreOptions {
  url: string;
  apiKey: string;
  collection: string;
  dimensions: number;
}

/**
 * Every method takes the user id and puts it in the filter. Code that talks to the vector store cannot
 * reach another user's points, even by mistake.
 */
export interface VectorStore {
  readonly collection: string;
  readonly dimensions: number;
  ensureCollection(): Promise<void>;
  upsert(points: VectorPoint[]): Promise<void>;
  countVersion(userId: string, documentId: string, ingestionVersion: number): Promise<number>;
  deleteVersion(userId: string, documentId: string, ingestionVersion: number): Promise<void>;
  /** Removes every version of a document except the one to keep. */
  deleteOtherVersions(userId: string, documentId: string, keepVersion: number): Promise<void>;
  deleteDocument(userId: string, documentId: string): Promise<void>;
  search(vector: number[], options: SearchOptions): Promise<SearchResult[]>;
  ping(): Promise<boolean>;
  /** Removes the whole collection. For tests and maintenance only. */
  dropCollection(): Promise<void>;
}

/** The collection name carries the model and size, so changing either starts a clean index. */
export function vectorCollectionName(prefix: string, model: string, dimensions: number): string {
  return `${prefix}_${model}_${dimensions}`.replace(/[^a-zA-Z0-9_-]/g, "_");
}

/**
 * Qdrant ids must be UUIDs or integers. This derives a stable UUID from the chunk's identity, so writing
 * the same chunk twice overwrites one point instead of creating a second one.
 */
export function pointIdFor(
  documentId: string,
  ingestionVersion: number,
  chunkIndex: number,
): string {
  const bytes = createHash("sha256")
    .update(`${documentId}:${ingestionVersion}:${chunkIndex}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = ((bytes[6] as number) & 0x0f) | 0x50;
  bytes[8] = ((bytes[8] as number) & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const match = (key: string, value: string | number) => ({ key, match: { value } });

export function createVectorStore(options: VectorStoreOptions): VectorStore {
  const { collection, dimensions } = options;
  const client = new QdrantClient({
    url: options.url,
    apiKey: options.apiKey,
    // The compatibility check makes an extra request on start-up and prints warnings for newer servers.
    checkCompatibility: false,
  });

  const ownedBy = (userId: string, documentId: string) => [
    match("userId", userId),
    match("documentId", documentId),
  ];

  let ready: Promise<void> | null = null;

  async function setUp(): Promise<void> {
    const exists = (await client.collectionExists(collection)).exists;
    if (!exists) {
      try {
        await client.createCollection(collection, {
          vectors: { size: dimensions, distance: "Cosine" },
        });
      } catch (err) {
        // Another process may have created it at the same moment.
        if (!(await client.collectionExists(collection)).exists) throw err;
      }
    }

    const info = await client.getCollection(collection);
    const size = (info.config.params.vectors as { size?: number } | undefined)?.size;
    if (size !== dimensions) {
      throw new Error(
        `Collection ${collection} holds ${size ?? "unknown"}-dimension vectors but ${dimensions} are configured`,
      );
    }

    // Filtering on these fields is on every query, so they get an index. Creating one again is harmless.
    await client.createPayloadIndex(collection, {
      field_name: "userId",
      field_schema: "keyword",
      wait: true,
    });
    await client.createPayloadIndex(collection, {
      field_name: "documentId",
      field_schema: "keyword",
      wait: true,
    });
    await client.createPayloadIndex(collection, {
      field_name: "ingestionVersion",
      field_schema: "integer",
      wait: true,
    });
  }

  return {
    collection,
    dimensions,

    ensureCollection() {
      ready ??= setUp().catch((err: unknown) => {
        ready = null; // allow a retry after a failure
        throw err;
      });
      return ready;
    },

    async upsert(points) {
      if (points.length === 0) return;
      await client.upsert(collection, {
        wait: true,
        points: points.map((p) => ({ id: p.id, vector: p.vector, payload: { ...p.payload } })),
      });
    },

    async countVersion(userId, documentId, ingestionVersion) {
      const result = await client.count(collection, {
        exact: true,
        filter: {
          must: [...ownedBy(userId, documentId), match("ingestionVersion", ingestionVersion)],
        },
      });
      return result.count;
    },

    async deleteVersion(userId, documentId, ingestionVersion) {
      await client.delete(collection, {
        wait: true,
        filter: {
          must: [...ownedBy(userId, documentId), match("ingestionVersion", ingestionVersion)],
        },
      });
    },

    async deleteOtherVersions(userId, documentId, keepVersion) {
      await client.delete(collection, {
        wait: true,
        filter: {
          must: ownedBy(userId, documentId),
          must_not: [match("ingestionVersion", keepVersion)],
        },
      });
    },

    async deleteDocument(userId, documentId) {
      await client.delete(collection, {
        wait: true,
        filter: { must: ownedBy(userId, documentId) },
      });
    },

    async search(vector, options) {
      const must: { key: string; match: { value: string | number } }[] = [
        match("userId", options.userId),
      ];
      if (options.documentId) must.push(match("documentId", options.documentId));
      if (options.ingestionVersion !== undefined)
        must.push(match("ingestionVersion", options.ingestionVersion));

      const { points } = await client.query(collection, {
        query: vector,
        limit: options.topK ?? 5,
        with_payload: true,
        filter: { must },
        score_threshold: 0.0,
      });

      return points.map((p) => ({
        id: String(p.id),
        score: p.score,
        payload: (p.payload ?? {}) as Record<string, unknown>,
      }));
    },

    async ping() {
      try {
        await client.getCollections();
        return true;
      } catch {
        return false;
      }
    },

    async dropCollection() {
      ready = null;
      await client.deleteCollection(collection);
    },
  };
}
