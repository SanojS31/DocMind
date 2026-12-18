"use client";

import { memo, useMemo, useState } from "react";
import { motion } from "motion/react";
import "katex/dist/katex.min.css";
import { groupSources, numberCitations, type NumberedCitation } from "@/lib/citation-numbers";
import type { ChatMessage } from "@/lib/hooks/use-chat";
import { AnswerText } from "./answer-text";
import { SourceList } from "./source-list";

export interface CitationHandlers {
  /** An [n] in the answer was clicked: highlight the quote if the document is in view. */
  onCite: (page: number | null, quote: string) => void;
  /** "Show in document" was clicked: open the document if needed and highlight the quote. */
  onShow: (page: number | null, quote: string) => void;
}

interface ChatMessageBubbleProps extends CitationHandlers {
  message: ChatMessage;
  fileName: string;
}

export const ChatMessageBubble = memo(function ChatMessageBubble({
  message,
  fileName,
  onCite,
  onShow,
}: ChatMessageBubbleProps) {
  const isUser = message.role === "user";
  const citations = useMemo(() => numberCitations(message.citations ?? []), [message.citations]);
  const groups = useMemo(() => groupSources(citations), [citations]);
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const [focus, setFocus] = useState<{ number: number; id: number } | null>(null);

  const toggle = (row: number, isOpen: boolean) =>
    setOpen((prev) => {
      if (prev.has(row) === isOpen) return prev;
      const next = new Set(prev);
      if (isOpen) next.add(row);
      else next.delete(row);
      return next;
    });

  const cite = (citation: NumberedCitation) => {
    const { number } = citation;
    const row = groups.findIndex((g) => g.quotes.some((q) => q.number === number));
    toggle(row, true);
    setFocus((prev) => ({ number, id: (prev?.id ?? 0) + 1 }));
    onCite(citation.page, citation.quote);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 12, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.3, ease: "easeOut" }}
      className={`flex ${isUser ? "justify-end" : "justify-start"}`}
    >
      <div
        className={`flex max-w-2xl min-w-0 flex-col ${isUser ? "items-end" : "w-full items-start"}`}
      >
        {!isUser && (
          <span className="mb-1 ml-1 text-[11px] font-medium text-neutral-500">Velox</span>
        )}
        <div
          className={`max-w-full rounded-2xl px-4 py-3 text-sm leading-relaxed break-words ${
            isUser
              ? "rounded-br-md bg-neutral-950 whitespace-pre-wrap text-white"
              : "rounded-bl-md border border-neutral-200 bg-white text-neutral-950"
          }`}
        >
          {isUser ? (
            message.content
          ) : (
            <AnswerText text={message.content} citations={citations} onCite={cite} />
          )}
          {message.isStreaming && (
            <span className="ml-0.5 inline-block animate-pulse text-current">▍</span>
          )}
        </div>
        {!message.isStreaming && groups.length > 0 && (
          <SourceList
            fileName={fileName}
            groups={groups}
            open={open}
            onToggle={toggle}
            focus={focus}
            onShow={onShow}
          />
        )}
      </div>
    </motion.div>
  );
});
