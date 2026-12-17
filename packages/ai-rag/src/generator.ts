import { GoogleGenAI } from "@google/genai";
import { capSourceText, type SourceReference } from "@docmind/shared";
import { buildContextBlock, buildSystemPrompt } from "./prompt.js";
import type { RetrievedChunk } from "./retriever.js";

export type { SourceReference };

export interface GeneratorOptions {
  apiKey: string;
  model?: string;
}

export type ChatEvent =
  | { type: "chunk"; text: string }
  | { type: "sources"; sources: SourceReference[] }
  | { type: "error"; message: string }
  | { type: "done" };

export interface Generator {
  generate(question: string, chunks: RetrievedChunk[]): AsyncGenerator<ChatEvent, void, unknown>;
}

export function createGenerator(options: GeneratorOptions): Generator {
  const client = new GoogleGenAI({
    apiKey: options.apiKey,
    httpOptions: { apiVersion: "v1beta" },
  });
  const model = options.model ?? "gemini-3.5-flash-lite";

  return {
    async *generate(question, chunks) {
      try {
        const contextBlock = buildContextBlock(
          chunks.map((c, i) => ({
            index: i + 1,
            text: c.text,
            pageStart: c.pageStart,
            pageEnd: c.pageEnd,
            sectionTitle: c.sectionTitle,
          })),
        );

        const userMessage = `CONTEXT:\n${contextBlock}\n\nQUESTION: ${question}`;

        const stream = await client.models.generateContentStream({
          model,
          config: { systemInstruction: buildSystemPrompt() },
          contents: userMessage,
        });

        for await (const chunk of stream) {
          const text = chunk.text;
          if (text) {
            yield { type: "chunk", text };
          }
        }

        const sources: SourceReference[] = chunks.map((c, i) => ({
          index: i + 1,
          chunkId: c.chunkId,
          chunkIndex: c.chunkIndex,
          // The retriever reports 0 for formats without pages.
          page: c.pageStart > 0 ? c.pageStart : null,
          pageStart: c.pageStart,
          pageEnd: c.pageEnd,
          ...(c.sectionTitle ? { sectionTitle: c.sectionTitle } : {}),
          score: c.score,
          text: capSourceText(c.text),
        }));

        yield { type: "sources", sources };
        yield { type: "done" };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error("[generator] Gemini error:", msg, err);
        yield { type: "error", message: "Failed to generate answer" };
        yield { type: "done" };
      }
    },
  };
}
