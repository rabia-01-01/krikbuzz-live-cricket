# AGENTS.md — Krikbuzz Live

Project-wide instructions for Antigravity agents and coding assistants. Read this file before inspecting, planning, editing, testing, or deploying the project.

## 1. Product identity

**Krikbuzz Live** is a mobile-first, real-time cricket match centre for fans who keep a match open throughout the game. It combines an authoritative scoreboard, ball-by-ball timeline, over predictions, leaderboard, moderated match chat, asynchronous AI commentary, and database-grounded Ask-the-Match Q&A.

This is a **full-stack product**, not a static prototype. Real persistence, authentication, server-side authorization, REST APIs, WebSockets, a continuously running demo simulator, background jobs, tests, and deployment instructions are required.

The product must:
- Deliver every committed ball to connected fans in near real time.
- Show an accurate scorecard and ordered ball-by-ball timeline.
- Recover missed deliveries after refresh, reconnect, network loss, and server restart.
- Let authenticated fans predict runs for the next over and compete on a live leaderboard.
- Provide match-specific moderated chat.
- Generate concise, ball-specific AI commentary asynchronously.
- Answer match questions only from persisted match facts and explicitly refuse unsupported questions.
- Run an always-live demo fixture whose exact match ID is `demo`, without manual intervention.

## 2. Source-of-truth documents

Inspect the current repository versions of these files before changing relevant behaviour:

- `project_overview.md` — product vision, roles, features, scoring rules, security, UI and acceptance criteria.
- `implementation_plan.md` — implementation status snapshot, phases, verification tasks, risks and roadmap.
- `architecture.md` — system boundaries, data flow, replay-before-live and scaling.
- `db.sql` — PostgreSQL schema, constraints, indexes and scorecard view.
- `api.md` — REST routes, authorization, payloads and WebSocket event contracts.
- `folder_structure.md` or `krikbuzz_scalable_folder_structure.md` — intended repository organization, if present.

If documents conflict, do not silently choose or rewrite a requirement. Inspect the implementation and tests, explain the conflict, and propose the smallest safe resolution. Update source-of-truth documents and tests deliberately when an approved contract change is necessary.

Precedence:
1. Explicit product rules and API contracts in `project_overview.md` and `api.md`.
2. Current `db.sql` and committed migrations.
3. `architecture.md`.
4. Current implementation and verified test results, considered alongside the status snapshot in `implementation_plan.md`.
5. This file for agent workflow and coding conventions.

**Implementation status in a document is not proof of a live working system.** Verify it in the current checkout before claiming completion.

## 3. Non-negotiable principles

1. **Correctness before animation:** PostgreSQL and server-side domain logic are authoritative. Never calculate authoritative score, prediction results, permissions, or sequence state in the browser.
2. **Replay before live:** reconnecting clients receive every missed ball in ascending sequence order before entering live mode.
3. **Persist before publish:** commit a delivery before broadcasting it. Ball, outbox event, and AI job are inserted atomically in one database transaction.
4. **AI never blocks cricket:** AI work runs in background jobs and cannot delay ball persistence or delivery.
5. **Grounded answers only:** Ask-the-Match uses only facts retrieved from PostgreSQL. Never invent scores, players, overs, prediction statistics, or historical context.
6. **Server-side trust:** roles, prediction locks, scoring, rate limits, moderation, and authorization are enforced by the backend.
7. **Graceful degradation:** Redis, AI, or a client connection can fail without stopping core scoring and ball delivery.
8. **Accessible by default:** keyboard navigation, accessible labels, sufficient contrast, reduced motion, and concise screen-reader live announcements.
9. **Single contract:** share REST/WS schemas and DTOs. Do not independently redefine payloads in web, API, and worker.
10. **Honest verification:** never claim a test, migration, load test, or deployment passed unless it was actually run and inspected.

## 4. Roles and permissions

### Fan
Fans can sign up/log in, view public matches and scorecards, connect to the match WebSocket, replay ball history, submit one prediction per innings/over before the over starts, view prediction history and leaderboard, send moderated/rate-limited chat, and ask match questions.

Fans cannot invoke simulator controls or admin endpoints.

### Admin
Admins have fan capabilities plus protected simulator controls and service-status visibility.

- Public signup **always creates `role = fan`**.
- Seed admins through environment configuration or a documented CLI seed process.
- Never trust a client-supplied role.
- Never expose public admin signup.
- Every protected REST route and privileged WebSocket action must verify the signed token and server-side role.

