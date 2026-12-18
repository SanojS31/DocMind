"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Trash2 } from "lucide-react";
import {
  useDeleteDocument,
  useRetryDocument,
  type Document,
} from "@/lib/hooks/use-documents";
import { timeAgo } from "@/lib/utils";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { PageThumbnail } from "./page-thumbnail";

const STAGE_LABEL: Record<NonNullable<Document["progress"]>["stage"], string> = {
  parsing: "Parsing",
  chunking: "Chunking",
  embedding: "Embedding",
  indexing: "Indexing",
};

const IN_PROGRESS: Document["status"][] = ["UPLOADED", "QUEUED", "PROCESSING"];

function metaLine(doc: Document): string {
  const parts = [doc.sourceType.toUpperCase()];
  if (doc.pageCount != null) parts.push(`${doc.pageCount} ${doc.pageCount === 1 ? "page" : "pages"}`);
  parts.push(timeAgo(doc.createdAt));
  return parts.join(" · ");
}

function ProgressOverlay({ doc }: { doc: Document }) {
  const percent = doc.progress?.percent;
  const label = doc.progress
    ? `${STAGE_LABEL[doc.progress.stage]} · ${doc.progress.percent}%`
    : doc.status === "PROCESSING"
      ? "Processing"
      : "Queued";
  return (
    <div className="absolute inset-x-0 bottom-0 bg-white/90 px-3 pt-2 pb-3">
      <p className="text-[11px] font-medium text-neutral-600" aria-live="polite">
        {label}
      </p>
      <div
        className="mt-1.5 h-0.5 overflow-hidden bg-neutral-200"
        role="progressbar"
        aria-label={`Indexing ${doc.fileName}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        {percent != null ? (
          <div
            className="h-full bg-neutral-950 transition-[width] duration-500 ease-out"
            style={{ width: `${percent}%` }}
          />
        ) : (
          <div className="progress-indeterminate h-full w-1/3 bg-neutral-950" />
        )}
      </div>
    </div>
  );
}

function FailedOverlay({ doc }: { doc: Document }) {
  const { mutate: retry, isPending } = useRetryDocument();
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-white/85 px-4 text-center">
      <span className="text-xs font-semibold text-danger">Failed</span>
      {doc.errorMessage && (
        <p className="line-clamp-3 text-[11px] leading-snug text-neutral-500">{doc.errorMessage}</p>
      )}
      <button
        type="button"
        onClick={() => retry(doc.id)}
        disabled={isPending}
        className="cursor-pointer rounded-md border border-neutral-200 bg-white px-3 py-1 text-xs font-medium text-neutral-950 transition-colors duration-150 hover:border-neutral-950 disabled:opacity-50"
      >
        {isPending ? "Retrying…" : "Retry"}
      </button>
    </div>
  );
}

const tileClass =
  "relative block aspect-[1/1.414] overflow-hidden border border-neutral-200 bg-white transition-colors duration-150";

export function DocumentTile({ doc }: { doc: Document }) {
  const { mutate: deleteDoc, isPending: isDeleting } = useDeleteDocument();
  const [confirming, setConfirming] = useState(false);

  const busy = IN_PROGRESS.includes(doc.status);
  const deleting = doc.status === "DELETING" || isDeleting;
  const ready = doc.status === "INDEXED";

  const thumbnail: ReactNode = (
    <>
      <div className={busy || deleting ? "h-full opacity-50 grayscale" : "h-full"}>
        <PageThumbnail doc={doc} />
      </div>
      {busy && <ProgressOverlay doc={doc} />}
      {deleting && (
        <span className="absolute inset-x-0 bottom-3 text-center text-[11px] font-medium text-neutral-500">
          Deleting…
        </span>
      )}
    </>
  );

  return (
    <div>
      <div className="group relative">
        {ready ? (
          <Link
            href={`/chat/${doc.id}`}
            aria-label={`Open ${doc.fileName}`}
            className={`${tileClass} hover:border-neutral-950 focus-visible:border-neutral-950 focus-visible:outline-none`}
          >
            {thumbnail}
          </Link>
        ) : (
          <div className={tileClass}>
            {thumbnail}
            {doc.status === "FAILED" && <FailedOverlay doc={doc} />}
          </div>
        )}

        {!deleting && (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            aria-label={`Delete ${doc.fileName}`}
            className="absolute top-2 right-2 flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-neutral-200 bg-white text-neutral-500 opacity-0 transition-[opacity,color,border-color] duration-150 group-hover:opacity-100 hover:border-neutral-950 hover:text-neutral-950 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
          >
            <Trash2 size={14} strokeWidth={1.75} aria-hidden />
          </button>
        )}
      </div>

      <p className="mt-3 truncate text-sm font-medium text-neutral-950" title={doc.fileName}>
        {doc.fileName}
      </p>
      <p className="mt-0.5 truncate text-xs text-neutral-500">{metaLine(doc)}</p>

      <ConfirmModal
        isOpen={confirming}
        title="Delete Document"
        message={`Delete "${doc.fileName}"? This cannot be undone.`}
        confirmLabel="Delete"
        variant="danger"
        onConfirm={() => {
          setConfirming(false);
          deleteDoc(doc.id);
        }}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
