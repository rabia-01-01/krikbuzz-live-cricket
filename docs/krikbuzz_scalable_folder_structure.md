# Krikbuzz Live --- Scalable Folder Structure & Refactoring Guide

## Architecture recommendation

Use a TypeScript monorepo with a **feature-oriented frontend**, a
**modular-monolith API**, shared contracts, and separately runnable
simulator and AI workers. Do not split every feature into a
microservice. Keep business boundaries clean so extraction is possible
later.

Recommended stack: Next.js + TypeScript, Node.js (modular Express),
PostgreSQL (`pg` + SQL migrations in `packages/database`), `ws`, Redis,
Zod, Vitest, Supertest, npm workspaces.

> **Updated to match the implemented monorepo:** `packages/database`,
> `packages/domain`, `packages/contracts`, `packages/redis`, `packages/ai`,
> and `packages/match-engine` are shared across `apps/api` and `apps/worker`
> so apps never import from sibling apps.

## Target repository tree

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

## What this fixes

  ---------------------------------------------------------------------------------
  Risky structure/pattern Why it becomes a        Target pattern
                          problem                 
  ----------------------- ----------------------- ---------------------------------
  One global              Feature ownership       `features/<feature>/components`
  `components/` for every becomes unclear         
  UI                                              

  One huge `controllers/` Business capabilities   `modules/<domain>/`
  or `routes/` folder     become scattered        

  SQL/business rules in   Hard to test and reuse  Controller → service → repository
  controllers                                     

  WebSocket handlers      REST and WS rules drift Both call shared application
  implement scoring                               services

  Simulator loop inside   Multiple API replicas   Dedicated worker + leader lock
  API startup             can generate duplicate  
                          balls                   

  AI calls inside ball    AI latency delays live  Queue + AI worker
  request path            score                   

  Shared package contains Frontend becomes        Share API/event schemas only
  backend models          coupled to database     

  Unbounded `utils/`      Unclear ownership and   Keep helpers inside their owning
  folder                  dependencies            module
  ---------------------------------------------------------------------------------

## Backend module template

A domain module can grow into this shape as needed:

``` text
modules/predictions/
├── predictions.routes.ts       # Route registration
├── predictions.controller.ts   # HTTP mapping only
├── predictions.service.ts      # Use cases and business rules
├── predictions.repository.ts   # Database access
├── predictions.schema.ts       # Request validation
├── predictions.types.ts
└── predictions.test.ts
```

Do not create empty files just to match a template. Start small and
split when complexity warrants it.

## Dependency rules

1.  Domain/business rules must not import React, HTTP frameworks, Redis
    clients, or AI SDKs.
2.  Controllers must not contain SQL or business calculations.
3.  WebSocket handlers must not duplicate REST business logic.
4.  Frontend code must not import backend implementation files.
5.  Shared contracts contain serializable request/response/event
    schemas, not database row internals or secrets.
6.  Infrastructure adapters implement interfaces used by
    application/domain logic.
7.  Avoid circular imports between feature modules.

## Critical ball event flow

``` text
Simulator worker
   |
   v
Generate delivery
   |
   v
Database transaction
  - allocate next per-match seq
  - insert immutable ball
  - update innings/match state
  - insert outbox event
   |
   v
Commit
   |
   +--> Outbox publisher --> Redis --> WS instances --> fans
   |
   +--> Commentary job --> AI worker --> commentary update
```

Persist before publish. Use a transactional outbox so a crash after
database commit but before Redis publication can be recovered. AI
commentary must never delay ball persistence or fan-out.

## Reconnect flow

``` text
Client(last contiguous seq)
   |
   v
/ws?matchId=demo&since=N
   |
   v
Register socket in BUFFERING mode
   |
   v
Read persisted balls with seq > N
   |
   v
Send replay in ascending order
   |
   v
Drain buffered live events, deduplicate and order
   |
   v
Atomically switch socket to LIVE
```

Register/buffer the socket before reading history. Querying history
first and subscribing afterward creates a race where a ball can be
missed.

## Safe refactoring plan

Do not move or delete files until the actual repository tree, imports,
aliases, and tests have been inspected.

### 1. Capture the baseline

Run from the project root:

``` bash
git status --short
git branch --show-current
git log -5 --oneline
```

**Windows PowerShell**

``` powershell
tree /F /A
```

**Linux/macOS/Git Bash**

``` bash
find . -maxdepth 5 -type f \
  -not -path './node_modules/*' \
  -not -path './.git/*' \
  -not -path './.next/*' \
  -not -path './dist/*' | sort
```