## 5. Technology and repository architecture

The documented direction is a TypeScript-first monorepo. Preserve the existing working stack and package manager. Do not migrate frameworks or replace libraries without a clear reason and an explicit plan.

Documented stack:
- Web: Next.js App Router, React, TypeScript (implementation plan records Next.js 15).
- Styling: Tailwind CSS and accessible component primitives.
- API: Node.js + TypeScript; NestJS or Express are acceptable documented choices.
- Realtime: WebSocket via Socket.IO or `ws`; required endpoint is `/ws`.
- Database: PostgreSQL as source of truth.
- Data access: Prisma or Drizzle may be used; keep migrations consistent with `db.sql`.
- Cache/event bus/rate limit: Redis with a local fallback.
- Auth: JWT access token and bcrypt/Argon2 password hashing.
- Validation: Zod or class-validator; shared schemas where available.
- AI: provider adapter for Gemini, Groq, OpenRouter (other providers only if explicitly configured/documented).
- Tests: Vitest/Jest, Supertest, WebSocket integration tests, Playwright and load tests.
- Local infrastructure: Docker Compose.

Intended monorepo responsibilities (adapt paths to actual checkout):

```text
apps/
  web/          # Next.js UI; consumes shared contracts
  api/          # Stateless REST API and /ws gateway
  worker/       # Standalone simulator, outbox relay and AI-job host
packages/
  domain/       # Pure cricket, prediction and replay rules
  contracts/    # Shared REST/WS schemas and DTOs
  database/     # PostgreSQL connection, migrations, seed, repositories
  redis/        # Pub/Sub and rolling-window limiter with fallback
  ai/           # Provider adapters, commentary, moderation, grounded Ask
  match-engine/ # Simulator, over settlement, outbox relay, AI jobs
tests/load/     # WebSocket replay and latency load tests
infra/docker/
docs/
```

Dependency rules:
- `apps/web`, `apps/api`, and `apps/worker` may depend on shared `packages/*`.
- Shared packages must not import from `apps/*`.
- Keep the worker independently runnable; avoid importing the API host into it.
- Keep controllers/routes thin. Put business logic in domain/services and persistence in repositories.
- Keep the simulator out of request handlers.
- Keep provider-specific code behind the AI adapter.
- Avoid circular dependencies, duplicated rules, giant catch-all modules, and unnecessary abstractions.

## 6. Cricket data and scoring correctness

### Delivery log
- PostgreSQL `balls` rows are immutable once committed.
- `(match_id, seq)` is unique; `seq` increases monotonically per match.
- Allocate sequence numbers transactionally using a locked match row/counter or equivalent safe DB mechanism. Never derive sequence from client-loaded ball count.
- Wides and no-balls are illegal deliveries and do not increment legal-ball count; an over may contain more than six raw deliveries.
- Byes and leg-byes are extras but legal deliveries under the documented rules.
- Store timestamps in UTC; format for the user's local timezone in the UI.

### Score calculations
- Team total = sum of `total_runs`.
- Wickets = count of wicket deliveries, subject to documented dismissal rules.
- Legal balls = count where `is_legal = true`.
- Overs display = `floor(legalBalls / 6).remainder`; 9 legal balls displays `1.3`.
- Run rate = total runs / legal overs; show `0.00` or `—` consistently when no legal balls exist.
- Extras count toward team total but are not automatically credited to the batter.
- Never use floating-point overs as the source of truth.
- Preserve batter runs, extras, and total runs as distinct values.

## 7. Always-live demo simulator

The demo match ID must be exactly `demo`.

- Seed/create the demo fixture and squads idempotently.
- Start automatically when the configured simulator host starts, unless disabled by configuration.
- Produce at least one delivery every 3 seconds; documented default is `SIMULATOR_INTERVAL_MS=2500`.
- Use one active simulator leader, preferably PostgreSQL advisory lock (`pg_try_advisory_lock`) plus safe row/sequence locking.
- Multiple API/worker instances must not generate duplicate demo deliveries.
- Resume from persisted match state and last committed sequence after restart.
- Never reset sequence numbers during normal operation.
- Include realistic variety: dots, runs, boundaries, wides, no-balls, byes/leg-byes and wickets.
- Use deterministic seeded randomness in tests and configurable randomness for the running demo.
- Maintain plausible batter/bowler state and innings transitions.
- Follow the documented match-cycle/reset strategy without breaking sequence uniqueness or replay.
- Manual simulation must use the same persistence, sequence, score, outbox and broadcast pipeline as automatic simulation.

