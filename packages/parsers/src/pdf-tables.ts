import { normalizeText } from "./normalize.js";

export interface Segment {
  text: string;
  x0: number;
  x1: number;
}

/** One visual line of a PDF page. Segments are runs of text separated by a wide horizontal gap. */
export interface RawLine {
  text: string;
  size: number;
  y: number;
  segments: Segment[];
}

export interface Region {
  start: number;
  end: number;
}

export interface TableDraft {
  text: string;
  header?: string;
  /** The column positions, so a table continued on the next page can reuse them. */
  bands: Band[];
}

export interface Band {
  x0: number;
  x1: number;
}

const NUMERIC = /^\(?[-+−]?(?:rs\.?|inr|₹|\$|€|£)?\s*\d[\d,.\s]*\)?\s*(?:%|x|cr|lakhs?|k|m)?$/i;

export function isNumericCell(text: string): boolean {
  return NUMERIC.test(text.trim());
}

const overlap = (a0: number, a1: number, b0: number, b1: number) =>
  Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

const join = (a: string, b: string) => (a ? `${a} ${b}` : b);

/**
 * Finds runs of lines that look like table rows: several text segments per line, repeated line after line.
 * Single-segment lines directly under a row (a wrapped cell) stay inside the table.
 */
export function findTableRegions(lines: RawLine[], previousBands: Band[] | null = null): Region[] {
  const regions: Region[] = [];
  let i = 0;
  while (i < lines.length) {
    if ((lines[i] as RawLine).segments.length < 2) {
      i++;
      continue;
    }
    let j = i;
    let tabular = 0;
    let left = Infinity;
    let right = -Infinity;
    while (j < lines.length) {
      const line = lines[j] as RawLine;
      const prev = j > i ? (lines[j - 1] as RawLine) : null;
      const gap = prev ? prev.y - line.y : 0;
      if (prev && gap > Math.max(prev.size, line.size) * 4) break; // a big vertical gap ends the table
      if (line.segments.length >= 2) {
        tabular++;
        for (const s of line.segments) {
          left = Math.min(left, s.x0);
          right = Math.max(right, s.x1);
        }
        j++;
        continue;
      }
      const seg = line.segments[0];
      // A single-segment line stays in the table when it is a wrapped cell: its x0 aligns with
      // a column start already seen in this region, regardless of how wide it extends (x1).
      const x0Set = new Set<number>();
      for (let k = i; k < j; k++) {
        for (const s of (lines[k] as RawLine).segments) x0Set.add(Math.round(s.x0));
      }
      const x0Aligns = seg ? [...x0Set].some((x) => Math.abs(x - Math.round(seg.x0)) <= 3) : false;
      if (
        prev &&
        seg &&
        gap <= line.size * 1.8 &&
        seg.x0 >= left - 2 &&
        (seg.x1 <= right + 2 || x0Aligns)
      ) {
        j++;
        continue;
      }
      break;
    }

    const tabularLines = lines.slice(i, j).filter((l) => l.segments.length >= 2);
    const segmentCount = tabularLines.reduce((n, l) => n + l.segments.length, 0);
    const charCount = tabularLines.reduce(
      (n, l) => n + l.segments.reduce((m, s) => m + s.text.length, 0),
      0,
    );
    // Two columns of long prose are not a table: table cells are short.
    const looksLikeTable = tabular >= 2 && charCount / segmentCount <= 60;
    // The first row on a page that lines up with the previous page's columns continues that table,
    // even when it is the only row left (the last page of a long table often has one).
    const first = lines[i] as RawLine;
    const continues =
      i === 0 &&
      tabular >= 1 &&
      previousBands !== null &&
      first.segments.every((seg) =>
        previousBands.some((b) => overlap(seg.x0, seg.x1, b.x0, b.x1) > 0),
      );
    if (looksLikeTable || continues) {
      // A single-segment line just before the table whose x0 aligns with a data column is a
      // vertically-centred header label (e.g. "Region" placed between two header rows in the PDF
      // item stream). Pull it into the table so buildTable can include it in the header.
      let start = i;
      if (start > 0) {
        const before = lines[start - 1] as RawLine;
        if (before.segments.length === 1) {
          const seg = before.segments[0] as Segment;
          const dataLines = lines
            .slice(i, j)
            .filter((l) => l.segments.length >= 2 && l.segments.some((s) => isNumericCell(s.text)));
          const colX0s = dataLines.flatMap((l) => l.segments.map((s) => Math.round(s.x0)));
          const aligns = colX0s.some((x) => Math.abs(x - Math.round(seg.x0)) <= 3);
          const gap = before.y - (lines[start] as RawLine).y;
          if (aligns && Math.abs(gap) <= before.size * 3) start = start - 1;
        }
      }
      regions.push({ start, end: j });
    }
    i = looksLikeTable || continues ? Math.max(j, i + 1) : i + 1;
  }
  return regions;
}

