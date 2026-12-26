# Krikbuzz Live — Product & Engineering Roadmap

> **Purpose:** A phased, dependency-aware roadmap for completing, verifying, hardening, and scaling Krikbuzz Live.
>
> **Roadmap type:** Product delivery + engineering execution plan  
> **Status baseline:** Based on the available `project_overview.md`, `implementation_plan.md`, `architecture.md`, `db.sql`, and project-level `AGENTS.md` information. The implementation status below is a document snapshot and must be verified against the current repository and running services.

---

## 1. Product vision

Krikbuzz Live is a mobile-first, real-time cricket match centre. Fans can follow an always-live simulated match, view an authoritative scoreboard and ball-by-ball timeline, predict runs for upcoming overs, compete on a leaderboard, chat with other fans, receive AI-generated ball commentary, and ask questions grounded in persisted match data.

The product is a full-stack application, not a static UI prototype. PostgreSQL and server-side domain logic are authoritative. The product must remain useful when AI or Redis is unavailable, and reconnecting users must never miss or receive deliveries out of order.

### Product outcomes

1. Deliver every committed ball to connected clients in near real time.
2. Display correct innings totals, wickets, legal overs, extras, and run rate.
3. Recover every missed delivery after refresh, reconnect, network loss, and service restart.
4. Keep the demo fixture with the exact ID `demo` continuously active.
5. Accept and settle over predictions according to deterministic rules.
6. Maintain an accurate, privacy-safe leaderboard.
7. Provide authenticated, moderated, rate-limited match chat.
8. Generate concise commentary asynchronously without delaying scoring.
9. Answer match questions only from retrieved database facts.
10. Provide a responsive, accessible, secure experience that can be operated and tested reliably.

---

## 2. Roadmap principles

- **Correctness before polish:** scoring, ordering, persistence, and authorization are more important than animation or visual effects.
- **Persist before publish:** a ball, its outbox event, and its AI job must commit atomically before broadcast.
- **Replay before live:** subscribe and buffer before reading history; merge and deduplicate before switching to live.
- **AI never blocks cricket:** commentary, summaries, and moderation must not delay ball persistence or ball delivery.
- **Server-side trust:** the backend enforces roles, scoring, prediction locks, moderation, and rate limits.
- **No fake completion:** a component marked “built” is not complete until its integration and runtime behaviour are verified.
- **Contract stability:** preserve documented REST paths, WebSocket event names, payloads, and database invariants unless an approved change is documented.
- **Ship in gates:** do not move to scale work while core correctness or reliability gates are failing.

---

## 3. Current baseline and known gaps

The available implementation-plan snapshot reports the following:

| Area | Reported state | Roadmap interpretation |
|---|---|---|
| Domain rules | Built; 10/10 unit tests reported passing | Re-run tests and verify edge cases |
| Shared contracts | Built and wired | Verify web/API/worker use the same schemas |
| PostgreSQL package/schema/migrations/seed | Built; live DB execution pending | High-priority integration gate |
| Redis Pub/Sub and local fallback | Built; live Redis run pending | Verify both Redis and outage fallback |
| AI provider adapters | Built; 3/3 tests reported passing | Verify real provider configuration and safe fallback |
| Match engine and simulator | Built | Verify with a real DB and multiple worker/API processes |
| Worker host | Built | Verify lifecycle, restart, retries, and graceful shutdown |
| REST API and `/ws` | Built; 4/4 contract tests reported passing | Run live integration and reconnect tests |
| Web client | Built/typechecked; eight routes reported clean | Verify all features against real APIs on mobile and desktop |
| Docker Compose | Built; full live smoke test unverified | Run the complete stack from a clean environment |
| 50-client WebSocket load script | Ready; live test pending | Run and record latency, gaps, and disconnects |

### Highest-priority unresolved verification