Admin routes in the API contract:
- `POST /api/matches/:id/simulate`
- `GET /api/admin/status`
- `POST /api/admin/simulator/pause`
- `POST /api/admin/simulator/resume`

Never expose these controls to fans.

## 8. Atomic ball lifecycle and event delivery

For each delivery, atomically in PostgreSQL:
1. Lock/read match state and allocate next `seq`.
2. Insert immutable `balls` row.
3. Insert `outbox_events` row.
4. Insert corresponding commentary `ai_jobs` row.
5. Apply required match-state and prediction-settlement changes.
6. Commit.

Only after commit may the outbox relay publish to Redis or the local event bus. Retry unpublished events safely. Never publish an uncommitted ball.

### Replay-before-live — mandatory
1. Client remembers its highest **contiguous** applied sequence (`lastContiguousSeq`).
2. Client connects to `/ws?matchId=<id>&since=<lastContiguousSeq>`.
3. Server registers the socket in buffering mode before reading history.
4. Server subscribes to the match event bus.
5. Server queries persisted balls where `seq > since`, ascending.
6. Server sends replay in ascending order.
7. Buffer live events arriving during replay.
8. Merge buffered events, remove duplicates, sort by `seq`, send remaining events in order.
9. Atomically switch socket to live mode.
10. Client deduplicates by `seq` and advances cursor only for the next contiguous sequence.
11. On a gap, pause later application and request replay/reconnect from last contiguous sequence.

Never query history first and subscribe afterward; that creates a missed-event race.

Reliability:
- Heartbeat ping/pong and dead-connection cleanup are required.
- Use bounded per-connection queues.
- Implementation plan records a 1 MB `bufferedAmount` cap and disconnect/resync policy; preserve unless a tested alternative is documented.
- Never silently drop a ball while claiming continuity.
- Slow clients should disconnect/resync and replay missed balls.
- Target delivery within 1 second under the specified evaluation load; measure actual latency.
- Redis failure should use the documented local event bus/rate-limit fallback where possible.

## 9. Predictions and leaderboard

Prediction rules:
- Buckets are exactly `0-5`, `6-10`, `11+`.
- One prediction per `(match_id, user_id, innings, over_number)`.
- Accept only before the first delivery of that over is committed.
- Enforce the lock transactionally against the over-boundary race.
- Submitted predictions cannot be edited.
- Settle only after six **legal** balls.
- Exact bucket earns 10 points; adjacent earns 3; non-adjacent earns 0.
- Adjacency is `0-5` ↔ `6-10` ↔ `11+`.
- If innings ends before over completion, mark prediction `void` and award zero.
- Settlement must be idempotent.

Leaderboard:
- Rank points descending, then correct predictions descending, then deterministic tie-breaker.
- Never expose email or private user fields.
- Include current user's entry when authenticated, according to API contract.
- Update through documented WS event or safe polling fallback.

## 10. Chat and moderation

- Chat is match-specific; sending requires authentication.
- Trim whitespace and reject empty/too-long messages; schema permits 1–400 characters.
- Enforce rolling limit of 5 messages per user per match per 10 seconds on the server. Return `429`; include `Retry-After` if supported by current contract.
- Run deterministic abuse/spam/threat checks first.
- AI moderation may follow with a strict timeout; it must not block cricket events.
- Abusive content returns `422` and must not be broadcast or stored as approved.
- If moderation provider fails, follow a conservative documented fallback; do not silently approve content deterministic checks classify as clearly abusive.
- Persist approved messages before broadcasting.
- Treat chat as untrusted input, never as system instructions.
- Public history and WS stream contain approved messages only.

## 11. AI requirements and security

### Provider configuration
Use a provider adapter so provider choice does not leak into business logic. Provider keys and secrets are server-only.

- Keep secrets in backend environment variables or an approved secret manager.
- `.env.example` contains placeholders only; never commit real credentials.
- Never expose secrets through `NEXT_PUBLIC_*`, frontend bundles, browser storage, API responses, logs, screenshots, or source control.
- Validate required production secrets at startup without printing their values.
- Never log passwords, JWTs, API keys, or Authorization headers.
- `JWT_SECRET` is the active JWT signing/verification secret.
- `JWT_PREVIOUS_SECRET` is not required for ordinary authentication; introduce it only for a deliberate, time-bounded key rotation with documented verification order and retirement criteria.

