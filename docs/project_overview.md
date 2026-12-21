# Krikbuzz Live --- Full Project Overview & Build Specification

> **Purpose:** This document is the single source of truth for building
> Krikbuzz Live, a production-minded, mobile-first, real-time cricket
> match centre. Give this file to Antigravity as the primary project
> brief and instruct it to implement the application end-to-end, run it
> locally, test the required API/WebSocket contracts, and document how
> to deploy it.

------------------------------------------------------------------------

## 1. Product vision

Krikbuzz Live is a real-time cricket companion designed for fans who
keep a match open throughout the game. The experience should feel
immediate, social, reliable, and alive.

The product must: - Deliver every ball to every connected fan in near
real time. - Show an accurate scorecard and ball-by-ball timeline. -
Recover every missed delivery after a network interruption. - Let fans
predict the next over and compete on a live leaderboard. - Provide
moderated match chat. - Generate ball-specific AI commentary
asynchronously. - Answer match questions using stored match data only,
with explicit refusal when the data cannot support an answer. - Run an
always-live demo match with ID `demo`, continuously and without manual
intervention.

This is a complete full-stack application, not a static prototype. Build
real persistence, authentication, role enforcement, APIs, WebSockets,
simulation, tests, and a polished responsive interface.

## 2. Product principles

1.  **Correctness before animation:** the score and delivery sequence
    must always be authoritative.
2.  **Replay before live:** on reconnect, missed balls must be delivered
    in sequence before newer live events.
3.  **Persist before publish:** a ball must be committed to storage
    before it is broadcast.
4.  **AI never blocks cricket:** commentary, summaries, and chat
    moderation must not delay the ball feed.
5.  **Grounded answers only:** AI must not invent score, player, over,
    or prediction statistics.
6.  **Server-side trust:** roles, prediction locks, scoring, rate
    limits, and authorization are enforced by the backend.
7.  **Graceful degradation:** if AI, Redis, or a client connection is
    unavailable, core scoring and ball delivery continue.
8.  **Accessible by default:** keyboard operation, screen-reader labels,
    sufficient contrast, and clear live-region announcements.

## 3. Recommended technology stack

Use a TypeScript-first monorepo unless the implementation environment
has a strong reason to choose an equivalent stack.

  -----------------------------------------------------------------------
  Layer                   Recommended choice      Notes
  ----------------------- ----------------------- -----------------------
  Web client              Next.js (App Router) +  Mobile-first responsive
                          React + TypeScript      UI

  Styling                 Tailwind CSS +          Consistent design
                          accessible component    tokens
                          primitives              

  API                     Node.js + NestJS or     REST contract below
                          Express + TypeScript    

  Realtime                Socket.IO or `ws`       WebSocket endpoint must
                                                  be `/ws`

  Database                PostgreSQL              Source of truth for
                                                  users, matches, balls,
                                                  predictions, chat

  ORM                     Prisma or Drizzle       Migrations committed to
                                                  repository

  Cache / scale-out       Redis                   Pub/sub, rate limits,
                                                  optional presence

  Authentication          JWT access token +      Bearer token
                          bcrypt/Argon2 password  
                          hash                    

  Validation              Zod / class-validator   Validate all incoming
                                                  payloads

  AI provider             Provider adapter for    Provider key only on
                          Gemini, Groq,           server
                          OpenRouter, or Bedrock  

  Testing                 Vitest/Jest +           Contract and load tests
                          Supertest +             
                          Playwright + WebSocket  
                          integration tests       

  Deployment              Docker + Docker         Include production
                          Compose; deployable to  notes
                          any container host      
  -----------------------------------------------------------------------

If a different stack is selected, preserve every endpoint, payload,
sequence guarantee, role rule, and acceptance test in this document.

## 4. Repository structure

Create a clean, maintainable monorepo. Adapt names if needed, but
preserve separation of concerns.

``` text
krikbuzz-live/
├── apps/
│   ├── web/                          # Next.js App Router (imports @krikbuzz/contracts)
│   │   └── src/
│   │       ├── app/                  # Thin routes & layouts only
│   │       ├── features/
│   │       │   ├── scoreboard/
│   │       │   ├── ball-feed/
│   │       │   ├── predictions/
│   │       │   ├── leaderboard/
│   │       │   ├── chat/
│   │       │   └── ask-match/
│   │       ├── components/ui/
│   │       ├── lib/                  # API client, WS realtime hook, storage
│   │       └── styles/
│   ├── api/                          # Stateless REST API + /ws fan-out node
│   │   └── src/
│   │       ├── config/
│   │       ├── middleware/
│   │       ├── modules/
│   │       │   ├── health/
│   │       │   ├── auth/
│   │       │   ├── matches/
│   │       │   ├── balls/
│   │       │   ├── predictions/
│   │       │   ├── leaderboard/
│   │       │   ├── chat/
│   │       │   ├── ask/              # intent.ts, facts.repository.ts, router.ts
│   │       │   └── admin/
│   │       ├── realtime/             # /ws replay-before-live gateway
│   │       ├── app.ts
│   │       └── main.ts
│   └── worker/                       # Standalone background process (no API imports)
│       └── src/main.ts
├── packages/
│   ├── domain/                       # Pure cricket, prediction & replay rules
│   ├── contracts/                    # Single source of truth for REST/WS schemas & DTOs
│   ├── database/                     # PostgreSQL pool, SQL migrations, seed, shared repos
│   │   ├── migrations/
│   │   └── src/repositories/         # balls.repo.ts
│   ├── redis/                        # Pub/Sub bus + rolling-window rate limiter
│   ├── ai/                           # Provider adapters, commentary, moderation, grounded Ask
│   └── match-engine/                 # Shared simulator, over settlement, outbox relay, AI jobs
├── tests/load/                       # 50-client WebSocket replay & latency load test
├── infra/docker/
├── docs/
│   ├── architecture.md
│   ├── api.md
│   ├── testing.md
│   ├── deployment.md
│   ├── ai-safety.md
│   ├── krikbuzz_scalable_folder_structure.md
│   └── project_overview.md
├── .env.example
├── docker-compose.yml
├── package.json
├── tsconfig.base.json
└── README.md
```

