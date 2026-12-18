"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ChatWorkspace } from "@/components/chat/chat-workspace";
import { useDocument } from "@/lib/hooks/use-document";

function Notice({ children }: { children: string }) {
  return (
    <div className="flex h-[calc(100dvh-2rem)] items-center justify-center sm:h-[calc(100dvh-4rem)]">
      <div className="text-center">
        <p className="text-sm text-neutral-500">{children}</p>
        <Link
          href="/documents"
          className="mt-3 inline-block text-sm font-medium text-neutral-950 underline-offset-4 hover:underline"
        >
          &larr; Back to library
        </Link>
      </div>
    </div>
  );
}

export default function ChatPage() {
  const { documentId } = useParams<{ documentId: string }>();
  const { data: doc, isLoading, error } = useDocument(documentId);

  if (isLoading) return <div className="skeleton h-5 w-32" />;
  if (error || !doc) return <Notice>Document not found</Notice>;
  if (doc.status !== "INDEXED") {
    return (
      <Notice>This document is still processing. Please wait until indexing is complete.</Notice>
    );
  }
  return <ChatWorkspace doc={doc} />;
}
