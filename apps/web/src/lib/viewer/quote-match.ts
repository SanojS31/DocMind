/** A matched piece of one text: characters `start` to `end` (exclusive) of `texts[index]`. */
export interface QuoteSegment {
  index: number;
  start: number;
  end: number;
}

// Text layers have no spaces between spans and keep line-break hyphens that indexing removed, so
// whitespace, hyphens, bullets, markdown and accents are ignored on both sides.
const IGNORED = /[\s\p{M}\p{Cf}|*_#`\-‐‑‒–—−•·]/u;

const TYPOGRAPHIC: Record<string, string> = { "‘": "'", "’": "'", "“": '"', "”": '"' };

function comparable(ch: string): string {
  let out = "";
  for (const part of ch.normalize("NFKD").toLowerCase()) {
    if (!IGNORED.test(part)) out += TYPOGRAPHIC[part] ?? part;
  }
  return out;
}

/** Text reduced to what counts when comparing quotes. */
export const compactText = (text: string) => Array.from(text, comparable).join("");

/** Finds a quote in text that is split over several nodes. Returns [] when it is not there. */
export function findQuote(texts: string[], quote: string): QuoteSegment[] {
  const needle = compactText(quote);
  if (!needle) return [];

  let haystack = "";
  // For every comparable character: the text it came from, and its start and end in that text.
  const origins: [index: number, start: number, end: number][] = [];
  for (const [index, text] of texts.entries()) {
    let start = 0;
    for (const ch of text) {
      const end = start + ch.length;
      for (const unit of comparable(ch).split("")) {
        haystack += unit;
        origins.push([index, start, end]);
      }
      start = end;
    }
  }

  const at = haystack.indexOf(needle);
  if (at < 0) return [];

  const segments: QuoteSegment[] = [];
  for (const [index, start, end] of origins.slice(at, at + needle.length)) {
    const last = segments.at(-1);
    if (last?.index === index) last.end = end;
    else segments.push({ index, start, end });
  }
  return segments;
}