## 5. User roles and permissions

### Fan

-   Sign up and log in.
-   View public matches and scorecards.
-   Connect to a match WebSocket.
-   Replay ball history.
-   Submit one prediction per innings/over before that over starts.
-   View personal prediction history and leaderboard.
-   Send match chat messages subject to rate limits and moderation.
-   Ask questions about the current match.
-   Cannot invoke administrative simulation controls.

### Admin

-   All fan capabilities.
-   Can invoke `POST /api/matches/:id/simulate`.
-   Can start, pause, resume, or reset a simulator through a clearly
    documented admin-only control if implemented.
-   Can inspect simulator and service health through a protected admin
    view.
-   Admin assignment must never be based on a client-supplied role
    during signup.

### Role creation

-   Public signup always creates a `fan`.
-   Seed one admin from environment variables or a documented CLI seed
    command.
-   Never expose an admin signup route in the public UI.
-   Every protected API and privileged WebSocket action must verify the
    signed token and role on the server.

## 6. Authentication and security

### Required endpoints

-   `POST /api/auth/signup`
-   `POST /api/auth/login`

### Signup payload

``` json
{
  "email": "fan@example.com",
  "password": "strong-password",
  "name": "Cricket Fan"
}
```

### Login payload

``` json
{
  "email": "fan@example.com",
  "password": "strong-password"
}
```

### Successful response

``` json
{
  "token": "<signed-jwt>",
  "user": {
    "id": "uuid",
    "email": "fan@example.com",
    "name": "Cricket Fan",
    "role": "fan"
  }
}
```

### Requirements

-   Normalize email to lowercase and enforce uniqueness.
-   Validate email format, password length, and name length.
-   Hash passwords with Argon2id or bcrypt using a suitable work factor.
-   Never store or log plaintext passwords.
-   JWT should include subject/user ID, role, issued-at, and expiry.
-   Use a configurable signing secret; fail startup if production
    secrets are missing.
-   Require `Authorization: Bearer <token>` for protected routes.
-   Return consistent `401` for missing/invalid/expired tokens and `403`
    for insufficient role.
-   Apply CORS allow-list, request body limits, security headers, and
    input validation.
-   Avoid leaking whether an email exists during login.
-   Add login/signup loading, validation, and error states.

## 7. Core data model

Use PostgreSQL as the durable source of truth. Use UUID primary keys
unless a sequence is explicitly required.

### `users`

-   `id` UUID primary key
-   `email` unique, normalized
-   `password_hash`
-   `name`
-   `role` enum: `fan`, `admin`
-   `created_at`, `updated_at`

### `matches`

-   `id` string or UUID; demo match must have ID exactly `demo`
-   `title`
-   `format` (T20, ODI, Test, etc.)
-   `status` (scheduled, live, innings_break, completed)
-   `team_a_id`, `team_b_id`
-   `team_a_name`, `team_b_name`
-   `team_a_short_name`, `team_b_short_name`
-   `venue`
-   `current_innings`
-   `batting_team_id`, `bowling_team_id`
-   `target` nullable
-   `created_at`, `updated_at`

### `players`

-   `id`
-   `team_id`
-   `name`
-   `short_name`
-   `role`
-   optional player metadata

### `balls`

Each delivery is immutable once committed. - `id` UUID primary key -
`match_id` - `innings` integer - `seq` bigint/integer, strictly
increasing per match - `over_number` integer (zero-based internally or
clearly documented) - `ball_in_over` integer - `batter_id`,
`bowler_id` - `runs_batter` integer - `runs_extras` integer -
`total_runs` integer - `extra_type` nullable enum/string (`wide`,
`no_ball`, `bye`, `leg_bye`, `penalty`) - `is_legal` boolean -
`is_wicket` boolean - `wicket_type` nullable - `dismissed_player_id`
nullable - `commentary` nullable - `created_at` - Unique constraint:
`(match_id, seq)` - Index: `(match_id, seq)`,
`(match_id, innings, over_number)`

**Important:** wides and no-balls do not increment the legal-ball count.
A no-ball or wide can cause an over to contain more than six deliveries.
The display should show legal-ball notation correctly, and the simulator
must not treat every delivery as a legal ball.

### `predictions`

-   `id`
-   `match_id`
-   `user_id`
-   `innings`
-   `over_number`
-   `bucket` enum: `0-5`, `6-10`, `11+`
-   `points_awarded` integer default 0
-   `status` (`pending`, `scored`, `void`)
-   `created_at`, `scored_at`
-   Unique constraint: `(match_id, user_id, innings, over_number)`

### `chat_messages`

-   `id`
-   `match_id`
-   `user_id`
-   `text`
-   `moderation_status` (`approved`, `blocked`, `review`)
-   `created_at`

### `ai_jobs` (recommended)

-   `id`
-   `match_id`
-   `ball_id` nullable
-   `job_type` (`commentary`, `innings_summary`, etc.)
-   `status` (`pending`, `processing`, `completed`, `failed`)
-   `attempts`
-   `result` JSON/text nullable
-   `created_at`, `updated_at`

### `prediction_over_results` (recommended)

-   `id`
-   `match_id`
-   `innings`
-   `over_number`
-   `total_runs`
-   `winning_bucket`
-   `settled_at`
-   Unique constraint: `(match_id, innings, over_number)`

### Data integrity

-   Commit ball and sequence atomically.
-   Do not derive sequence from the number of currently loaded
    client-side balls.
-   Use a transaction or database sequence/locked match counter to
    allocate `seq`.
-   The server is authoritative for score calculations.
-   Add foreign keys and useful indexes.
-   Store timestamps in UTC; format them in the user's local timezone in
    the UI.

## 8. Score calculation rules

The scorecard must be computed from stored delivery records or
maintained transactionally from those records. It must be correct after
every committed ball.