/** Finds column bands: x-ranges where text appears in a meaningful share of the rows. */
function computeBands(lines: RawLine[]): Band[] {
  const segments = lines.flatMap((l) => l.segments);
  const minX = Math.floor(Math.min(...segments.map((s) => s.x0)));
  const maxX = Math.ceil(Math.max(...segments.map((s) => s.x1)));
  const width = maxX - minX + 1;
  const cover = new Array<number>(width).fill(0);

  for (const line of lines) {
    const mark = new Uint8Array(width);
    for (const s of line.segments) {
      if (s.x1 - s.x0 > width * 0.7) continue; // a title spanning the whole table says nothing about columns
      for (let x = Math.floor(s.x0) - minX; x <= Math.ceil(s.x1) - minX && x < width; x++)
        mark[x] = 1;
    }
    for (let x = 0; x < width; x++) cover[x] = (cover[x] as number) + (mark[x] as number);
  }

  // A few spanning header cells must not glue neighbouring columns together, so require several rows.
  const threshold = lines.length >= 8 ? Math.ceil(lines.length * 0.15) : lines.length >= 4 ? 2 : 1;
  const bands: Band[] = [];
  let start = -1;
  for (let x = 0; x <= width; x++) {
    const occupied = x < width && (cover[x] as number) >= threshold;
    if (occupied && start < 0) start = x;
    if (!occupied && start >= 0) {
      const band = { x0: start + minX, x1: x - 1 + minX };
      const last = bands[bands.length - 1];
      if (last && band.x0 - last.x1 <= 3) last.x1 = band.x1;
      else bands.push(band);
      start = -1;
    }
  }
  return bands;
}

function cellsFor(line: RawLine, bands: Band[], spanning: boolean): string[] {
  const cells = bands.map(() => "");
  for (const seg of line.segments) {
    const hits = bands
      .map((b, index) => ({ index, o: overlap(seg.x0, seg.x1, b.x0, b.x1) }))
      .filter((h) => h.o > 0);
    const centre = (seg.x0 + seg.x1) / 2;

    if (spanning) {
      // A merged header cell (for example "FY 2025" over two columns) applies to every column it covers.
      // Centred text often sits in the gap between its two columns, so a label whose centre is in a gap
      // belongs to the columns on both sides of that gap.
      let covered = hits.map((h) => h.index);
      const insideBand = bands.some((b) => centre >= b.x0 && centre <= b.x1);
      if (covered.length < 2 && !insideBand) {
        const before = bands.filter((b) => b.x1 < centre).length - 1;
        if (before >= 0 && before + 1 < bands.length) covered = [before, before + 1];
      }
      if (covered.length >= 2) {
        for (const index of covered) cells[index] = join(cells[index] as string, seg.text);
        continue;
      }
    }

    let best = hits.sort((a, b) => b.o - a.o)[0]?.index;
    if (best === undefined) {
      best = bands.reduce(
        (bi, b, index) =>
          Math.abs((b.x0 + b.x1) / 2 - centre) <
          Math.abs(((bands[bi] as Band).x0 + (bands[bi] as Band).x1) / 2 - centre)
            ? index
            : bi,
        0,
      );
    }
    cells[best] = join(cells[best] as string, seg.text);
  }
  return cells;
}

const filled = (cells: string[]) => cells.filter(Boolean).length;

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] as number;
}

function dedupeNeighbours(parts: string[]): string[] {
  return parts.filter((p, i) => i === 0 || p !== parts[i - 1]);
}