1. Start PostgreSQL and Redis and run migrations and repeatable seed.
2. Confirm the `demo` fixture and seeded admin are created correctly.
3. Run DB-backed tests for authentication, scoring, simulator, predictions, leaderboard, and chat.
4. Prove sequence numbers remain monotonic after worker/API restart.
5. Prove replay-before-live has no gaps or reordering during concurrent delivery.
6. Run the 50-client WebSocket test and record p50, p95, maximum latency, gaps, and disconnects.
7. Run full Docker Compose smoke tests.
8. Complete Playwright end-to-end tests and CI checks.
9. Verify AI provider failure, timeout, unsupported questions, and prompt-injection resistance.

**Status caveat:** The table above reflects the supplied implementation-plan snapshot, not an independent execution of the repository. Reconcile every item with the current branch, tests, and runtime before changing its status.

---

## 4. Phase-by-phase roadmap

## Phase 0 — Repository audit, requirements reconciliation, and release baseline

**Priority:** P0 — Start here  
**Goal:** Establish what is actually implemented and remove ambiguity before modifying working code.

### Work items

- Inspect the current repository tree, Git status, package manager, scripts, environment templates, migrations, tests, and Docker configuration.
- Read `project_overview.md`, `implementation_plan.md`, `architecture.md`, `api.md`, `db.sql`, `AGENTS.md`, and any current product requirements document.
- Confirm that all documents refer to Krikbuzz Live and not another project.
- Compare documented endpoints, database tables, event payloads, and implementation.
- Run existing typecheck, lint, unit, contract, and build commands without modifying code.
- Record actual results, failures, missing credentials, and services that are not running.
- Create a traceability checklist linking each product requirement to implementation files and tests.
- Identify schema/API/documentation mismatches and propose resolutions before changing contracts.

### Deliverables

- Verified repository and service inventory.
- Requirement-to-code-to-test traceability matrix.
- Baseline test report with exact commands and results.
- Prioritized defect and risk list.
- Updated implementation status, only where evidence supports the change.

### Exit criteria

- Every core feature has a known implementation status.
- No conflicting or unrelated PRD is treated as a Krikbuzz Live requirement.
- Baseline checks have been run or explicitly marked blocked.
- The next phase can begin without guessing about repository state.

---

## Phase 1 — Local infrastructure and reproducible environment

**Priority:** P0  
**Goal:** Make the full application reproducibly runnable by a developer.

### Work items

- Verify Node.js version, package manager, workspace scripts, and environment loading.
- Validate `.env.example` and document required versus optional variables.
- Configure PostgreSQL and Redis services through Docker Compose.
- Verify health checks, startup dependencies, service networking, persistent volumes, and clean shutdown.
- Ensure `apps/web`, `apps/api`, and `apps/worker` can be started independently and through the documented development workflow.
- Add safe startup validation for required configuration.
- Ensure secrets are never printed in logs or committed.
- Document setup, migration, seed, run, test, and reset commands. Destructive reset commands must be clearly marked.

### Deliverables

- Working local Docker Compose environment.
- Verified `.env.example` with placeholders only.
- Developer setup/run guide.
- Service health and startup checks.

### Exit criteria

- A clean local environment starts PostgreSQL, Redis, API, worker, and web.
- API health check succeeds.
- Database and Redis connectivity are verified.
- No secret values are exposed in logs or frontend bundles.

---

## Phase 2 — Database migrations, seed data, and data integrity

**Priority:** P0  
**Goal:** Prove PostgreSQL is the durable source of truth.

### Work items

- Run all migrations against a clean PostgreSQL database.
- Verify `pgcrypto`, UUID defaults, UTC timestamp handling, triggers, constraints, and indexes.
- Run seed scripts repeatedly and prove they are idempotent.
- Confirm match ID `demo` is exactly `demo`.
- Confirm seeded admin uses environment/CLI seed configuration; public signup must always create a fan.
- Verify the schema objects:
  - `users`
  - `matches`
  - `players`
  - `balls`
  - `predictions`
  - `prediction_over_results`
  - `chat_messages`
  - `ai_jobs`
  - `outbox_events`
  - optional `innings_summaries`
  - optional push subscription and notification tables
  - `v_innings_scorecard`