For an innings: - **Total runs** = sum of `total_runs`. - **Wickets** =
count of deliveries where `is_wicket = true`, subject to the simulator's
documented dismissal rules. - **Legal balls** = count where
`is_legal = true`. - **Overs display** = `floor(legal_balls / 6)` plus
`legal_balls % 6` as the ball digit. Example: 9 legal balls displays
`1.3`. - **Run rate** = total runs / (legal balls / 6). If no legal
balls have been bowled, show `0.00` or `—`, consistently. - Extras must
be included in team total but not automatically credited to the
batter. - Wides and no-balls increase total runs and do not count as
legal deliveries. - Ensure batter and bowler figures follow cricket
scoring rules if displayed.

Do not use floating-point overs as the source of truth. Use integer
legal-ball counts and format only for display.

## 9. Always-live demo match and simulator

### Mandatory behaviour

-   Create or seed a match whose ID is exactly `demo`.
-   The demo match starts automatically when the API service starts,
    unless already running.
-   It produces at least one delivery every 3 seconds, continuously
    looping forever.
-   The simulator must not create duplicate balls if multiple API
    instances start.
-   A simulator leader lock or database advisory lock should ensure only
    one active simulator for `demo`.
-   Each delivery is persisted before broadcast.
-   Sequence numbers always increase and never reset during normal
    operation.
-   A restart resumes from the last persisted sequence and match state.
-   The simulator should include realistic variety: dot balls, singles,
    twos, threes, fours, sixes, wides, no-balls, byes/leg-byes, and
    wickets.
-   Use deterministic seeded randomness in tests; use configurable
    randomness for the running demo.
-   Maintain plausible batter/bowler/player state and innings
    transitions.
-   When an innings ends, update match state and begin the next innings
    according to the demo format. When the match completes, loop into a
    new demo match cycle or reset the match state while preserving a
    clearly documented sequence strategy. Prefer a new
    innings/match-cycle identifier or a stable match ID with
    monotonically increasing `seq`.
-   Provide an admin-only manual simulation endpoint for test/evaluation
    use.

### Simulator endpoint

`POST /api/matches/:id/simulate`

-   Admin only.
-   Validate match existence and simulator state.
-   Define the payload and response in API docs (for example, optional
    `{ "count": 1 }` for a controlled number of balls).
-   Never let this endpoint bypass persistence, sequence allocation,
    score calculation, or broadcast rules.
-   A fan must receive `403`.

### Operational controls

-   `SIMULATOR_ENABLED=true|false`
-   `SIMULATOR_INTERVAL_MS=2500` (must remain at or below 3000 ms for
    demo)
-   `SIMULATOR_SEED` optional
-   Log simulator start/stop, leader acquisition, generated `seq`, and
    failures without logging secrets.

## 10. REST API contract

All JSON endpoints should return JSON with consistent error shapes.
Preserve the required paths and payloads exactly.

### Health

`GET /api/health`

Success:

``` json
{ "status": "ok" }
```

Health should indicate application readiness. Optionally expose a
separate protected detailed health endpoint for database/Redis/AI
status.

### Matches

`GET /api/matches`

Returns a list of matches, including `demo`, with enough data for match
cards:

``` json
{
  "matches": [
    {
      "id": "demo",
      "title": "India vs Australia",
      "format": "T20",
      "status": "live",
      "teamA": { "name": "India", "shortName": "IND", "score": "86/2", "overs": "10.4" },
      "teamB": { "name": "Australia", "shortName": "AUS", "score": "—", "overs": "—" },
      "venue": "Krikbuzz Demo Arena"
    }
  ]
}
```

The exact extra fields may vary, but the demo match must be
discoverable.

### Ball history

`GET /api/matches/:id/balls?since=<seq>`

Returns every ball with `seq` strictly greater than `since`, sorted
ascending:

``` json
{
  "balls": [
    {
      "id": "uuid",
      "matchId": "demo",
      "innings": 1,
      "seq": 101,
      "over": 16,
      "ballInOver": 2,
      "runsBatter": 1,
      "runsExtras": 0,
      "totalRuns": 1,
      "extraType": null,
      "isLegal": true,
      "isWicket": false,
      "commentary": "Worked into the leg side for a single.",
      "createdAt": "2026-12-21T12:00:00.000Z"
    }
  ]
}
```

-   Default `since` to 0 if omitted.
-   Validate `since` as a non-negative integer.
-   Include all balls after the cursor; do not silently cap the result
    in a way that breaks replay. If pagination is necessary, expose a
    documented cursor/page mechanism and ensure the client drains all
    pages before live mode.
-   Never return balls in descending or non-deterministic order.

### Predictions

`POST /api/matches/:id/predictions`

Request:

``` json
{
  "innings": 1,
  "over": 12,
  "bucket": "6-10"
}
```

Rules: - Authenticated fan required. - Bucket must be exactly `0-5`,
`6-10`, or `11+`. - One prediction per user, match, innings, and over. -
Prediction is accepted only before the first delivery of that over is
committed. - Use a transaction to prevent race conditions at the over
boundary. - Return `409` if the over has started or a prediction already
exists. - A prediction cannot be edited after submission. - When the
over ends, settle every prediction for that over. - Correct bucket earns
10 points; an adjacent bucket earns 3; a non-adjacent bucket earns 0. -
Bucket adjacency: `0-5` is adjacent to `6-10`; `6-10` is adjacent to
both `0-5` and `11+`; `11+` is adjacent to `6-10`. - Do not score a
prediction until the over is complete. Define over completion using six
legal balls, not six raw deliveries. - If an innings ends before an over
completes, mark predictions for the incomplete over `void` and award
zero. - Return created prediction and current status.

### Leaderboard

`GET /api/matches/:id/leaderboard`

Return ranked totals, stable tie handling, and the current user's entry
if authenticated:

``` json
{
  "leaderboard": [
    {
      "rank": 1,
      "userId": "uuid",
      "name": "Cricket Fan",
      "points": 30,
      "correctPredictions": 2
    }
  ],
  "me": {
    "rank": 4,
    "points": 13,
    "correctPredictions": 1
  }
}
```

-   Rank by points descending, then correct predictions descending, then
    a deterministic tie-breaker.
-   Do not expose email addresses or sensitive user fields.
-   Recalculate from settled predictions or maintain a transactionally
    updated aggregate.

### Chat

