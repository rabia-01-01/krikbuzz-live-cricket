# Krikbuzz Live — Architecture

## System Architecture

```mermaid
flowchart LR
  Web["apps/web (Next.js)"] -->|REST + /ws| API["apps/api (Stateless API + WS Node)"]
  API --> PG["PostgreSQL (Source of Truth)"]
  API <--> Redis["Redis (Pub/Sub + Rate Limit)"]
  API --> AI["packages/ai (Gemini/Groq/OpenRouter)"]
  Worker["apps/worker (Simulator + Outbox + AI Jobs)"] --> PG
  Worker --> Redis
  Worker --> AI
```

## Core Principles

1. **Persist before publish:** Every delivery is committed in PostgreSQL together with an `outbox_events` row and an `ai_jobs` row in a single transaction.
2. **Replay before live:** Reconnecting WebSocket clients never lose or reorder deliveries.
3. **AI never blocks cricket:** Commentary generation runs asynchronously in `ai_jobs`; the ball feed emits immediately with a deterministic single-ball line.
4. **Graceful degradation:** If Redis or AI is unavailable, the system falls back to local event delivery/rate limiting and deterministic AI fallbacks.

## Replay-Before-Live WebSocket Handoff

```mermaid
sequenceDiagram
  participant C as Client
  participant WS as apps/api /ws
  participant DB as PostgreSQL
  participant Bus as Redis / Local Bus

  C->>WS: Connect /ws?matchId=demo&since=lastSeq
  WS->>WS: 1. Register client in buffering mode
  WS->>Bus: 2. Subscribe to match room
  WS->>DB: 3. SELECT balls WHERE seq > lastSeq ORDER BY seq ASC
  Bus-->>WS: Live ball arrives during replay -> buffered
  DB-->>WS: Replay rows
  WS-->>C: 4. Stream replay ascending
  WS->>WS: 5. Merge + deduplicate + sort buffered balls
  WS-->>C: 6. Send drained buffer in order
  WS->>WS: 7. Atomically switch mode = live
```

## Scaling to 100,000 Fans

What becomes the bottleneck first:
1. WebSocket connection memory and outbound bandwidth per API node.
2. Per-instance fan-out CPU during wickets/boundaries.
3. Redis Pub/Sub throughput if a single channel serves huge fan counts.
4. Hot-match read pressure on PostgreSQL during reconnect storms.

Evolution path:
- Run multiple stateless `apps/api` nodes behind a load balancer.
- Keep `apps/worker` separate with PostgreSQL advisory lock (`pg_try_advisory_lock`) guaranteeing a single active `demo` simulator.
- Use Redis Pub/Sub (or Redis Streams / NATS / Kafka for durable replay across workers).
- Cache match scorecards and leaderboard aggregates in Redis with short TTLs.
- Add PostgreSQL read replicas for `GET /api/matches/:id/balls` replay storms.
- Enforce bounded per-connection `bufferedAmount` backpressure (already implemented at 1 MB) so slow consumers disconnect and replay cleanly.