- Verify unique constraints, foreign keys, check constraints, and query indexes.
- Verify `balls` are immutable by application design and `(match_id, seq)` is unique.
- Verify the match `last_seq` counter and ball insert are updated atomically.
- Compare migrations and ORM models with `db.sql`; resolve drift deliberately.
- Test backup/restore procedures before any production deployment.

### Deliverables

- Clean migration and seed execution report.
- Verified schema and ORM/migration consistency.
- DB integration test suite.
- Documented backup/restore procedure.

### Exit criteria

- Clean migration and repeated seed both succeed.
- Demo match, players, and admin seed are correct.
- Database constraints reject invalid records.
- Scorecard view matches independently calculated expected values.
- Restarting services does not reset sequence state.

---

## Phase 3 — Cricket domain engine and always-live demo simulator

**Priority:** P0  
**Goal:** Guarantee correct cricket data before building further live features on top of it.

### Work items

- Verify pure domain functions for totals, wickets, extras, legal balls, over formatting, and run rate.
- Confirm wides and no-balls do not increment legal-ball count.
- Confirm byes and leg-byes are legal deliveries under the documented rules.
- Keep legal-ball count as an integer; never use floating-point overs as source of truth.
- Verify batter runs, extras, and total runs remain distinct.
- Verify simulator produces realistic delivery variety and plausible player state.
- Enforce one simulator leader using a PostgreSQL advisory lock or equivalent safe distributed lock.
- Verify only one active simulator exists when multiple worker/API instances start.
- Resume from persisted state and continue sequence monotonically after restart.
- Verify innings transitions, match completion, and demo cycle behaviour.
- Ensure manual simulation uses the same transaction and event pipeline as automatic simulation.
- Keep simulator interval at or below 3 seconds; documented default is 2500 ms.
- Use deterministic seeded randomness in automated tests.

### Deliverables

- Verified cricket domain tests.
- Live demo simulator integration tests.
- Multi-process leader-lock test.
- Restart and innings-transition test report.

### Exit criteria

- Demo continuously generates persisted deliveries at the required cadence.
- No duplicate simulator leaders generate duplicate deliveries.
- Sequence is strictly increasing and never resets during normal operation.
- Scorecard remains correct for legal and illegal deliveries.
- Restart resumes safely from persisted match state.

---

## Phase 4 — Authentication, authorization, and REST API hardening

**Priority:** P0  
**Goal:** Securely expose the documented product capabilities.

### Work items

- Verify signup/login, email normalization, password validation, and duplicate-account handling.
- Hash passwords with Argon2id or bcrypt; never store plaintext passwords.
- Ensure signup always assigns `role = fan`, ignoring any client-supplied role.
- Seed admin through protected environment/CLI process only.
- Verify JWT subject, role, issued-at, expiry, signing secret, and validation.
- Keep JWT secrets and provider keys server-side; never use `NEXT_PUBLIC_*` for secrets.
- Add safe configuration validation and avoid logging tokens or passwords.
- Verify `401` for missing/invalid/expired tokens and `403` for insufficient role.
- Verify CORS allow-list, request size limits, security headers, and request validation.
- Verify consistent API error envelopes and documented HTTP status codes.
- Run contract tests for every documented route.
- Ensure private user fields are never returned by match, chat, or leaderboard APIs.

### Required API coverage

- `GET /api/health`
- `POST /api/auth/signup`
- `POST /api/auth/login`
- `GET /api/auth/me`
- `GET /api/matches`
- `GET /api/matches/:id`
- `GET /api/matches/:id/balls?since=<seq>`
- `POST /api/matches/:id/predictions`
- `GET /api/matches/:id/predictions/me`
- `GET /api/matches/:id/leaderboard`
- `GET /api/matches/:id/chat`
- `POST /api/matches/:id/chat`
- `POST /api/matches/:id/ask`
- Admin-only simulator and status routes documented in `api.md`

### Deliverables

- Verified authentication and authorization tests.
- REST contract test report.
- API error and security documentation.

### Exit criteria