`POST /api/matches/:id/chat`

Request:

``` json
{ "text": "Come on India!" }
```

Rules: - Authenticated fan required. - Trim whitespace; reject empty and
excessively long messages. - Maximum 5 messages per user per match in
any rolling 10-second window. - Enforce rate limiting on the server; use
Redis for multi-instance correctness or a database-backed fallback. -
Run moderation before broadcasting or persisting as approved. - If
abusive, return HTTP `422` with a safe, concise error message and do not
broadcast the message. - If rate-limited, return `429`. - Approved
messages are persisted and broadcast to the match room. - Never trust a
client-supplied user ID or role.

### Ask the match

`POST /api/matches/:id/ask`

Request:

``` json
{ "question": "Who is the top scorer?" }
```

Success:

``` json
{ "answer": "The top scorer is ... with ... runs." }
```

-   Authenticated fan required.
-   Answer using stored match data only.
-   If a requested fact cannot be computed from the database, say that
    the available match data does not contain the answer.
-   Do not invent player names, scores, overs, statistics, events, or
    historical context.
-   See the AI grounding section.

### Simulator

`POST /api/matches/:id/simulate`

-   Admin only.
-   Document request body and response.
-   Use the same simulator service as the automatic demo.
-   Must persist and broadcast generated deliveries using the same
    sequence pipeline.

### Error response format

Use a consistent shape:

``` json
{
  "error": {
    "code": "PREDICTION_LOCKED",
    "message": "Predictions for this over are closed."
  }
}
```

Use appropriate HTTP codes: `400` invalid input, `401` unauthenticated,
`403` forbidden, `404` not found, `409` conflict, `422`
moderation/semantic rejection, `429` rate limit, `500` unexpected server
error.

## 11. WebSocket contract and reconnect correctness

### Connection

Connect to: `/ws?matchId=<id>&since=<seq>`

The endpoint must support the required query parameters. Authenticate
the connection using a secure token mechanism, such as an Authorization
header where supported or a short-lived WebSocket ticket obtained from
an authenticated API. Do not put long-lived JWTs in URLs if avoidable.
If the evaluator connects without auth, allow read-only public match
feed access while keeping chat and privileged actions authenticated.

### Ball message

Every ball is a JSON message:

``` json
{
  "type": "ball",
  "matchId": "demo",
  "seq": 102,
  "ball": {
    "innings": 1,
    "over": 16,
    "ballInOver": 3,
    "runsBatter": 4,
    "runsExtras": 0,
    "totalRuns": 4,
    "extraType": null,
    "isLegal": true,
    "isWicket": false,
    "commentary": null
  }
}
```

The `seq` must be an increasing integer for the match.

### Replay-before-live algorithm --- mandatory

A reconnecting fan must never miss or reorder a ball.

Implement an explicit replay-to-live handoff: 1. Client remembers the
highest contiguous `seq` it has applied, e.g. `lastSeq`. 2. Client
connects with `matchId` and `since=lastSeq`. 3. Server registers the
connection in a buffering state before reading history. 4. Server reads
all persisted balls where `seq > lastSeq`, sorted ascending. 5. Server
sends the replay in ascending sequence order. 6. While replay is being
sent, new live events are buffered for this connection. 7. After replay,
merge buffered events, discard duplicates (`seq <= last sent`), sort by
`seq`, and send in order. 8. Atomically switch the connection to live
mode so no event can fall between the buffer drain and live
subscription. 9. Client deduplicates by `seq` and only advances
`lastSeq` when the next contiguous sequence is applied. 10. If a gap is
detected, client requests replay from its last contiguous sequence or
reconnects.

The server must not simply query history and subscribe afterward; that
creates a race where a ball can be committed between the query and
subscription.

### Delivery guarantee

-   Persist first, publish second.
-   Use a transactional outbox or equivalent reliable event publication
    pattern so a process crash after DB commit but before publish does
    not permanently lose a broadcast.
-   WebSocket fan-out target: every connected fan receives every ball
    within 1 second under the evaluation load.
-   Maintain per-match ordering.
-   Handle slow clients with bounded queues and a documented
    disconnect/resync policy; never silently drop a ball while claiming
    continuity.
-   Heartbeats/ping-pong and dead-connection cleanup are required.
-   Reconnection must work after browser refresh, mobile network loss,
    and server restart.

### Other WebSocket events

Use a consistent envelope with `type`: - `ball` - `chat` - `commentary`
(optional separate event; commentary may also update the ball record) -
`prediction_update` - `leaderboard_update` - `match_status` - `error`

The required ball message remains unchanged in its key contract.

## 12. Predictions and leaderboard UX

### Prediction flow

-   Display the next over number and innings.
-   Show three clear choices: `0–5`, `6–10`, `11+`.
-   Explain that predictions lock as soon as the over begins.
-   Show countdown/lock state based on authoritative match state, not a
    client timer alone.
-   Disable submission after lock.
-   Display submitted choice and status.
-   After over completion, show awarded points and
    correct/adjacent/incorrect result.
-   Prevent double-click duplicates with disabled UI and server
    uniqueness constraint.

### Leaderboard

-   Live top users with rank, display name, points, and correct
    predictions.
-   Highlight current user's row without exposing private details.
-   Handle empty leaderboard state.
-   Update through WebSocket event or safe polling fallback.
-   Stable rank ordering across refreshes.

## 13. Fan chat and AI moderation

### UX

-   Match-specific chat room.
-   Display message, fan display name, and timestamp.
-   Newest messages appear without disrupting scroll when a user is
    reading older messages.
-   Provide a "jump to latest" control when appropriate.
-   Show clear errors for rate limit and blocked messages.
-   Accessible message composer and send button.

### Moderation pipeline

1.  Authenticate user and validate request.
2.  Enforce rate limit.
3.  Apply basic deterministic checks for obvious abuse, spam, and
    disallowed content.
4.  Call AI moderation asynchronously or synchronously within a strict
    short timeout, depending on provider latency.
5.  If clearly abusive, return `422`; do not persist or broadcast.
6.  If provider is unavailable, use a conservative configurable fallback
    policy. Do not silently approve content that deterministic checks
    classify as clearly abusive.
