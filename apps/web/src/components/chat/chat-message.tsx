"use client";

import { memo, useMemo, useState } from "react";
import { motion } from "motion/react";
import "katex/dist/katex.min.css";
import {
  groupSources,
  numberCitations,
  withFoundPages,
  type NumberedCitation,
  type SourceGroup,
} from "@/lib/citation-numbers";
import type { ChatMessage, Citation } from "@/lib/hooks/use-chat";
import { AnswerText } from "./answer-text";
import { SourceList } from "./source-list";

export interface CitationProps {
  /** Real pages of quotes the viewer found on another page than the server said, by `quoteKey`. */
  foundPages: ReadonlyMap<string, number>;
  /** An [n] in the answer was clicked: highlight the quote if the document is in view. */
  onCite: (citation: Citation) => void;
  /** "Show in document" was clicked: open the document if needed and highlight the quote. */
  onShow: (citation: Citation) => void;
}

interface ChatMessageBubbleProps extends CitationProps {
  message: ChatMessage;
  fileName: string;
}

export const ChatMessageBubble = memo(function ChatMessageBubble({
  message,
  fileName,
  foundPages,
  onCite,
  onShow,
}: ChatMessageBubbleProps) {
  const isUser = message.role === "user";
  const citations = useMemo(
    () => numberCitations(withFoundPages(message.citations ?? [], foundPages)),
    [message.citations, foundPages],
  );
  const groups = useMemo(() => groupSources(citations), [citations]);
  // Quote numbers rather than rows: a corrected page can move a quote to another row.
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const [focus, setFocus] = useState<{ number: number; id: number } | null>(null);

  const toggle = (group: SourceGroup, isOpen: boolean) =>
    setOpen((prev) => {
      if (group.quotes.every((q) => prev.has(q.number) === isOpen)) return prev;
      const next = new Set(prev);
      for (const { number } of group.quotes) {
        if (isOpen) next.add(number);
        else next.delete(number);
      }
      return next;
    });

  const cite = (citation: NumberedCitation) => {
    const { number } = citation;
    const group = groups.find((g) => g.quotes.some((q) => q.number === number));
    if (group) toggle(group, true);
    setFocus((prev) => ({ number, id: (prev?.id ?? 0) + 1 }));
    onCite(citation);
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
