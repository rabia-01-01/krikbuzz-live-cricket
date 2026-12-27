# Krikbuzz Live — Testing Guide & Verified Results

## 1. Automated Verification Commands

```powershell
# Lint (0 errors, 0 warnings)
npm run lint

# Build & Typecheck
npm run build:backend
npm run typecheck --workspace=@krikbuzz/web

# Full live suite (strictly uses isolated krikbuzz_test DB + Redis)
$env:DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5433/krikbuzz_test"
$env:TEST_DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5433/krikbuzz_test"
$env:REDIS_URL="redis://127.0.0.1:6379"
$env:TEST_REDIS_URL="redis://127.0.0.1:6379"
npm test

# Corrected 50-client WebSocket load test (20 genuine new live balls per client)
$env:WS_URL="ws://localhost:4000"
$env:MATCH_ID="demo"
$env:CLIENTS="50"
$env:MIN_BALLS="20"
node tests/load/ws-load-test.mjs

# Playwright E2E browser tests (requires live web :3000 + api :4000)
npx playwright install chromium
npm run test:e2e
```

## 2. Verified Test Suite Results (2026-12-26, `main` @ `9005431` + Supabase cleanup)

**Environment:** Node `v22.14.0`, npm `10.9.2`, Docker PostgreSQL `16-alpine` (`127.0.0.1:5433`, isolated `krikbuzz_test`), Redis `7-alpine` (`127.0.0.1:6379`), separate `api` (`EMBED_WORKER=false`) + `worker` + `web` containers. Supabase runtime references removed.

| Check | Result | Coverage |
| --- | --- | --- |
| `npm run lint` | **PASS** (`0` errors, `0` warnings) | ESLint flat config across `apps/` & `packages/` |
| `npm run build:backend` | **PASS** | All 6 packages + `worker` + `api` |
| `npm run build --workspace=@krikbuzz/web` | **PASS** | Vercel-equivalent Next.js `15.5.31` production build (all 7 routes) |
| `npm run typecheck --workspace=@krikbuzz/web` | **PASS** | Next.js 15 TypeScript check |
| `@krikbuzz/ai` | **`6/6` PASS** | Commentary, moderation, Ask refusal, numeric check, key rotation, no-key-leak |
| `@krikbuzz/database` | **`6/6` PASS** | Migrations `001`–`006` (incl. PostgreSQL RLS & `security_invoker = true`), double-seed idempotency, UTC `TIMESTAMPTZ`, strict `CHECK`/UNIQUE/FK, triggers, `v_innings_scorecard` |
| `@krikbuzz/domain` | **`13/13` PASS** | Scoring, overs, extras, run rate, predictions, replay dedupe/gaps, RNG, Phase 11 highlights |
| `@krikbuzz/match-engine` | **`4/4` PASS** | Advisory lock, concurrent monotonic `seq`, `innings 1 → 2 → completed → cycle 2`, scorecard match |
| `@krikbuzz/api` | **`26/26` PASS** | `env.test.ts` (`5/5`), `api.test.ts` (`4/4`), live `integration.test.ts` (`17/17`: auth/RBAC, atomic commit, replay-race, outbox idempotency, Redis Pub/Sub + fallback, 2-API fan-out, prediction race/lock/6-legal-ball/void/leaderboard, chat `400`/`422`/`429` + WS no-broadcast, resync replay, grounded Ask + prompt injection, separate-worker admin pause/resume, Over 446 regression) |
| **Total Vitest** | **`55/55` PASS (`0` failed, `0` skipped)** | Full live execution on isolated `krikbuzz_test` + Redis 7 |
| **Playwright E2E** (`npm run test:e2e`) | **`10/10` PASS (`23.9s`)** | Home 360px overflow, match centre 6 tabs + `DEMO SIMULATION` + keyboard `Tab`/`Enter` + polite live region, live scoreboard tick without refresh, auth labels, `/favicon.ico` + `/manifest.json` + icons (`200`), zero console/4xx/5xx errors, zero overflow at `360`/`390`/`768`/`1024`/`1440px`, `/sw.js` registered, BFCache `pagehide`/`pageshow` reconnect |

## 3. Verified 50-Client WebSocket Load Test (Corrected Harness)

Measures **20 genuine new live balls per client** after `startSeq=4353` (excluding historical replay):

| Clients | New Live Balls / Client | Gap Failures | Duplicates | Latency Samples | p50 | p95 | max | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **50** | **>= 20** (`startSeq=4353`) | **0** | **0** | **950** | **`49 ms`** | **`140 ms`** | **`144 ms`** | **PASS** (`<= 1000 ms`) |