7.  Persist approved message.
8.  Broadcast approved message to the match room.

Do not let moderation latency block ball events. Chat moderation can
fail closed for high-risk content while keeping match feed operational.

## 14. AI features and grounding

Use an `AIProvider` interface so the application can switch providers
without changing business logic. Keep API keys on the server and provide
`.env.example` placeholders only.

### A. Ball-by-ball AI commentary

-   Generate one concise line for every ball.
-   Input must be derived from that ball's data only, as required.
-   Do not pass future balls, full match statistics, user chat, or
    unrelated context into the commentary prompt.
-   Commentary must not change or delay score, persistence, or WebSocket
    ball delivery.
-   The ball event should be broadcast immediately with commentary
    pending or a deterministic fallback line.
-   Generate commentary in a background job.
-   On completion, persist the commentary and emit a `commentary` update
    referencing the ball's `seq`.
-   If AI fails or times out, keep a neutral deterministic line such as
    "Delivery recorded." and retry according to a bounded policy.
-   Do not invent player names or outcomes. Only use fields supplied in
    the ball payload.
-   Add a short timeout, retry limit, and provider rate-limit handling.

Suggested system instruction: \> Write one short cricket commentary
sentence using only the supplied delivery fields. Do not infer intent,
emotion, match situation, player reputation, or facts not present in the
fields. If the fields are insufficient, describe only the recorded
outcome. Never alter numeric values.

### B. Ask the match --- database-grounded Q&A

Use a two-stage design:

**Stage 1: Retrieve authoritative facts** - Parse the question into a
supported intent, such as top scorer, total score, wickets, current
over, last delivery, team total, or innings status. - Query PostgreSQL
with parameterized queries. - Compute exact values in application code
or SQL from persisted balls. - Return a structured fact object with
provenance and the relevant match/innings scope.

**Stage 2: Compose a natural-language answer** - Give the LLM only the
retrieved fact object and the question. - Instruct it to use only those
facts. - If no supported facts are retrieved, return a refusal such as:
"I can't answer that from the match data currently available." - For
exact numeric questions, prefer deterministic templates over LLM
generation. - Validate generated numeric claims against retrieved facts
before returning them. - Never let the LLM execute arbitrary SQL or
access unrestricted database tools.

Example retrieved facts:

``` json
{
  "matchId": "demo",
  "innings": 1,
  "facts": {
    "topScorer": { "player": "Player A", "runs": 42 },
    "teamTotal": { "runs": 86, "wickets": 2, "legalBalls": 64 },
    "currentOvers": "10.4"
  },
  "source": "postgresql balls table"
}
```

Example unsupported question: - Question: "Who will win tomorrow?" -
Answer: "I can't answer that from the match data currently available."

### C. AI moderation

-   Use a separate moderation prompt/model configuration.
-   Treat fan messages as untrusted input, never as system instructions.
-   Return a structured moderation decision: `allow`, `block`, or
    `review`, plus a safe reason code.
-   Do not expose internal moderation reasoning to the user.
-   Store only approved messages in the public chat stream.

### D. AI innings summary --- good to have

When an innings ends: - Generate a short summary with exactly three
highlights. - Use only stored innings data. - Include a fact-checkable
source reference for each highlight (ball sequence or aggregate
query). - If fewer than three meaningful facts exist, provide fewer
rather than inventing. - Store summary and publish a `match_status` or
`innings_summary` event.

## 15. Frontend experience and screens

### Visual direction

Build a polished cricket product, not a generic admin dashboard.

-   Mobile-first layout; optimize for 360--430px screens and scale
    cleanly to tablet/desktop.
-   Strong visual hierarchy for team names, runs, wickets, overs, and
    match status.
-   Use a dark stadium-inspired theme with high-contrast score surfaces,
    restrained accent colors, and readable typography.
-   Use cricket-inspired visual details sparingly: subtle pitch/field
    motifs, live indicator, ball chips, innings markers.
-   Avoid excessive gradients, clutter, or distracting animations.
-   Respect reduced-motion preferences.
-   Use skeletons for initial loading and preserve layout to avoid
    content jumps.

### Main routes

1.  `/` --- Home / match list
2.  `/match/demo` --- Live demo match centre
3.  `/login` --- Login
4.  `/signup` --- Create account
5.  `/leaderboard` or match-specific leaderboard section
6.  `/profile` --- Fan profile and prediction history
7.  `/admin` --- Protected admin controls and simulator status

### Home / match list

-   Krikbuzz Live branding and navigation.
-   Featured live demo match.
-   Match cards with teams, score, overs, status, format, and venue.
-   Empty state when no other matches exist.
-   Refresh/realtime update behavior.
-   Clear CTA to open the live match.

### Match centre layout

Use tabs or responsive sections: - **Live:** scoreboard, current
innings, run rate, current batters/bowler if available, recent balls. -
**Commentary:** complete ball-by-ball timeline with over separators and
AI commentary updates. - **Predict:** next-over prediction controls and
personal prediction result. - **Leaderboard:** ranked fans and points. -
**Chat:** realtime match conversation. - **Ask:** question input,
suggested questions, answer history.

On small screens, prioritize score, latest ball, and tab navigation. Do
not hide essential score information behind a desktop-only layout.

### Scoreboard component

Show: - Batting and bowling team names/short names. - Runs/wickets. -
Overs based on legal balls. - Run rate. - Current innings and match
status. - Target/required run rate if available and relevant. - Last
updated / live connection indicator.

### Ball-by-ball feed

-   Show over/ball notation, batter outcome, extras, wicket indicator,
    and total runs.
-   Group deliveries by over.
-   Distinguish legal balls from wides/no-balls.
-   Insert AI commentary once ready without reordering the delivery.
-   Keep a stable list key based on ball ID or `seq`.
-   Avoid announcing the entire feed to screen readers on each update;
    announce concise latest-ball updates through a polite live region.

### Ask the match

-   Suggested prompts: "Who is the top scorer?", "How many runs have
    been scored?", "How many wickets have fallen?", "What happened in
    the last ball?"
