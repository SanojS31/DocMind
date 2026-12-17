import { describe, expect, it, vi } from "vitest";
import type { ChatEvent } from "../src/generator.js";
import type { RetrievedChunk } from "../src/retriever.js";

async function collectEvents(gen: AsyncGenerator<ChatEvent>): Promise<ChatEvent[]> {
  const events: ChatEvent[] = [];
  for await (const event of gen) events.push(event);
  return events;
}

const fakeChunks: RetrievedChunk[] = [
  {
    chunkId: "c1",
    chunkIndex: 0,
    text: "The capital of France is Paris.",
    pageStart: 1,
    pageEnd: 1,
    score: 0.9,
  },
  {
    chunkId: "c2",
    chunkIndex: 1,
    text: "France is in Western Europe.",
    sectionTitle: "Geography",
    pageStart: 2,
    pageEnd: 3,
    score: 0.7,
  },
];

function makeStreamResult(textChunks: string[]) {
  return {
    [Symbol.asyncIterator]: async function* () {
      for (const text of textChunks) yield { text };
    },
  };
}

const mockGenerateContentStream = vi.fn();

vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = { generateContentStream: mockGenerateContentStream };
  },
}));

describe("createGenerator (mocked Gemini)", () => {
  it("streams text chunks and emits sources + done", async () => {
    mockGenerateContentStream.mockResolvedValueOnce(
      makeStreamResult(["Paris is ", "the capital [1]."]),
    );

    const { createGenerator } = await import("../src/generator.js");
    const generator = createGenerator({ apiKey: "fake-key" });
    const events = await collectEvents(generator.generate("What is the capital?", fakeChunks));

    const chunks = events.filter((e) => e.type === "chunk");
    expect(chunks).toHaveLength(2);
    expect(chunks.map((e) => (e as { text: string }).text)).toEqual([
      "Paris is ",
      "the capital [1].",
    ]);

    const sources = events.find((e) => e.type === "sources");
    expect(sources).toBeDefined();
    if (sources?.type === "sources") {
      expect(sources.sources).toHaveLength(2);
      expect(sources.sources[0]!.index).toBe(1);
      expect(sources.sources[0]!.chunkId).toBe("c1");
      expect(sources.sources[1]!.sectionTitle).toBe("Geography");
      expect(sources.sources[1]!.pageStart).toBe(2);
      expect(sources.sources[1]!.pageEnd).toBe(3);
    }

    expect(events.at(-1)!.type).toBe("done");
  });

  it("passes the correct model, system prompt and user message to Gemini", async () => {
    mockGenerateContentStream.mockResolvedValueOnce(makeStreamResult(["answer"]));

    const { createGenerator } = await import("../src/generator.js");
    const generator = createGenerator({ apiKey: "fake-key", model: "gemini-custom" });
    await collectEvents(generator.generate("Why?", fakeChunks));

    expect(mockGenerateContentStream).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "gemini-custom",
        config: expect.objectContaining({ systemInstruction: expect.stringContaining("ONLY") }),
        contents: expect.stringContaining("QUESTION: Why?"),
      }),
    );
    const contents = mockGenerateContentStream.mock.calls.at(-1)![0].contents as string;
    expect(contents).toContain("CONTEXT:");
    expect(contents).toContain("[1]");
    expect(contents).toContain("The capital of France is Paris.");
  });

  it("skips empty text chunks from Gemini", async () => {
    mockGenerateContentStream.mockResolvedValueOnce(
      makeStreamResult(["hello", "", "world"]),
    );

    const { createGenerator } = await import("../src/generator.js");
    const generator = createGenerator({ apiKey: "fake-key" });
    const events = await collectEvents(generator.generate("q", fakeChunks));

    const chunks = events.filter((e) => e.type === "chunk");
    expect(chunks).toHaveLength(2);
  });

  it("yields error + done when Gemini throws", async () => {
    mockGenerateContentStream.mockRejectedValueOnce(new Error("API limit reached"));

    const { createGenerator } = await import("../src/generator.js");
    const generator = createGenerator({ apiKey: "fake-key" });

    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const events = await collectEvents(generator.generate("q", fakeChunks));
    spy.mockRestore();

    expect(events[0]!.type).toBe("error");
    if (events[0]!.type === "error") {
      expect(events[0]!.message).toBe("Failed to generate answer");
    }
    expect(events.at(-1)!.type).toBe("done");
  });

  it("maps source references correctly, omitting sectionTitle when absent", async () => {
    mockGenerateContentStream.mockResolvedValueOnce(makeStreamResult(["ok"]));

    const { createGenerator } = await import("../src/generator.js");
    const generator = createGenerator({ apiKey: "fake-key" });
    const events = await collectEvents(generator.generate("q", fakeChunks));

    const sources = events.find((e) => e.type === "sources");
    if (sources?.type === "sources") {
      expect(sources.sources[0]).not.toHaveProperty("sectionTitle");
      expect(sources.sources[1]!.sectionTitle).toBe("Geography");
    }
  });

  it("includes the page and the passage text in every source", async () => {
    mockGenerateContentStream.mockResolvedValueOnce(makeStreamResult(["ok"]));

    const { createGenerator } = await import("../src/generator.js");
    const generator = createGenerator({ apiKey: "fake-key" });
    const events = await collectEvents(generator.generate("q", fakeChunks));

    const sources = events.find((e) => e.type === "sources");
    expect(sources?.type === "sources" && sources.sources).toEqual([
      expect.objectContaining({
        chunkId: "c1",
        page: 1,
        score: 0.9,
        text: "The capital of France is Paris.",
      }),
      expect.objectContaining({
        chunkId: "c2",
        page: 2,
        sectionTitle: "Geography",
        score: 0.7,
        text: "France is in Western Europe.",
      }),
    ]);
  });

  it("caps source text at 600 characters and reports no page for unpaged formats", async () => {
    mockGenerateContentStream.mockResolvedValueOnce(makeStreamResult(["ok"]));

    const long = "word ".repeat(400);
    const { createGenerator } = await import("../src/generator.js");
    const generator = createGenerator({ apiKey: "fake-key" });
    const events = await collectEvents(
      generator.generate("q", [
        { chunkId: "d1", chunkIndex: 0, text: long, pageStart: 0, pageEnd: 0, score: 0.5 },
      ]),
    );

    const sources = events.find((e) => e.type === "sources");
    const source = sources?.type === "sources" ? sources.sources[0] : undefined;
    expect(source?.page).toBeNull();
    expect(source?.text.length).toBeLessThanOrEqual(600);
    expect(source?.text.endsWith("…")).toBe(true);
    expect(long.startsWith(source!.text.slice(0, -1))).toBe(true);
  });

  it("handles empty chunks array gracefully", async () => {
    mockGenerateContentStream.mockResolvedValueOnce(makeStreamResult(["no context"]));

    const { createGenerator } = await import("../src/generator.js");
    const generator = createGenerator({ apiKey: "fake-key" });
    const events = await collectEvents(generator.generate("anything?", []));

    expect(events.filter((e) => e.type === "chunk")).toHaveLength(1);
    const sources = events.find((e) => e.type === "sources");
    if (sources?.type === "sources") {
      expect(sources.sources).toHaveLength(0);
    }
    expect(events.at(-1)!.type).toBe("done");
  });
});
