"use client";

import { useCallback, useRef, useState, type DragEvent } from "react";
import { motion } from "motion/react";
import { useUploadDocument } from "@/lib/hooks/use-documents";

export const UPLOAD_ACCEPT =
  ".pdf,.docx,.txt,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

interface UploadZoneProps {
  onClose: () => void;
}

export function UploadZone({ onClose }: UploadZoneProps) {
  const { mutate: upload, isPending } = useUploadDocument();
  const [dragOver, setDragOver] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(
    (file: File) => {
      setFileName(file.name);
      upload(file, { onSuccess: () => onClose() });
    },
    [upload, onClose],
  );

  const onDrop = useCallback(
    (e: DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const file = e.dataTransfer.files[0];
      if (file) handleFile(file);
    },
    [handleFile],
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Upload a document"
        className="relative mx-4 w-full max-w-md rounded-xl border border-neutral-200 bg-white p-8"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 cursor-pointer text-neutral-400 transition-colors duration-150 hover:text-neutral-950"
        >
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
            <path
              d="M15 5L5 15M5 5l10 10"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </button>

        <motion.div
          animate={
            dragOver
              ? { scale: 1.02, borderColor: "#0a0a0a" }
              : { scale: 1, borderColor: "#e5e5e5" }
          }
          transition={{ duration: 0.2 }}
          className={`mt-2 flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-10 transition-colors ${
            dragOver ? "bg-neutral-50" : ""
          }`}
          onDragOver={(e: DragEvent) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
        >
          {isPending ? (
            <div className="flex flex-col items-center gap-3">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-neutral-950 border-t-transparent" />
              <p className="text-sm text-neutral-600">
                Uploading {fileName}...
              </p>
            </div>
          ) : (
            <>
              <svg
                className="mb-4 text-neutral-400"
                aria-hidden
                width="48"
                height="48"
                viewBox="0 0 48 48"
                fill="none"
              >
                <path
                  d="M28 4H12a4 4 0 00-4 4v32a4 4 0 004 4h24a4 4 0 004-4V16L28 4z"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M28 4v12h12M24 34v-10M19 29l5-5 5 5"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <p className="text-sm font-medium text-neutral-950">
                Drop a PDF, DOCX or TXT file
              </p>
              <p className="mt-1 text-xs text-neutral-500">
                or{" "}
                <button
                  className="cursor-pointer font-medium text-neutral-950 underline underline-offset-4 decoration-neutral-300 transition-colors duration-150 hover:decoration-neutral-950"
                  onClick={() => inputRef.current?.click()}
                >
                  click to browse
                </button>
              </p>
              <p className="mt-3 text-xs text-neutral-500">Up to 10 MB</p>
            </>
          )}
        </motion.div>

        <input
          ref={inputRef}
          type="file"
          accept={UPLOAD_ACCEPT}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleFile(file);
          }}
        />
      </div>
    </div>
  );
}
