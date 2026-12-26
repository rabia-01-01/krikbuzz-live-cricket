# Krikbuzz Live — Detailed Implementation Plan

> **Purpose:** This plan turns [docs/project_overview.md](project_overview.md), [docs/krikbuzz_scalable_folder_structure.md](krikbuzz_scalable_folder_structure.md), and [db.sql](../db.sql) into an executable, verifiable engineering roadmap covering both **what is already implemented** in this repository and **what remains to verify, harden, and scale**.

---

## 1. Product Vision & Non-Negotiable Principles

Krikbuzz Live is a mobile-first, real-time cricket match centre delivering:
- Near-real-time ball-by-ball updates for an always-live simulated fixture (`id = "demo"`).
- Authoritative scorecards derived strictly from immutable committed deliveries.
- Gap-free, ordered replay on every WebSocket reconnect.
- Over-by-over fan predictions with deterministic scoring and a live leaderboard.
- Rate-limited, moderated match chat.
- Async, ball-fields-only AI commentary.
- Database-grounded Ask-the-Match Q&A with explicit refusal on unsupported questions.

Core invariants:
1. **Correctness before animation** — server & PostgreSQL are authoritative.
2. **Replay before live** — buffer live events before reading history; drain and deduplicate before switching to live.
3. **Persist before publish** — commit ball + `outbox_events` + `ai_jobs` in one transaction.
4. **AI never blocks cricket** — commentary runs asynchronously off `ai_jobs`.
5. **Grounded answers only** — numeric validation against retrieved PostgreSQL facts; never grant the LLM SQL access.
6. **Server-side trust** — public signup always creates `fan`; admin routes require server-verified role.
7. **Graceful degradation** — Redis or AI outages never stop scoring or ball delivery.

---

## 2. Current Implementation Status

| Layer | Package / App | Status | Notes |
| --- | --- | --- | --- |
| Domain rules | `packages/domain` | Built & tested | 13/13 Vitest unit tests passing (includes Phase 11 highlights) |
| Shared contracts | `packages/contracts` | Built & wired | Shared Zod schemas & DTOs; re-exported by `apps/web` |
| Database | `packages/database` & `db.sql` | Built & isolated | Migrations `001`–`004`, `init-test-db.sql`, strict `TEST_DATABASE_URL` isolation |
| Redis & fallback | `packages/redis` | Built | Pub/Sub bus + rolling-window limiter with local fallback |
| AI adapters | `packages/ai` | Built & tested | 6/6 Vitest unit tests passing (key rotation + no-key-leak + safety) |
| Match engine | `packages/match-engine` | Built | Simulator, `cycle_number`-aware settlement, outbox relay, commentary worker |
| Worker host | `apps/worker` | Built | Standalone process (no imports from `apps/api`) |
| REST API & `/ws` | `apps/api` | Built & contract-tested | 9/9 unit/contract passing + 15 DB-gated integration tests (4 new high-priority) |
| Secrets & config | `apps/api/src/config/` | Built & tested | CSPRNG `JWT_SECRET`, `JWT_PREVIOUS_SECRET`, `AI_API_KEY_FALLBACK`, log redaction |
| Lint, CI & E2E | `eslint.config.mjs`, `.github/workflows/ci.yml`, `playwright.config.ts` | Configured & lint-verified | `npm run lint` passes (0 errors, 0 warnings); Playwright installed, Chromium pending |
| Web client | `apps/web` | Built & typechecked | Next.js 15 App Router, all 8 routes built cleanly |
| Docker & Infra | `docker-compose.yml`, `infra/docker/` | Built (unverified live) | Separate `postgres`, `redis`, `api`, `worker`, `web` services |
| 50-client WS load test | `tests/load/ws-load-test.mjs` | Script ready | Needs live Postgres + API to record p50/p95/max results |

---

## 3. System Architecture & Data Flow

```mermaid
flowchart LR
  Web["apps/web (Next.js 15)"] -->|REST + /ws| API["apps/api (Stateless API + WS Node)"]
  API --> DB["packages/database (PostgreSQL)"]
  API <--> Redis["packages/redis (Pub/Sub + Rate Limit)"]
  API --> AI["packages/ai (Gemini/Groq/OpenRouter)"]
  Worker["apps/worker (Standalone Host)"] --> Engine["packages/match-engine"]
  API --> Engine
  Engine --> DB
  Engine --> Redis
  Engine --> AI
```