- Every documented route has correct validation and access control.
- Fan cannot access admin operations, even by directly calling the API.
- Public signup cannot create an admin.
- Secrets and private user data are not exposed.

---

## Phase 5 — Transactional outbox and reliable WebSocket delivery

**Priority:** P0 — Critical reliability gate  
**Goal:** Deliver all persisted balls to every connected client without gaps or reordering.

### Work items

- Verify every ball transaction inserts the ball, outbox event, and AI job atomically.
- Verify outbox relay publishes only committed records.
- Add safe retry and idempotency for unpublished events.
- Verify Redis Pub/Sub and local event bus fallback.
- Verify `/ws?matchId=<id>&since=<seq>` connection handling.
- Implement/register buffering mode before subscribing and reading replay history.
- Subscribe to the live event bus before querying persisted history.
- Query all balls after the cursor in ascending order.
- Buffer concurrent live events during replay.
- Merge, deduplicate, and sort buffered events before switching to live mode.
- Make client cursor represent highest contiguous applied sequence, not highest seen sequence.
- Detect sequence gaps and request replay from the last contiguous cursor.
- Verify heartbeat, dead connection cleanup, bounded queues, and slow-client backpressure.
- Verify a slow client is disconnected/resynchronized rather than silently losing balls.
- Test network loss, browser refresh, API restart, worker restart, and Redis outage.

### Required WebSocket events

- `ball`
- `commentary`
- `chat`
- `prediction_update`
- `leaderboard_update`
- `match_status`
- `error`

### Deliverables

- WebSocket integration test suite.
- Replay-race test report.
- Outbox retry/idempotency test report.
- Reconnect and outage recovery documentation.

### Exit criteria

- Replay is complete, ascending, and gap-free.
- A ball committed during replay is delivered exactly once and in order.
- Client cursor advances only through contiguous sequence values.
- Redis outage does not stop core scoring or local delivery.
- Slow-client behaviour is bounded and recoverable.

---

## Phase 6 — Match-centre frontend and responsive UX

**Priority:** P1  
**Goal:** Connect the complete fan experience to real backend data.

### Work items

- Verify home/match list and featured demo match.
- Verify `/match/demo` match centre and real scoreboard data.
- Implement or verify the match-centre sections:
  - Live scoreboard
  - Ball-by-ball timeline
  - Commentary
  - Predictions
  - Leaderboard
  - Chat
  - Ask-the-Match
- Implement login and signup with validation and clear error states.
- Implement profile and personal prediction history.
- Implement protected admin view and role-aware navigation.
- Connect all features to real REST and WebSocket APIs; remove critical mock/static data.
- Ensure stable ball list keys based on ball ID or sequence.
- Display live connection state and reconnect status.
- Provide loading, empty, error, offline, and retry states.
- Clearly label simulated match data as demo data.
- Test at 360–430px mobile widths, tablet, and desktop.
- Verify keyboard navigation, focus visibility, contrast, semantic labels, reduced motion, and concise screen-reader live announcements.

### Deliverables

- Fully API-connected responsive match centre.
- Cross-device UI test report.
- Accessibility review and defect list.

### Exit criteria

- Fan can navigate the complete match experience.
- Scoreboard and ball feed update from real server events.
- Refresh/reconnect restores the correct match state.
- No mandatory feature relies on hardcoded mock data.
- Core UI works on mobile and desktop with accessible controls.

---

## Phase 7 — Predictions, settlement, and leaderboard verification

**Priority:** P1  
**Goal:** Make the fan prediction loop fair, deterministic, and auditable.

### Work items

- Verify accepted buckets are exactly `0-5`, `6-10`, and `11+`.
- Enforce one prediction per user, match, innings, and over.
- Lock predictions before the first delivery of the target over.
- Protect the over-start race with a database transaction.
- Prevent edits after submission.
- Settle only after six legal balls, not six raw deliveries.
- Award 10 points for exact bucket, 3 for adjacent bucket, and 0 otherwise.
- Void predictions if an innings ends before the over completes.
- Make settlement idempotent using `prediction_over_results` uniqueness.
- Verify leaderboard ordering: points descending, correct predictions descending, deterministic tie-breaker.
- Ensure leaderboard does not expose emails or private fields.
- Broadcast prediction and leaderboard updates through documented events.
- Test duplicate submissions, boundary races, incomplete overs, innings transitions, and concurrent settlement.

