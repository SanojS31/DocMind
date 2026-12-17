"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { Document } from "./use-documents";

export function useDocument(id: string) {
  return useQuery({
    queryKey: ["documents", id],
    queryFn: () => api<{ document: Document }>(`/documents/${id}`),
    select: (data) => data.document,
    enabled: !!id,
  });
}
