import { describe, expect, it } from "vitest";
import type { Block } from "@docmind/shared";
import { DEFAULT_PARSE_LIMITS } from "../src/limits.js";
import { parsePdf } from "../src/pdf.js";
import { buildPdf, prose, rightAt, tableRow, type PdfLine } from "./pdf-fixture.js";

const XS = [72, 170, 290, 370, 450];
const parse = (pages: PdfLine[][]) => parsePdf(buildPdf(pages), DEFAULT_PARSE_LIMITS);
const tables = (blocks: Block[]) => blocks.filter((b) => b.type === "table");
const firstTable = (blocks: Block[]): Block => {
  const table = tables(blocks)[0];
  if (!table) throw new Error("no table was detected");
  return table;
};

const register = (rows: string[][]): PdfLine[] => [
  tableRow(["Branch", "Manager", "Staff", "Status", "Remarks"], XS, { gapBefore: 6 }),
  ...rows.map((r) => tableRow(r, XS)),
];

describe("PDF tables", () => {
  it("turns aligned columns into rows of cells and keeps the header", async () => {
    const parsed = await parse([
      register([
        ["BR-101", "Manager 101", "14", "Open", "Flagship"],
        ["BR-102", "Manager 102", "9", "Closed", "Renovating"],
      ]),
    ]);
    const table = firstTable(parsed.blocks);
    expect(tables(parsed.blocks)).toHaveLength(1);
    expect(table.header).toBe("Branch | Manager | Staff | Status | Remarks");
    expect(table.text.split("\n")).toEqual([
      "Branch | Manager | Staff | Status | Remarks",
      "BR-101 | Manager 101 | 14 | Open | Flagship",
      "BR-102 | Manager 102 | 9 | Closed | Renovating",
    ]);
  });

  it("keeps blank cells in place instead of sliding values into the wrong column", async () => {
    const parsed = await parse([
      register([
        ["BR-104", "Manager 104", "20", "", ""],
        ["BR-105", "Manager 105", "7", "Open", "New"],
        ["BR-106", "Manager 106", "", "Open", ""],
      ]),
    ]);
    const lines = firstTable(parsed.blocks).text.split("\n");
    expect(lines[1]).toBe("BR-104 | Manager 104 | 20 |  | ");
    expect(lines[3]).toBe("BR-106 | Manager 106 |  | Open | ");
  });

  it("combines a two-level header with merged labels over their columns", async () => {
    const edges = [330, 400, 470, 540];
    const num = (values: string[]) =>
      ({
        text: "",
        cells: values.map((v, i) => ({ text: v, x: rightAt(v, edges[i] as number) })),
      }) satisfies PdfLine;
    const parsed = await parse([
      [
        {
          text: "",
          cells: [
            { text: "Region", x: 72 },
            { text: "FY 2025", x: 338 },
            { text: "FY 2026", x: 480 },
          ],
        },
        num(["Revenue", "Profit", "Revenue", "Profit"]),
        {
          text: "",
          cells: [{ text: "North", x: 72 }, ...num(["1,200", "210", "1,340", "250"]).cells],
        },
        {
          text: "",
          cells: [{ text: "South", x: 72 }, ...num(["1,540", "300", "1,610", "330"]).cells],
        },
      ],
    ]);
    const table = firstTable(parsed.blocks);
    expect(table.header).toBe(
      "Region | FY 2025 Revenue | FY 2025 Profit | FY 2026 Revenue | FY 2026 Profit",
    );
    expect(table.text.split("\n").slice(1)).toEqual([
      "North | 1,200 | 210 | 1,340 | 250",
      "South | 1,540 | 300 | 1,610 | 330",
    ]);
  });

  it("joins a wrapped cell to the row it belongs to", async () => {
    const parsed = await parse([
      register([
        ["BR-101", "Manager 101", "14", "Open", "Flagship"],
        ["BR-102", "Manager 102", "9", "Closed", "Closed in March"],
        ["", "", "", "", "for renovation"],
        ["BR-103", "Manager 103", "5", "Open", "New"],
      ]),
    ]);
    const lines = firstTable(parsed.blocks).text.split("\n");
    expect(lines).toHaveLength(4);
    expect(lines[2]).toBe("BR-102 | Manager 102 | 9 | Closed | Closed in March for renovation");
  });

  it("fills a blank first cell on a row with data from the row above (merged cells)", async () => {
    const parsed = await parse([
      [
        ...prose(2, "context"),
        tableRow(["Region", "Q1", "Q2"], [72, 250, 350], { gapBefore: 14 }),
        tableRow(["North", "100", "110"], [72, 250, 350]),
        tableRow(["", "90", "95"], [72, 250, 350]),
      ],
    ]);
    const lines = firstTable(parsed.blocks).text.split("\n");
    expect(lines[2]).toBe("North | 90 | 95");
  });

  it("carries the header over a page break and drops a repeated header", async () => {
    const parsed = await parse([
      register([["BR-101", "Manager 101", "14", "Open", "A"]]),
      register([["BR-102", "Manager 102", "9", "Closed", "B"]]), // header repeated on page 2
      [tableRow(["BR-103", "Manager 103", "5", "Open", "C"], XS)], // no header at all on page 3
    ]);
    const found = tables(parsed.blocks);
    expect(found).toHaveLength(3);
    const header = "Branch | Manager | Staff | Status | Remarks";
    expect(found.map((t) => t.header)).toEqual([header, header, header]);
    expect(found[1]?.text).toBe("BR-102 | Manager 102 | 9 | Closed | B"); // repeated header removed
    expect(found[2]?.text).toBe("BR-103 | Manager 103 | 5 | Open | C");
  });

  it("leaves prose around the table alone and does not treat a single line as a table", async () => {
    const parsed = await parse([
      [
        ...prose(2, "intro"),
        tableRow(["Invoice date", "5 January"], [72, 300], { gapBefore: 12 }), // one two-part line only
        ...register([["BR-101", "Manager 101", "14", "Open", "A"]]).map((l, i) => ({
          ...l,
          gapBefore: i === 0 ? 30 : l.gapBefore,
        })),
        { ...prose(1, "after")[0]!, gapBefore: 40 },
      ],
    ]);
    expect(tables(parsed.blocks)).toHaveLength(1);
    const text = parsed.blocks.map((b) => b.text).join("\n");
    expect(text).toContain("the intro paragraph");
    expect(text).toContain("the after paragraph");
    expect(text).toContain("Invoice date 5 January");
  });

  it("does not mistake two columns of long prose for a table", async () => {
    const long = (n: number) =>
      `Column text number ${n} that goes on for quite a while to look like prose.`;
    const parsed = await parse([
      [1, 2, 3].map((n) => tableRow([long(n), long(n + 10)], [72, 330])),
    ]);
    expect(tables(parsed.blocks)).toHaveLength(0);
  });

  it("keeps a table intact when a wrapped status cell is wider than other cells", async () => {
    // The wrapped line "Lease under review; renewal" extends past the normal right edge,
    // but its x0 aligns with the Status column — it must not break the table.
    const xs = [72, 170, 270, 340];
    const header = tableRow(["Branch", "Manager", "Staff", "Status"], xs, { gapBefore: 6 });
    const parsed = await parse([
      [
        header,
        tableRow(["BR-001", "Manager 1", "14", "Open"], xs),
        tableRow(["BR-002", "Manager 2", "9", "Open"], xs),
        // Wrapped status: first part at the Status column x, but wider than "Open"
        { text: "", cells: [{ text: "Lease under review; renewal", x: 340 }] },
        // Second wrapped part
        { text: "", cells: [{ text: "pending approval", x: 340 }] },
        tableRow(["BR-003", "Manager 3", "5", "Open"], xs),
      ],
    ]);
    const found = tables(parsed.blocks);
    expect(found).toHaveLength(1);
    expect(found[0]!.header).toBe("Branch | Manager | Staff | Status");
    const lines = found[0]!.text.split("\n");
    // The wrapped text must land in the correct row (BR-002) as one value
    const br002 = lines.find((l) => l.includes("BR-002"));
    expect(br002).toContain("Lease under review; renewal pending approval");
    // All three data rows present
    expect(lines.filter((l) => /BR-\d{3}/.test(l))).toHaveLength(3);
  });

  it("includes a vertically-centred header label that appears as a single-segment line before the table", async () => {
    // "Region" sits between the two header rows in the PDF item stream but at a y between them.
    // linesFromItems emits it as its own single-segment line before "FY 2025 | FY 2026".
    // findTableRegions must pull it into the table so it appears in the header.
    const edges = [330, 400, 470, 540];
    const num = (values: string[]) =>
      ({
        text: "",
        cells: values.map((v, i) => ({ text: v, x: rightAt(v, edges[i] as number) })),
      }) satisfies PdfLine;
    const parsed = await parse([
      [
        // "Region" arrives first (lower y) as a single-segment line
        { text: "Region", cells: [{ text: "Region", x: 72 }] },
        // Then the two header lines
        {
          text: "",
          cells: [
            { text: "FY 2025", x: 338 },
            { text: "FY 2026", x: 480 },
          ],
        },
        num(["Revenue", "Profit", "Revenue", "Profit"]),
        {
          text: "",
          cells: [{ text: "North", x: 72 }, ...num(["1,200", "210", "1,340", "250"]).cells],
        },
        {
          text: "",
          cells: [{ text: "South", x: 72 }, ...num(["1,540", "300", "1,610", "330"]).cells],
        },
      ],
    ]);
    const table = firstTable(parsed.blocks);
    expect(table.header).toBe(
      "Region | FY 2025 Revenue | FY 2025 Profit | FY 2026 Revenue | FY 2026 Profit",
    );
    // No separate "Region" paragraph
    expect(parsed.blocks.filter((b) => b.type === "paragraph" && b.text === "Region")).toHaveLength(
      0,
    );
  });

  it("attaches a multi-line wrap that straddles an intervening row to the correct target", async () => {
    const xs = [72, 170, 270, 340];
    const header = tableRow(["Branch", "Manager", "Staff", "Status"], xs, { gapBefore: 6 });
    // Real pattern: BR-008 row (no status cell), then "Lease under review; renewal" (wrap line 1
    // of BR-008's status), then BR-009 row (no status), then "pending approval" (wrap line 2 of
    // BR-008's status). Both wrap lines must land on BR-008.
    const parsed = await parse([
      [
        header,
        tableRow(["BR-007", "Manager 7", "8", "Open"], xs),
        tableRow(["BR-008", "Manager 8", "15", ""], xs),
        { text: "", cells: [{ text: "Lease under review; renewal", x: 340 }] },
        tableRow(["BR-009", "Manager 9", "22", ""], xs),
        { text: "", cells: [{ text: "pending approval", x: 340 }] },
        tableRow(["BR-010", "Manager 10", "6", "Open"], xs),
      ],
    ]);
    const found = tables(parsed.blocks);
    expect(found).toHaveLength(1);
    const lines = found[0]!.text.split("\n");
    const br008 = lines.find((l) => l.includes("BR-008"));
    const br009 = lines.find((l) => l.includes("BR-009"));
    // The full wrapped text must be on BR-008, not BR-009
    expect(br008).toContain("Lease under review; renewal pending approval");
    expect(br009).not.toContain("pending");
    expect(lines.filter((l) => /BR-\d{3}/.test(l))).toHaveLength(4);
  });
});