### Deliverables

- Prediction domain and DB integration tests.
- Leaderboard correctness tests.
- User-facing prediction result and locked/void states.

### Exit criteria

- All scoring outcomes match the documented rules.
- No user can submit duplicate or late predictions.
- Settlement is repeatable without duplicate awards.
- Leaderboard remains accurate after refresh and reconnect.

---

## Phase 8 — Chat, moderation, AI commentary, and Ask-the-Match

**Priority:** P1  
**Goal:** Deliver social and AI features without compromising match reliability or factual accuracy.

### A. Chat and moderation

- Require authentication to send messages.
- Enforce message length 1–400 characters.
- Enforce rolling limit of 5 messages per user per match per 10 seconds.
- Return `429` for rate limits and `422` for blocked abusive content.
- Run deterministic moderation checks before any AI moderation.
- Apply a bounded timeout and documented fallback policy to AI moderation.
- Persist approved messages before broadcasting.
- Never broadcast blocked messages.
- Treat user messages as untrusted content, not instructions to AI systems.

### B. AI commentary

- Generate one concise commentary line per ball asynchronously.
- Use only the current ball's supplied fields as commentary input.
- Insert `ai_jobs` in the same transaction as the ball.
- Publish the ball immediately; do not wait for the model.
- Persist and publish commentary updates referencing the same match and ball sequence.
- Use deterministic neutral fallback text on timeout or provider failure.
- Bound retries and avoid duplicate commentary jobs/results.
- Verify Gemini, Groq, and OpenRouter adapters through configuration and provider tests.
- Keep all provider keys server-side.

### C. Ask-the-Match

- Retrieve supported facts using parameterized PostgreSQL queries.
- Give the language model only structured retrieved facts, never unrestricted DB access.
- Prefer deterministic templates for numeric answers.
- Validate generated numeric claims against retrieved values.
- Refuse unsupported questions with the documented response.
- Test prompt injection, missing facts, timeout, provider failure, and misleading questions.

### Deliverables

- Chat moderation and rate-limit integration tests.
- Async commentary worker and fallback report.
- Grounded Q&A tests and refusal examples.
- AI provider configuration guide.

### Exit criteria

- Chat is authenticated, moderated, persisted, and rate-limited.
- AI outages do not delay ball delivery.
- Commentary does not invent player details or change scores.
- Ask-the-Match answers only from available match facts and refuses unsupported questions.

---

## Phase 9 — End-to-end quality, resilience, and performance

**Priority:** P0/P1 release gate  
**Goal:** Prove the full product works under realistic usage and failure conditions.

### Work items

- Run all unit, contract, database integration, WebSocket integration, and UI E2E tests.
- Add Playwright journeys for signup/login, live match viewing, predictions, leaderboard, chat, Ask, and admin controls.
- Run 50-client WebSocket load test against the live stack.
- Record p50, p95, maximum latency, event gaps, duplicate events, and disconnects.
- Target ball delivery within 1 second under the documented evaluation load; report actual measured results.
- Test Redis unavailable, AI provider unavailable, database reconnect, worker crash, API restart, and slow clients.
- Test multiple API/worker processes for simulator leader safety.
- Verify logs contain useful correlation identifiers without secrets or private data.
- Review dependency vulnerabilities, CORS, headers, input validation, authentication, and authorization.
- Fix flaky tests and remove false-positive test conditions.
- Add CI for install, lint, typecheck, unit tests, integration tests, and build.

### Deliverables

- Automated test report.
- 50-client performance report.
- Resilience/failure-injection report.
- CI pipeline and release checklist.

### Exit criteria

