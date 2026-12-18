/** Builds small but real PDF files for tests, so no binary fixtures need to be committed. */
export interface PdfLine {
  text: string;
  size?: number;
  /**
   * Table-style line: several pieces of text at exact horizontal positions, optionally moved up by `dy`
   * points or turned to read upwards. Replaces `text`.
   */
  cells?: { text: string; x: number; dy?: number; sideways?: boolean }[];
  /** Extra vertical space before this line, in points. */
  gapBefore?: number;
}

const escapePdf = (s: string) =>
  s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

export function buildPdf(pages: PdfLine[][]): Buffer {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body);

  // 1 = catalog, 2 = pages, 3 = font, then one page object and one content stream per page.
  add("<< /Type /Catalog /Pages 2 0 R >>");
  const firstPage = 4;
  const kids = pages.map((_, i) => `${firstPage + i * 2} 0 R`).join(" ");
  add(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");

  pages.forEach((lines, i) => {
    const content = `${firstPage + i * 2 + 1} 0 R`;
    add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${content} >>`,
    );
    let y = 740;
    const ops: string[] = [];
    for (const line of lines) {
      const size = line.size ?? 11;
      y -= (line.gapBefore ?? 0) + size * 1.4;
      const pieces: NonNullable<PdfLine["cells"]> = line.cells ?? [{ text: line.text, x: 72 }];
      for (const piece of pieces) {
        ops.push(
          `BT /F1 ${size} Tf ${piece.sideways ? "0 1 -1 0" : "1 0 0 1"} ${piece.x.toFixed(1)} ${(y + (piece.dy ?? 0)).toFixed(1)} Tm (${escapePdf(piece.text)}) Tj ET`,
        );
      }
    }
    const stream = ops.join("\n");
    add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });

  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

/** Lines of body text that look like a normal paragraph of prose. `tag` makes the text unique per page. */
export const prose = (n: number, tag = "sample"): PdfLine[] =>
  Array.from({ length: n }, (_, i) => ({
    text: `This is sentence ${i + 1} of the ${tag} paragraph and it carries enough words to count.`,
  }));

/** A table row with left-aligned cells starting at the given x positions. */
export const tableRow = (cells: string[], xs: number[], extra: Partial<PdfLine> = {}): PdfLine => ({
  text: "",
  cells: cells.flatMap((text, i) => (text ? [{ text, x: xs[i] as number }] : [])),
  ...extra,
});

/** Position that right-aligns `text` at `edge` (Helvetica digits are about 0.556 em wide). */
export const rightAt = (text: string, edge: number, size = 11): number =>
  edge - text.length * size * 0.556;
