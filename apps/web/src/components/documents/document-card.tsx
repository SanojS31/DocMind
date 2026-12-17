"use client";

import { useState } from "react";
import Link from "next/link";
import type { Document } from "@/lib/hooks/use-documents";
import { useDeleteDocument } from "@/lib/hooks/use-documents";
import { formatBytes, timeAgo } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ConfirmModal } from "@/components/ui/confirm-modal";

type Dot = "solid" | "pulse" | "danger" | null;

const statusConfig: Record<Document["status"], { label: string; dot: Dot; text: string }> = {
  UPLOADED: { label: "Uploaded", dot: "pulse", text: "text-neutral-600" },
  QUEUED: { label: "Queued", dot: "pulse", text: "text-neutral-600" },
  PROCESSING: { label: "Processing", dot: "pulse", text: "text-neutral-600" },
  INDEXED: { label: "Ready", dot: "solid", text: "text-neutral-950" },
  FAILED: { label: "Failed", dot: "danger", text: "text-danger" },
  DELETING: { label: "Deleting…", dot: null, text: "text-neutral-400" },
};

const dotClass: Record<Exclude<Dot, null>, string> = {
  solid: "bg-neutral-950",
  pulse: "bg-neutral-400 animate-pulse",
  danger: "bg-danger",
};

function StatusBadge({ status }: { status: Document["status"] }) {
  const cfg = statusConfig[status] ?? { label: status, dot: null, text: "text-neutral-500" };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border border-neutral-200 px-2 py-0.5 text-xs font-medium ${cfg.text}`}
    >
      {cfg.dot && <span className={`h-1.5 w-1.5 rounded-full ${dotClass[cfg.dot]}`} aria-hidden />}
      {cfg.label}
    </span>
  );
}

interface DocumentCardProps {
  document: Document;
}

export function DocumentCard({ document: doc }: DocumentCardProps) {
  const { mutate: deleteDoc, isPending: isDeleting } = useDeleteDocument();
  const [showConfirm, setShowConfirm] = useState(false);

  return (
    <>
      <ConfirmModal
        isOpen={showConfirm}
        title="Delete Document"
        message={`Delete "${doc.fileName}"? This cannot be undone.`}
        confirmLabel="Delete"
        variant="danger"
        onConfirm={() => {
          setShowConfirm(false);
          deleteDoc(doc.id);
        }}
        onCancel={() => setShowConfirm(false)}
      />
      <div className="group flex flex-col rounded-xl border border-neutral-200 bg-white p-6 transition-colors duration-150 hover:border-neutral-300">
        <div className="flex items-start gap-3">
          <svg
            className="mt-0.5 shrink-0 text-neutral-950"
            width="32"
            height="32"
            viewBox="0 0 32 32"
            fill="none"
            aria-hidden
          >
            <path
              d="M19 3H9a3 3 0 00-3 3v20a3 3 0 003 3h14a3 3 0 003-3V10l-7-7z"
              fill="currentColor"
              fillOpacity="0.04"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M19 3v7h7"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <text x="13" y="23" fontSize="7" fontWeight="bold" fill="currentColor" textAnchor="middle">
              PDF
            </text>
          </svg>
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium text-neutral-950" title={doc.fileName}>
              {doc.fileName}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500">
              <span>{formatBytes(doc.sizeBytes)}</span>
              {doc.pageCount != null && (
                <span>
                  {doc.pageCount} {doc.pageCount === 1 ? "page" : "pages"}
                </span>
              )}
              <span>{timeAgo(doc.createdAt)}</span>
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between">
          <StatusBadge status={doc.status} />
          <div className="flex items-center gap-2">
            {doc.status === "INDEXED" && (
              <Link href={`/chat/${doc.id}`}>
                <Button size="sm" variant="primary">
                  Chat
                </Button>
              </Link>
            )}
            <button
              onClick={() => setShowConfirm(true)}
              disabled={isDeleting}
              aria-label={`Delete ${doc.fileName}`}
              className="cursor-pointer rounded-lg p-1.5 text-neutral-400 transition-colors duration-150 hover:bg-neutral-100 hover:text-neutral-950 disabled:opacity-50"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
                <path
                  d="M2 4h12M5.333 4V2.667a1.333 1.333 0 011.334-1.334h2.666a1.333 1.333 0 011.334 1.334V4m2 0v9.333a1.333 1.333 0 01-1.334 1.334H4.667a1.333 1.333 0 01-1.334-1.334V4h9.334z"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