/**
 * A made-up report laid out like the real files that broke the parser: a two-level header with a label
 * centred between its rows, and a register over several pages where a long remark wraps above and below
 * the middle of its row and other remarks are blank.
 */
const BRANCHES = 180;
// No page starts with a wrapped remark: the parser does not join one on the first row of a page yet.
const ROWS_PER_PAGE = 32;
const LEASE = "Lease under review; renewal pending approval";
const remarkFor = (n: number) => (n % 9 === 0 ? LEASE : n % 4 === 0 ? "" : "Open");

function messyReport(): PdfLine[][] {
  const row = (cells: NonNullable<PdfLine["cells"]>, gapBefore = 4): PdfLine => ({
    text: "",
    size: 10,
    gapBefore,
    cells,
  });
  const figures = [193, 237, 289, 327, 379];
  const figureRow = (values: string[]) =>
    row(values.map((text, i) => ({ text, x: figures[i] as number })));
  const summary: PdfLine[] = [
    { text: "Annual summary of a made-up company", size: 18 },
    row(
      [
        { text: "Region", x: 193, dy: -9 },
        { text: "FY 2025", x: 237 },
        { text: "FY 2026", x: 327 },
      ],
      12,
    ),
    row(
      ["Revenue", "Profit", "Revenue", "Profit"].map((text, i) => ({ text, x: figures[i + 1]! })),
    ),
    figureRow(["North", "420.5", "38.2", "465.0", "41.7"]),
    figureRow(["South", "388.0", "(12.4)", "402.3", "9.8*"]),
    figureRow(["East", "150.2", "-", "171.9", "(3.1)"]),
    { text: "Brackets mean a loss. A dash means not reported.", size: 10, gapBefore: 12 },
  ];

  const xs = [134, 194, 284, 324];
  const branches = Array.from({ length: BRANCHES }, (_, i) => {
    const n = i + 1;
    const cells = [`BR-${String(n).padStart(3, "0")}`, `Manager ${n}`, String(5 + (n % 23))].map(
      (text, c) => ({ text, x: xs[c]! }),
    );
    const remark = remarkFor(n);
    if (remark !== LEASE) return row(remark ? [...cells, { text: remark, x: xs[3]! }] : cells);
    return row(
      [
        ...cells,
        { text: "Lease under review; renewal", x: xs[3]!, dy: 6 },
        { text: "pending approval", x: xs[3]!, dy: -6 },
      ],
      10,
    );
  });

  const pages = [summary];
  for (let i = 0; i < branches.length; i += ROWS_PER_PAGE) {
    pages.push(branches.slice(i, i + ROWS_PER_PAGE));
  }
  pages[1]!.unshift(
    { text: "Branch register", size: 14 },
    row(
      ["Branch", "Manager", "Staff", "Remarks"].map((text, i) => ({ text, x: xs[i]! })),
      8,
    ),
  );
  return pages;
}

