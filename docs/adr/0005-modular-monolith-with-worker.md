# ADR 0005: Modular monolith with an embedded worker

Status: accepted

## Context

Auth, documents and chat share users, limits and data models, so splitting them adds network hops for
no measured gain. Ingestion is different: slow, CPU-heavy and limited by the embedding API.

## Decision

Keep one API process, with the worker as its own package. `apps/worker` exports factories for the
ingestion worker, the cleanup worker and the janitor, and `apps/api/src/server.ts` starts them in the
API process. They communicate only through BullMQ queues and MongoDB. `apps/worker/src/main.ts` can
also run the same code as a separate process.

## Consequences

- One command and one process to run locally and to deploy.
- Work is queued, so a restart loses nothing. Each attempt has its own version number, and only a
  fully indexed version becomes searchable. The janitor re-queues documents that get stuck.
- Parsing a large PDF shares the event loop with chat streams. Concurrency defaults to 2.
- A standalone worker currently runs in addition to the embedded one: there is no switch to turn the
  embedded one off. Add it when measurements show parsing slows down chat.
