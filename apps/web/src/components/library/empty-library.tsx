"use client";

import { useState, type DragEvent } from "react";
import { Plus } from "lucide-react";
import { useUploadDocument } from "@/lib/hooks/use-documents";
import { Button } from "@/components/ui/button";

export function EmptyLibrary({ onUpload }: { onUpload: () => void }) {
  const { mutate: upload, isPending, error } = useUploadDocument();
  const [dragOver, setDragOver] = useState(false);

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) upload(file);
  }

  return (
    <div className="mt-16 flex flex-col items-center text-center">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        className={`flex aspect-[1/1.414] w-48 flex-col items-center justify-center border border-dashed transition-colors duration-150 ${
          dragOver ? "border-neutral-950 bg-neutral-50" : "border-neutral-300 bg-white"
        }`}
      >
        {isPending ? (
          <div
            className="h-6 w-6 animate-spin rounded-full border-2 border-neutral-950 border-t-transparent"
            aria-label="Uploading"
          />
        ) : (
          <>
            <Plus size={20} strokeWidth={1.5} className="text-neutral-400" aria-hidden />
            <p className="mt-3 px-4 text-xs text-neutral-500">Drop a PDF, DOCX or TXT file</p>
          </>
        )}
      </div>

      <h2 className="mt-8 text-lg font-semibold tracking-tight text-neutral-950">
        Add your first document
      </h2>
      <p className="mt-1 text-sm text-neutral-500">
        Upload a file, then ask it anything with page-level citations.
      </p>
      {error && (
        <p role="alert" className="mt-3 text-sm text-danger">
          {error.message}
        </p>
      )}
      <Button className="mt-6" onClick={onUpload}>
        Upload
      </Button>
    </div>
  );
}
