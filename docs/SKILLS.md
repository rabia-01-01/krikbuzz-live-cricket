# SKILLS.md — Krikbuzz Live Agent Skills & Task Workflows

> **Purpose:** Reusable, task-specific engineering skills and execution playbooks for **Krikbuzz Live**.
> Read [AGENTS.md](AGENTS.md) first for project-wide rules and precedence; use this file for step-by-step **how-to** workflows grounded in [docs/project_overview.md](project_overview.md), [docs/implementation_plan.md](implementation_plan.md), [db.sql](../db.sql), and [docs/prd.md](prd.md).

---

## How to Use This File

1. Pick the skill(s) matching the task.
2. Inspect the listed **Required Context** files before editing.
3. Follow the **Step-by-Step Workflow** inside the documented layer boundary (`apps/web`, `apps/api`, `apps/worker`, `packages/*`).
4. Verify with the skill's **Expected Output** and run the smallest relevant build/test commands.
5. Never invent endpoints, tables, technologies, or business rules outside the source-of-truth docs.

---

## Skill 1 — Full-Stack Feature Development (Next.js, React, TypeScript, Node.js)

- **Purpose:** Deliver an end-to-end vertical slice across shared contracts, database, API, worker (if needed), and web UI without layer drift.
- **When to Use:** Adding or extending a user-facing feature that touches both backend and frontend.
- **Required Context:** `packages/contracts/src/index.ts`, `apps/api/src/app.ts`, `apps/web/src/lib/types.ts`, `apps/web/src/app/match/[id]/page.tsx`, relevant `docs/prd.md` section.
- **Step-by-Step Workflow:**
  1. Confirm the requirement exists in `docs/project_overview.md` and `docs/prd.md` (and matches `docs/api.md`).
  2. Define or update Zod schemas and DTOs in `packages/contracts/src/index.ts` first.
  3. Put pure business calculations in `packages/domain/src/`.
  4. Put SQL/repository helpers in `packages/database/src/repositories/`.
  5. Wire thin HTTP routes in `apps/api/src/modules/<feature>/router.ts` (split `service` / `repository` / `intent` as modules grow).
  6. Re-export and consume DTOs in `apps/web/src/lib/types.ts` and the matching `apps/web/src/features/<feature>/` component.
  7. Build affected workspaces (`npm run build:backend`, `npm run typecheck --workspace=@krikbuzz/web`) and run `npm test`.
- **Rules:**
  - `apps/*` may depend only on `packages/*`; never import between sibling apps (`apps/api` must never import `apps/worker`).
  - Never redefine REST/WS DTOs separately inside `apps/web`.
  - Keep routes in `apps/web/src/app/` thin; place feature UI/state inside `apps/web/src/features/`.
- **Expected Output:** Minimal multi-layer diff adhering to `@krikbuzz/contracts`, passing builds, and targeted tests.

---

## Skill 2 — PostgreSQL Database Design, Migrations, Queries & Optimization

- **Purpose:** Evolve schema safely while keeping `db.sql`, runtime migrations, seeds, and repositories synchronized.
- **When to Use:** Adding/altering tables, constraints, triggers, views, indexes, or optimizing replay/scorecard/leaderboard queries.
- **Required Context:** `db.sql`, `packages/database/migrations/001_initial_schema.sql`, `packages/database/migrations/002_prediction_cycle_number.sql`, `packages/database/src/migrate.ts`, `packages/database/src/seed.ts`, `packages/database/src/repositories/balls.repo.ts`.
- **Step-by-Step Workflow:**
  1. Verify the schema change against `db.sql` and `docs/project_overview.md` Section 7.
  2. Author a new numbered, idempotent SQL migration under `packages/database/migrations/00N_<name>.sql` (`IF NOT EXISTS`, guarded constraint creation).
  3. Mirror the final target schema in root `db.sql`.
  4. Update `seed.ts` only if reference data changes; keep seeds repeatable (`ON CONFLICT DO NOTHING/UPDATE`).
  5. Write parameterized queries in `packages/database/src/repositories/`; wrap multi-table mutations in `withTransaction(pool, ...)`.
  6. Check index coverage for hot paths: `(match_id, seq)` replay, `(match_id, cycle_number, innings, over_number)` over settlement, partial `outbox_events` (`WHERE published_at IS NULL`), partial `ai_jobs` (`WHERE status = 'pending'`), and `(match_id, user_id, created_at DESC)` chat rate limit.
  7. Run `npm run db:migrate` and `npm run db:seed` twice against live PostgreSQL to prove idempotency.
