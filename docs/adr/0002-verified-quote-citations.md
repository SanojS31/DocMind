# ADR 0002: Verified quote citations

Status: accepted

## Context

A model can attach a plausible `[2]` to a sentence source 2 never says. A reader cannot tell, and a
page number alone still leaves them searching.

## Decision

The model must follow each claim with `[[n|"exact quote"]]`. The server parses these markers as the
answer streams, holding back only an unfinished marker, and looks for the quote in source `n`. Models
do not always keep to the form, so several quotes grouped in one marker, curly quotes and missing
brackets are read too, and marker syntax that still makes no sense is removed, never shown. Case,
whitespace, markdown and typographic quotes are ignored. A match becomes `[n]` plus a `citation`
event. Anything else is removed and logged. `NOT_FOUND`, or an answer with no verified quote at all,
becomes a fixed "couldn't find a reliable answer" message.

A passage can run over a page break, so each chunk stores which part of its text is on which page, and
a citation names the page its quote starts on. Chunks indexed before that only know their first page.
The viewer corrects the label when it finds the quote on a neighbouring page.

## Consequences

- Every citation shown is text that exists in the document, so the viewer can highlight it.
- This proves the quote is real, not that it supports the claim. Judging that needs an evaluation set.
- "No quote verified" is only known at the end, when text is already on screen. The `replace` event
  then swaps it. The alternative, buffering the whole answer, would give up streaming.
- A real passage the model misquotes is dropped, so some correct claims lose their citation.
