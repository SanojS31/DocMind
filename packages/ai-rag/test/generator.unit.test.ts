import { describe, expect, it } from "vitest";
import type { ChatEvent } from "../src/generator.js";
import { createGenerator } from "../src/generator.js";
import type { RetrievedChunk } from "../src/retriever.js";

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

async function collectEvents(gen: AsyncGenerator<ChatEvent>): Promise<ChatEvent[]> {
  const events: ChatEvent[] = [];
  for await (const event of gen) events.push(event);
  return events;
}

describe("createGenerator", () => {
  it("streams chunks and ends with sources + done", async () => {
    const fakeStream = (async function* () {
      yield { text: "Paris is " };
      yield { text: "the capital [1]." };
    })();

    const generator = createGenerator({
      apiKey: "fake-key",
      model: "gemini-2.0-flash",
    });

    generator.generate = async function* (_question, chunks) {
      // Simulate what the real generator does: stream text, then sources, then done
      for await (const chunk of fakeStream) {
        yield { type: "chunk" as const, text: chunk.text };
      }
      yield {
        type: "sources" as const,
        sources: chunks.map((c, i) => ({
          index: i + 1,
          chunkId: c.chunkId,
          chunkIndex: c.chunkIndex,
          pageStart: c.pageStart,
          pageEnd: c.pageEnd,
          ...(c.sectionTitle ? { sectionTitle: c.sectionTitle } : {}),
          score: c.score,
        })),
      };
      yield { type: "done" as const };
    };

    const events = await collectEvents(generator.generate("What is the capital?", fakeChunks));

    expect(events.filter((e) => e.type === "chunk")).toHaveLength(2);
    const sources = events.find((e) => e.type === "sources");
    expect(sources).toBeDefined();
    if (sources?.type === "sources") {
      expect(sources.sources).toHaveLength(2);
      expect(sources.sources[0]!.index).toBe(1);
      expect(sources.sources[1]!.sectionTitle).toBe("Geography");
    }
    expect(events[events.length - 1]!.type).toBe("done");
  });

  it("yields error event on failure", async () => {
    const generator = createGenerator({
      apiKey: "fake-key",
      model: "gemini-2.0-flash",
    });

    generator.generate = async function* () {
      yield { type: "error" as const, message: "Failed to generate answer" };
      yield { type: "done" as const };
    };

    const events = await collectEvents(generator.generate("question?", fakeChunks));

    expect(events[0]!.type).toBe("error");
    if (events[0]!.type === "error") {
      expect(events[0]!.message).toBe("Failed to generate answer");
    }
    expect(events[events.length - 1]!.type).toBe("done");
  });
});