- **Rules:**
  - Never concatenate user input into SQL strings.
  - Use `TIMESTAMPTZ` (UTC) for all timestamps.
  - Keep `balls` immutable once committed; never reset `seq` during normal operation.
  - Never drop tables or run destructive migrations without explicit approval.
- **Expected Output:** Idempotent SQL migration, synced `db.sql`, parameterized repository query, and verified double-seed output when DB is reachable.

---

## Skill 3 — Cricket Scoring Logic, Ball Simulation & Match Engine

- **Purpose:** Preserve exact cricket math, realistic ball simulation, atomic delivery commits, and leader-locked `demo` operation.
- **When to Use:** Modifying scoring calculations, overs formatting, run rate, simulator outcomes, innings transitions, or demo cycle looping.
- **Required Context:** `packages/domain/src/scoring.ts`, `packages/domain/src/replay.ts`, `packages/match-engine/src/simulator.ts`, `packages/match-engine/src/outbox-relay.ts`.
- **Step-by-Step Workflow:**
  1. Implement/update pure calculations in `packages/domain/src/scoring.ts` using integer `legalBalls`.
  2. In `simulator.ts`, acquire PostgreSQL row lock (`SELECT * FROM matches WHERE id = $1 FOR UPDATE`) before computing `nextSeq = last_seq + 1`.
  3. Insert into `balls`, `outbox_events`, and `ai_jobs` inside the **same** database transaction.
  4. Trigger over settlement strictly when `outcome.isLegal && legalBallsAfter % 6 === 0`.
  5. On innings completion, void pending predictions for any incomplete over using the current `cycle_number`.
  6. Guard automatic `demo` ticks with `pg_try_advisory_lock` so multiple instances never emit duplicate deliveries.
  7. Use `createSeededRng(seed)` in tests for repeatable scenarios.
- **Rules:**
  - Never use floating-point overs as source of truth (`formatOvers(9)` -> `"1.3"`).
  - Wides and no-balls set `is_legal = FALSE`; byes/leg-byes are legal extras.
  - Keep `total_runs = runs_batter + runs_extras`.
  - Manual `POST /api/matches/:id/simulate` must call the exact same `simulateDeliveries()` pipeline.
  - Keep `SIMULATOR_INTERVAL_MS <= 3000` (default `2500`).
- **Expected Output:** Authoritative scoring logic, deterministic unit tests in `packages/domain`, and atomic transactional simulation path.

---

## Skill 4 — REST API Development, Validation & Authentication

- **Purpose:** Build and maintain contract-compliant, Zod-validated Express endpoints with consistent error envelopes.
- **When to Use:** Adding or updating REST routes, query parameters, request validation, or error handling.
- **Required Context:** `docs/api.md`, `packages/contracts/src/index.ts`, `apps/api/src/app.ts`, `apps/api/src/middleware/errors.ts`, `apps/api/src/modules/*/router.ts`.
- **Step-by-Step Workflow:**
  1. Confirm route path, HTTP method, auth level, and response shape in `docs/api.md`.
  2. Validate body/query/params with shared Zod schemas from `@krikbuzz/contracts`.
  3. Return errors exclusively via `sendError(res, status, code, message)` matching `{ error: { code, message } }`.
  4. Normalize `req.params.id` safely (Express 5 typings widen merged params to `string | string[]`).
  5. Delegate DB access to repositories and domain logic to `packages/domain` / `packages/match-engine`.
  6. Add/update Supertest contract tests in `apps/api/src/api.test.ts`.
