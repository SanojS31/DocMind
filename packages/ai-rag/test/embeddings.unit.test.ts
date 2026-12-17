import { describe, expect, it } from "vitest";
import {
  createGeminiEmbedder,
  EmbeddingError,
  l2Normalize,
  type GeminiLike,
} from "../src/embeddings.js";

const DIMS = 4;
const vec = (seed: number) => Array.from({ length: DIMS }, (_, i) => seed + i + 1);

function fakeClient(script: Array<"ok" | number | Error> = []) {
  const calls: Array<{ contents: string[]; taskType: string; dims: number; model: string }> = [];
  let step = 0;
  const client: GeminiLike = {
    models: {
      async embedContent({ model, contents, config }) {
        calls.push({
          contents,
          taskType: config.taskType,
          dims: config.outputDimensionality,
          model,
        });
        const next = script[step++] ?? "ok";
        if (next instanceof Error) throw next;
        if (typeof next === "number")
          throw Object.assign(new Error(`HTTP ${next}`), { status: next });
        return { embeddings: contents.map((_, i) => ({ values: vec(i) })) };
      },
    },
  };
  return { client, calls };
}

const noSleep = () => {
  const delays: number[] = [];
  return { delays, sleep: async (ms: number) => void delays.push(ms) };
};

describe("l2Normalize", () => {
  it("scales a vector to unit length", () => {
    const v = l2Normalize([3, 4]);
    expect(v[0]).toBeCloseTo(0.6);
    expect(v[1]).toBeCloseTo(0.8);
  });

  it("leaves a zero vector alone instead of dividing by zero", () => {
    expect(l2Normalize([0, 0])).toEqual([0, 0]);
  });
});

describe("createGeminiEmbedder", () => {
  it("needs an API key when no client is given", () => {
    expect(() => createGeminiEmbedder({})).toThrow(/API key/);
  });

  it("splits documents into batches and keeps the order", async () => {
    const { client, calls } = fakeClient();
    const embedder = createGeminiEmbedder({ client, dimensions: DIMS, batchSize: 2 });
    const out = await embedder.embedDocuments(["a", "b", "c", "d", "e"]);

    expect(out).toHaveLength(5);
    expect(calls.map((c) => c.contents)).toEqual([["a", "b"], ["c", "d"], ["e"]]);
    expect(calls.every((c) => c.taskType === "RETRIEVAL_DOCUMENT")).toBe(true);
  });

  it("asks for the configured model and size, and normalises the result", async () => {
    const { client, calls } = fakeClient();
    const embedder = createGeminiEmbedder({ client, model: "m-1", dimensions: DIMS });
    const [v] = await embedder.embedDocuments(["x"]);

    expect(calls[0]).toMatchObject({ model: "m-1", dims: DIMS });
    const length = Math.sqrt((v as number[]).reduce((s, n) => s + n * n, 0));
    expect(length).toBeCloseTo(1);
  });

  it("uses the query task type for questions", async () => {
    const { client, calls } = fakeClient();
    const embedder = createGeminiEmbedder({ client, dimensions: DIMS });
    const v = await embedder.embedQuery("what is the refund window?");

    expect(v).toHaveLength(DIMS);
    expect(calls[0]?.taskType).toBe("RETRIEVAL_QUERY");
  });

  it("retries a rate limit with growing delays and then succeeds", async () => {
    const { client, calls } = fakeClient([429, 503, "ok"]);
    const { delays, sleep } = noSleep();
    const embedder = createGeminiEmbedder({
      client,
      dimensions: DIMS,
      sleep,
      random: () => 1,
      baseDelayMs: 100,
    });

    await expect(embedder.embedDocuments(["a"])).resolves.toHaveLength(1);
    expect(calls).toHaveLength(3);
    expect(delays).toEqual([100, 200]);
  });

  it("retries network errors that have no status", async () => {
    const { client, calls } = fakeClient([new TypeError("fetch failed"), "ok"]);
    const embedder = createGeminiEmbedder({ client, dimensions: DIMS, sleep: noSleep().sleep });
    await embedder.embedDocuments(["a"]);
    expect(calls).toHaveLength(2);
  });

  it.each([400, 401, 403, 404])("does not retry HTTP %i and marks it permanent", async (status) => {
    const { client, calls } = fakeClient([status]);
    const embedder = createGeminiEmbedder({ client, dimensions: DIMS, sleep: noSleep().sleep });

    const failure = await embedder.embedDocuments(["a"]).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(EmbeddingError);
    expect((failure as EmbeddingError).permanent).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("gives up after the maximum retries with a temporary error", async () => {
    const { client, calls } = fakeClient([429, 429, 429, 429]);
    const embedder = createGeminiEmbedder({
      client,
      dimensions: DIMS,
      maxRetries: 2,
      sleep: noSleep().sleep,
    });

    const failure = await embedder.embedDocuments(["a"]).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(EmbeddingError);
    expect((failure as EmbeddingError).permanent).toBe(false);
    expect(calls).toHaveLength(3); // the first try plus two retries
  });

  it("rejects a response with the wrong number of embeddings", async () => {
    const client: GeminiLike = {
      models: { embedContent: async () => ({ embeddings: [{ values: vec(0) }] }) },
    };
    const embedder = createGeminiEmbedder({ client, dimensions: DIMS });
    const failure = await embedder.embedDocuments(["a", "b"]).catch((e: unknown) => e);
    expect((failure as EmbeddingError).permanent).toBe(true);
  });

  it("rejects a response with the wrong vector size", async () => {
    const client: GeminiLike = {
      models: { embedContent: async () => ({ embeddings: [{ values: [1, 2] }] }) },
    };
    const embedder = createGeminiEmbedder({ client, dimensions: DIMS });
    await expect(embedder.embedDocuments(["a"])).rejects.toThrow(/dimensions/);
  });
});