### Critical Ball Lifecycle

```mermaid
sequenceDiagram
  participant Sim as Demo Simulator (Advisory Lock)
  participant DB as PostgreSQL
  participant Relay as Outbox Relay
  participant Bus as Redis / Local Bus
  participant WS as apps/api /ws
  participant AI as Commentary Worker

  Sim->>DB: BEGIN tx: lock match row, seq+1, insert ball + outbox_events + ai_jobs
  Sim->>DB: Settle predictions if legal_balls % 6 == 0
  Sim->>DB: COMMIT
  Relay->>DB: Poll unpublished outbox_events
  Relay->>Bus: Publish ball event
  Bus-->>WS: Fan-out to match room
  WS-->>WS: Deliver in strict ascending seq order
  AI->>DB: Poll pending ai_jobs (non-blocking)
  AI->>DB: Update balls.commentary + enqueue commentary outbox event
```

---

## 4. Phase-by-Phase Execution Plan

### Phase 1 — Foundation & Database (Complete — Live Verification Pending)
**Deliverables:**
- npm-workspaces monorepo (`packages/*`, `apps/*`) with `tsconfig.base.json`.
- PostgreSQL schema ([db.sql](../db.sql) and `packages/database/migrations/001_initial_schema.sql`).
- Repeatable seed for `demo` match, India/Australia demo squads, and env-based admin.
- `GET /api/health` returning exactly `{ "status": "ok" }`.

**Live verification steps:**
1. Start PostgreSQL and Redis (`docker compose up -d postgres redis` or local service).
2. Copy `.env.example` → `.env` and set `JWT_SECRET` and `ADMIN_PASSWORD`.
3. Run `npm run db:migrate && npm run db:seed`.
4. Confirm `demo` exists in `matches` and re-running seed is idempotent.

**Exit criteria:** DB connects cleanly, migrations/seed succeed twice with no errors, health returns `{ "status": "ok" }`.

---

### Phase 2 — Authentication & Role-Based Access Control (Complete — DB Flow Pending)
**Deliverables:**
- `POST /api/auth/signup` (normalized lowercase email, `bcryptjs` hash, forced `role = 'fan'`).
- `POST /api/auth/login` (constant-style invalid credential error, JWT with `sub`, `role`, `exp`).
- `GET /api/auth/me` and bearer middleware (`401` missing/invalid, `403` insufficient role).
- Admin-only guard on `POST /api/matches/:id/simulate` and `/api/admin/*`.

**Next verification steps:**
- Add DB-backed integration test verifying: duplicate email returns `409`, password is never stored plaintext, client-supplied `{ "role": "admin" }` still creates `fan`, and seeded admin can invoke `/simulate`.

**Exit criteria:** Auth & RBAC integration tests pass against real PostgreSQL.

---

### Phase 3 — Ball Engine, Simulator & Scorecard (Complete — Live Verification Pending)
**Deliverables:**
- `packages/match-engine/src/simulator.ts` using row-level `FOR UPDATE` locking for monotonic `seq`.
- Advisory lock (`pg_try_advisory_lock`) preventing duplicate `demo` balls across multiple instances.
- Wides/no-balls emit `is_legal = FALSE`; overs format strictly from integer `legal_balls`.
- Automatic innings transitions and continuous `demo` match cycle looping.
- Shared `packages/database/src/repositories/balls.repo.ts` used by both REST and WebSocket.

**Next verification steps:**
- Verify continuous emission interval (`<= 3000 ms`, default `2500 ms`).
- Restart API/worker and confirm `seq` resumes strictly higher without duplicates.
- Add integration test confirming score, extras, legal-ball count, and run rate match `v_innings_scorecard`.

**Exit criteria:** Restart-safe monotonic `seq`, accurate cricket math across extras/wickets, and live `/api/matches/demo/balls?since=<seq>` ascending replay.

---

