"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { motion } from "motion/react";
import { useDocument } from "@/lib/hooks/use-document";
import { useChat } from "@/lib/hooks/use-chat";
import { MessageList } from "@/components/chat/message-list";
import { ChatInput } from "@/components/chat/chat-input";
import { ChromeOrb } from "@/components/visual/chrome-orb";

const suggestions = [
  "Summarize this document",
  "What are the key findings?",
  "List the main topics",
  "Extract important numbers",
];

function BackToDocuments() {
  return (
    <Link
      href="/documents"
      className="mt-3 inline-block text-sm font-medium text-neutral-950 underline-offset-4 hover:underline"
    >
      &larr; Back to documents
    </Link>
  );
}

export default function ChatPage() {
  const { documentId } = useParams<{ documentId: string }>();
  const { data: doc, isLoading: docLoading, error: docError } = useDocument(documentId);
  const { messages, sendMessage, isStreaming, error } = useChat(documentId);

  if (docLoading) {
    return (
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-3 border-b border-neutral-200 pb-4">
          <div className="skeleton h-5 w-32" />
        </div>
      </div>
    );
  }

  if (docError || !doc) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center">
          <p className="text-sm text-neutral-500">Document not found</p>
          <BackToDocuments />
        </div>
      </div>
    );
  }

  if (doc.status !== "INDEXED") {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center">
          <p className="text-sm text-neutral-500">
            This document is still processing. Please wait until indexing is complete.
          </p>
          <BackToDocuments />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100dvh-2rem)] flex-col sm:h-[calc(100dvh-4rem)]">
      <div className="flex shrink-0 items-center gap-3 border-b border-neutral-200 pb-4">
        <Link
          href="/documents"
          aria-label="Back to documents"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-400 transition-colors duration-150 hover:bg-neutral-100 hover:text-neutral-950"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
            <path
              d="M10 12L6 8l4-4"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </Link>
        <h1 className="truncate text-sm font-medium text-neutral-950">{doc.fileName}</h1>
      </div>

      <div className="flex-1 overflow-y-auto scroll-smooth px-2 pt-4">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <ChromeOrb size={140} className="mb-8" />
            <h2 className="text-lg font-semibold tracking-tight text-neutral-950">
              Ask anything about this document
            </h2>
            <p className="mt-1 max-w-md truncate text-sm text-neutral-500">{doc.fileName}</p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {suggestions.map((s) => (
                <motion.button
                  key={s}
                  whileTap={{ scale: 0.98 }}
                  transition={{ duration: 0.15 }}
                  onClick={() => sendMessage(s)}
                  className="cursor-pointer rounded-full border border-neutral-200 bg-white px-4 py-2 text-sm text-neutral-600 transition-colors duration-150 hover:border-neutral-300 hover:bg-neutral-50 hover:text-neutral-950"
                >
                  {s}
                </motion.button>
              ))}
            </div>
          </div>
        ) : (
          <MessageList messages={messages} />
        )}

        {error && (
          <div
            role="alert"
            className="mx-auto mt-2 max-w-2xl rounded-lg border border-danger/20 bg-danger/5 px-3 py-2 text-sm text-danger"
          >
            {error}
          </div>
        )}
      </div>

      <div className="shrink-0 pt-3 pb-2">
        <ChatInput onSend={sendMessage} disabled={isStreaming} />
      </div>
    </div>
  );
}
