import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import { describe, expect, it } from "vitest";
import { ANSWER_MARKDOWN, prepareAnswer } from "../src/lib/answer-markdown";
import { numberCitations, placeCitations } from "../src/lib/citation-numbers";

const citations = numberCitations(
  [1, 2].map((index) => ({
    index,
    chunkId: `c${index}`,
    documentId: "d",
    page: 1,
    quote: `quote ${index}`,
  })),
);

const render = (text: string) =>
  renderToStaticMarkup(
    createElement(Markdown, {
      ...ANSWER_MARKDOWN,
      children: prepareAnswer(placeCitations(text, citations)),
    }),
  );
/** The LaTeX of every formula that was rendered. */
const formulas = (text: string) =>
  [...render(text).matchAll(/<annotation encoding="application\/x-tex">(.*?)<\/annotation>/gs)].map(
    (m) => m[1],
  );
const cite = (numbers: string) => `<sup data-numbers="${numbers}">[${numbers}]</sup>`;

describe("citations in markdown", () => {
  it("renders neighbouring citations as one group", () => {
    expect(render("It is so [1][2].")).toBe(`<p>It is so${cite("1,2")}.</p>`);
  });

  it("keeps bold text bold when a citation touches it", () => {
    expect(render("**Score:**[1] 8")).toBe(`<p><strong>Score:</strong>${cite("1")} 8</p>`);
    expect(render("**8 heads [1]**")).toBe(`<p><strong>8 heads${cite("1")}</strong></p>`);
  });

  it("puts citations inside code or a formula behind it", () => {
    expect(render("Run `go [1]` now")).toBe(`<p>Run <code>go</code>${cite("1")} now</p>`);
    const html = render("Uses $h = 8 [1]$ heads");
    expect(html).toContain(cite("1"));
    expect(html).not.toMatch(/[\uE000\uE001]/);
    expect(formulas("Uses $h = 8 [1]$ heads")).toEqual(["h = 8"]);
  });
});

describe("markdown", () => {
  it("renders lists, including bullet characters", () => {
    expect(render("• one\n• two [1]")).toBe(`<ul>\n<li>one</li>\n<li>two${cite("1")}</li>\n</ul>`);
  });

  it("never renders HTML, links or images from an answer", () => {
    const html = render('<pad> <img src="x"> ![a](http://evil.test/?q=1) [text](http://evil.test)');
    expect(html).toContain("&lt;pad&gt;");
    expect(html).toContain("text");
    expect(html).not.toMatch(/<img|<a |evil\.test/);
  });
});

describe("formulas", () => {
  it.each([
    ["$d_k = 64$", "d_k = 64"],
    ["\\(d_k = 64\\)", "d_k = 64"],
    ["$$d_k = 64$$", "d_k = 64"],
    ["\\[d_k = 64\\]", "d_k = 64"],
  ])("renders %s inside a sentence", (written, tex) => {
    expect(formulas(`We use ${written} here`)).toEqual([tex]);
  });

  it("shows a formula on its own line as a block", () => {
    expect(render("So:\n\n$$x^2$$\n\nDone")).toContain("katex-display");
    expect(render("So:\n\\[\nx^2\n\\]\nDone")).toContain("katex");
  });

  it("leaves prices alone", () => {
    for (const text of [
      "It grew from $5 million to $10 million.",
      "Either $5-$10 or $20.",
      "Costs $5 million (in US$) today",
    ]) {
      expect(render(text)).toBe(`<p>${text}</p>`);
    }
    expect(formulas("It costs $5 and $x$ is free")).toEqual(["x"]);
  });

  it("leaves code alone and survives broken LaTeX", () => {
    expect(render("`$a$`")).toBe("<p><code>$a$</code></p>");
    expect(render("Bad $\\frac{1$ here")).toContain("here");
  });
});
