# DocMind

Document Q&A chatbot with retrieval-augmented generation. See the implementation plan for scope,
architecture and phases. This repository is at **Phase 2: API foundation and authentication**.

## Prerequisites

Node 22+, pnpm (via `corepack enable`), Docker Desktop.

## Quick start

```bash
cp .env.example .env      # then replace every value
pnpm install
pnpm infra:up
docker compose ps         # mongo and redis should be healthy
pnpm typecheck
```

## Phase 2: running the API

1. Add a signing secret to your `.env` (see `.env.example`):
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
   Paste the output as `JWT_ACCESS_SECRET=...`.
2. Start the services you need: `docker compose up -d mongo redis`
3. Run the API: `pnpm dev:api` (listens on http://127.0.0.1:4000)
4. Run the tests: `pnpm test:unit` (no services needed) and `pnpm test:int` (needs Mongo and Redis up)

### Endpoints (`/api/v1`)

| Method | Path             | Notes                                    |
| ------ | ---------------- | ---------------------------------------- |
| GET    | `/health`        | liveness                                 |
| GET    | `/ready`         | checks MongoDB and Redis                 |
| POST   | `/auth/register` | `{ email, password }`, signs the user in |
| POST   | `/auth/login`    | `{ email, password }`                    |
| POST   | `/auth/refresh`  | needs the `x-csrf-token` header          |
| POST   | `/auth/logout`   | needs the `x-csrf-token` header          |
| GET    | `/auth/me`       | needs the access cookie                  |

Errors always look like `{ "error": { "code", "message", "requestId", "details?" } }`.
Design notes and known limitations: `docs/adr/0003-cookie-sessions-with-rotating-refresh-tokens.md`.

### Chat stream (`POST /api/v1/chat`)

Send `{ documentId, question }`; the answer comes back as server-sent events. Types and details are in
`packages/shared/src/chat.ts`.

| Event      | Data                                                           | Notes                                                           |
| ---------- | -------------------------------------------------------------- | --------------------------------------------------------------- |
| `chunk`    | `{ text }`                                                     | append to the answer; verified citations appear as `[n]`        |
| `citation` | `{ index, chunkId, documentId, page, sectionTitle?, quote }`   | a quote the server found word for word in source `index`        |
| `replace`  | `{ text }`                                                     | discard the answer so far: none of its quotes could be verified |
| `error`    | `{ message }`                                                  | safe to show to the user                                        |
| `done`     | `{ citations: [{ page, sectionTitle?, indexes, quotes, … }] }` | always last; grouped by page, empty when there is no answer     |

`page` is `null` for formats without pages (DOCX, TXT).
