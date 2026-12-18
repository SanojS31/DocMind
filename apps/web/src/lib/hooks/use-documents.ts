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
      if (
        docs?.some(
          (d) =>
            d.status === "UPLOADED" ||
            d.status === "QUEUED" ||
            d.status === "PROCESSING" ||
            d.status === "DELETING",
        )
      ) {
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

/** Keyed under "documents" so every upload, delete or retry refreshes it too. */
export function useDocumentStats() {
  return useQuery({
    queryKey: ["documents", "stats"],
    queryFn: () => api<DocumentStats>("/documents/stats"),
  });
}

/** The start of the first page, for documents the browser cannot render (DOCX, TXT). */
export function useFirstPageText(doc: Document, chars: number, enabled: boolean) {
  return useQuery({
    queryKey: ["documents", doc.id, "first-page", chars, doc.updatedAt],
    queryFn: () =>
      api<{ pages: { page: number; text: string }[] }>(`/documents/${doc.id}/pages?chars=${chars}`),
    select: (data) => data.pages[0]?.text ?? "",
    enabled: enabled && doc.status === "INDEXED",
    staleTime: Infinity,
  });
}

/** The whole text, for documents the browser cannot render (DOCX, TXT). */
export function useDocumentText(doc: Document) {
  return useQuery({
    queryKey: ["documents", doc.id, "text", doc.updatedAt],
    queryFn: async () => {
      const pages: { page: number; text: string }[] = [];
      let offset: number | null = 0;
      while (offset !== null) {
        const res: { pages: typeof pages; nextOffset: number | null } = await api(
          `/documents/${doc.id}/pages?offset=${offset}`,
        );
        pages.push(...res.pages);
        offset = res.nextOffset;
      }
      return pages;
    },
    staleTime: Infinity,
  });
}

export function useRetryDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/documents/${id}/retry`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["documents"] });
    },
  });
}

export function useDeleteDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api(`/documents/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["documents"] });
    },
  });
}