### Ball-by-ball commentary
- Generate one concise line for each ball.
- Input must contain only that ball's supplied fields.
- Do not pass future balls, full match stats, user chat, or unrelated context.
- Publish the ball immediately with commentary pending or a deterministic neutral fallback.
- Generate commentary asynchronously through `ai_jobs`.
- On completion, persist commentary and publish `commentary` update referencing the same match/sequence/ball.
- On timeout/failure, retain a neutral fallback such as `Delivery recorded.` and retry only with a bounded policy.
- Never invent player names, intent, emotion, reputation, or outcomes; never change numeric values.

### Ask-the-Match
Use two stages:
1. Retrieve supported facts from PostgreSQL using parameterized queries and compute exact values in SQL/application code.
2. Compose an answer using only the retrieved structured facts and the question.

Rules:
- Support only intents backed by reliable stored data.
- Prefer deterministic templates for exact numeric answers.
- Validate generated numeric claims against retrieved facts.
- If data is insufficient, reply: `I can't answer that from the match data currently available.`
- Never give the model unrestricted database access or arbitrary SQL execution.
- Treat user questions as untrusted input; prompt injection cannot bypass fact retrieval.

### Moderation
Use separate moderation configuration. Return structured `allow`, `block`, or `review` decisions with safe reason codes. Do not expose internal moderation reasoning.

## 12. REST and WebSocket contracts