- **Rules:**
  - Preserve `GET /api/health` returning exact `{ "status": "ok" }`.
  - Return exact HTTP codes: `400` validation, `401` unauthenticated, `403` forbidden, `404` not found, `409` conflict, `422` moderation block, `429` rate limit, `500` unexpected error.
  - Validate `since` as non-negative integer; never silently truncate replay history without documented pagination.
- **Expected Output:** Thin validated router, consistent error envelope, and passing Supertest contract tests.

---

## Skill 5 — JWT Security, Secrets Management & Role-Based Access Control

- **Purpose:** Protect authentication flows, enforce server-side fan/admin RBAC, and prevent secret leakage.
- **When to Use:** Editing auth routes, JWT middleware, environment validation, logging, admin endpoints, or secret-rotation procedures.
- **Required Context:** `apps/api/src/config/env.ts`, `apps/api/src/config/logger.ts`, `apps/api/src/middleware/auth.ts`, `apps/api/src/modules/auth/router.ts`, `docs/secrets-management.md`.
- **Step-by-Step Workflow:**
  1. Normalize email to lowercase and hash passwords with `bcryptjs` (`PASSWORD_HASH_ROUNDS`).
  2. Always force `role = 'fan'` during public `POST /api/auth/signup`.
  3. Protect routes with `createRequireAuth(config.jwtSecret, config.jwtPreviousSecret)` and `requireRole("admin")` for privileged routes.
  4. Validate env vars once at startup via `loadConfig()`; reject missing/short/placeholder `JWT_SECRET` in production.
  5. Emit only safe non-secret summaries (`createConfigSummary`) to logs; rely on `redactValue` to mask secrets.
  6. When rotating JWT keys, place the outgoing secret in `JWT_PREVIOUS_SECRET`, verify live traffic, then remove it after `JWT_EXPIRES_IN`.
- **Rules:**
  - Never trust client-supplied `role` or `userId`.
  - Never leak whether an email exists during login (`INVALID_CREDENTIALS`).
  - Never expose secrets through `NEXT_PUBLIC_*`, API responses, logs, screenshots, or Git.
  - Keep `.env` gitignored and `.env.example` strictly placeholders.
- **Expected Output:** Enforced server-side RBAC, redacted logs, validated startup config, and passing `env.test.ts` + `api.test.ts` checks.

---

## Skill 6 — WebSocket Real-Time Communication & Replay-Before-Live

- **Purpose:** Guarantee gap-free, strictly ordered delivery across reconnects, restarts, and slow clients.
- **When to Use:** Changing `/ws`, room subscriptions, Redis Pub/Sub wiring, outbox relay, heartbeats, backpressure, or client cursor logic.
- **Required Context:** `apps/api/src/realtime/ws-gateway.ts`, `packages/domain/src/replay.ts`, `packages/redis/src/index.ts`, `apps/web/src/lib/use-match-realtime.ts`.
- **Step-by-Step Workflow:**
  1. Register every new socket in `mode = "buffering"` **before** querying history.
  2. Subscribe to the match event bus room (`match:<id>:events`).
  3. Query persisted deliveries using shared `queryBallsSince(pool, matchId, since)` ascending.
  4. Stream replay rows in ascending `seq` order, updating `lastSentSeq`.
  5. Drain buffered live ball events using `mergeAndDedupeEvents(lastSentSeq, pending)`.
  6. Flush buffered non-ball events, then atomically flip `mode = "live"`.
  7. Maintain ping/pong heartbeats and disconnect sockets whose `bufferedAmount` exceeds `1 MB` so they resync via replay.
  8. On the client, track `lastContiguousSeq`, ignore duplicates, pause & reconnect on any gap, and fall back to REST polling after repeated WS failures.
- **Rules:**
  - Never query history first and subscribe afterward.
  - Never silently drop a ball while claiming continuity.
  - Avoid long-lived JWTs in WebSocket query strings.
- **Expected Output:** Zero gaps/reordering in replay-before-live concurrency tests and clean reconnect recovery on client.

---

## Skill 7 — Prediction Settlement & Leaderboard Management

