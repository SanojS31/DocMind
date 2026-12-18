import { Fragment, type ReactNode } from "react";
import { CITATION_MARK, placeCitations, type NumberedCitation } from "@/lib/citation-numbers";

interface AnswerTextProps {
  text: string;
  citations: NumberedCitation[];
  onCite: (citation: NumberedCitation) => void;
}

interface ListBlock {
  ordered: boolean;
  start: number;
  items: ReactNode[];
}

const MARK = new RegExp(`^\\s*${CITATION_MARK.source}$`);
const INLINE = new RegExp(`(\\*\\*.+?\\*\\*|\\s*${CITATION_MARK.source.replace(/[()]/g, "")})`);

/**
 * Renders the small part of markdown the model uses (bold, lists, headings) as React elements, so
 * text from a document can never become HTML, and turns verified citations into numbered buttons.
 */
export function AnswerText({ text, citations, onCite }: AnswerTextProps) {
  const renderNumber = (number: number) => {
    const citation = citations.find((c) => c.number === number);
    if (!citation) return number;
    return (
      <button
        type="button"
        onClick={() => onCite(citation)}
        aria-label={`Source ${number}${citation.page === null ? "" : `, page ${citation.page}`}`}
        title={`“${citation.quote}”`}
        className="cursor-pointer transition-colors duration-150 hover:text-black"
      >
        {number}
      </button>
    );
  };

  const renderInline = (line: string): ReactNode[] =>
    line.split(INLINE).map((part, i) => {
      const bold = /^\*\*(.+)\*\*$/.exec(part)?.[1];
      if (bold) {
        return (
          <strong key={i} className="font-semibold">
            {renderInline(bold)}
          </strong>
        );
      }

      const numbers = MARK.exec(part)?.[1];
      if (!numbers) return <Fragment key={i}>{part}</Fragment>;
      return (
        <sup key={i} className="pl-0.5 text-[10px] leading-none text-neutral-500">
          [
          {numbers.split(",").map((number, n) => (
            <Fragment key={number}>
              {n > 0 && ","}
              {renderNumber(Number(number))}
            </Fragment>
          ))}
          ]
        </sup>
      );
    });

  const blocks: ReactNode[] = [];
  const addList = ({ ordered, start, items }: ListBlock) => {
    const children = items.map((item, i) => <li key={i}>{item}</li>);
    blocks.push(
      ordered ? (
        <ol key={blocks.length} start={start} className="list-decimal space-y-1 pl-5">
          {children}
        </ol>
      ) : (
        <ul key={blocks.length} className="list-disc space-y-1 pl-5">
          {children}
        </ul>
      ),
    );
  };

  let list: ListBlock | null = null;
  for (const line of placeCitations(text, citations).split("\n")) {
    if (!line.trim()) continue;

    const item = /^\s*(?:[-*•]|(\d{1,3})[.)])\s+(.*)$/.exec(line);
    if (item) {
      const ordered = item[1] !== undefined;
      if (list && list.ordered !== ordered) {
        addList(list);
        list = null;
      }
      list ??= { ordered, start: Number(item[1] ?? 1), items: [] };
      list.items.push(renderInline(item[2] ?? ""));
      continue;
    }

    if (list) addList(list);
    list = null;
    const heading = /^#{1,6}\s+(.*)$/.exec(line)?.[1];
    blocks.push(
      <p key={blocks.length} className={heading ? "font-semibold" : undefined}>
        {renderInline(heading ?? line)}
      </p>,
    );
  }
  if (list) addList(list);

  return <div className="space-y-2">{blocks}</div>;
}
