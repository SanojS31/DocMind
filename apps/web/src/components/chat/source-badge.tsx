import { FileText } from "lucide-react";
import type { Source } from "@/lib/hooks/use-chat";

interface SourceBadgeProps {
  source: Source;
}

export function SourceBadge({ source }: SourceBadgeProps) {
  const pageLabel =
    source.pageStart === source.pageEnd
      ? `Page ${source.pageStart}`
      : `Pages ${source.pageStart}–${source.pageEnd}`;

  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border border-neutral-200 bg-white px-2.5 py-1 text-xs text-neutral-600"
      title={source.sectionTitle ?? pageLabel}
    >
      <FileText size={12} strokeWidth={1.75} aria-hidden />
      <span>{pageLabel}</span>
      {source.sectionTitle && (
        <span className="ml-1 text-[10px] text-neutral-400">— {source.sectionTitle}</span>
      )}
    </span>
  );
}
