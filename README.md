# DocMind

Document Q&A chatbot with retrieval-augmented generation. See the implementation plan for scope,
architecture and phases. This repository is at **Phase 1: monorepo and local infrastructure**.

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