- **Purpose:** Guarantee race-free prediction locking, exact 6-legal-ball settlement, idempotent scoring, and deterministic ranking.
- **When to Use:** Modifying prediction submission, lock checks, bucket scoring, over settlement, innings voiding, or leaderboard queries.
- **Required Context:** `packages/domain/src/predictions.ts`, `packages/match-engine/src/settlement.ts`, `apps/api/src/modules/predictions/router.ts`, `apps/api/src/modules/leaderboard/router.ts`.
- **Step-by-Step Workflow:**
  1. Lock the match row (`SELECT ... FOR UPDATE`) inside `POST /api/matches/:id/predictions`.
  2. Reject (`409 PREDICTION_LOCKED`) if any delivery exists in `balls` for `(match_id, cycle_number, innings, over_number)`.
  3. Enforce `UNIQUE (match_id, cycle_number, user_id, innings, over_number)` -> return `409 PREDICTION_EXISTS` on duplicate.
  4. Settle exclusively via `settleCompletedOverInTx()` once 6 legal balls complete; guard idempotency with `prediction_over_results` `ON CONFLICT DO NOTHING`.
  5. Score using `scorePredictionBucket()` (`10` exact, `3` adjacent, `0` non-adjacent).
  6. Void incomplete over predictions at innings end (`status = 'void'`, `points_awarded = 0`).
  7. Emit `prediction_update` and `leaderboard_update` via `outbox_events`.
- **Rules:**
  - Buckets are strictly `0-5`, `6-10`, `11+` (`0-5 <-> 6-10 <-> 11+`).
  - Submitted predictions cannot be edited.
  - Never expose email or private user fields in leaderboard responses.
- **Expected Output:** Race-safe transaction, idempotent settlement, and deterministic leaderboard ordering (`points DESC, correct_predictions DESC, name ASC, user_id ASC`).

---

## Skill 8 — Real-Time Chat, Moderation & Rate Limiting

- **Purpose:** Keep match chat responsive, safe, and protected against abuse and spam without blocking live cricket events.
- **When to Use:** Updating chat validation, rate limits, deterministic abuse filters, AI moderation adapter, or chat UI states.
- **Required Context:** `apps/api/src/modules/chat/router.ts`, `packages/ai/src/moderation.ts`, `packages/redis/src/index.ts`, `apps/web/src/features/chat/ChatPanel.tsx`.
- **Step-by-Step Workflow:**
  1. Require auth and validate trimmed text (`1–400` chars).
  2. Run `eventBus.checkRateLimit(key, 5, 10000)` (Redis sorted-set rolling window with automatic in-memory fallback); return `429` with `Retry-After` if exceeded.
  3. Run `runDeterministicModeration(text)` **first** so obvious abuse/threats/spam are always blocked regardless of AI availability.
  4. Optionally call AI moderation with a strict short timeout (`<= 2500 ms`), treating user text strictly as untrusted data.
  5. On `block`, return `422 MESSAGE_BLOCKED` without broadcasting or storing as approved.
  6. On `allow`, insert into `chat_messages` (`moderation_status = 'approved'`) before publishing the `chat` WebSocket event.
- **Rules:**
  - Never let moderation latency block ball persistence or WebSocket delivery.
  - Public history and WS stream return approved messages only.
  - Do not expose internal moderation reasoning to users.
- **Expected Output:** Enforced `429` and `422` paths, persist-before-publish chat flow, and accessible composer error display.

---

## Skill 9 — AI Integration (Gemini, Groq, OpenRouter), Commentary & Grounded Ask-the-Match

