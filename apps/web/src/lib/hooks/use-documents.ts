"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError, getCsrfToken } from "@/lib/api";

export interface Document {
  id: string;
  fileName: string;
  sourceType: string;
  sizeBytes: number;
  status: "UPLOADED" | "QUEUED" | "PROCESSING" | "INDEXED" | "FAILED" | "DELETING";
  errorCode: string | null;
  errorMessage: string | null;
  pageCount: number | null;
  chunkCount: number | null;
  /** Only present while the document is queued or processing. */
  progress?: { stage: "parsing" | "chunking" | "embedding" | "indexing"; percent: number };
  createdAt: string;
  updatedAt: string;
}

export interface DocumentStats {
  documents: number;
  pagesIndexed: number;
  chunks: number;
  storageBytes: number;
}

export function useDocuments() {
  const query = useQuery({
    queryKey: ["documents"],
    queryFn: () => api<{ documents: Document[] }>("/documents"),
    select: (data) => data.documents,
    refetchInterval: (query) => {
      const docs = query.state.data?.documents;
      if (docs?.some((d) => d.status === "UPLOADED" || d.status === "QUEUED" || d.status === "PROCESSING" || d.status === "DELETING")) {
        return 3000;
      }
      return false;
    },
  });
  return query;
}

export function useUploadDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/v1/documents", {
        method: "POST",
        credentials: "include",
        headers: { "x-csrf-token": getCsrfToken() },
        body: formData,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new ApiError(
          res.status,
          (body as Record<string, Record<string, string>>).error?.message ?? "Upload failed",
        );
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["documents"] });
    },
  });
}

export function useDeleteDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api(`/documents/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["documents"] });
    },
  });
}