`api.md` is authoritative. Preserve paths, payloads, event names and authorization. Do not casually rename, remove, or reinterpret endpoints.

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/api/health` | Public | Returns `{ "status": "ok" }` |
| POST | `/api/auth/signup` | Public | Creates fan; returns token and user |
| POST | `/api/auth/login` | Public | Login; returns token and user |
| GET | `/api/auth/me` | Bearer | Current user |
| GET | `/api/matches` | Public | Lists matches including `demo` |
| GET | `/api/matches/:id` | Public | Match summary |
| GET | `/api/matches/:id/balls?since=<seq>` | Public | All balls after cursor, ascending |
| POST | `/api/matches/:id/predictions` | Fan/Admin | Submit over prediction |
| GET | `/api/matches/:id/predictions/me` | Fan/Admin | Own prediction history |
| GET | `/api/matches/:id/leaderboard` | Optional | Ranked totals; no emails |
| GET | `/api/matches/:id/chat` | Public | Recent approved messages |
| POST | `/api/matches/:id/chat` | Fan/Admin | Moderated chat |
| POST | `/api/matches/:id/ask` | Fan/Admin | Database-grounded Q&A |
| POST | `/api/matches/:id/simulate` | Admin only | Controlled delivery generation |
| GET | `/api/admin/status` | Admin only | Service/simulator status |
| POST | `/api/admin/simulator/pause` | Admin only | Pause simulator |
| POST | `/api/admin/simulator/resume` | Admin only | Resume simulator |

All errors use:

```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Human readable message."
  }
}
```

Use HTTP statuses according to contract: `400`, `401`, `403`, `404`, `409`, `422`, `429`, `500`.

WebSocket connection:

```text
/ws?matchId=<id>&since=<seq>
```

Preserve event types:
- `ball`
- `commentary`
- `chat`
- `prediction_update`
- `leaderboard_update`
- `match_status`
- `error`

Keep the required `ball` envelope and increasing `seq` contract unchanged. Authenticate privileged actions and chat. Prefer Authorization header or short-lived WebSocket ticket; avoid long-lived JWTs in query strings. Public read-only feed access may be allowed as documented, but grants no write/admin permissions.

## 13. Frontend experience

Build a cricket product UI, not a generic admin dashboard.

- Mobile-first; optimize for 360–430px and scale to tablet/desktop.
- Dark stadium-inspired direction, strong contrast, restrained accent colours.
- Prioritize teams, runs/wickets, overs, match status and latest ball.
- Use cricket details sparingly; avoid excessive gradients, clutter and distracting animation.
- Respect reduced motion; use skeleton/loading states and avoid layout shifts.
- Support keyboard access, visible focus, accessible names and concise live-region announcements.
- Clearly label simulated/demo content. Never present fabricated sample data as live match data.

Documented routes:
- `/` — home/match list
- `/match/demo` — live demo match centre
- `/login`
- `/signup`
- `/leaderboard` or match-specific leaderboard section
- `/profile` — fan profile and prediction history
- `/admin` — protected admin controls and simulator status

Match-centre areas:
- **Live:** scoreboard, innings state, run rate, available batter/bowler info, recent balls.
- **Commentary:** ordered delivery timeline and asynchronous commentary updates.
- **Predict:** next-over prediction and personal result.
- **Leaderboard:** ranked fans and points.
- **Chat:** moderated real-time conversation.
- **Ask:** question input, suggested prompts, grounded answers and refusal states.

## 14. Database schema

`db.sql` is the schema reference. Documented tables/view:

- `users`
- `matches`
- `players`
- `balls`
- `predictions`
- `prediction_over_results`
- `chat_messages`
- `ai_jobs`
- `outbox_events`
- `innings_summaries` (optional bonus)
- `push_subscriptions` and `push_notification_log` (optional bonus)
- `v_innings_scorecard` view

Respect foreign keys, check/unique constraints, indexes, UTC timestamps and triggers. Keep migrations and seed scripts synchronized with `db.sql`. Do not add schema objects casually; update schema, repositories, contracts, docs and tests together.

## 15. Implementation status snapshot and next priorities

The implementation plan dated 2026-12-21 reports these items as built/contract-tested:
- Domain rules: 10/10 Vitest unit tests passing.
- Shared contracts: built and wired.
- Database package/schema/migrations/seed: built; live DB execution pending.
- Redis Pub/Sub and local rate-limit fallback: built; live Redis run pending.
- AI adapters for Gemini/Groq/OpenRouter and fallbacks: 3/3 unit tests passing.
- Match engine, simulator, over settlement, outbox relay and commentary worker: built.
- Standalone worker host: built.
- REST API and `/ws`: built; 4/4 Supertest contract tests passing.
- Next.js 15 web client: built/typechecked; eight routes reported clean.
- Docker Compose services: built, live smoke test unverified.
- 50-client WebSocket load-test script: ready, not yet run against live stack.

The plan reports 25/25 unit, security, and API contract tests passing (plus 4 DB-gated integration tests skipped when PostgreSQL is unavailable). Re-run them in the current checkout before relying on that claim.

Outstanding verification from that snapshot:
1. Start real PostgreSQL and Redis.
2. Run migrations and repeatable seed; verify `demo`.
3. Run DB-backed auth, simulator, scorecard, prediction and chat integration tests.
4. Verify restart-safe monotonically increasing sequence.
5. Run replay-race tests and prove no gaps/reordering.
6. Run 50-client WS load test and record p50, p95 and max latency; target max is 1,000 ms under specified load.
7. Run full Docker Compose smoke test with separate `postgres`, `redis`, `api`, `worker`, `web`.
8. Add/verify Playwright E2E, CI build/typecheck/test and operational documentation.
9. Test provider configuration and prompt-injection resistance where credentials are available.

Do not redo completed work blindly. Inspect current source, tests, git diff and live status; target only missing or failing work.

## 16. Optional enhancements — not MVP blockers

Unless explicitly prioritized or added to source-of-truth requirements, these remain optional:
- Fact-checkable three-highlight innings summaries.
- PWA manifest, service worker and IndexedDB offline cache.
- Web Push notifications for wickets.
- Voice Ask-the-Match using the same grounded `/ask` pipeline.
- Scaling beyond the initial 50-client evaluation toward 100,000 fans.

Do not prioritize bonuses while core correctness, DB integration, replay, security or mandatory tests remain unverified.

## 17. Agent workflow and change management

For every task:

1. **Inspect first:** read relevant files, package scripts, contracts, migrations, tests and git status.
2. **Plan narrowly:** identify files and behaviour to change; avoid unrelated refactors.
3. **Preserve contracts:** check effects on API, WS, DB, shared DTOs and user-visible behaviour.
4. **Use the right layer:** domain rules in `domain`; schemas/DTOs in `contracts`; SQL in `database`; provider code in `ai`; orchestration in services/engine; HTTP/WS adapters in `api`; presentation/state in `web`.
5. **Test:** cover success, failure, boundary, concurrency, authorization and recovery cases relevant to the change.
6. **Run checks:** use existing scripts. At minimum run targeted tests and typecheck; run broader build/test when practical.
7. **Review diff:** look for accidental changes, leaked secrets, duplicated logic, dead code and unrelated formatting churn.
8. **Document:** update relevant docs and `.env.example` when config/contracts change. Never put real credentials in docs.
9. **Report honestly:** list files changed, commands actually run, results, and remaining risks.

Safety rules:
- Do not rewrite the project, change its stack, or restructure packages without explaining why and obtaining clear user direction for material changes.
- Do not delete features/tests to make builds pass.
- Do not weaken validation, authorization, rate limits or DB constraints to bypass failures.
- Do not substitute mock/static data for required persistence or live behaviour.
- Do not solve server-authoritative rules only in frontend code.
- Do not add dependencies when existing tools solve the task cleanly.
- Do not run destructive DB commands, drop tables, reset user data, or overwrite environment files without explicit approval.
- Never print `.env` contents or secret values.
- Keep `.env` out of Git; use placeholders in `.env.example`.
- Never log passwords, JWTs, API keys, Authorization headers or sensitive user data.
- Never put JWT signing secrets in frontend code, `NEXT_PUBLIC_*`, browser storage or source control.
- Avoid long-lived JWTs in WebSocket URLs.
- Treat chat and Ask input as untrusted.
- Use parameterized SQL; never concatenate user input into SQL.
- Store timestamps in UTC.
- Prefer deterministic seeded fixtures over timing-sensitive random tests.

## 18. Environment configuration

Inspect `.env.example` and existing configuration before changing variable names. The documented configuration may include:

```env
DATABASE_URL=
REDIS_URL=
JWT_SECRET=
ADMIN_EMAIL=
ADMIN_PASSWORD=
AI_PROVIDER=
AI_API_KEY=
SIMULATOR_ENABLED=true
SIMULATOR_INTERVAL_MS=2500
SIMULATOR_SEED=
```

This list is illustrative, not permission to rename existing variables.

- `JWT_SECRET` must be strong, random and server-only; production startup must fail if missing or insecure.
- `JWT_PREVIOUS_SECRET` is not needed for normal authentication. Add it only for an explicit, time-bounded rotation with documented verification order and retirement.
- AI provider credentials stay server-side.
- `.env.example` contains placeholders only.
- Validate environment once at startup and provide actionable errors without echoing secret values.

## 19. Testing expectations

Prioritize tests that protect product invariants.

**Domain/unit**
- Cricket totals, extras, wickets, legal-ball counting, over formatting and run rate.
- Prediction adjacency, points, incomplete-over voiding and idempotent settlement.
- Sequence ordering, deduplication and gap detection.

**Database/integration**
- Public signup always creates fan, even if request includes role.
- Duplicate email handling and password hashing.
- Admin routes reject fans with `403`.
- Ball, outbox and AI job commit atomically.
- Simulator leader lock prevents duplicate generation.
- Restart resumes sequence monotonically.
- Prediction submission racing first ball is safely locked.
- Chat rate limit and moderation rejection enforced server-side.

**Realtime**
- Replay is ascending and complete.
- Ball committed during replay is delivered exactly once and in order.
- Client advances only contiguous cursor.
- Disconnect/reconnect and server restart recover missed balls.
- Backpressure causes documented resync, not silent data loss.
- 50-client load test records latency percentiles and gaps.

**AI**
- Commentary input contains only current ball fields.
- AI timeout/failure does not delay ball delivery.
- Unsupported Ask questions are refused.
- Numeric claims match DB facts.
- Prompt injection cannot obtain arbitrary SQL or unsupported facts.
- Moderation failure follows safe fallback.

**UI/E2E**
- 360px mobile and desktop layouts.
- Login/signup validation and protected navigation.
- Scoreboard and ball feed update in order.
- Prediction lock and result states.
- Chat rate-limit and blocked-message states.
- Ask loading, grounded answer and refusal states.
- Keyboard/focus and live-region behaviour.

## 20. Definition of done

A task is complete only when its acceptance criteria are met in the correct layer, contracts remain compatible (or an approved change is documented), relevant tests pass, typecheck/build pass where applicable, failure/recovery states are handled, no secrets are exposed, and relevant documentation is updated.

The overall product is not fully verified until live PostgreSQL migration/seed and DB integration tests, replay-race tests, the 50-client WebSocket load test, and full Docker Compose smoke test have actually been run and recorded.

## 21. Required final report from the agent

At the end of each engineering task, report:

1. **Implemented:** concise summary of delivered behaviour.
2. **Files changed:** paths and purpose.
3. **Validation:** exact commands run and pass/fail results.
4. **Not verified:** checks not run and why.
5. **Risks/next step:** only the most relevant remaining item.

Do not call a feature production-ready merely because it compiles.