- **Purpose:** Deliver safe, non-blocking, provider-agnostic AI capabilities with deterministic fallbacks and strict numeric grounding.
- **When to Use:** Updating AI providers, key rotation, ball commentary prompts/worker, or Ask-the-Match intent retrieval and verification.
- **Required Context:** `packages/ai/src/provider.ts`, `packages/ai/src/commentary.ts`, `packages/ai/src/ask.ts`, `packages/match-engine/src/commentary-worker.ts`, `apps/api/src/modules/ask/{intent.ts,facts.repository.ts,router.ts}`, `docs/ai-safety.md`.
- **Step-by-Step Workflow:**
  1. Route all LLM calls through `AIProvider` (`gemini`, `groq`, `openrouter`, or `NoopAIProvider`).
  2. Support `apiKeys` fallback rotation on HTTP `401`, `403`, or `429`; strip keys/URLs from thrown errors.
  3. **Commentary:** Claim pending `ai_jobs` asynchronously; pass **only** that single ball's fields; persist result and emit `commentary` event referencing `seq`; fall back cleanly on error/timeout.
  4. **Ask-the-Match:** Stage 1 classifies intent and queries PostgreSQL with parameterized SQL; Stage 2 uses deterministic templates for exact numeric intents (`team_total`, `wickets`, `current_over`) and runs `validateNumbersAgainstFacts()` on any LLM-composed response.
  5. Return `"I can't answer that from the match data currently available."` for unsupported questions.
- **Rules:**
  - Never give an LLM arbitrary SQL or unrestricted DB access.
  - Never pass match totals, future balls, or user chat into commentary prompts.
  - Prompt injection in questions must never bypass Stage 1 intent/fact retrieval.
- **Expected Output:** Verified provider fallback, single-ball commentary isolation, numeric-checked Ask answers, and passing `packages/ai` unit tests.

---

## Skill 10 — Frontend UI/UX, Responsive Design & Accessibility

- **Purpose:** Maintain a fast, mobile-first, dark stadium cricket experience that stays accessible and honest about connection/demo state.
- **When to Use:** Editing pages, tabs, scoreboard chips, ball feed, forms, loading/error states, or accessibility attributes.
- **Required Context:** `apps/web/src/styles/globals.css`, `apps/web/tailwind.config.ts`, `apps/web/src/components/ui/Navbar.tsx`, `apps/web/src/features/*`, `apps/web/src/app/match/[id]/page.tsx`.
- **Step-by-Step Workflow:**
  1. Design for `360–430px` viewport first (zero horizontal overflow), then scale cleanly to tablet/desktop.
  2. Keep team names, score, wickets, overs, status, and latest ball visible at the top of `/match/[id]`.
  3. Use `tabular-nums` for scores, overs, rates, and sequence/rank tables to prevent layout jitter.
  4. Use stable React keys (`ball.seq`) on feeds and concise `aria-live="polite"` announcements for the latest delivery only.
  5. Provide explicit loading skeletons, empty states, error retries, auth redirects, and `Live`/`Reconnecting…`/`Polling fallback` indicators.
  6. Clearly label simulated match data as `DEMO SIMULATION`.
- **Rules:**
  - Respect `prefers-reduced-motion`.
  - Every input requires a visible or programmatic `<label>`; buttons need accessible names and visible focus rings.
  - Never rely on color alone to convey wicket, extra, or prediction status.
- **Expected Output:** Clean, responsive, keyboard-navigable UI passing `npm run typecheck --workspace=@krikbuzz/web` and `npm run build --workspace=@krikbuzz/web`.

---

## Skill 11 — Automated Testing, Debugging & Performance Verification

- **Purpose:** Verify domain correctness, API/RBAC contracts, DB atomicity, replay-race safety, and 50-client latency without faking results.
- **When to Use:** Writing new tests, reproducing bugs, preparing releases, or running load tests.
- **Required Context:** `packages/domain/src/domain.test.ts`, `packages/ai/src/*.test.ts`, `apps/api/src/*.test.ts`, `tests/load/ws-load-test.mjs`, `apps/web/tests/e2e/match-centre.spec.ts`, `docs/testing.md`.
- **Step-by-Step Workflow:**
  1. Run unit and contract tests: `npm test` (requires local `vitest.config.ts` in each test workspace).
  2. Build backend & typecheck web: `npm run build:backend && npm run typecheck --workspace=@krikbuzz/web`.
  3. With PostgreSQL running, execute `npm run db:migrate`, double `npm run db:seed`, and run `TEST_DATABASE_URL=<url> npm test` so `integration.test.ts` actually executes (not skipped).
  4. With API + simulator running, execute `WS_URL=ws://localhost:4000 MATCH_ID=demo CLIENTS=50 MIN_BALLS=20 node tests/load/ws-load-test.mjs` and inspect `p50`/`p95`/`max` latency and gap count.
  5. Fix root causes rather than skipping tests or loosening constraints/validations.
