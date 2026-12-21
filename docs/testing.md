# Krikbuzz Live — Testing Guide

## Unit Tests

Run all workspace unit tests with Vitest:
```bash
npm test
```

Covers:
- `packages/domain` — overs formatting from legal balls, extras handling, run rate, required run rate, prediction bucket mapping, exact/adjacent/miss scoring, replay merge/dedupe, gap detection, seeded RNG determinism.
- `packages/ai` — deterministic single-ball commentary, deterministic abuse/spam blocking, Ask-the-Match refusal, and numeric hallucination validator.

## 50-Client WebSocket Load Test

With PostgreSQL + API + simulator running:
```bash
WS_URL=ws://localhost:4000 MATCH_ID=demo CLIENTS=50 MIN_BALLS=20 node tests/load/ws-load-test.mjs
```

Pass criteria:
- 0 sequence gaps across all 50 clients.
- `max` commit-to-receive latency <= `1000 ms`.
- Reports `p50`, `p95`, and `max` latency samples.

> **Important:** Do not claim the 1-second target is met until this script has been executed against a running server and its output is recorded.
