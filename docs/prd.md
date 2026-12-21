# Product Requirements Document (PRD) — Krikbuzz Live

| Field | Value |
| --- | --- |
| **Product Name** | Krikbuzz Live |
| **Document Status** | Draft v1.0 — Implementation-Ready |
| **Last Updated** | 2026-12-21 |
| **Source of Truth** | [project_overview.md](project_overview.md), [implementation_plan.md](implementation_plan.md), [architecture.md](architecture.md), [api.md](api.md), [db.sql](../db.sql) |
| **Scope Rule** | Derived strictly from the five source documents above; no undocumented features, endpoints, or tables added. |

---

## 1. Product Vision, Problem Statement & Objectives

### 1.1 Product Vision
Krikbuzz Live is a production-minded, mobile-first, real-time cricket match centre designed for fans who keep a match open throughout the game. The experience is immediate, social, reliable, and alive — powered by an authoritative backend, replay-safe WebSockets, interactive fan competition, moderated conversation, and strictly grounded AI.

### 1.2 Problem Statement
Typical live-score prototypes suffer from five core failures:
1. **Unreliable realtime feeds** — reconnecting users miss deliveries, see duplicate balls, or receive out-of-order scores.
2. **Client-side or floating-point scoring bugs** — wides, no-balls, and extras corrupt overs and run rates.
3. **Unprotected social & admin surfaces** — missing rate limits, abusive chat, and client-trusted roles.
4. **Slow or hallucinating AI** — LLM latency blocks live scoring, and ungrounded Q&A invents player names or statistics.
5. **Non-live demos** — evaluators and fans land on static mock screens instead of a continuously running match.

### 1.3 Product Objectives
1. Deliver every ball of the always-live `demo` match (at least one delivery every 3 seconds) to every connected fan in near real time (`<= 1 s` target under 50-client evaluation load).
2. Guarantee gap-free, ordered recovery of all missed deliveries after browser refresh, network loss, or server restart.
3. Maintain authoritative scorecards computed strictly from immutable committed delivery records.
4. Drive engagement through locked next-over predictions, deterministic scoring, a live leaderboard, and moderated match chat.
5. Provide asynchronous, single-ball-only AI commentary and database-grounded Ask-the-Match Q&A with explicit refusal on unsupported questions.
6. Ensure core scoring and ball delivery continue gracefully even when Redis or AI providers are unavailable.

### 1.4 Product Principles
1. **Correctness before animation** — authoritative score and sequence first.
2. **Replay before live** — buffer live events before reading history; drain and deduplicate before entering live mode.
3. **Persist before publish** — commit delivery, outbox event, and AI job atomically before broadcasting.
4. **AI never blocks cricket** — commentary, summaries, and moderation never delay ball delivery.
5. **Grounded answers only** — AI never invents scores, players, overs, or predictions.
6. **Server-side trust** — roles, prediction locks, scoring, rate limits, and auth are enforced by the backend.
7. **Graceful degradation** — Redis, AI, or transient network failures never corrupt core match state.
8. **Accessible by default** — keyboard navigation, visible labels/focus, contrast, and concise `aria-live` updates.

---

## 2. Target Users, Personas & User Roles

### 2.1 Personas
- **Mobile Cricket Fan (Primary):** Follows matches on a 360–430px phone during commutes or work, frequently switches networks, and expects instant score recovery, easy predictions, and responsive chat.
- **Competitive Predictor:** Returns every over to lock in `0–5`, `6–10`, or `11+` predictions and tracks rank movement on the live leaderboard.
- **Platform Operator / Evaluator (Admin):** Verifies live feed reliability, triggers controlled deliveries via manual simulation, and inspects service health (DB, Redis, AI, active sockets, simulator state).

### 2.2 Role-Based Permissions Matrix