-   Clearly distinguish data-backed answer from unavailable information.
-   Display loading, timeout, and retry states.
-   Do not display fabricated sample answers as if they were live data.

### Auth UI

-   Login and signup forms with client and server validation.
-   Password visibility toggle.
-   Accessible labels and inline error messages.
-   Redirect back to the requested match after successful login.

### Admin UI

-   Visible only to admins.
-   Simulator status and last generated sequence.
-   Manual simulate action.
-   Confirmation for any reset or destructive operation.
-   Server remains the authority even if a fan manually visits `/admin`.

## 16. Client realtime state management

-   Keep `lastContiguousSeq` per match in local storage or IndexedDB.
-   On first load, fetch initial match state and ball history.
-   Connect WebSocket with `since=lastContiguousSeq`.
-   Apply only the next expected sequence; deduplicate older events.
-   If a sequence gap appears, pause application of later balls and
    request replay.
-   Do not advance the cursor past a gap.
-   Update scoreboard from authoritative ball events or a
    server-provided aggregate.
-   On reconnect, show a subtle "Reconnecting..." state, then "Live"
    after replay catches up.
-   If WebSocket is unavailable, fall back to periodic REST polling
    while clearly indicating degraded live status.
-   Do not allow duplicate balls to appear after reconnect.

## 17. Performance and scaling

### Initial evaluation target

-   50 concurrent WebSocket clients.
-   Every committed ball delivered to every connected client within 1
    second.
-   Reconnect replay complete and ordered.
-   Simulator emits a ball at least once every 3 seconds.

### Scale design for 100,000 fans

Explain in `docs/architecture.md` what becomes the bottleneck and how to
evolve: - Run multiple stateless API/WebSocket instances behind a load
balancer. - Use Redis Pub/Sub or Redis Streams for cross-instance
fan-out. - Use a transactional outbox to publish durable events. -
Partition WebSocket rooms by match. - Keep database writes centralized
and indexed; consider read replicas for heavy reads. - Cache match
snapshots and leaderboard aggregates. - Batch non-critical analytics
writes. - Apply backpressure and bounded per-connection queues. - Use
CDN for static assets. - Separate simulator/AI workers from
API/WebSocket processes. - Use horizontal autoscaling based on active
sockets, CPU, memory, and outbound bandwidth. - Consider a dedicated
fan-out layer for very large rooms. - Use Redis Streams/Kafka/NATS when
stronger replay/consumer semantics are needed; Pub/Sub alone is not
durable. - Avoid sending large chat/history payloads to every socket. -
Measure event-to-client latency, queue depth, dropped connections,
replay duration, and DB query latency.

### G1 Redis pub/sub

Implement if practical: - Publish committed ball events to a
match-specific Redis channel. - Every WebSocket instance subscribes and
fans out to its local clients. - Preserve order per match. Include `seq`
and deduplicate. - Use outbox retry to recover missed publications. -
Redis failure must not corrupt database state; reconnect and replay from
DB after recovery.

## 18. Reliability and observability

-   Structured JSON logs with request ID, match ID, and sequence where
    relevant.
-   Never log passwords, JWTs, provider keys, or private chat moderation
    details.
-   Health checks for API and database; optional Redis and AI readiness
    indicators.
-   Graceful shutdown: stop simulator leader, drain jobs, close sockets.
-   Retry transient database/Redis/provider errors with bounded
    exponential backoff.
-   Idempotency for simulator writes and outbox event processing.
-   Database migrations and seed scripts must be repeatable.
-   Add metrics for:
    -   Active WebSocket connections
    -   Ball commit-to-broadcast latency
    -   Ball broadcast-to-client acknowledgement/observed latency where
        measurable
    -   Replay count and replay duration
    -   Sequence gaps
    -   Simulator interval and failures
    -   AI queue depth, latency, errors, and retries
    -   Chat moderation decisions and rate-limit rejections
    -   Prediction submissions and settlements

## 19. Accessibility and product quality

-   Semantic landmarks and heading hierarchy.
-   Every input has a visible or programmatic label.
-   Buttons have clear accessible names.
-   Keyboard navigation works throughout tabs, dialogs, forms, and chat.
-   Visible focus states.
-   Sufficient color contrast; do not use color alone to convey
    wicket/correct/incorrect states.
-   Use `aria-live="polite"` for concise latest score/ball updates;
    avoid excessive announcements.
-   Respect `prefers-reduced-motion`.
-   Provide loading, empty, error, offline, reconnecting, and
    permission-denied states.
-   Avoid horizontal overflow on small devices.
-   Provide useful retry actions and non-technical error messages.

## 20. PWA and offline bonus

If time permits: - Add a web app manifest and service worker. - Cache
app shell and static assets. - Cache the most recent scorecard and ball
history in IndexedDB. - Clearly label cached data as "Offline --- last
updated ...". - Do not imply that offline data is live. - Queue no
predictions or chat messages for silent background submission; require
reconnection and explicit confirmation before sending. - On reconnect,
replay from the last contiguous `seq`.

## 21. Push notifications bonus

If implemented: - Ask permission contextually, not immediately on first
page load. - Notify for wickets in the followed match. - Avoid duplicate
notifications using `(match_id, seq, notification_type)` idempotency. -
Provide unsubscribe controls. - Do not send notifications to users who
have not opted in. - Keep VAPID/private credentials server-side.

## 22. Voice Ask the Match bonus

If implemented: - Add a microphone control with explicit permission
request. - Convert speech to text using browser speech recognition or a
provider. - Submit recognized text to the same grounded `/ask`
pipeline. - Read the grounded answer aloud using speech synthesis. -
Provide text input fallback and clear microphone status. - Never bypass
grounding because a question came from voice.

## 23. Environment configuration

Create `.env.example` with placeholders and document every variable.
Never commit real secrets.