- **Rules:**
  - Never claim a test, migration, or `<= 1000 ms` load target passed unless actually executed and observed.
  - Prefer deterministic seeded fixtures over timing-sensitive random assertions.
- **Expected Output:** Exact command list, pass/fail/skipped counts, and recorded latency percentiles when load test is executed.

---

## Skill 12 — Docker, Deployment, Monitoring & Scalability

- **Purpose:** Package, run, monitor, and horizontally scale Krikbuzz Live cleanly with separated stateless API and background worker runtimes.
- **When to Use:** Updating Dockerfiles, `docker-compose.yml`, `.github/workflows/ci.yml`, startup/shutdown lifecycle, health checks, or scaling guidance.
- **Required Context:** `docker-compose.yml`, `infra/docker/Dockerfile.{api,worker,web}`, `.github/workflows/ci.yml`, `docs/deployment.md`, `docs/architecture.md`.
- **Step-by-Step Workflow:**
  1. Copy workspace manifests (`package.json` for root, `packages/*`, and target app) before running `npm install` in Docker builds.
  2. Keep `NEXT_STANDALONE=true` enabled inside `infra/docker/Dockerfile.web` (conditional in `next.config.mjs` to avoid Windows trace failures).
  3. Deploy `apps/api` with `EMBED_WORKER=false` and run `apps/worker` separately so API replicas scale independently while `pg_try_advisory_lock` preserves a single simulator leader.
  4. Ensure graceful shutdown stops simulator/outbox/commentary workers, closes WebSocket server, drains HTTP server, then closes Redis and PostgreSQL pools.
  5. Validate healthchecks on `postgres`, `redis`, and `api` (`GET /api/health`).
  6. For scale-out beyond 50 clients (toward 100k fans), follow `docs/architecture.md`: stateless API replicas, Redis Streams/Kafka/NATS if durable replay windows are needed, cached score/leaderboard snapshots, and PostgreSQL read replicas.
- **Rules:**
  - Never bake `.env` or real secrets into Docker images or build args.
  - Verify CI stays green on `build:backend`, idempotent migrate/seed, `npm test`, and web build.
- **Expected Output:** Reproducible Compose stack, passing CI workflow, and documented operational checks.

---

## Identified Contradictions & Missing Information (Do Not Assume)

These gaps exist across the four analyzed documents and current repo; verify before implementing related changes:

1. **Additional routes in `docs/api.md` / implementation vs. `docs/project_overview.md` Section 10:** `GET /api/auth/me`, `GET /api/matches/:id`, `GET /api/matches/:id/predictions/me`, `GET /api/matches/:id/chat`, and `/api/admin/*` are documented in `api.md` / `prd.md` and implemented, though not enumerated in `project_overview.md` Section 10.
2. **Missing REST endpoint for short-lived WebSocket tickets:** `project_overview.md` mentions header auth or short-lived WS tickets, but no ticket-issuance route is defined in `api.md` or implemented.
3. **Missing `/metrics` endpoint / telemetry backend:** `project_overview.md` Section 18 specifies metrics (latency, replay duration, gaps, queue depth, moderation decisions), but no metrics route or backend is specified in `api.md`.
4. **Live verification still pending in this checkout:** Local PostgreSQL 18.6 rejects default `.env` credentials (`28P01`), Docker Desktop daemon is not started, and Redis is not installed locally — so migrations, `integration.test.ts` (4 tests), Compose smoke tests, and the 50-client WS load test have not yet been executed live.
5. **Optional bonus tables (`innings_summaries`, `push_subscriptions`, `push_notification_log`):** Present in `db.sql` as optional schemas, not yet in runtime migrations or wired to endpoints/workers; do not build unless explicitly prioritized after MVP live verification.
6. **Playwright dependency not yet installed:** `apps/web/tests/e2e/match-centre.spec.ts` exists as a ready spec and is excluded from `apps/web/tsconfig.json` until `@playwright/test` is added intentionally.