describe("PDF report with messy tables", () => {
  it("keeps every row of a long register whole, in order and with its own remark", async () => {
    const parsed = await parse(messyReport());
    const [summary, ...register] = tables(parsed.blocks);

    expect(summary?.header).toBe("Region | FY 2025 Revenue | Profit | FY 2026 Revenue | Profit");
    expect(summary?.text.split("\n").slice(1)).toEqual([
      "North | 420.5 | 38.2 | 465.0 | 41.7",
      "South | 388.0 | (12.4) | 402.3 | 9.8*",
      "East | 150.2 | - | 171.9 | (3.1)",
    ]);

    expect(register).toHaveLength(Math.ceil(BRANCHES / ROWS_PER_PAGE));
    for (const table of register) expect(table.header).toBe("Branch | Manager | Staff | Remarks");
    const rows = register.flatMap((t) => t.text.split("\n")).filter((l) => l.startsWith("BR-"));
    expect(rows).toEqual(
      Array.from({ length: BRANCHES }, (_, i) => {
        const n = i + 1;
        return `BR-${String(n).padStart(3, "0")} | Manager ${n} | ${5 + (n % 23)} | ${remarkFor(n)}`;
      }),
    );

    const loose = parsed.blocks.filter((b) => b.type !== "table").map((b) => b.text);
    expect(loose).toEqual([
      "Annual summary of a made-up company",
      "Brackets mean a loss. A dash means not reported.",
      "Branch register",
    ]);
  });
});
