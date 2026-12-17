"use client";

import { useState } from "react";
import Link from "next/link";
import type { Document } from "@/lib/hooks/use-documents";
import { useDeleteDocument } from "@/lib/hooks/use-documents";
import { formatBytes, timeAgo } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ConfirmModal } from "@/components/ui/confirm-modal";

const statusConfig: Record<string, { label: string; className: string }> = {
  UPLOADED: { label: "Uploaded", className: "bg-amber-50 text-amber-700" },
  QUEUED: { label: "Queued", className: "bg-amber-50 text-amber-700" },
  PROCESSING: {
    label: "Processing...",
    className: "bg-blue-50 text-blue-700 animate-[pulse_2s_ease-in-out_infinite]",
  },
  INDEXED: { label: "Ready", className: "bg-emerald-50 text-emerald-700" },
  FAILED: { label: "Failed", className: "bg-red-50 text-red-700" },
  DELETING: { label: "Deleting...", className: "bg-slate-50 text-slate-500" },
};

interface DocumentCardProps {
  document: Document;
}

export function DocumentCard({ document: doc }: DocumentCardProps) {
  const { mutate: deleteDoc, isPending: isDeleting } = useDeleteDocument();
  const [showConfirm, setShowConfirm] = useState(false);
  const status = statusConfig[doc.status] ?? { label: doc.status, className: "bg-slate-50 text-slate-500" };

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
    <div className="group flex flex-col rounded-2xl bg-white/80 backdrop-blur-sm border border-slate-100/80 p-6 transition-colors duration-200 hover:border-slate-200 hover:bg-white">
      <div className="flex items-start gap-3">
        <svg
          className="mt-0.5 shrink-0 text-accent"
          width="32"
          height="32"
          viewBox="0 0 32 32"
          fill="none"
        >
          <path
            d="M19 3H9a3 3 0 00-3 3v20a3 3 0 003 3h14a3 3 0 003-3V10l-7-7z"
            fill="currentColor"
            fillOpacity="0.1"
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
          <text
            x="13"
            y="23"
            fontSize="7"
            fontWeight="bold"
            fill="currentColor"
            textAnchor="middle"
          >
            PDF
          </text>
        </svg>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-slate-900" title={doc.fileName}>
            {doc.fileName}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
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
        <span
          className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${status.className}`}
        >
          {status.label}
        </span>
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
            className="rounded-lg p-1.5 text-slate-400 transition-colors duration-200 hover:text-red-500 hover:bg-red-50 disabled:opacity-50"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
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
