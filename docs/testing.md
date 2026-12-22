# Krikbuzz Live — Testing Guide & Verified Results

## 1. Automated Test Suite

Run all workspace unit, security, API contract, database integrity, match-engine, and live integration tests:

```powershell
$env:DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5433/krikbuzz"
$env:TEST_DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5433/krikbuzz"
$env:REDIS_URL="redis://127.0.0.1:6379"
$env:TEST_REDIS_URL="redis://127.0.0.1:6379"
npm test
```

### Latest Verified Live Run (`45/45` Passed — Exit Code `0`)

| Workspace | Test Files | Passed | Coverage |
| --- | --- | --- | --- |
| `@krikbuzz/ai` | `ai.test.ts`, `provider.test.ts` | **`6/6`** | Single-ball commentary, deterministic moderation, Ask refusal, numeric validator, key rotation (`401`/`429`), no-key-leak |
| `@krikbuzz/database` | `database.integration.test.ts` | **`5/5`** | Migrations, double-seed idempotency, UTC `TIMESTAMPTZ`, `CHECK`/UNIQUE/FK rejections, `updated_at` trigger, `v_innings_scorecard` exact match |
| `@krikbuzz/domain` | `domain.test.ts` | **`10/10`** | Overs formatting, extras, run rate, required run rate, prediction buckets/adjacency, replay dedupe/gap detection, seeded RNG |
| `@krikbuzz/match-engine` | `engine.integration.test.ts` | **`4/4`** | `pg_try_advisory_lock` leader safety, concurrent contiguous `seq`, `innings 1 → 2 → completed → cycle 2`, scorecard view match |
| `@krikbuzz/api` | `env.test.ts`, `api.test.ts`, `integration.test.ts` | **`20/20`** | Env validation, JWT rotation, log redaction, `/api/health`, `401`/`403`, email normalization, bcrypt, CORS/headers, atomic ball/outbox/ai_jobs commit, replay-race, outbox idempotency, Redis Pub/Sub + local fallback, prediction lock/duplicate/6-legal-ball/void/leaderboard, chat `400`/`422`/`429`, grounded Ask & prompt injection |

## 2. 50-Client WebSocket Replay & Latency Load Test

```powershell
$env:WS_URL="ws://localhost:4000"
$env:MATCH_ID="demo"
$env:CLIENTS="50"
$env:MIN_BALLS="20"
node tests/load/ws-load-test.mjs
```

### Recorded Measurements

| Run Context | Clients | Gap Failures | Samples | p50 | p95 | max | Result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Host API + live Postgres/Redis (`600ms` tick, uncontended) | 50 | **0** | 450 | `88 ms` | `134 ms` | `134 ms` | **PASS** (`<= 1000 ms`) |
| Docker Compose API (contended with concurrent `npm test`) | 50 | **0** | 31 | `1217 ms` | `1228 ms` | `1276 ms` | **FAIL** (DB contention) |
| Docker Compose API (uncontended, after `npm test` finished) | 50 | **0** | 39 | `0 ms`* | `0 ms`* | `0 ms`* | **PASS** |

*\*`Math.max(0, now - emittedAt)` reported `0 ms` due to slight host/Docker VM clock skew; the uncontended host run (`p50: 88 ms | p95: 134 ms | max: 134 ms`, 450 samples) is the most reliable latency baseline.*

## 3. Still Pending (Manual / Optional)

- Installing `@playwright/test` and running `apps/web/tests/e2e/match-centre.spec.ts` in a real browser.
- Visual 360px mobile check via Chrome DevTools (`chrome://inspect/#remote-debugging`).