/** Turns the lines of a table region into rows of cells, joined as "cell | cell | cell". */
export function buildTable(
  lines: RawLine[],
  continuation: { bands: Band[]; header: string | undefined } | null = null,
): TableDraft | null {
  const tabular = lines.filter((l) => l.segments.length >= 2);
  const bands = continuation?.bands ?? computeBands(tabular);
  if (bands.length < 2) return null;

  // Rows above the first row that contains a number are header rows (at most three).
  const firstNumeric = lines.findIndex((l) => l.segments.some((s) => isNumericCell(s.text)));
  let headerCount = firstNumeric === -1 ? 1 : Math.min(firstNumeric, 3);
  if (continuation) {
    // A continued table has a header only if the old one is repeated at the top of the page.
    const firstRow = cellsFor(lines[0] as RawLine, bands, false)
      .map((c) => normalizeText(c))
      .join(" | ");
    headerCount =
      continuation.header && firstRow.toLowerCase() === continuation.header.toLowerCase() ? 1 : 0;
  }

  const headerCells = lines.slice(0, headerCount).map((l) => cellsFor(l, bands, true));
  const dataLines = lines.slice(headerCount);
  const dataCells = dataLines.map((l) => cellsFor(l, bands, false));

  // Typical distance between two real rows, to tell wrapped lines from new rows.
  const gaps: number[] = [];
  let lastRowLine: RawLine | null = headerCount > 0 ? (lines[headerCount - 1] as RawLine) : null;
  dataLines.forEach((line, i) => {
    if ((dataCells[i] as string[])[0]) {
      if (lastRowLine) gaps.push(lastRowLine.y - line.y);
      lastRowLine = line;
    }
  });
  const rowPitch = median(gaps.filter((g) => g > 0));

  const rows: string[][] = [];
  let prevLine: RawLine | null = headerCount > 0 ? (lines[headerCount - 1] as RawLine) : null;
  // Track which row the last continuation was merged into, so a multi-line wrap that straddles
  // an intervening data row still lands on the correct target.
  let lastMergeTarget: string[] | null = null;
  let lastMergeCols: Set<number> | null = null;
  dataLines.forEach((line, i) => {
    const cells = dataCells[i] as string[];
    const gap = prevLine ? prevLine.y - line.y : Infinity;
    const last = rows[rows.length - 1];
    const hasNumber = cells.some(isNumericCell);
    const continuation =
      last !== undefined &&
      gap <= line.size * 1.6 &&
      !hasNumber &&
      (cells[0] === "" ||
        (rowPitch !== null && gap < rowPitch * 0.75 && filled(cells) < filled(last)));

    // If this looks like a continuation AND a previous wrap was merged into an earlier row,
    // check if this line fills only the same columns as that wrap — if so, it belongs to
    // the same target row (e.g., "pending approval" after "Lease under review; renewal").
    const filledCols = new Set(cells.map((c, ci) => (c ? ci : -1)).filter((ci) => ci >= 0));
    const sameWrap =
      continuation &&
      lastMergeTarget &&
      lastMergeCols &&
      last !== lastMergeTarget &&
      filledCols.size > 0 &&
      [...filledCols].every((c) => lastMergeCols!.has(c));

    if (sameWrap && lastMergeTarget) {
      cells.forEach((c, index) => {
        if (c) lastMergeTarget![index] = join(lastMergeTarget![index] as string, c);
      });
    } else if (continuation && last) {
      cells.forEach((c, index) => {
        if (c) last[index] = join(last[index] as string, c);
      });
      lastMergeTarget = last;
      lastMergeCols = filledCols;
    } else {
      rows.push(cells);
      // Keep the merge target alive across new data rows so a second wrap fragment
      // that follows the next row still lands on the correct target. Clear it only
      // when this new row fills a column that the wrap was using (the wrap is done).
      if (lastMergeCols && [...lastMergeCols].some((c) => cells[c])) {
        lastMergeTarget = null;
        lastMergeCols = null;
      }
    }
    prevLine = line;
  });
  if (rows.length === 0) return null;

  // A blank first cell on a row with data usually means "same as the row above" (merged cell).
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r] as string[];
    const above = rows[r - 1] as string[];
    if (row[0] === "" && above[0] && row.some(isNumericCell)) row[0] = above[0];
  }

  const clean = (cells: string[]) => cells.map((c) => normalizeText(c)).join(" | ");
  const headerLine =
    headerCount > 0
      ? clean(
          bands.map((_, c) =>
            dedupeNeighbours(headerCells.map((h) => h[c] as string).filter(Boolean)).join(" "),
          ),
        ).slice(0, 300)
      : "";
  const body = rows.map(clean);
  return headerLine.replace(/[\s|]/g, "")
    ? { text: [headerLine, ...body].join("\n"), header: headerLine, bands }
    : { text: body.join("\n"), bands };
}
