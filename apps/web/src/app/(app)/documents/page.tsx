"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { useDocuments } from "@/lib/hooks/use-documents";
import { Button } from "@/components/ui/button";
import { DocumentCard } from "@/components/documents/document-card";
import { UploadZone } from "@/components/documents/upload-zone";

export default function DocumentsPage() {
  const { data: documents, isLoading } = useDocuments();
  const [showUpload, setShowUpload] = useState(false);

  return (
    <div className="mx-auto max-w-5xl">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-950">Your Documents</h1>
          <p className="mt-1 text-sm text-neutral-500">
            Upload PDFs to start asking questions
          </p>
        </div>
        <Button onClick={() => setShowUpload(true)}>+ Upload</Button>
      </div>

      <DocumentsGrid
        documents={documents}
        isLoading={isLoading}
        onUpload={() => setShowUpload(true)}
      />

      {showUpload && <UploadZone onClose={() => setShowUpload(false)} />}
    </div>
  );
}

function DocumentsGrid({
  documents,
  isLoading,
  onUpload,
}: {
  documents: ReturnType<typeof useDocuments>["data"];
  isLoading: boolean;
  onUpload: () => void;
}) {
  if (isLoading) {
    return (
      <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="skeleton h-40 rounded-xl"
          />
        ))}
      </div>
    );
  }

  if (!documents || documents.length === 0) {
    return (
      <div className="mt-20 flex flex-col items-center text-center">
        <svg
          className="text-neutral-300"
          width="64"
          height="64"
          viewBox="0 0 64 64"
          fill="none"
        >
          <path
            d="M44 8H20a6 6 0 00-6 6v36a6 6 0 006 6h24a6 6 0 006-6V14a6 6 0 00-6-6z"
            stroke="currentColor"
            strokeWidth="2"
          />
          <path
            d="M32 28v12M26 34l6-6 6 6"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <h2 className="mt-4 text-lg font-semibold tracking-tight text-neutral-950">
          No documents yet
        </h2>
        <p className="mt-1 text-sm text-neutral-500">
          Upload a PDF to get started
        </p>
        <Button className="mt-6" onClick={onUpload}>
          + Upload
        </Button>
      </div>
    );
  }

  return (
    <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {documents.map((doc, i) => (
        <motion.div
          key={doc.id}
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: i * 0.06, ease: "easeOut" }}
        >
          <DocumentCard document={doc} />
        </motion.div>
      ))}
    </div>
  );
}