| Capability | Unauthenticated Guest | Fan (`role = 'fan'`) | Admin (`role = 'admin'`) |
| --- | :---: | :---: | :---: |
| View public match list & scorecard (`GET /api/matches`, `/:id`) | Yes | Yes | Yes |
| Read ball history (`GET /api/matches/:id/balls?since=<seq>`) | Yes | Yes | Yes |
| Connect read-only to `/ws?matchId=<id>&since=<seq>` | Yes | Yes | Yes |
| Read leaderboard (`GET /api/matches/:id/leaderboard`) | Yes (no `me`) | Yes (with `me`) | Yes (with `me`) |
| Read approved match chat (`GET /api/matches/:id/chat`) | Yes | Yes | Yes |
| Sign up (`POST /api/auth/signup`) / Log in (`POST /api/auth/login`) | Yes | Yes | Yes |
| Submit predictions (`POST /api/matches/:id/predictions`) | No (`401`) | Yes | Yes |
| View personal prediction history (`/predictions/me`) | No (`401`) | Yes | Yes |
| Post moderated chat (`POST /api/matches/:id/chat`) | No (`401`) | Yes | Yes |
| Ask the Match (`POST /api/matches/:id/ask`) | No (`401`) | Yes | Yes |
| Manual simulation (`POST /api/matches/:id/simulate`) | No (`401`) | No (`403`) | Yes |
| View admin status / pause / resume simulator (`/api/admin/*`) | No (`401`) | No (`403`) | Yes |

**Role-creation rules:**
- Public signup **always** assigns `role = 'fan'`, ignoring any client-supplied role.
- Admin accounts are seeded exclusively from environment variables / CLI seed (`ADMIN_EMAIL`, `ADMIN_PASSWORD`).
- No public admin signup endpoint or UI exists.

---

## 3. Core Features & User Journeys

### 3.1 Core Features (MVP)
1. **Always-Live Demo Match & Simulator:** Match ID `demo` (`India vs Australia (Demo)`, T20, clearly labeled simulated) starts automatically, emits a realistic delivery every `<= 3000 ms` (default `2500 ms`), uses a PostgreSQL advisory lock (`pg_try_advisory_lock`) to avoid duplicates across instances, resumes monotonically after restart, and loops continuously.
2. **Live Match Centre & Scoreboard (`/match/demo`):** Mobile-first dark stadium UI with tabs (`Live`, `Commentary`, `Predict`, `Leaderboard`, `Chat`, `Ask`), authoritative score/overs/CRR/target/RRR, recent delivery chips, and connection indicator (`Live`, `Connecting…`, `Reconnecting…`, `Polling fallback`).
3. **Replay-Safe Ball-by-Ball Feed:** Grouped by over, distinguishes legal deliveries from wides/no-balls, inserts async AI commentary without reordering, uses stable keys (`seq`), and announces concise updates via `aria-live="polite"`.
4. **Authentication & Profile (`/login`, `/signup`, `/profile`):** Email normalization, password hashing, JWT Bearer sessions, redirect back to requested match, and personal prediction history.
5. **Next-Over Predictions & Live Leaderboard:** Three buckets (`0-5`, `6-10`, `11+`), locked before the first ball of the target over, one prediction per user/match/innings/over, settled only after 6 legal balls (`10` exact, `3` adjacent, `0` non-adjacent; `void` if innings ends mid-over). Deterministic leaderboard without exposing email addresses.
6. **Moderated Match Chat:** Rolling rate limit of 5 messages per user per match per 10 seconds (`429`), deterministic-first + AI moderation blocking abusive/spam messages (`422`, never broadcast or stored as approved), jump-to-latest control.
7. **Async AI Commentary:** Background job per ball passing **only** that delivery's own fields, updating commentary non-blockingly via `commentary` WebSocket event with deterministic fallback.
8. **Grounded Ask the Match:** Two-stage pipeline retrieving parameterized facts from PostgreSQL first, then composing via deterministic template or numeric-verified LLM phrasing; refuses unsupported questions.
9. **Protected Admin Console (`/admin`):** Service health (DB, Redis, AI), active WebSocket count, simulator status/sequence, manual simulation trigger (`POST /api/matches/:id/simulate`), pause/resume controls.

