# ADR 0003: Dense retrieval first

Status: accepted

## Context

Hybrid search (BM25 plus vectors, merged with reciprocal rank fusion) often beats dense search on
names, codes and exact numbers. It also adds a second index and more to tune, and without a baseline
there is no way to show that it helped here.

## Decision

Start with dense vectors only: `gemini-embedding-001` at 768 dimensions, cosine distance, top 5 chunks,
filtered by user, document and index version. Each chunk is embedded together with its section path.
Add BM25 and RRF only after an evaluation set gives a baseline to compare against.

## Consequences

- One index to keep consistent, and one embedding call per question.
- Questions about rare identifiers may miss the right chunk. The answer is then "couldn't find", not
  an invented one (ADR 0002).
- The evaluation does not exist yet: `apps/evaluator` is a placeholder. It comes before any tuning.
- The collection name contains the model and dimensions, so changing either starts a clean index.