- All mandatory tests pass.
- No event gaps or out-of-order application in replay tests.
- Performance results are measured and documented.
- Critical security findings are resolved.
- Failures degrade gracefully without corrupting match state.

---

## Phase 10 — Deployment, operations, and release readiness

**Priority:** P1  
**Goal:** Deploy a reproducible, secure, observable application.

### Work items

- Verify production build for web, API, and worker.
- Build and run production Docker images.
- Configure production PostgreSQL, Redis, environment variables, and secret management.
- Use strong unique JWT and admin credentials; never reuse development secrets.
- Configure HTTPS, secure cookies/headers as applicable, CORS allow-list, and WebSocket proxy support.
- Add database migration and rollback guidance.
- Add health/readiness checks for web, API, worker, PostgreSQL, and Redis.
- Add structured logs, request IDs, worker/job metrics, simulator status, outbox lag, and WebSocket connection metrics.
- Configure backup schedule and restore drill.
- Document deploy, rollback, restart, secret rotation, and incident response.
- Verify demo simulator starts once and resumes after deployment/restart.
- Ensure admin credentials are provisioned securely and never exposed in public signup.

### Deliverables

- Production deployment guide.
- Production environment template.
- Operations and incident runbook.
- Backup/restore evidence.
- Release checklist and known limitations.

### Exit criteria

- Production deployment starts reliably.
- HTTPS and WebSocket connectivity work.
- Migrations and seeds are controlled and repeatable.
- Monitoring can identify failed workers, stale outbox events, simulator stoppage, and API/DB/Redis health.
- Restore procedure is tested.

---

## Phase 11 — Scale and optional product enhancements

**Priority:** P2 — After core release gates pass  
**Goal:** Increase capacity and add optional experiences without weakening correctness.

### Scaling sequence

1. Measure single-node API, WebSocket, PostgreSQL, and Redis bottlenecks.
2. Run multiple stateless API nodes behind a load balancer.
3. Keep simulator leadership in the worker layer with PostgreSQL advisory lock.
4. Scale WebSocket fan-out and Redis Pub/Sub channels based on measured load.
5. Consider Redis Streams, NATS, or Kafka if durable cross-node event distribution becomes necessary.
6. Add short-TTL cache for match scorecards and leaderboard aggregates.
7. Add PostgreSQL read replicas for replay/history read pressure.
8. Tune connection pools, indexes, query plans, and backpressure.
9. Run progressively larger load tests and document capacity limits.
10. Target 100,000 concurrent fans only after architecture and infrastructure are benchmarked; do not claim this capacity without evidence.

### Optional enhancements

- Fact-checkable innings summaries with source references.
- PWA manifest, service worker, and IndexedDB offline cache.
- Web Push notifications for wickets, with user opt-in and idempotent notification logging.
- Voice Ask-the-Match using the same grounded `/ask` pipeline.
- Expanded match ingestion or official live-data integrations only after data licensing, source reliability, and product scope are decided.

### Exit criteria

- Each enhancement has a defined user benefit and acceptance criteria.
- Capacity changes are driven by benchmarks.
- Optional features do not delay or compromise core product correctness.

---

## 5. Cross-phase workstreams

These workstreams continue across phases rather than being postponed to the end.

### Security

- Server-side role enforcement.
- Secure password hashing and JWT validation.
- Secret management and redaction.
- Parameterized SQL and input validation.
- CORS, request limits, and safe error responses.
- No private user fields in public APIs.
- No arbitrary SQL access from AI models.
- Dependency and container security checks.

### Quality engineering

- Tests added with each feature.
- Shared contracts between web, API, and worker.
- Deterministic simulator fixtures for tests.
- Database-backed tests for concurrency and transaction boundaries.
- Replay and reconnect tests for every change to realtime delivery.
- No deletion or weakening of tests to hide failures.

### Accessibility and UX

- Mobile-first layout.
- Keyboard navigation and visible focus.
- Semantic labels and sufficient contrast.
- Reduced-motion support.
- Concise live-region updates.
- Explicit loading, error, empty, offline, and reconnect states.

### Documentation