Do not share `.env`, secrets, `node_modules`, build output, or runtime
user data.

### 2. Establish a safe baseline

-   Commit current work or create a backup branch.
-   Record install, build, lint, typecheck, unit and integration test
    results.
-   Identify app entry points, migrations, environment files, aliases
    and runtime data.
-   Record imports affected by planned moves.

### 3. Create boundaries before moving code

-   Establish workspace configuration if adopting the monorepo.
-   Add shared contracts for genuinely shared API and WebSocket schemas.
-   Create frontend feature boundaries.
-   Create backend domain modules.
-   Keep the existing app running during the transition.

### 4. Refactor one vertical slice at a time

Recommended order: 1. Auth 2. Matches and scorecard 3. Balls and
simulator 4. WebSocket replay/fan-out 5. Predictions and leaderboard 6.
Chat and moderation 7. Ask the match and commentary

For each slice: move files, update imports, remove duplicates, run
typecheck/lint/tests, verify the affected endpoint/UI, then commit.

### 5. Extract workers

-   Move simulator scheduling into `apps/simulator-worker`.
-   Keep sequence allocation and ball persistence in a shared
    application/transaction boundary.
-   Add a database/advisory leader lock before running multiple worker
    replicas.
-   Move commentary and summaries into `apps/ai-worker`.
-   Use an outbox/queue for reliable handoff.

### 6. Verify before deleting old folders

-   Search for imports referencing old paths.
-   Search for duplicate business logic.
-   Run all tests and builds.
-   Start the full app with Docker Compose.
-   Test auth, score updates, reconnect replay, predictions, chat and
    Ask.
-   Run the 50-client WebSocket load test.
-   Delete old folders only after they are unused and checks pass.

## Windows PowerShell inspection commands

Run these from the actual project root and share the output for an exact
audit:

``` powershell
Write-Host "=== ROOT ==="
Get-Location

Write-Host "=== FOLDER TREE ==="
tree /F /A

Write-Host "=== ROOT FILES ==="
Get-ChildItem -Force | Select-Object Name, Mode, Length

Write-Host "=== PACKAGE AND CONFIG FILES ==="
Get-ChildItem -Recurse -File -Include package.json,tsconfig.json,tsconfig.*.json,*.sql `
  -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -notmatch '\\(node_modules|\.next|dist|build)\\' } |
  Select-Object -ExpandProperty FullName

Write-Host "=== GIT STATUS ==="
git status --short
```

If the tree is too large, run `tree /A` for directory names only. Redact
secrets; never paste `.env` values.

## Naming conventions

-   Folders: `kebab-case`
-   React components: `PascalCase.tsx`
-   Backend files: `kebab-case.ts`
-   Types/interfaces: descriptive `PascalCase`
-   Constants: `UPPER_SNAKE_CASE`
-   Tests: `*.test.ts` or `*.spec.ts`, consistently
-   Avoid vague folders such as `misc`, `stuff`, `helpers2`, `final`,
    `new-folder`.

## Architecture decisions to record

Create ADRs under `docs/decisions/`: - ADR-001: Modular monolith and
workspace layout - ADR-002: PostgreSQL as source of truth - ADR-003:
Per-match sequence allocation and transactional outbox - ADR-004:
Replay-before-live WebSocket handoff - ADR-005: Dedicated simulator
worker and leader lock - ADR-006: Asynchronous, grounded AI jobs -
ADR-007: Redis fan-out and rate-limit strategy

## Important cautions

-   A folder boundary is not automatically a microservice boundary.
-   Do not split the API into dozens of packages prematurely.
-   Do not put database models or raw pool clients in frontend/shared contracts packages.
-   Do not expose server secrets through `NEXT_PUBLIC_*`.
-   Do not use in-memory state as the only source of truth for balls,
    predictions, or chat.
-   Do not run multiple uncoordinated simulators.
-   Do not broadcast a ball before its database transaction commits.
-   Do not let AI calls block scoring or WebSocket delivery.
-   Do not delete the old structure before imports, builds and tests are
    verified.

## Definition of a successful refactor

-   Clear ownership for every feature.
-   No circular module dependencies.
-   No duplicated business rules between REST and WebSocket.
-   Database access isolated behind repositories/adapters.
-   Shared contracts imported by frontend and backend.
-   Simulator and AI workers can run independently from the API.
-   Existing endpoint contracts and WebSocket sequence guarantees remain
    unchanged.
-   Typecheck, lint, build and tests pass.
-   A developer can identify where a feature belongs without searching
    the entire codebase.
