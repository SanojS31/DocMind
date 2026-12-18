import { describe, expect, it, vi } from "vitest";
import { NO_ANSWER_TEXT, type ChatEvent, type Citation } from "@docmind/shared";
import {
  groupCitations,
  isVerbatim,
  normalizeQuote,
  streamWithCitations,
} from "../src/citations.js";
import type { RetrievedChunk } from "../src/retriever.js";

const chunk = (
  over: Partial<RetrievedChunk> & { chunkId: string; text: string },
): RetrievedChunk => ({
  chunkIndex: 0,
  pageStart: 1,
  pageEnd: 1,
  score: 0.9,
  ...over,
});

const chunks = [
  chunk({ chunkId: "c1", text: "The capital of France is **Paris**.\nIt lies on the Seine." }),
  chunk({
    chunkId: "c2",
    text: "France is in Western Europe. Its population is 68 million.",
    pageStart: 2,
    pageEnd: 3,
    sectionTitle: "Geography",
  }),
];

const CAPITAL = '[[1|"The capital of France is Paris"]]';

async function run(
  parts: string[],
  over: { chunks?: RetrievedChunk[]; onDropped?: () => void } = {},
) {
  const stream = (async function* () {
    yield* parts;
  })();
  const events: ChatEvent[] = [];
  for await (const event of streamWithCitations(stream, { chunks, documentId: "doc1", ...over })) {
    events.push(event);
  }
  const citations = events.filter((e) => e.type === "citation");
  const done = events.at(-1)!;
  return {
    events,
    citations,
    groups: done.type === "done" ? done.citations : undefined,
    text: events.reduce(
      (text, e) => (e.type === "chunk" ? text + e.text : e.type === "replace" ? e.text : text),
      "",
    ),
  };
}

describe("normalizeQuote", () => {
  it("ignores case, whitespace, markdown and typographic quotes", () => {
    expect(normalizeQuote("  The | **Total**\n_is_  `5`# ")).toBe("the total is 5");
    expect(normalizeQuote("it’s “so”")).toBe('it\'s "so"');
  });

  it("rejects quotes that are too short to prove anything", () => {
    expect(isVerbatim("is", "this is it")).toBe(false);
    expect(isVerbatim("****", "****")).toBe(false);
    expect(isVerbatim("this is", "This is it")).toBe(true);
  });
});