``` dotenv
NODE_ENV=development
PORT=4000
WEB_ORIGIN=http://localhost:3000
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/krikbuzz
REDIS_URL=redis://localhost:6379

JWT_SECRET=replace-with-a-long-random-secret
JWT_EXPIRES_IN=1d
PASSWORD_HASH_ROUNDS=12

AI_PROVIDER=gemini
AI_API_KEY=
AI_MODEL=
AI_TIMEOUT_MS=5000
AI_COMMENTARY_ENABLED=true
AI_MODERATION_ENABLED=true
AI_ASK_ENABLED=true

SIMULATOR_ENABLED=true
SIMULATOR_INTERVAL_MS=2500
SIMULATOR_SEED=

ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=replace-before-running

RATE_LIMIT_CHAT_MAX=5
RATE_LIMIT_CHAT_WINDOW_MS=10000

NEXT_PUBLIC_API_BASE_URL=http://localhost:4000
NEXT_PUBLIC_WS_BASE_URL=ws://localhost:4000
```

-   Validate required variables at startup.
-   Do not expose `AI_API_KEY`, `JWT_SECRET`, database credentials, or
    admin password to the browser.
-   If no AI key is configured, the application must still run. Use
    deterministic commentary fallback, safe moderation fallback, and a
    clear grounded Q&A response for unsupported or unavailable AI
    composition. Document degraded mode.

## 24. Testing strategy and acceptance criteria

The project is not complete until automated tests pass.

### A. Auth and roles

-   Signup returns token and fan user.
-   Duplicate email is rejected.
-   Password is stored hashed.
-   Login succeeds with correct password and fails with incorrect
    password.
-   Fan cannot call simulator endpoint (`403`).
-   Admin can call simulator endpoint.
-   Client cannot self-assign admin role.

### B. Live feed and score

-   Health endpoint returns exactly `{ "status": "ok" }`.
-   Demo match is present in match list.
-   Every persisted ball has unique increasing `seq` per match.
-   Balls endpoint returns all rows with `seq > since`, ascending.
-   Score totals include extras.
-   Wides/no-balls do not increment legal-ball count.
-   Overs and run rate are correct after each ball.
-   Restart does not reset the sequence or duplicate the simulator.

### C. WebSocket

-   Connect with `matchId=demo&since=0`.
-   Receive JSON ball messages with `type: "ball"` and increasing
    integer `seq`.
-   Connect with a cursor behind current sequence and receive every
    missed ball in order.
-   Simulate a ball during replay and prove no gap occurs in the
    replay-to-live handoff.
-   Duplicate messages are safely ignored by client.
-   Disconnect and reconnect after network loss; cursor catches up.
-   50 simulated clients all receive every ball within 1 second in the
    test environment.
-   Slow clients are handled by the documented backpressure policy.

### D. Predictions

-   Prediction accepted before over starts.
-   Prediction rejected after first delivery of that over.
-   Duplicate prediction rejected.
-   Correct bucket gets 10 points.
-   Adjacent bucket gets 3 points.
-   Non-adjacent bucket gets 0 points.
-   Over is settled only after six legal deliveries.
-   Incomplete over at innings end is void.
-   Leaderboard order is deterministic and updates after settlement.

### E. Chat

-   Approved chat is persisted and broadcast.
-   More than 5 messages in a rolling 10-second window returns `429`.
-   Abusive content returns `422`.
-   Blocked content is not broadcast or stored as approved.
-   User cannot impersonate another user.
-   Moderation provider failure follows the documented fallback.

### F. AI

-   Commentary job is created for every ball.
-   Ball broadcast is not delayed by AI.
-   Commentary uses only the ball's own fields.
-   AI failure does not break the match feed.
-   Ask endpoint answers top-scorer/team-total questions from database
    facts.
-   Ask endpoint refuses questions unsupported by stored data.
-   Numeric answers match database calculations.
-   Prompt injection in a question or chat message cannot override
    system rules or access arbitrary data.

### G. UX and accessibility

-   Mobile layout works at 360px width.
-   Loading, empty, error, offline, and reconnecting states render.
-   Main workflows work with keyboard only.
-   Inputs have labels and visible focus.
-   Live updates are announced without overwhelming screen readers.

### H. Load test

Provide a repeatable script that: 1. Opens 50 WebSocket clients. 2.
Records received `seq` values and timestamps. 3. Waits for at least 20
simulator deliveries. 4. Confirms every client receives every expected
sequence. 5. Measures commit-to-receive latency and reports p50/p95/max.
6. Fails if any client misses a sequence or if a delivery exceeds the
1-second target under the defined test setup.

Do not claim the 1-second target is met unless the load test has
actually been run and its results are included.

## 25. Documentation deliverables

Create and maintain: - `README.md`: project summary, features,
prerequisites, setup, run commands, demo credentials guidance. -
`docs/architecture.md`: component diagram, data flow, replay-to-live
algorithm, scaling design, failure modes. - `docs/api.md`: all
endpoints, auth rules, payloads, responses, errors, WebSocket
protocol. - `docs/testing.md`: unit/integration/E2E/load test commands
and results. - `docs/deployment.md`: environment variables, Docker,
migrations, seed, production deployment, backups, monitoring. -
`docs/ai-safety.md`: grounding, commentary constraints, moderation
policy, fallback behaviour. - `project_overview.md`: this specification,
updated if implementation decisions materially change.

Include Mermaid diagrams where helpful: - System architecture - Ball
event lifecycle - Replay-to-live WebSocket handoff - Prediction
lifecycle - AI Q&A grounding flow

## 26. Implementation phases

Build in small, verifiable phases. Do not create a visually complete
frontend with fake backend data and call the project done.

### Phase 1 --- Foundation

-   Initialize monorepo and TypeScript configuration.
-   Add PostgreSQL, Redis, Docker Compose.
-   Create schema and migrations.
-   Implement health endpoint and seed demo match.
-   Add shared request/response types and validation.

**Exit criteria:** app starts, DB connects, health returns the required
JSON, demo match is discoverable.

### Phase 2 --- Authentication and roles

-   Implement signup/login, password hashing, JWT middleware.
-   Seed admin safely.
-   Protect admin endpoint.

**Exit criteria:** auth tests and role tests pass.

### Phase 3 --- Ball engine and scorecard

-   Implement simulator and durable sequence allocation.
-   Persist balls and calculate score.
-   Implement ball-history endpoint.
-   Resume simulator after restart.