### 3.2 Key User Journeys
- **J1 — First-Time Live Fan:** Opens `/` -> clicks featured `demo` match -> loads `/match/demo` -> receives initial history + connects `/ws?matchId=demo&since=<lastSeq>` -> sees live deliveries within 1 s.
- **J2 — Network Interruption & Recovery:** Fan disconnects at `seq = 42` -> 5 balls commit while offline -> client reconnects with `since=42` -> server buffers live events, replays `43..47` ascending, merges/deduplicates buffered events, switches atomically to `live`.
- **J3 — Predict & Score:** Logged-in fan opens `Predict` tab -> selects `6-10` for next over -> submits before over starts -> receives confirmation -> over completes after 6 legal balls -> receives `prediction_update` & `leaderboard_update` -> sees awarded points (`10`, `3`, or `0`).
- **J4 — Moderated Chat:** Logged-in fan sends cheering message (persisted & broadcast) -> sends 6th message in 10s (receives `429`) -> sends abusive text (receives `422`, never broadcast).
- **J5 — Grounded Ask:** Logged-in fan asks *"Who is the top scorer?"* (grounded answer from PostgreSQL `balls`) -> asks *"Who will win tomorrow?"* (explicit refusal: *"I can't answer that from the match data currently available."*).
- **J6 — Admin Verification:** Seeded admin logs in -> opens `/admin` -> views DB/Redis/AI/WS/simulator health -> invokes `POST /api/matches/demo/simulate` with `{ "count": 1 }` -> verifies new ball persists and broadcasts through the same pipeline.

---

## 4. Functional & Non-Functional Requirements

### 4.1 Functional Requirements (FR)
- **FR-01 (Health):** `GET /api/health` shall return `{ "status": "ok" }`.
- **FR-02 (Auth):** Signup shall normalize email to lowercase, enforce uniqueness (`409`), hash passwords, and always assign `fan`. Login shall avoid leaking whether an email exists.
- **FR-03 (RBAC):** Missing/invalid/expired tokens return `401`; insufficient role returns `403`.
- **FR-04 (Scoring):** Total runs = sum(`total_runs`); wickets = count(`is_wicket = true`); legal balls = count(`is_legal = true`); overs display = `floor(legal_balls / 6) + "." + (legal_balls % 6)`; run rate = `total_runs / (legal_balls / 6)` (`0.00` when 0 legal balls). Wides and no-balls never increment legal balls.
- **FR-05 (Simulator):** Match `demo` emits at least 1 delivery every 3 seconds continuously, persisted before broadcast, with monotonically increasing `seq` across restarts.
- **FR-06 (Ball History):** `GET /api/matches/:id/balls?since=<seq>` returns all balls with `seq > since` sorted ascending; invalid `since` returns `400`.
- **FR-07 (Predictions):** Accept `0-5`, `6-10`, or `11+` only before the first ball of that over commits (`409` otherwise or on duplicate). Settle strictly at 6 legal balls; void incomplete overs at innings end.
- **FR-08 (Leaderboard):** Rank by points descending, correct predictions descending, deterministic tie-breaker. Never expose user emails.
- **FR-09 (Chat):** Trim input, reject empty/oversized (`400`), enforce 5 msgs / 10s rolling window (`429`), block abuse (`422`, do not broadcast or persist approved), persist & broadcast approved messages.
- **FR-10 (Ask):** Authenticated only; answer strictly from PostgreSQL facts; refuse unsupported questions; reject hallucinated numeric claims.
- **FR-11 (Admin Simulation):** `POST /api/matches/:id/simulate` requires `admin` role and reuses the exact same persistence/sequence/outbox pipeline.

### 4.2 Non-Functional Requirements (NFR)
- **Performance:** 50 concurrent WebSocket clients receive every committed ball within `<= 1000 ms` (verified via `tests/load/ws-load-test.mjs`; not claimed met until executed live).
- **Reliability & Durability:** PostgreSQL is the durable source of truth; transactional `outbox_events` prevents permanently lost broadcasts after DB commit; restart resumes from `last_seq`.
- **Backpressure & Health:** WebSocket heartbeats/ping-pong clean dead sockets; slow consumers exceeding bounded buffer (`1 MB` `bufferedAmount` in architecture/implementation) are disconnected cleanly to reconnect & replay.
- **Graceful Degradation:** Redis outage falls back to local event bus and in-memory rate limiting; AI outage falls back to deterministic commentary, deterministic moderation checks, and deterministic DB answer templates.
- **Security:** Helmet headers, CORS allow-list, JSON body size limits, Zod input validation, parameterized SQL only, no plaintext passwords or secrets in logs/frontend/Git.
- **Accessibility:** Mobile-first (`360–430px` to desktop), semantic landmarks, visible labels and focus states, keyboard operation, color not sole state indicator, `prefers-reduced-motion`, concise `aria-live="polite"` updates.
- **Observability:** Structured JSON logs with request ID, match ID, and sequence where relevant; never log passwords, JWTs, API keys, or private moderation details.

