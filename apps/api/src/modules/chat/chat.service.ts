import type { ChatEvent, Generator, Retriever } from "@docmind/ai-rag";
import { Document } from "@docmind/core";
import { DOCUMENT_STATUS } from "@docmind/shared";
import type { Logger } from "../../lib/logger.js";

export interface ChatDeps {
  retriever: Retriever;
  generator: Generator;
  logger: Logger;
}

export interface ChatRequest {
  userId: string;
  documentId: string;
  question: string;
}

export function createChatService(deps: ChatDeps) {
  return {
    async *ask(request: ChatRequest): AsyncGenerator<ChatEvent, void, unknown> {
      const { userId, documentId, question } = request;

      const doc = await Document.findOne({ _id: documentId, userId });
      if (!doc) {
        yield { type: "error", message: "Document not found" };
        yield { type: "done" };
        return;
      }
      if (doc.status !== DOCUMENT_STATUS.INDEXED) {
        yield { type: "error", message: "Document is not ready for questions" };
        yield { type: "done" };
        return;
      }

      const chunks = await deps.retriever.retrieve(question, userId, documentId);
      if (chunks.length === 0) {
        yield {
          type: "chunk",
          text: "I couldn't find any relevant information in this document to answer your question.",
        };
        yield { type: "sources", sources: [] };
        yield { type: "done" };
        return;
      }

      yield* deps.generator.generate(question, chunks);
    },
  };
}

export type ChatService = ReturnType<typeof createChatService>;
