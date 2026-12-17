"use client";

import { useCallback, useRef, useState, type DragEvent } from "react";
import { motion } from "motion/react";
import { useUploadDocument } from "@/lib/hooks/use-documents";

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
        className="relative w-full max-w-md rounded-2xl bg-white/90 backdrop-blur-md p-8 border border-slate-200/60"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-text-muted hover:text-text-primary transition-colors duration-200"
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
              ? { scale: 1.02, borderColor: "rgb(244 63 94)" }
              : { scale: 1, borderColor: "rgb(226 232 240)" }
          }
          transition={{ duration: 0.2 }}
          className={`mt-2 flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-10 transition-colors ${
            dragOver ? "bg-accent-light" : "hover:border-text-muted"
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
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-accent border-t-transparent" />
              <p className="text-sm text-text-secondary">
                Uploading {fileName}...
              </p>
            </div>
          ) : (
            <>
              <svg
                className="mb-4 text-text-muted"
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
              <p className="text-sm font-medium text-text-primary">
                Drop your PDF here
              </p>
              <p className="mt-1 text-xs text-text-muted">
                or{" "}
                <button
                  className="text-accent hover:text-accent-hover font-medium transition-colors duration-200"
                  onClick={() => inputRef.current?.click()}
                >
                  click to browse
                </button>
              </p>
              <p className="mt-3 text-xs text-text-muted">PDF up to 50 MB</p>
            </>
          )}
        </motion.div>

        <input
          ref={inputRef}
          type="file"
          accept=".pdf,application/pdf"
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