---

## 5. API, Database & Real-Time WebSocket Requirements

### 5.1 REST API Contract
All errors follow:
```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Human readable message."
  }
}
```
HTTP codes: `400`, `401`, `403`, `404`, `409`, `422`, `429`, `500`.

| Method | Path | Auth | Core Requirement |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Returns `{ "status": "ok" }` |
| `POST` | `/api/auth/signup` | Public | Creates `fan` user; returns `{ token, user }` |
| `POST` | `/api/auth/login` | Public | Returns `{ token, user }` |
| `GET` | `/api/auth/me` | Bearer | Returns current authenticated user |
| `GET` | `/api/matches` | Public | Lists matches including `demo` |
| `GET` | `/api/matches/:id` | Public | Detailed match summary |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public | All balls with `seq > since`, ascending |
| `POST` | `/api/matches/:id/predictions` | Fan/Admin | Submit over prediction (`409` locked/duplicate) |
| `GET` | `/api/matches/:id/predictions/me` | Fan/Admin | Current user's prediction history |
| `GET` | `/api/matches/:id/leaderboard` | Optional | Ranked totals (`leaderboard` + optional `me`) |
| `GET` | `/api/matches/:id/chat` | Public | Recent approved chat messages |
| `POST` | `/api/matches/:id/chat` | Fan/Admin | Rate-limited, moderated chat (`429`/`422`) |
| `POST` | `/api/matches/:id/ask` | Fan/Admin | Database-grounded Q&A |
| `POST` | `/api/matches/:id/simulate` | Admin | Emit `{ "count": 1 }` deliveries (`403` for fan) |
| `GET` | `/api/admin/status` | Admin | DB, Redis, AI, active WS count, simulator status |
| `POST` | `/api/admin/simulator/pause` | Admin | Pause embedded simulator |
| `POST` | `/api/admin/simulator/resume` | Admin | Resume embedded simulator |

### 5.2 Database Schema Summary ([db.sql](../db.sql))
PostgreSQL 15+ using `pgcrypto` UUID primary keys (`TEXT` PK for `matches` so `demo` is exact) and `TIMESTAMPTZ` UTC timestamps:
- **Core tables:** `users`, `matches`, `players`, `balls` (`UNIQUE (match_id, seq)`), `predictions` (`UNIQUE (match_id, user_id, innings, over_number)`), `chat_messages`.
- **Reliability & AI tables:** `prediction_over_results` (`UNIQUE (match_id, innings, over_number)`), `ai_jobs`, `outbox_events`.
- **Optional bonus tables:** `innings_summaries`, `push_subscriptions`, `push_notification_log` (`UNIQUE (match_id, seq, notification_type)`).
- **Authoritative view:** `v_innings_scorecard` deriving runs, wickets, integer `legal_balls`, `overs_display`, and `run_rate` strictly from committed `balls`.

### 5.3 WebSocket Contract (`/ws?matchId=<id>&since=<seq>`)
- **Mandatory replay-before-live handoff:**
  1. Register socket in `buffering` mode **before** reading history.
  2. Subscribe to the match event bus room.
  3. Query persisted balls where `seq > since` ascending.
  4. Stream replay ascending.
  5. Merge, deduplicate (`seq <= lastSentSeq`), and sort buffered live events ascending.
  6. Atomically switch socket to `live` mode.
- **Event envelope types:** `ball`, `commentary`, `chat`, `prediction_update`, `leaderboard_update`, `match_status`, `error`.
- **Client cursor discipline:** Track `lastContiguousSeq` in local storage; ignore duplicates; pause application and reconnect/replay on any sequence gap; fall back to REST polling if WS is unavailable.

