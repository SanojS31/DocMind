const MARKDOWN = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const NUMBERED = /^(\d{1,2}(?:\.\d{1,2}){0,3})[.)]?\s+\S/;
export const LIST_ITEM = /^\s*(?:[-*•–·]|\d{1,3}[.)])\s+/;

function wordCount(line: string): number {
  return line.trim().split(/\s+/).length;
}

export function markdownHeading(line: string): { level: number; text: string } | null {
  const match = MARKDOWN.exec(line.trim());
  return match ? { level: (match[1] as string).length, text: match[2] as string } : null;
}

/** "1. Intro" is level 1, "1.2 Scope" is level 2, and so on. Sentences and long lines are not headings. */
export function numberedHeadingLevel(line: string): number | null {
  const trimmed = line.trim();
  const match = NUMBERED.exec(trimmed);
  if (!match || trimmed.length > 100 || wordCount(trimmed) > 12 || /[.!?,;]$/.test(trimmed)) {
    return null;
  }
  return (match[1] as string).split(".").length;
}

export function isAllCapsHeading(line: string): boolean {
  const trimmed = line.trim();
  const letters = trimmed.match(/\p{L}/gu)?.length ?? 0;
  const upper = trimmed.match(/\p{Lu}/gu)?.length ?? 0;
  return (
    letters >= 3 &&
    upper / letters >= 0.9 &&
    trimmed.length <= 80 &&
    wordCount(trimmed) <= 10 &&
    !/[.!?]$/.test(trimmed)
  );
}

/** Heading level for a line that stands alone in a plain-text file, or null if it is not a heading. */
export function headingFromPlainLine(line: string): { level: number; text: string } | null {
  const md = markdownHeading(line);
  if (md) return md;
  const numbered = numberedHeadingLevel(line);
  if (numbered) return { level: numbered, text: line.trim() };
  if (isAllCapsHeading(line)) return { level: 1, text: line.trim() };
  return null;
}
