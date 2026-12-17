"use client";

import { motion } from "motion/react";
import type { ChatMessage } from "@/lib/hooks/use-chat";
import { SourceBadge } from "./source-badge";

function renderContent(text: string) {
  return text
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\n- /g, "\n• ")
    .replace(/\n/g, "<br />");
}

interface ChatMessageBubbleProps {
  message: ChatMessage;
}

export function ChatMessageBubble({ message }: ChatMessageBubbleProps) {
  const isUser = message.role === "user";

  return (
    <motion.div
      initial={{ opacity: 0, y: 12, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.3, ease: "easeOut" }}
      className={`flex ${isUser ? "justify-end" : "justify-start"}`}
    >
      <div className={`max-w-2xl ${isUser ? "items-end" : "items-start"} flex flex-col`}>
        {!isUser && (
          <span className="mb-1 ml-1 text-[11px] font-medium text-slate-400">
            Velox
          </span>
        )}
        <div
          className={`rounded-2xl px-4 py-3 text-sm leading-relaxed ${
            isUser
              ? "rounded-br-md bg-accent text-white"
              : "rounded-bl-md bg-white/80 backdrop-blur-sm text-slate-900 border border-slate-100/80"
          }`}
        >
          <span
            dangerouslySetInnerHTML={{
              __html: renderContent(
                isUser ? message.content : message.content.replace(/\s?\[\d+(?:[,-]\d+)*\]/g, ""),
              ),
            }}
          />
          {message.isStreaming && (
            <span className="ml-0.5 inline-block animate-pulse text-current">
              ▍
            </span>
          )}
        </div>
        {!isUser && message.sources && message.sources.length > 0 && !message.isStreaming && (() => {
          const topSources = [...message.sources]
            .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
            .filter((s, i, arr) => arr.findIndex((x) => x.pageStart === s.pageStart) === i)
            .slice(0, 3);
          return topSources.length > 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.2 }}
            className="mt-2 ml-1"
          >
            <span className="mb-1 block text-xs text-slate-400">Sources</span>
            <div className="flex flex-wrap gap-1.5">
              {topSources.map((s) => (
                  <SourceBadge key={s.chunkId} source={s} />
                ))}
            </div>
          </motion.div>
          ) : null;
        })()}
      </div>
    </motion.div>
  );
}
