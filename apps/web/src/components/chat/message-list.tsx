"use client";

import { useEffect, useRef } from "react";
import type { ChatMessage } from "@/lib/hooks/use-chat";
import { ChatMessageBubble, type CitationHandlers } from "./chat-message";

interface MessageListProps extends CitationHandlers {
  messages: ChatMessage[];
  fileName: string;
}

export function MessageList({ messages, fileName, onCite, onShow }: MessageListProps) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 pb-4">
      {messages.map((msg) => (
        <ChatMessageBubble
          key={msg.id}
          message={msg}
          fileName={fileName}
          onCite={onCite}
          onShow={onShow}
        />
      ))}
      <div ref={bottomRef} />
    </div>
  );
}