---

## 6. AI-Powered Features & Security Requirements

### 6.1 AI Features
- **Provider adapter (`AIProvider`):** Supports server-side Gemini, Groq, OpenRouter, or deterministic fallback mode with short timeout (`AI_TIMEOUT_MS=5000`).
- **Ball-by-ball commentary:** Async `ai_jobs` queue. Prompt receives **only** the single delivery's fields — no future balls, match stats, or chat. Failures fall back to a neutral deterministic line.
- **Ask the Match (grounded Q&A):** Stage 1 retrieves parameterized facts from PostgreSQL; Stage 2 renders deterministic templates for exact numeric questions or validates LLM-generated numbers against retrieved facts. Unsupported questions return `"I can't answer that from the match data currently available."`.
- **Chat moderation:** Deterministic checks run first; AI moderation runs with strict timeout treating user text strictly as untrusted data. Abusive content returns `422` and is never broadcast or stored as approved.

### 6.2 Security Requirements
- Secrets (`JWT_SECRET`, `DATABASE_URL`, `REDIS_URL`, `AI_API_KEY`, `ADMIN_PASSWORD`) reside strictly on the server; only `NEXT_PUBLIC_API_BASE_URL` and `NEXT_PUBLIC_WS_BASE_URL` are exposed to the browser.
- Production startup fails if `JWT_SECRET` is missing or invalid.
- Never log plaintext passwords, JWTs, API keys, or internal moderation reasoning.
- All incoming payloads validated with Zod; all SQL parameterized; prompt injection in `/ask` or `/chat` cannot override system rules or execute arbitrary SQL.

---

## 7. MVP Scope vs. Future Enhancements

### 7.1 MVP Scope (Mandatory)
- Monorepo foundation, PostgreSQL schema/migrations/seed, `GET /api/health`.
- Auth (`signup`, `login`, `me`), hashed passwords, JWT Bearer, server-side fan/admin RBAC.
- Always-live `demo` simulator (`<= 3000 ms`), advisory lock, restart-safe monotonic `seq`, accurate scorecard math.
- `/ws` replay-before-live handoff, heartbeat, backpressure, client cursor, polling fallback.
- Next-over predictions, 6-legal-ball settlement, void incomplete overs, deterministic leaderboard.
- Moderated match chat (`5 / 10s` rate limit -> `429`, abuse -> `422`).
- Async single-ball AI commentary + database-grounded Ask-the-Match Q&A.
- Responsive, accessible Next.js UI across `/`, `/match/demo`, `/login`, `/signup`, `/profile`, `/admin`.
- Automated unit/contract/integration tests, 50-client WS load test script, Docker Compose, and full documentation.

### 7.2 Future Enhancements / Optional Bonuses
- AI innings summary with up to 3 fact-checkable highlights (`innings_summaries` table already modeled in `db.sql`).
- PWA manifest, service worker, and IndexedDB offline cache (labeled offline, no silent queued writes).
- Web Push notifications for wickets (`push_subscriptions`, `push_notification_log` modeled in `db.sql`).
- Voice Ask-the-Match feeding the exact same grounded `/ask` pipeline.
- Multi-node scale-out to 100,000 fans: Redis Streams/Kafka/NATS, cached score/leaderboard snapshots, PostgreSQL read replicas, CDN assets, dedicated fan-out layer, autoscaling on sockets/CPU/bandwidth.

---

## 8. Acceptance Criteria & Measurable Success Metrics

| Area | Acceptance Criterion / Target |
| --- | --- |
| Health & Discovery | `GET /api/health` returns exactly `{ "status": "ok" }`; `demo` present in `GET /api/matches` |
| Auth & RBAC | Duplicate email rejected (`409`); hashed passwords; client cannot self-assign `admin`; fan receives `403` on `/simulate` |
| Scoring & Feed | Unique increasing `seq` per match; extras included in total; wides/no-balls excluded from legal balls; restart preserves `seq` |
| WS Replay & Latency | Zero gaps/reordering during reconnect-during-replay; 50 clients receive >= 20 deliveries with **0 gaps** and **max <= 1000 ms** (`p50`/`p95`/`max` reported from actual run) |
| Predictions | Locked before first delivery (`409`); unique per user/over (`409`); `10`/`3`/`0` scoring; settled only at 6 legal balls; incomplete over `void` |
| Chat | 6th message in rolling 10s returns `429`; abusive message returns `422` and is not broadcast |
| AI | Feed never waits for AI; commentary uses ball fields only; Ask matches DB calculations and refuses unsupported questions |
| UX & Accessibility | Usable at 360px width; keyboard navigable; labeled inputs & visible focus; loading/empty/error/reconnecting/polling states |