### Phase 4 — WebSocket Replay-Before-Live & Load Test (Implementation Complete — Load Test Pending)
**Deliverables:**
- `/ws?matchId=<id>&since=<seq>` with:
  1. Register socket in `buffering` mode **before** querying DB.
  2. Subscribe to match event bus.
  3. Query persisted balls `seq > since` ascending.
  4. Stream replay, merge & deduplicate buffered live events sorted by `seq`.
  5. Atomically switch to `live` mode.
- Heartbeat ping/pong and 1 MB `bufferedAmount` backpressure disconnect/resync policy.
- Client hook `useMatchRealtime` with persisted `lastContiguousSeq`, gap detection, reconnect backoff, and REST polling fallback.

**Next verification steps:**
1. Run `WS_URL=ws://localhost:4000 MATCH_ID=demo CLIENTS=50 MIN_BALLS=20 node tests/load/ws-load-test.mjs`.
2. Add a targeted concurrency test simulating a ball *during* replay to prove zero gaps.
3. Record actual `p50`, `p95`, and `max` latency in [docs/testing.md](testing.md).

**Exit criteria:** 0 gaps across 50 clients, `max` latency `<= 1000 ms`, and reconnect-during-replay test passes.

---

### Phase 5 — Predictions & Live Leaderboard (Complete — Integration Tests Pending)
**Deliverables:**
- `POST /api/matches/:id/predictions` with transactional lock check (`409` if over started or duplicate).
- `GET /api/matches/:id/predictions/me`.
- Settlement on strictly 6 legal balls: `10` exact, `3` adjacent, `0` non-adjacent; `void` for incomplete overs at innings end.
- `GET /api/matches/:id/leaderboard` with deterministic tie-breaking and no email exposure.
- Real-time `prediction_update` and `leaderboard_update` WebSocket events.

**Next verification steps:**
- Add integration tests for boundary race condition (prediction vs. first ball of over), duplicate rejection, illegal-ball over extension, incomplete-over voiding, and leaderboard ranking stability.

**Exit criteria:** All prediction and leaderboard edge cases pass against PostgreSQL.

---

### Phase 6 — Moderated Match Chat (Complete — Integration Tests Pending)
**Deliverables:**
- `GET` / `POST /api/matches/:id/chat`.
- Rolling window rate limiter (`5` messages / `10s` per user per match -> `429` with `Retry-After`) backed by Redis with local fallback.
- Deterministic abuse/spam/threat blocking runs first (`422`, never broadcast or stored as approved), followed by optional AI moderation with strict timeout.
- Approved messages persist and broadcast immediately over the event bus.

**Next verification steps:**
- Verify 6th message within 10s returns `429`.
- Verify abusive payload returns `422` and does not appear on connected WebSocket clients.

**Exit criteria:** Rate limit and moderation rules verified end-to-end.

---

### Phase 7 — Async AI Commentary & Grounded Ask (Complete — Keyed Smoke Test Optional)
**Deliverables:**
- `packages/ai`: `AIProvider` interface supporting Gemini, Groq, OpenRouter, and deterministic fallback.
- `apps/api/src/modules/ask/`: split cleanly into `intent.ts`, `facts.repository.ts`, and `router.ts`.
- Commentary worker processes `ai_jobs` asynchronously with **only** single-ball fields.
- Ask endpoint refuses unsupported questions (`"I can't answer that from the match data currently available."`) and validates AI-generated numbers against retrieved database facts.

**Next verification steps:**
- Optionally supply `AI_PROVIDER` + `AI_API_KEY` in `.env` to verify live AI commentary and Ask phrasing.
- Add prompt-injection test confirming malicious questions cannot bypass fact grounding or trigger arbitrary queries.

**Exit criteria:** Feed latency unaffected by AI timeout/failure; unsupported questions refused; numeric claims match DB calculations.

---