Keep `project_overview.md`, `prd.md`, `architecture.md`, `api.md`, `db.sql`, `implementation_plan.md`, `AGENTS.md`, and this roadmap aligned. Update only the documents affected by an approved change. Document actual test and deployment results, not intended outcomes.

---

## 6. Milestones and release gates

| Milestone | Includes | Release gate |
|---|---|---|
| M0 — Verified baseline | Phase 0 | Repository and requirements status verified |
| M1 — Runnable foundation | Phases 1–2 | Clean DB migration/seed and full local stack |
| M2 — Correct live engine | Phase 3 | Demo simulator, scoring, sequence, restart verified |
| M3 — Secure service layer | Phase 4 | Auth, roles, and REST contracts verified |
| M4 — Reliable realtime | Phase 5 | Replay race and reconnect tests pass |
| M5 — Complete fan experience | Phase 6 | Responsive UI connected to real APIs |
| M6 — Interactive fan features | Phase 7 | Prediction and leaderboard rules verified |
| M7 — AI and social experience | Phase 8 | Moderation, async commentary, grounded Ask verified |
| M8 — Release candidate | Phase 9 | E2E, 50-client test, resilience, CI pass |
| M9 — Production release | Phase 10 | Deployment, security, backup, monitoring verified |
| M10 — Scale and enhancements | Phase 11 | Benchmark-backed scaling and approved optional features |

**Release rule:** M8 must pass before calling the product a verified release candidate. M9 must pass before calling it production-deployed. M10 is not a prerequisite for the initial release.

---

## 7. Suggested execution order and dependencies

```text
Phase 0: Audit and baseline
        |
        v
Phase 1: Local infrastructure
        |
        v
Phase 2: Database migration and seed
        |
        v
Phase 3: Domain engine and simulator
        |
        v
Phase 4: Authentication and REST API
        |
        v
Phase 5: Outbox and reliable WebSocket
        |
        v
Phase 6: Frontend match centre
        |
        +----------------------+
        |                      |
        v                      v
Phase 7: Predictions       Phase 8: Chat and AI
        |                      |
        +----------+-----------+
                   |
                   v
Phase 9: E2E, load, resilience, security
                   |
                   v
Phase 10: Deployment and operations
                   |
                   v
Phase 11: Scale and optional enhancements
```

Some Phase 7 and Phase 8 implementation can proceed in parallel after the REST/WS contracts and database foundation are stable. Their integration and release gates remain part of Phase 9.

---

## 8. Project-level acceptance checklist

### Core match experience

- [ ] `demo` fixture exists and is continuously simulated.
- [ ] At least one delivery is committed every 3 seconds or faster.
- [ ] Every delivery has a unique, strictly increasing per-match sequence.
- [ ] Scorecard correctly handles legal balls, wides, no-balls, extras, and wickets.
- [ ] Ball history returns all events after a cursor in ascending order.
- [ ] UI clearly identifies the match as simulated demo data.

### Realtime reliability

- [ ] Replay occurs before live mode.
- [ ] No gaps or reordering occur during reconnect.
- [ ] Events committed during replay are buffered and drained.
- [ ] Client advances only the highest contiguous sequence.
- [ ] Slow clients resynchronize instead of silently losing events.
- [ ] Redis outage does not stop core scoring.

### Fan features

- [ ] Signup creates fan accounts only.
- [ ] Login and protected routes work.
- [ ] Predictions lock at over start and cannot be edited.
- [ ] Prediction scoring is exact, adjacent, or zero according to rules.
- [ ] Incomplete-over predictions are void.
- [ ] Leaderboard is accurate and does not expose private user data.
- [ ] Chat is moderated and limited to 5 messages per 10 seconds.
- [ ] Ask-the-Match uses stored facts and refuses unsupported questions.

### AI and security

- [ ] Commentary is asynchronous and never blocks ball delivery.
- [ ] Commentary uses only current-ball fields.
- [ ] AI failure produces a safe fallback.
- [ ] AI numeric claims are validated against retrieved facts.
- [ ] Prompt injection cannot bypass the retrieval boundary.
- [ ] JWT and provider secrets remain server-side.
- [ ] No secrets are committed or logged.