---

## 9. Technical Constraints, Dependencies & Assumptions

- **Stack:** TypeScript npm-workspaces monorepo (`apps/web` Next.js 15 App Router + Tailwind CSS; `apps/api` Express + `ws`; `apps/worker`; shared `packages/{domain,contracts,database,redis,ai,match-engine}`).
- **Data stores:** PostgreSQL 15+ (required durable store); Redis 7+ (optional for dev/fallback, recommended for multi-instance Pub/Sub & rate limiting).
- **AI providers:** External HTTPS API key required for live LLM output (Gemini, Groq, or OpenRouter); system remains fully runnable without a key in deterministic fallback mode.
- **Demo data disclaimer:** Match `demo` is simulated and must always be labeled as a demo, never as a real live cricket fixture.
- **Assumptions:** Single-match demo evaluation focuses on `id = "demo"`; clock timestamps are stored in UTC and formatted locally in the UI.

---

## 10. Identified Contradictions & Documentation Gaps

To preserve accuracy without silently altering source documents, the following discrepancies were found across the five analyzed files:

1. **Additional endpoints present in `api.md` / `implementation_plan.md` but not enumerated in `project_overview.md` Section 10:** `GET /api/auth/me`, `GET /api/matches/:id`, `GET /api/matches/:id/predictions/me`, `GET /api/matches/:id/chat`, `GET /api/admin/status`, `POST /api/admin/simulator/pause`, and `POST /api/admin/simulator/resume`.
2. **`db.sql` vs. runtime migration (`001_initial_schema.sql`):** `db.sql` adds optional bonus tables (`innings_summaries`, `push_subscriptions`, `push_notification_log`), `v_innings_scorecard`, `updated_at` triggers, and stricter `CHECK` constraints (`chk_users_email_normalized`, `chk_balls_total_runs`, `chk_balls_illegal_extra`, `points_awarded IN (0, 3, 10)`) not all present in the initial migration file.
3. **Continuous `demo` cycle key gap on predictions:** `balls` includes `cycle_number` to support continuous demo match looping while keeping `seq` monotonic, whereas `predictions` and `prediction_over_results` enforce uniqueness on `(match_id, user_id, innings, over_number)` and `(match_id, innings, over_number)` **without** `cycle_number`. When `demo` loops into cycle 2, existing over numbers will collide unless predictions are scoped by `cycle_number` or archived per cycle.
4. **Password hashing choice:** `project_overview.md` permits Argon2id or bcrypt; `implementation_plan.md` specifies `bcryptjs`.
5. **WebSocket authentication ticket:** `project_overview.md` suggests supporting an `Authorization` header or short-lived WebSocket ticket; neither `api.md` nor `implementation_plan.md` defines a ticket-issuance REST endpoint.
6. **Observability metrics endpoint missing:** `project_overview.md` Section 18 specifies quantitative operational metrics (latency, replay duration, gaps, queue depth, moderation decisions), but neither `api.md` nor `architecture.md` specifies a `/metrics` endpoint or telemetry backend.
7. **Live verification items still pending:** Unit, security, and API contract tests pass (`25/25`, plus `4 skipped` DB-gated integration tests), while live PostgreSQL migration/seed runs, DB-backed integration tests, Docker Compose smoke tests, and the 50-client WebSocket load test remain pending execution.
8. **Pagination on `GET /api/matches/:id/balls`:** `project_overview.md` allows optional pagination if large histories require it, provided the client drains all pages before entering live mode; `api.md` documents only `?since=<seq>` with no cursor/page cap.
