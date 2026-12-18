# ADR 0001: Hand-rolled RAG, no LangChain

Status: accepted

## Context

The pipeline is short: chunk, embed, search, prompt, stream. The hard parts are specific to this
product: page numbers that survive chunking, tables that keep their header row, and quotes checked
while the answer streams. A framework would cover the easy parts and hide the ones that matter.

## Decision

Write the pipeline in `packages/ai-rag` as small modules (chunker, embeddings, retriever, prompt,
citations, generator). The only AI dependency is the official `@google/genai` SDK. Embedder, retriever
and generator are interfaces, so tests pass in fakes and a provider can be replaced.

## Consequences

- Every step can be read, unit-tested without a network, and debugged without framework internals.
- Retries, batching, vector normalisation and prompt format are ours to maintain.
- Agents, tool use or many providers would need new code. Revisit if one of those becomes a goal.
