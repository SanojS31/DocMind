import { createContext, Fragment, useContext, useMemo } from "react";
import Markdown, { type Components } from "react-markdown";
import { ANSWER_MARKDOWN, prepareAnswer } from "@/lib/answer-markdown";
import { placeCitations, type NumberedCitation } from "@/lib/citation-numbers";

interface CitationContext {
  citations: NumberedCitation[];
  onCite: (citation: NumberedCitation) => void;
}

interface AnswerTextProps extends CitationContext {
  text: string;
}

const Citations = createContext<CitationContext>({ citations: [], onCite: () => {} });

function CitationNumber({ number }: { number: number }) {
  const { citations, onCite } = useContext(Citations);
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
}

const Heading: Components["h1"] = ({ children }) => <p className="font-semibold">{children}</p>;

// Defined once: new component functions on every render would remount the citation buttons.
const components: Components = {
  h1: Heading,
  h2: Heading,
  h3: Heading,
  h4: Heading,
  h5: Heading,
  h6: Heading,
  p: ({ children }) => <p className="whitespace-pre-line">{children}</p>,
  ul: ({ children }) => <ul className="list-disc space-y-1 pl-5">{children}</ul>,
  ol: ({ children, start }) => (
    <ol start={start} className="list-decimal space-y-1 pl-5">
      {children}
    </ol>
  ),
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  pre: ({ children }) => <pre className="overflow-x-auto text-[13px]">{children}</pre>,
  sup: ({ node }) => (
    <sup className="pl-0.5 text-[10px] leading-none text-neutral-500">
      [
      {String(node?.properties.dataNumbers)
        .split(",")
        .map((number, i) => (
          <Fragment key={number}>
            {i > 0 && ","}
            <CitationNumber number={Number(number)} />
          </Fragment>
        ))}
      ]
    </sup>
  ),
};

/**
 * Renders an answer's markdown and formulas as React elements, so text from a document can never
 * become HTML, and turns verified citations into numbered buttons.
 */
export function AnswerText({ text, citations, onCite }: AnswerTextProps) {
  const context = useMemo(() => ({ citations, onCite }), [citations, onCite]);
  const markdown = useMemo(() => prepareAnswer(placeCitations(text, citations)), [text, citations]);
  return (
    <Citations value={context}>
      <div className="answer space-y-2">
        <Markdown {...ANSWER_MARKDOWN} components={components}>
          {markdown}
        </Markdown>
      </div>
    </Citations>
  );
}
