"use client";

import { useEffect, useRef } from "react";
import { ChevronRight } from "lucide-react";
import type { SourceGroup } from "@/lib/citation-numbers";
import type { Citation } from "@/lib/hooks/use-chat";

interface SourceListProps {
  fileName: string;
  groups: SourceGroup[];
  /** The numbers of the quotes whose row is open. */
  open: ReadonlySet<number>;
  onToggle: (group: SourceGroup, open: boolean) => void;
  /** The quote to scroll to. A new `id` scrolls to the same quote again. */
  focus: { number: number; id: number } | null;
  onShow: (citation: Citation) => void;
}

export function SourceList({ fileName, groups, open, onToggle, focus, onShow }: SourceListProps) {
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!focus) return;
    listRef.current
      ?.querySelector(`[data-citation="${focus.number}"]`)
      ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [focus]);

  return (
    <div className="mt-3 w-full">
      <span className="text-xs font-medium text-neutral-500">Sources</span>
      <div ref={listRef} className="mt-1 divide-y divide-neutral-200 border-y border-neutral-200">
        {groups.map((group, row) => (
          <details
            key={row}
            open={group.quotes.some((q) => open.has(q.number))}
            onToggle={(e) => onToggle(group, e.currentTarget.open)}
            className="group text-sm"
          >
            <summary className="flex cursor-pointer list-none items-center gap-2 py-2.5 text-neutral-950 [&::-webkit-details-marker]:hidden">
              <ChevronRight
                size={14}
                strokeWidth={1.75}
                aria-hidden
                className="shrink-0 text-neutral-400 transition-transform duration-150 group-open:rotate-90"
              />
              <span className="flex min-w-0">
                <span className="truncate">{fileName}</span>
                <span className="shrink-0 whitespace-pre">
                  {group.page === null ? `, passage ${row + 1}` : `, page ${group.page}`}
                </span>
              </span>
              {group.sectionTitle && (
                <span className="min-w-0 flex-1 truncate text-neutral-500">
                  {group.sectionTitle}
                </span>
              )}
            </summary>
            <div className="space-y-4 pb-4">
              {group.quotes.map((citation) => (
                <div
                  key={citation.number}
                  data-citation={citation.number}
                  className="flex scroll-my-4 gap-2"
                >
                  <span className="min-w-3.5 shrink-0 text-center text-xs leading-[1.4375rem] text-neutral-500 tabular-nums">
                    {citation.number}
                  </span>
                  <div className="min-w-0">
                    <blockquote className="border-l-2 border-neutral-950 pl-3 leading-relaxed text-neutral-700">
                      <mark className="bg-neutral-100 text-inherit">{citation.quote}</mark>
                    </blockquote>
                    <button
                      type="button"
                      onClick={() => onShow(citation)}
                      className="mt-2 cursor-pointer text-xs font-medium text-black underline underline-offset-4"
                    >
                      Show in document →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </details>
        ))}
      </div>
    </div>
  );
}