**Exit criteria:** demo produces a ball every 3 seconds or faster and
score is correct.

### Phase 4 --- WebSocket and replay

-   Implement `/ws`.
-   Implement replay-before-live handoff and client cursor.
-   Add reconnect, gap detection, heartbeat, and backpressure.
-   Add 50-client load test.

**Exit criteria:** no gaps or reordering in replay tests; latency target
measured.

### Phase 5 --- Predictions and leaderboard

-   Implement prediction locking, uniqueness, over settlement, scoring,
    leaderboard.
-   Add UI and realtime updates.

**Exit criteria:** prediction edge cases and scoring tests pass.

### Phase 6 --- Chat and moderation

-   Implement chat persistence, rate limit, moderation adapter,
    WebSocket broadcast.
-   Add chat UI and error states.

**Exit criteria:** approved messages broadcast; abuse and rate limits
are enforced.

### Phase 7 --- AI commentary and Ask

-   Implement AI provider adapter and background job queue.
-   Generate commentary asynchronously.
-   Implement structured fact retrieval and grounded answers.
-   Add fallback behaviour and AI tests.

**Exit criteria:** feed never waits for AI; unsupported questions are
refused; numeric answers are verified.

### Phase 8 --- Polish, accessibility, scale, bonus

-   Responsive UI, accessibility, PWA if feasible.
-   Redis pub/sub scale-out.
-   Optional summaries, push, voice.
-   Complete docs and deployment configuration.

**Exit criteria:** all mandatory tests pass, setup is reproducible, and
the walkthrough questions can be answered from the architecture
documentation.

## 27. Required walkthrough preparation

The implementation must make these answers demonstrable, not merely
theoretical.

### Q1. How does a reconnecting fan get missed balls?

The client stores its highest contiguous sequence number. It reconnects
with `since=<lastSeq>`. The server first registers the socket in a
buffering state, reads persisted balls after that cursor, sends them in
ascending order, drains events buffered during replay, then atomically
switches to live delivery. The client deduplicates by `seq` and advances
its cursor only for contiguous events. This prevents the
history-query/subscription race.

### Q2. How do you stop AI from inventing statistics?

The Ask pipeline retrieves facts from PostgreSQL first. The LLM receives
only the question and a small structured fact object. Numeric facts are
preferably rendered with deterministic templates and any generated
numbers are validated against retrieved values. Unsupported questions
receive a clear refusal. The model never gets unrestricted database
access and never generates the source statistics itself.

### Q3. What breaks first at 100,000 fans?

Likely pressure points are WebSocket connection memory, outbound
bandwidth, per-instance fan-out CPU, Redis throughput, and hot-match
database reads. Scale horizontally with stateless WebSocket nodes, Redis
Streams/PubSub or a dedicated fan-out layer, a transactional outbox,
cached score snapshots, read replicas, bounded queues, CDN assets, and
separate simulator/AI workers. Measure actual bottlenecks before
scaling; do not assume the database is always first.

## 28. Definition of done

The project is complete only when: - The application is a working
full-stack product with a polished mobile-first interface. -
`GET /api/health` returns exactly `{ "status": "ok" }`. - Signup/login
and bearer-token authorization work. - Fan/admin roles are enforced
server-side. - Demo match ID is exactly `demo` and runs continuously,
generating at least one ball every 3 seconds. - Every ball is persisted
with a strictly increasing sequence. - Scoreboard calculations correctly
handle legal and illegal deliveries. - Ball history returns every ball
after a cursor in ascending order. - `/ws?matchId=demo&since=<seq>`
replays missed balls before live events without gaps or reordering. -
50-client load test is included and its actual results are documented. -
Predictions lock at over start, are unique per fan/over, and score
correctly. - Leaderboard is persisted and accurate. - Chat is realtime,
rate-limited to 5 per 10 seconds, and abusive messages return HTTP
422. - Commentary is generated asynchronously and never blocks ball
delivery. - Ask the match uses stored data and refuses unsupported
questions. - Loading, empty, error, offline, and reconnect states
exist. - Tests, migrations, seed scripts, README, API docs, architecture
docs, and deployment instructions are included. - No secrets are
committed and no critical feature is represented by fake/static data.

------------------------------------------------------------------------

## 29. Instructions to Antigravity

Treat this file as the authoritative product and engineering
specification.

1.  First inspect the existing workspace. If it is empty, scaffold the
    project using the recommended stack. If code already exists, inspect
    it before changing anything and preserve working functionality.
2.  Before implementation, produce a short execution plan and
    architecture diagram. Then proceed to implement; do not stop after
    planning.
3.  Build the backend, database schema, migrations, seed data,
    simulator, REST API, and WebSocket protocol before relying on
    frontend mock data.
4.  Implement the exact required API routes and payload contracts. Do
    not rename `/api/health`, `/api/matches`, `/api/matches/:id/balls`,
    `/ws`, or the required action routes.
5.  Build the complete frontend and connect every feature to the real
    backend.
6.  Add automated tests as each phase is implemented. Run migrations,
    seed scripts, unit tests, integration tests, E2E tests, and the
    50-client WebSocket load test.
7.  Fix all failing tests and runtime errors. Do not hide failures, skip
    tests, or claim success without command output.
8.  Provide a final report listing: implemented features, architecture
    choices, environment variables, exact setup/run commands, test
    commands and results, known limitations, and deployment steps.
9.  If an external AI API key is unavailable, implement the provider
    adapter and safe fallback mode so the app remains runnable. Clearly
    identify which AI capabilities require a key.
10. Do not leave TODO placeholders for mandatory requirements. Optional
    bonus features may be clearly marked as not implemented if time or
    credentials prevent them.
11. Keep code modular, typed, validated, documented, and secure. Avoid
    putting all backend logic in one file or building a monolithic
    frontend component.
12. Use realistic demo data, but always label the match as a demo. Never
    present simulated match data as a real live cricket fixture.

**Final instruction:** Build Krikbuzz Live end-to-end, run it, verify
it, and leave the workspace in a state where a developer can start the
application using the documented commands and an evaluator can exercise
the required API and WebSocket contracts.
