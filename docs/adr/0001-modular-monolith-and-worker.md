# ADR 0001: Modular monolith plus a separate worker

Status: accepted

## Decision

Authentication, document management, chat, retrieval and AI orchestration are modules inside one API
process. Document ingestion runs in a separate worker process fed by a BullMQ queue.

## Why

Ingestion is CPU-heavy, slow and rate-limited by the embedding API, so it must not share an event
loop with live chat streams. The other modules share users, rate limits and data models, so splitting
them adds network hops and failure modes without a measured scaling benefit.

## Rejected

Separate Auth, Gateway and Chat services: no measured reason at this scale.

## Revisit when

k6 results show SSE streaming measurably degrades other API latency. Extract chat then, and record
the numbers in a new ADR.