describe("streamWithCitations", () => {
  it("replaces a verified marker with [n] and emits the citation just before it", async () => {
    const { events, text } = await run([`Paris is the capital ${CAPITAL}.`]);

    expect(text).toBe("Paris is the capital [1].");
    expect(events.map((e) => e.type)).toEqual(["chunk", "citation", "chunk", "chunk", "done"]);
    expect(events[1]).toEqual({
      type: "citation",
      index: 1,
      chunkId: "c1",
      documentId: "doc1",
      page: 1,
      quote: "The capital of France is Paris",
    });
  });

  it("gives the same result wherever the stream is cut", async () => {
    const full = `Paris is the capital ${CAPITAL}. It is in Europe [[2|"in Western Europe"]], see items[0].`;
    const expected = "Paris is the capital [1]. It is in Europe [2], see items[0].";

    for (let cut = 1; cut < full.length; cut++) {
      const { text, citations } = await run([full.slice(0, cut), full.slice(cut)]);
      expect(text).toBe(expected);
      expect(citations).toHaveLength(2);
    }
    const { text, citations } = await run([...full]);
    expect(text).toBe(expected);
    expect(citations).toHaveLength(2);
  });

  it("holds back only the marker, never the text around it", async () => {
    const seen: string[] = [];
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const stream = (async function* () {
      yield "Paris is the capital [[1|";
      await gate;
      yield '"The capital of France is Paris"]].';
    })();
    const events = streamWithCitations(stream, { chunks, documentId: "doc1" });

    const first = await events.next();
    expect(first.value).toEqual({ type: "chunk", text: "Paris is the capital" });
    release();
    for await (const e of events) if (e.type === "chunk") seen.push(e.text);
    expect(seen.join("")).toBe(" [1].");
  });

  it("drops a fabricated quote together with its number, and reports it", async () => {
    const onDropped = vi.fn();
    const { text, citations, groups } = await run(
      [
        `Paris is the capital ${CAPITAL}. It was founded in 250 BC [[1|"founded in 250 BC by the Parisii"]].`,
      ],
      { onDropped },
    );

    expect(text).toBe("Paris is the capital [1]. It was founded in 250 BC.");
    expect(citations).toHaveLength(1);
    expect(groups).toHaveLength(1);
    expect(onDropped).toHaveBeenCalledExactlyOnceWith({
      index: 1,
      quote: "founded in 250 BC by the Parisii",
    });
  });

  it("drops a real quote attributed to the wrong or a missing source", async () => {
    const { text, citations } = await run([
      `A ${CAPITAL} B [[2|"The capital of France is Paris"]] C [[9|"The capital of France is Paris"]]`,
    ]);
    expect(text).toBe("A [1] B C");
    expect(citations).toHaveLength(1);
  });

  it("drops a bare [n], because it has no quote to check", async () => {
    const { text } = await run([`One ${CAPITAL}. Two [2]. Three [12], items[1].`]);
    expect(text).toBe("One [1]. Two. Three [12], items[1].");
  });

  it("drops a marker that the end of the stream cuts off", async () => {
    const { text, citations } = await run([`One ${CAPITAL}. Two [[2|"in Western`]);
    expect(text).toBe("One [1]. Two");
    expect(citations).toHaveLength(1);
  });

  it("keeps the rest of the answer when a marker is never closed", async () => {
    const rest = "word ".repeat(300);
    const { text } = await run([`One ${CAPITAL}. Two [[2|"${rest}end`]);
    expect(text).toContain("One [1]. Two");
    expect(text.endsWith("word end")).toBe(true);
  });

  it("leaves other double brackets alone", async () => {
    const { text } = await run([`${CAPITAL} The matrix is [[`, `10, 20], [30, 40]].`]);
    expect(text).toBe("[1] The matrix is [[10, 20], [30, 40]].");
  });

  it("replies with the fixed text for NOT_FOUND, without leaking the token", async () => {
    for (const parts of [
      ["NOT_FOUND"],
      [" NOT", "_FOU", "ND\n"],
      ["NOT_FOUND. The sources say nothing."],
    ]) {
      const { events } = await run(parts);
      expect(events).toEqual([
        { type: "chunk", text: NO_ANSWER_TEXT },
        { type: "done", citations: [] },
      ]);
    }
  });

  it("does not mistake an ordinary answer for NOT_FOUND", async () => {
    const { text } = await run(["N", "O", `, Paris is ${CAPITAL}`]);
    expect(text).toBe("NO, Paris is [1]");
  });

  it("replaces an already streamed answer when none of its quotes verify", async () => {
    const { events, text, groups } = await run([
      'Lyon is the capital [[1|"The capital is Lyon"]].',
    ]);
    expect(events.map((e) => e.type)).toEqual(["chunk", "chunk", "replace", "done"]);
    expect(text).toBe(NO_ANSWER_TEXT);
    expect(groups).toEqual([]);
  });

  it("replies with the fixed text when the model says nothing at all", async () => {
    expect((await run([])).text).toBe(NO_ANSWER_TEXT);
  });

  it("groups quotes by page in order of first appearance", async () => {
    const { groups } = await run([
      `A [[2|"in Western Europe"]] B ${CAPITAL} C [[2|"population is 68 million"]] D [[2|"in Western Europe"]]`,
    ]);
    expect(groups).toEqual([
      {
        documentId: "doc1",
        page: 2,
        sectionTitle: "Geography",
        indexes: [2],
        quotes: ["in Western Europe", "population is 68 million"],
      },
      { documentId: "doc1", page: 1, indexes: [1], quotes: ["The capital of France is Paris"] },
    ]);
  });

  it("reports page null for formats without pages and keeps their passages apart", async () => {
    const unpaged = chunks.map((c) => ({ ...c, pageStart: 0, pageEnd: 0 }));
    const { citations, groups } = await run([`A ${CAPITAL} B [[2|"in Western Europe"]]`], {
      chunks: unpaged,
    });
    expect(citations.map((c) => c.type === "citation" && c.page)).toEqual([null, null]);
    expect(groups?.map((g) => [g.page, g.indexes])).toEqual([
      [null, [1]],
      [null, [2]],
    ]);
  });
});

describe("groupCitations", () => {
  it("merges two passages from the same page into one group", () => {
    const base: Citation = { index: 1, chunkId: "a", documentId: "d", page: 4, quote: "one two" };
    expect(
      groupCitations([base, { ...base, index: 3, chunkId: "b", quote: "three four" }]),
    ).toEqual([{ documentId: "d", page: 4, indexes: [1, 3], quotes: ["one two", "three four"] }]);
  });
});