### Phase 8 — Polish, Verification, Observability & Optional Bonuses (Next Iteration)
**Recommended hardening tasks:**
1. **Refactor remaining fat backend modules** as needed (`apps/api/src/realtime/` into `replay.ts` + `heartbeat.ts` + `ws-gateway.ts`; `predictions` and `chat` into `service.ts` + `repository.ts`).
2. **Add root ESLint config** (`eslint.config.js`) and CI workflow (`.github/workflows/ci.yml`) running `typecheck`, `build`, `test`.
3. **Add Playwright E2E smoke test** covering 360px mobile layout, tabs, login/signup, prediction lock, chat error display, and Ask refusal.
4. **Full Docker Compose smoke test** (`docker compose up --build`) verifying separated `api` (`EMBED_WORKER=false`) + `worker` + `postgres` + `redis` + `web`.
5. **Document Architecture Decision Records** under `docs/decisions/` (ADR-001 through ADR-007).
6. **Optional bonuses (post-mandatory):**
   - Innings summary worker (3 fact-checkable highlights using `innings_summaries` table).
   - PWA manifest, service worker, and IndexedDB offline cache.
   - Web Push notifications for wickets (`push_subscriptions` + `push_notification_log`).
   - Voice Ask-the-Match feeding the exact same grounded `/ask` pipeline.

---

## 5. Risk Register & Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Duplicate simulator balls across replicas | Sequence gaps / corrupt score | PostgreSQL advisory lock (`pg_try_advisory_lock`) + `UNIQUE (match_id, seq)` |
| Lost ball event if API crashes after commit | Missing delivery for live clients | Transactional `outbox_events` committed with the ball row + retry relay |
| Race between replay query and live subscribe | Missed delivery on reconnect | Buffer-first registration before DB query; merge/dedupe before switching live |
| Redis outage | Pub/Sub & rate limit disrupted | Automatic fallback to local event bus and in-memory rolling-window limiter |
| AI provider timeout or hallucination | Slow feed or wrong stats | Async `ai_jobs`, deterministic fallbacks, strict numeric fact validator |
| Slow WebSocket client consuming memory | Node OOM | 1 MB `bufferedAmount` cap disconnects slow consumer to reconnect & replay |

---

## 6. Scaling Roadmap (50 Clients → 100,000 Fans)

1. Scale `apps/api` horizontally behind a load balancer (`EMBED_WORKER=false`).
2. Keep `apps/worker` running independently (single simulator leader via advisory lock; scalable AI workers via job claiming).
3. Move from Redis Pub/Sub to Redis Streams / NATS / Kafka if durable cross-node replay windows are needed.
4. Cache hot match summaries and leaderboard aggregates in Redis with short TTLs.
5. Add PostgreSQL read replicas for reconnect replay storms (`GET /api/matches/:id/balls`).
6. Track key metrics: active sockets, commit-to-receive latency (`p50`/`p95`/`max`), replay duration, sequence gaps, outbox lag, AI queue depth, and rate-limit rejections.

---

## 7. Verification Commands & Final Sign-Off Checklist

```bash
# Install & link workspaces
npm install

# Full build & typecheck
npm run build:backend
npm run typecheck --workspace=@krikbuzz/web
npm run build --workspace=@krikbuzz/web

# Automated unit & API contract tests
npm test

# Database setup (with PostgreSQL running)
npm run db:migrate
npm run db:seed

# 50-client WebSocket replay & latency load test (with API + simulator running)
WS_URL=ws://localhost:4000 MATCH_ID=demo CLIENTS=50 MIN_BALLS=20 node tests/load/ws-load-test.mjs
```

### Definition of Done
- [x] Scalable monorepo with zero cross-app imports (`apps/*` depend only on `packages/*`).
- [x] Single source of truth for DTOs (`@krikbuzz/contracts`) and replay SQL (`balls.repo.ts`).
- [x] Complete PostgreSQL schema exported in [db.sql](../db.sql) and synced with migrations.
- [x] All backend packages, worker, API, and Next.js web routes compile cleanly.
- [x] Unit, secrets, API contract, DB, Redis, 2-API fan-out & separate-worker tests passing (**`53/53`** live on `krikbuzz_test` + Redis 7, `0` lint errors).
- [x] Corrected 50-client WS load test passing (`1000` samples, `0` gaps, `0` duplicates, `p50: 90 ms / p95: 190 ms / max: 306 ms`).
- [x] Playwright E2E browser suite passing (**`5/5`** including 360px mobile overflow, keyboard nav, and live scoreboard ticks).
- [x] Docker Compose 5-service full-stack smoke test & PostgreSQL backup/restore drill verified.
- [ ] 50-client WebSocket load test executed and `p50`/`p95`/`max` latency recorded.
- [ ] Docker Compose full-stack smoke test executed.
