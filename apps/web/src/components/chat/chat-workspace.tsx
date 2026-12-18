"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, PanelLeftClose, X } from "lucide-react";
import type { Document } from "@/lib/hooks/use-documents";
import { useChat, type Citation } from "@/lib/hooks/use-chat";
import { quoteKey } from "@/lib/citation-numbers";
import { useMediaQuery } from "@/lib/hooks/use-media-query";
import type { ViewerTarget } from "@/lib/viewer/highlight";
import { DocumentViewer, ViewerButton } from "@/components/viewer/document-viewer";
import { SplitView } from "@/components/viewer/split-view";
import { ViewerSheet } from "@/components/viewer/viewer-sheet";
import { CrystalOrb } from "@/components/visual/crystal/crystal-orb";
import { ChatInput } from "./chat-input";
import { MessageList } from "./message-list";

const DESKTOP = "(min-width: 1024px)";

const suggestions = [
  "Summarize this document",
  "What are the key findings?",
  "List the main topics",
  "Extract important numbers",
];

function BackButton() {
  return (
    <Link
      href="/documents"
      aria-label="Back to library"
      title="Back to library"
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-neutral-500 transition-colors duration-150 hover:bg-neutral-100 hover:text-neutral-950"
    >
      <ArrowLeft size={16} strokeWidth={1.75} aria-hidden />
    </Link>
  );
}

/** The chat next to the document on large screens, with the document in a bottom sheet below that. */
export function ChatWorkspace({ doc }: { doc: Document }) {
  const { messages, sendMessage, isStreaming, error } = useChat(doc.id);
  const isDesktop = useMediaQuery(DESKTOP);
  const [collapsed, setCollapsed] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [target, setTarget] = useState<ViewerTarget | null>(null);
  const [foundPages, setFoundPages] = useState<ReadonlyMap<string, number>>(new Map());
  const docked = isDesktop && !collapsed;

  const openViewer = useCallback(() => {
    if (isDesktop) setCollapsed(false);
    else setSheetOpen(true);
  }, [isDesktop]);

  const closeViewer = () => {
    if (isDesktop) setCollapsed(true);
    else setSheetOpen(false);
    // Opening the document again later should not jump back to an old quote.
    setTarget(null);
  };

  const highlight = useCallback(
    ({ page, chunkId, quote }: Citation) => setTarget({ id: Date.now(), page, chunkId, quote }),
    [],
  );
  const cite = useCallback(
    (citation: Citation) => {
      if (docked) highlight(citation);
    },
    [docked, highlight],
  );
  const show = useCallback(
    (citation: Citation) => {
      openViewer();
      highlight(citation);
    },
    [openViewer, highlight],
  );
  const correctPage = useCallback(
    (quote: ViewerTarget, page: number) =>
      setFoundPages((prev) => new Map(prev).set(quoteKey(quote), page)),
    [],
  );

  const chat = (
    <section aria-label="Chat" className="flex h-full min-w-0 flex-col">
      {!docked && (
        <header className="flex h-14 shrink-0 items-center gap-1 border-b border-neutral-200 px-3">
          <BackButton />
          <h1
            title={doc.fileName}
            className="min-w-0 flex-1 truncate px-1 text-sm font-medium text-neutral-950"
          >
            {doc.fileName}
          </h1>
          <button
            type="button"
            onClick={openViewer}
            className="h-8 shrink-0 cursor-pointer rounded-lg border border-neutral-200 px-3 text-xs font-medium text-neutral-950 transition-colors duration-150 hover:bg-neutral-50"
          >
            View document
          </button>
        </header>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto scroll-smooth px-4 pt-6 sm:px-6">
        {messages.length === 0 ? (
          <div className="flex min-h-full flex-col items-center justify-center pb-6 text-center">
            <CrystalOrb tone="light-bg" size={120} className="mb-6" />
            <h2 className="text-lg font-semibold tracking-tight text-neutral-950">
              Ask anything about this document
            </h2>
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
          <MessageList
            messages={messages}
            fileName={doc.fileName}
            foundPages={foundPages}
            onCite={cite}
            onShow={show}
          />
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

      <div className="shrink-0 px-4 py-3 sm:px-6">
        <ChatInput onSend={sendMessage} disabled={isStreaming} />
      </div>
    </section>
  );

  return (
    // Cancels the padding of the app layout, so the panes reach the edges.
    <div className="-m-4 h-dvh sm:-m-8">
      <SplitView
        left={
          docked ? (
            <DocumentViewer
              doc={doc}
              target={target}
              onPageFound={correctPage}
              leading={<BackButton />}
              trailing={
                <ViewerButton label="Hide document" onClick={closeViewer}>
                  <PanelLeftClose size={16} strokeWidth={1.75} aria-hidden />
                </ViewerButton>
              }
            />
          ) : null
        }
        right={chat}
      />
      <AnimatePresence>
        {!isDesktop && sheetOpen && (
          <ViewerSheet onClose={closeViewer}>
            <DocumentViewer
              doc={doc}
              target={target}
              onPageFound={correctPage}
              trailing={
                <ViewerButton label="Close document" onClick={closeViewer}>
                  <X size={16} strokeWidth={1.75} aria-hidden />
                </ViewerButton>
              }
            />
          </ViewerSheet>
        )}
      </AnimatePresence>
    </div>
  );
}
