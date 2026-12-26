# Krikbuzz Live

A production-minded, mobile-first, real-time cricket match centre built with a scalable TypeScript monorepo.

> **Note:** The always-live `demo` fixture (`India vs Australia (Demo)`) is simulated data, clearly labeled in the UI and API.

## Architecture Overview

- **`apps/web`** — Next.js (App Router) + React + TypeScript + Tailwind CSS (feature-sliced architecture).
- **`apps/api`** — Stateless Express REST API + `/ws` replay-before-live WebSocket gateway.
- **`apps/worker`** — Standalone background process running the leader-locked `demo` simulator, transactional outbox relay, over settlement, and async AI commentary worker.
- **`packages/domain`** — Pure cricket rules (legal balls, overs formatting, run rate, prediction scoring, replay cursor logic).
- **`packages/contracts`** — Shared Zod validation schemas, REST DTOs, and WebSocket event envelopes.
- **`packages/database`** — PostgreSQL pool, idempotent SQL migrations, and seed scripts.
- **`packages/redis`** — Redis Pub/Sub event bus and rolling-window rate limiter with graceful local fallback.
- **`packages/ai`** — Provider adapter (`gemini`, `groq`, `openrouter`, or deterministic fallback), ball-only commentary, chat moderation, and grounded Ask-the-Match verifier.
- **`packages/match-engine`** — Shared simulator engine, `cycle_number`-aware over settlement, transactional outbox relay, and async AI commentary worker.

## Quick Start (Docker Compose)

```bash
cp .env.example .env
# Edit .env and set JWT_SECRET and ADMIN_PASSWORD
docker compose up --build
```

- Web UI: http://localhost:3000 (live match centre: http://localhost:3000/match/demo)
- API Health: http://localhost:4000/api/health
- WebSocket: `ws://localhost:4000/ws?matchId=demo&since=0`

## Quick Start (Local Development)

Prerequisites: Node.js `>= 20`, PostgreSQL `>= 15`, optional Redis `>= 7`.

```bash
cp .env.example .env
npm install
npm run build
npm run db:migrate
npm run db:seed
npm run dev:api    # runs with EMBED_WORKER=true by default in dev
npm run dev:web
```

To run the background worker separately (production topology):
```bash
EMBED_WORKER=false npm run dev:api
npm run dev:worker
```

## Admin Account

Public signup **always** creates a `fan`. Seed an admin safely by setting `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env` before running `npm run db:seed` or starting the API.

## Verification

```powershell
# Lint, build, typecheck
npm run lint
npm run build:backend
npm run typecheck --workspace=@krikbuzz/web

# Full live test suite (isolated krikbuzz_test DB + Redis)
$env:TEST_DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5433/krikbuzz_test"
$env:TEST_REDIS_URL="redis://127.0.0.1:6379"
npm test

# 50-client WebSocket load test (20 genuine new live balls per client)
npm run test:load

# Playwright E2E tests (requires live web :3000 + api :4000)
npx playwright install chromium
npm run test:e2e
```

See [docs/prd.md](docs/prd.md), [docs/ROADMAP.md](docs/ROADMAP.md), [docs/implementation_plan.md](docs/implementation_plan.md), [docs/architecture.md](docs/architecture.md), [docs/api.md](docs/api.md), [docs/testing.md](docs/testing.md), [docs/deployment.md](docs/deployment.md), [docs/ai-safety.md](docs/ai-safety.md), [docs/secrets-management.md](docs/secrets-management.md), [docs/AGENTS.md](docs/AGENTS.md), and [docs/SKILLS.md](docs/SKILLS.md).
