import { findQuote } from "./quote-match";

/** A quote to show in the viewer. A new `id` shows the same quote again. */
export interface ViewerTarget {
  id: number;
  /** null for formats without pages (DOCX, TXT). */
  page: number | null;
  chunkId: string;
  quote: string;
}

const ACTIVE_MS = 2000;

function textNodesOf(root: HTMLElement): Text[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  return nodes;
}

function clearMarks(root: HTMLElement) {
  for (const mark of root.querySelectorAll("mark.quote-hit")) {
    const parent = mark.parentNode;
    mark.replaceWith(...mark.childNodes);
    parent?.normalize();
  }
}

function markQuote(root: HTMLElement, quote: string): HTMLElement[] {
  clearMarks(root);
  const nodes = textNodesOf(root);
  return findQuote(
    nodes.map((n) => n.data),
    quote,
  ).map(({ index, start, end }) => {
    const node = nodes[index] as Text;
    const hit = start > 0 ? node.splitText(start) : node;
    if (end - start < hit.length) hit.splitText(end - start);
    const mark = document.createElement("mark");
    mark.className = "quote-hit";
    hit.replaceWith(mark);
    mark.append(hit);
    return mark;
  });
}

export function scrollToElement(
  scroller: HTMLElement,
  el: Element,
  { block = "start", smooth = true }: { block?: "start" | "center"; smooth?: boolean } = {},
) {
  const box = scroller.getBoundingClientRect();
  const rect = el.getBoundingClientRect();
  const offsetY = block === "center" ? (scroller.clientHeight - rect.height) / 2 : 16;
  const offsetX = (scroller.clientWidth - rect.width) / 2;
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  scroller.scrollTo({
    top: scroller.scrollTop + rect.top - box.top - offsetY,
    left: scroller.scrollLeft + rect.left - box.left - Math.max(0, offsetX),
    behavior: smooth && !calm ? "smooth" : "instant",
  });
}

export function flashBorder(el: Element) {
  el.animate(
    [
      { borderColor: "#0a0a0a", outline: "2px solid #0a0a0a" },
      { borderColor: "#0a0a0a", outline: "2px solid #0a0a0a", offset: 0.5 },
      { borderColor: "#e5e5e5", outline: "2px solid transparent" },
    ],
    { duration: 1600, easing: "ease-out" },
  );
}

/**
 * Marks a quote inside `root` and scrolls to it. The mark starts black and settles to grey.
 * Returns an undo function, or null when the quote is not there.
 */
export function showQuote(
  root: HTMLElement,
  scroller: HTMLElement,
  quote: string,
  { settled = false, onSettled }: { settled?: boolean; onSettled?: () => void } = {},
): (() => void) | null {
  const marks = markQuote(root, quote);
  const first = marks[0];
  if (!first) return null;

  const settle = () => marks.forEach((m) => (m.dataset.settled = ""));
  let timer: ReturnType<typeof setTimeout> | undefined;
  if (settled) {
    settle();
  } else {
    scrollToElement(scroller, first, { block: "center" });
    timer = setTimeout(() => {
      settle();
      onSettled?.();
    }, ACTIVE_MS);
  }
  return () => {
    clearTimeout(timer);
    clearMarks(root);
  };
}
