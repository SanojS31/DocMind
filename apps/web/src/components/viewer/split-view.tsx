"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";

const STORAGE_KEY = "velox:viewer-width";
const DEFAULT_PERCENT = 55;
const MIN_PERCENT = 35;
const MAX_PERCENT = 100 - MIN_PERCENT;
const KEY_STEP = 2;

const clamp = (percent: number) => Math.min(MAX_PERCENT, Math.max(MIN_PERCENT, percent));

function readWidth(): number {
  try {
    const stored = Number.parseFloat(localStorage.getItem(STORAGE_KEY) ?? "");
    return Number.isFinite(stored) ? clamp(stored) : DEFAULT_PERCENT;
  } catch {
    return DEFAULT_PERCENT;
  }
}

function saveWidth(percent: number) {
  try {
    localStorage.setItem(STORAGE_KEY, percent.toFixed(1));
  } catch {
    // Storage can be blocked; the width then lasts until the page is left.
  }
}

interface SplitViewProps {
  /** Without it, `right` takes the whole width. */
  left: ReactNode | null;
  right: ReactNode;
}

export function SplitView({ left, right }: SplitViewProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [percent, setPercent] = useState(readWidth);
  const [dragging, setDragging] = useState(false);

  const onPointerMove = (e: PointerEvent) => {
    const box = rootRef.current?.getBoundingClientRect();
    if (!dragging || !box) return;
    setPercent(clamp(((e.clientX - box.left) / box.width) * 100));
  };

  const stopDragging = () => {
    if (!dragging) return;
    setDragging(false);
    saveWidth(percent);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.key === "ArrowLeft" ? -KEY_STEP : e.key === "ArrowRight" ? KEY_STEP : 0;
    if (!step) return;
    e.preventDefault();
    const next = clamp(percent + step);
    setPercent(next);
    saveWidth(next);
  };

  return (
    <div ref={rootRef} className="flex h-full min-w-0">
      {left && (
        <>
          <div className="min-w-0 shrink-0" style={{ width: `${percent}%` }}>
            {left}
          </div>
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize document"
            aria-valuemin={MIN_PERCENT}
            aria-valuemax={MAX_PERCENT}
            aria-valuenow={Math.round(percent)}
            tabIndex={0}
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragging(true);
            }}
            onPointerMove={onPointerMove}
            onPointerUp={stopDragging}
            onPointerCancel={stopDragging}
            onKeyDown={onKeyDown}
            className={`group relative z-10 w-px shrink-0 cursor-col-resize touch-none outline-none transition-colors duration-150 before:absolute before:inset-y-0 before:-left-1.5 before:w-3 hover:bg-neutral-950 focus-visible:bg-neutral-950 ${
              dragging ? "bg-neutral-950" : "bg-neutral-200"
            }`}
          >
            <span
              aria-hidden
              className={`absolute top-1/2 left-1/2 h-8 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full transition-colors duration-150 group-hover:bg-neutral-950 group-focus-visible:bg-neutral-950 ${
                dragging ? "bg-neutral-950" : "bg-neutral-300"
              }`}
            />
          </div>
        </>
      )}
      <div className="min-w-0 flex-1">{right}</div>
    </div>
  );
}
