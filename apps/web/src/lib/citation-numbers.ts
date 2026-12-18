import type { Citation } from "./hooks/use-chat";
import { compactText } from "./viewer/quote-match";

export interface NumberedCitation extends Citation {
  /** Shown to the reader. `index` is only the number the model knew the passage by. */
  number: number;
}

export interface SourceGroup {
  page: number | null;
  sectionTitle?: string;
  /** Each number once, in ascending order. */
  quotes: NumberedCitation[];
}

// Private-use characters, so a literal "[2]" in the answer is never mistaken for a citation.
const OPEN = "\uE000";
const CLOSE = "\uE001";

/** Matches one group of citations in text returned by `placeCitations`; captures "2,3". */
export const CITATION_MARK = new RegExp(`${OPEN}([\\d,]+)${CLOSE}`);

/** The same quote from the same passage, whatever its case, spacing or markdown. */
export const quoteKey = ({ chunkId, quote }: Pick<Citation, "chunkId" | "quote">) =>
  `${chunkId}\n${compactText(quote)}`;

/** Replaces the page of every quote the viewer has found on another page, by `quoteKey`. */
export function withFoundPages<T extends Citation>(
  citations: T[],
  foundPages: ReadonlyMap<string, number>,
): T[] {
  if (foundPages.size === 0) return citations;
  return citations.map((c) => ({ ...c, page: foundPages.get(quoteKey(c)) ?? c.page }));
}

/** Numbers citation events 1, 2, 3… by first appearance. A repeated quote keeps its number. */
export function numberCitations(citations: Citation[]): NumberedCitation[] {
  const numbers = new Map<string, number>();
  return citations.map((citation) => {
    const key = quoteKey(citation);
    const number = numbers.get(key) ?? numbers.size + 1;
    numbers.set(key, number);
    return { ...citation, number };
  });
}

/** One group per page, or per passage for formats without pages, in order of first appearance. */
export function groupSources(citations: NumberedCitation[]): SourceGroup[] {
  const groups = new Map<string, SourceGroup>();
  for (const citation of citations) {
    const { page, chunkId, sectionTitle, number } = citation;
    const key = page === null ? `chunk:${chunkId}` : `page:${page}`;
    const group = groups.get(key) ?? { page, sectionTitle, quotes: [] };
    groups.set(key, group);
    if (!group.quotes.some((q) => q.number === number)) group.quotes.push(citation);
  }
  return [...groups.values()];
}

/**
 * Replaces the server's `[index]` markers with citation marks that hold display numbers. The nth
 * `[index]` belongs to the nth citation with that index. Neighbouring markers share one mark.
 */
export function placeCitations(text: string, citations: NumberedCitation[]): string {
  const used = new Map<number, number>();
  let out = "";
  let end = 0;
  let run: Set<number> | null = null;

  const closeRun = () => {
    if (run) out += OPEN + [...run].sort((a, b) => a - b).join(",") + CLOSE;
    run = null;
  };

  for (const match of text.matchAll(/\[(\d{1,3})\]/g)) {
    const index = Number(match[1]);
    const candidates = citations.filter((c) => c.index === index);
    const nth = used.get(index) ?? 0;
    const citation = candidates[nth] ?? candidates.at(-1);
    if (!citation) continue;
    used.set(index, nth + 1);

    const between = text.slice(end, match.index);
    if (!run || !/^[^\S\n]*,?[^\S\n]*$/.test(between)) {
      closeRun();
      out += between;
    }
    run = (run ?? new Set<number>()).add(citation.number);
    end = match.index + match[0].length;
  }
  closeRun();
  return out + text.slice(end);
}