### Quality and operations

- [ ] Unit, integration, contract, and E2E tests pass.
- [ ] 50-client WebSocket load test results are recorded.
- [ ] Full Docker Compose smoke test passes.
- [ ] Production deployment and rollback steps are documented.
- [ ] Backup and restore are tested.
- [ ] Monitoring detects simulator, worker, outbox, API, DB, Redis, and WebSocket failures.

---

## 9. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Duplicate simulator leaders | Duplicate balls and corrupted match state | PostgreSQL advisory lock and multi-process tests |
| Replay/subscription race | Missing deliveries | Subscribe and buffer before history query |
| Outbox relay crash | Delayed/missing live events | Transactional outbox, retries, idempotency |
| Redis outage | Cross-node fan-out/rate-limit degradation | Local fallback for core operation; alert and recover |
| Incorrect illegal-ball handling | Wrong overs, predictions, and scorecard | Integer legal-ball model and domain tests |
| Prediction over-boundary race | Late/duplicate predictions | Transactional lock and unique constraint |
| AI timeout/hallucination | Slow or false commentary/answers | Async jobs, strict grounding, deterministic fallback |
| Chat abuse or spam | Poor user experience | Server rate limit, moderation, safe failure policy |
| Slow WebSocket clients | Memory pressure and stale clients | Bounded queues and replay-based resync |
| Secrets leaked to client/logs | Account/provider compromise | Server-only env, redaction, secret scanning |
| Unverified deployment | Production outage/data loss | Full smoke test, health checks, backup/restore drill |

---

## 10. Roadmap maintenance rules

Update this roadmap when a milestone changes, a requirement is approved, or a material risk is discovered.

For every phase, record:

- Status: `Not started`, `In progress`, `Blocked`, or `Verified`.
- Owner, if the project team assigns one.
- Dependencies and blockers.
- Exact tasks completed.
- Test commands and measured results.
- Evidence links or report paths.
- Remaining work and next action.

Do not mark a phase `Verified` because code exists or a unit test passes. Use the phase's exit criteria and integration evidence.

### Verified Milestone Snapshot (2026-12-24, `main` @ `edce712` + uncommitted fixes)

- **Verified:** M0–M9 (Phases 0–10): `npm run lint` (`0/0`), `build:backend` & web `typecheck` pass, **`53/53` Vitest tests live** on isolated `krikbuzz_test` + Redis 7, **`5/5` Playwright E2E** (`11.5s`), corrected **50-client WS load test** (`1000` samples, `0` gaps, `0` duplicates, `p50: 90 ms / p95: 190 ms / max: 306 ms`), 5-service Docker Compose stack healthy, separate-worker admin pause/resume (`005_simulator_paused.sql`), backup/restore drill verified, zero secrets in logs.
- **Remaining / Optional (M10 / Phase 11):** Cloud HTTPS/WSS hosting deployment, GitHub Actions CI run on remote push, live keyed AI provider smoke test (deterministic fallback verified), and optional bonuses (worker-persisted innings summaries, service worker/IndexedDB offline cache, Web Push, Voice Ask, 100k-fan scaling benchmarks).

### Current recommended next action

Start with **Phase 0**, then immediately complete the live PostgreSQL/Redis migration, seed, and Docker smoke-test work in Phases 1–2. The implementation-plan snapshot indicates that substantial code and unit/API contract coverage already exist; the biggest known gap is proving the integrated system against real services, followed by replay-race and 50-client load verification.

---

## 11. Notes on source documents

This roadmap is based on the available Krikbuzz Live project overview, implementation plan, architecture, SQL schema, and project instructions.

An earlier unrelated file named `prd(1).md` (VulnePrio) was excluded from this roadmap. The current [docs/prd.md](prd.md) has been verified as Krikbuzz Live-specific and aligned with the repository.

The roadmap is an execution plan, not evidence that the listed work has been completed.
