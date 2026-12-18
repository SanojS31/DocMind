import type { Options } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkMath from "remark-math";
import { CITATION_MARK } from "./citation-numbers";

const MARKS = new RegExp(CITATION_MARK, "g");
const CODE = /(```[\s\S]*?(?:```|$)|`[^`\n]+`)/;
/** "$5 million and $" in "$5 million and $x$" is money, not a formula. */
const MONEY = /^\d[\d.,]*\s*[A-Za-z]{2,}/;

/** Citations inside a formula would break it, so they move behind it. */
const formula = (tex: string) => {
  const marks = (tex.match(MARKS) ?? []).join("");
  return `$$${tex.replace(MARKS, "").trim()}$$${marks}`;
};

/**
 * Writes every formula the model may produce (\(x\), \[x\], $x$, $$x$$) as $$x$$, the one form
 * remark-math is set up to read. A single $ only counts when it hugs its content and no digit follows
 * the closing one, so prices stay prices.
 */
function normalizeMath(text: string): string {
  return text
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, tex: string) => formula(tex))
    .replace(/\\\((.+?)\\\)/g, (_, tex: string) => formula(tex))
    .replace(/(?<![\\$\w])\$(?=[^\s$])([^$\n]*[^\s$\\])\$(?![\d$])/g, (match, tex: string) =>
      MONEY.test(tex) ? match : formula(tex),
    )
    .replace(/^([ \t]*)\$\$([^$\n]+)\$\$[ \t]*$/gm, "$1$$$$\n$1$2\n$1$$$$");
}

/** Turns an answer, with citation marks from `placeCitations`, into the markdown to render. */
export function prepareAnswer(text: string): string {
  return text
    .split(CODE)
    .map((part, i) => (i % 2 ? part : normalizeMath(part).replace(/^(\s*)•\s+/gm, "$1- ")))
    .join("")
    .replace(MARKS, " $&"); // a mark that touches "**" would keep it from closing
}

interface Node {
  type: string;
  value?: string;
  children?: Node[];
  data?: unknown;
}

const citation = (numbers: string): Node => ({
  type: "citation",
  data: {
    hName: "sup",
    hProperties: { dataNumbers: numbers },
    hChildren: [{ type: "text", value: `[${numbers}]` }],
  },
});

/** Remark plugin: citation marks become <sup data-numbers="1,2">[1,2]</sup>. */
function remarkCitations() {
  const split = (node: Node): Node[] => {
    const value = node.value ?? "";
    if (node.type === "inlineCode" || node.type === "code") {
      const marks = [...value.matchAll(MARKS)].map((m) => citation(m[1] as string));
      if (marks.length === 0) return [node];
      const code = { ...node, value: value.replace(/\s*\uE000[\d,]+\uE001/g, "") };
      return node.type === "code"
        ? [code, { type: "paragraph", children: marks }]
        : [code, ...marks];
    }
    if (node.type === "text") {
      // The capture group puts the numbers at every odd position.
      return value
        .split(new RegExp(`\\s*${CITATION_MARK.source}`))
        .map((part, i) => (i % 2 ? citation(part) : { type: "text", value: part }))
        .filter((part) => part.value !== "");
    }
    if (node.children) node.children = node.children.flatMap(split);
    return [node];
  };
  return (tree: Node) => {
    split(tree);
  };
}

/**
 * Markdown settings for answers. HTML stays plain text. Links and images are not rendered: an
 * instruction hidden in a document could use them to send what the model read to another site.
 */
export const ANSWER_MARKDOWN = {
  remarkPlugins: [[remarkMath, { singleDollarTextMath: false }], remarkCitations],
  rehypePlugins: [[rehypeKatex, { errorColor: "inherit", strict: "ignore" }]],
  disallowedElements: ["a", "img"],
  unwrapDisallowed: true,
} satisfies Options;
