"use client";

import { useCallback, useRef, type KeyboardEvent, type FormEvent } from "react";

interface ChatInputProps {
  onSend: (message: string) => void;
  disabled?: boolean;
}

export function ChatInput({ onSend, disabled }: ChatInputProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const handleSubmit = useCallback(
    (e?: FormEvent) => {
      e?.preventDefault();
      const value = textareaRef.current?.value.trim();
      if (!value || disabled) return;
      onSend(value);
      if (textareaRef.current) {
        textareaRef.current.value = "";
        textareaRef.current.style.height = "auto";
      }
    },
    [onSend, disabled],
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSubmit();
      }
    },
    [handleSubmit],
  );

  const handleInput = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, []);

  return (
    <div className="mx-auto w-full max-w-3xl">
      <form
        onSubmit={handleSubmit}
        className="flex items-end gap-2 rounded-2xl border border-neutral-200 bg-white p-3 transition-colors duration-150 focus-within:border-neutral-950"
      >
        <textarea
          ref={textareaRef}
          rows={1}
          aria-label="Ask a question about this document"
          placeholder="Ask a question about this document..."
          className="flex-1 resize-none self-center bg-transparent text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none"
          onKeyDown={handleKeyDown}
          onInput={handleInput}
          readOnly={disabled}
        />
        <button
          type="submit"
          disabled={disabled}
          aria-label="Send message"
          className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-neutral-950 text-white transition-colors duration-150 hover:bg-neutral-800 disabled:pointer-events-none disabled:opacity-50"
        >
          {disabled ? (
            <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
              />
            </svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M14 2L7 9M14 2l-5 12-2-5-5-2 12-5z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
        </button>
      </form>
      <p className="mt-2 text-center text-xs text-neutral-400">
        Answers cite the exact passage. Check the source before relying on it.
      </p>
    </div>
  );
}
