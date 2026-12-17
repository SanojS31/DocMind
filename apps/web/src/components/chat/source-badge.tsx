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
      className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600"
      title={source.sectionTitle ?? pageLabel}
    >
      <span>📄</span>
      <span>{pageLabel}</span>
      {source.sectionTitle && (
        <span className="ml-1 text-[10px] text-slate-500">
          — {source.sectionTitle}
        </span>
      )}
    </span>
  );
}
