"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { motion } from "motion/react";
import { useDocument } from "@/lib/hooks/use-document";
import { useChat } from "@/lib/hooks/use-chat";
import { MessageList } from "@/components/chat/message-list";
import { ChatInput } from "@/components/chat/chat-input";
import { GradientOrb } from "@/components/chat/gradient-orb";

const suggestions = [
  "Summarize this document",
  "What are the key findings?",
  "List the main topics",
  "Extract important numbers",
];

export default function ChatPage() {
  const { documentId } = useParams<{ documentId: string }>();
  const { data: doc, isLoading: docLoading, error: docError } = useDocument(documentId);
  const { messages, sendMessage, isStreaming, error } = useChat(documentId);

  if (docLoading) {
    return (
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-3 border-b border-slate-100/80 pb-4">
          <div className="skeleton h-5 w-32" />
        </div>
      </div>
    );
  }

  if (docError || !doc) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center">
          <p className="text-sm text-slate-500">Document not found</p>
          <Link
            href="/documents"
            className="mt-3 inline-block text-sm font-medium text-accent hover:text-accent-hover transition-colors duration-200"
          >
            &larr; Back to documents
          </Link>
        </div>
      </div>
    );
  }

  if (doc.status !== "INDEXED") {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center">
          <p className="text-sm text-slate-500">
            This document is still processing. Please wait until indexing is complete.
          </p>
          <Link
            href="/documents"
            className="mt-3 inline-block text-sm font-medium text-accent hover:text-accent-hover transition-colors duration-200"
          >
            &larr; Back to documents
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100dvh-4rem)] flex-col">
      {/* Header */}
      <div className="flex shrink-0 items-center gap-3 border-b border-slate-100/80 pb-4">
        <Link
          href="/documents"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors duration-200 hover:bg-slate-100 hover:text-slate-600"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path
              d="M10 12L6 8l4-4"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </Link>
        <h1 className="truncate text-sm font-medium text-slate-900">
          {doc.fileName}
        </h1>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto scroll-smooth px-2 pt-4">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <GradientOrb />
            <h2 className="text-lg font-semibold text-slate-700">
              Ask anything about this document
            </h2>
            <p className="mt-1 text-sm text-slate-400 truncate max-w-md">
              {doc.fileName}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {suggestions.map((s) => (
                <motion.button
                  key={s}
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.98 }}
                  transition={{ duration: 0.15 }}
                  onClick={() => sendMessage(s)}
                  className="rounded-full border border-slate-200/80 px-4 py-2 text-sm text-slate-600 transition-colors duration-200 hover:bg-rose-50/50 hover:border-accent/40 hover:text-accent cursor-pointer"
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
          <div className="mx-auto mt-2 max-w-2xl rounded-lg bg-red-50 border border-red-100/80 px-3 py-2 text-sm text-red-600">
            {error}
          </div>
        )}
      </div>

      {/* Input */}
      <div className="shrink-0 pt-3 pb-2">
        <ChatInput onSend={sendMessage} disabled={isStreaming} />
      </div>
    </div>
  );
}
