/** Roughly what fits on an A4 sheet at the viewer's default text size. */
const CHARS_PER_LINE = 92;
const LINES_PER_SHEET = 42;

const linesOf = (line: string) => Math.max(1, Math.ceil(line.length / CHARS_PER_LINE));

/** Breaks a line that is longer than a whole sheet into sheet-sized parts, between words. */
function breakLongLine(line: string): string[] {
  const max = CHARS_PER_LINE * LINES_PER_SHEET;
  const parts: string[] = [];
  let rest = line;
  while (rest.length > max) {
    const space = rest.lastIndexOf(" ", max);
    const cut = space > 0 ? space + 1 : max;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  return [...parts, rest];
}

/** Splits text without pages (DOCX, TXT) into sheets of about one A4 page each. */
export function splitIntoSheets(text: string): string[] {
  const sheets: string[] = [];
  let current: string[] = [];
  let used = 0;

  const close = () => {
    const sheet = current.join("\n").trim();
    if (sheet) sheets.push(sheet);
    current = [];
    used = 0;
  };

  for (const line of text.split("\n").flatMap(breakLongLine)) {
    const lines = linesOf(line);
    if (used > 0 && used + lines > LINES_PER_SHEET) close();
    current.push(line);
    used += lines;
  }
  close();
  return sheets;
}
