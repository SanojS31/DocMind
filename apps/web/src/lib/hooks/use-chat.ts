"use client";

import { useCallback, useRef, useState } from "react";
import { getCsrfToken } from "@/lib/api";

export interface Source {
  index: number;
  chunkId: string;
  chunkIndex: number;
  /** null for formats without pages (DOCX, TXT). */
  page: number | null;
  pageStart: number;
  pageEnd: number;
  sectionTitle?: string;
  score: number;
  /** The cited passage, at most 600 characters. */
  text: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: Source[];
  isStreaming?: boolean;
}

export interface UseChatReturn {
  messages: ChatMessage[];
  sendMessage: (content: string) => void;
  isStreaming: boolean;
  error: string | null;
  clearMessages: () => void;
}

function parseSSE(raw: string): Array<{ event: string; data: string }> {
  const events: Array<{ event: string; data: string }> = [];
  const blocks = raw.split("\n\n");
  for (const block of blocks) {
    if (!block.trim()) continue;
    let event = "message";
    let data = "";
    for (const line of block.split("\n")) {
      if (line.startsWith("event: ")) event = line.slice(7);
      else if (line.startsWith("data: ")) data = line.slice(6);
    }
    if (data) events.push({ event, data });
  }
  return events;
}

let nextId = 0;
function msgId() {
  return `msg-${Date.now()}-${nextId++}`;
}

export function useChat(documentId: string): UseChatReturn {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const sendMessage = useCallback(
    async (content: string) => {
      if (isStreaming || !content.trim()) return;

      setError(null);
      const userMsg: ChatMessage = { id: msgId(), role: "user", content };
      const assistantId = msgId();
      const assistantMsg: ChatMessage = {
        id: assistantId,
        role: "assistant",
        content: "",
        isStreaming: true,
      };

      setMessages((prev) => [...prev, userMsg, assistantMsg]);
      setIsStreaming(true);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch("/api/v1/chat", {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            "x-csrf-token": getCsrfToken(),
            Accept: "text/event-stream",
          },
          body: JSON.stringify({ question: content, documentId }),
          signal: controller.signal,
        });

        if (!res.ok) {
          const body = await res.json().catch(() => ({ message: "Request failed" }));
          throw new Error((body as { message?: string }).message ?? "Request failed");
        }

        const reader = res.body?.getReader();
        if (!reader) throw new Error("No response stream");

        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split("\n\n");
          buffer = parts.pop() ?? "";

          for (const part of parts) {
            const events = parseSSE(part + "\n\n");
            for (const evt of events) {
              if (evt.event === "chunk") {
                const { text } = JSON.parse(evt.data) as { text: string };
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId
                      ? { ...m, content: m.content + text }
                      : m,
                  ),
                );
              } else if (evt.event === "sources") {
                const { sources } = JSON.parse(evt.data) as { sources: Source[] };
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId ? { ...m, sources } : m,
                  ),
                );
              } else if (evt.event === "error") {
                const { message } = JSON.parse(evt.data) as { message: string };
                setError(message);
              } else if (evt.event === "done") {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId
                      ? { ...m, isStreaming: false }
                      : m,
                  ),
                );
              }
            }
          }
        }
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          const msg = err instanceof Error ? err.message : "Connection failed";
          setError(msg);
        }
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, isStreaming: false } : m,
          ),
        );
      } finally {
        setIsStreaming(false);
        abortRef.current = null;
      }
    },
    [documentId, isStreaming],
  );

  const clearMessages = useCallback(() => {
    if (abortRef.current) abortRef.current.abort();
    setMessages([]);
    setError(null);
    setIsStreaming(false);
  }, []);

  return { messages, sendMessage, isStreaming, error, clearMessages };
}
