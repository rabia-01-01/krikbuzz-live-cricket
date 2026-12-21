/**
 * Krikbuzz Live — DB-Backed Integration & WebSocket Replay-Race Tests
 *
 * Runs automatically when PostgreSQL is reachable via DATABASE_URL
 * (or TEST_DATABASE_URL). Gracefully skipped when no database is available
 * in the current environment — never fakes a passing DB test.
 */
import http from "node:http";
import request from "supertest";
import WebSocket from "ws";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NoopAIProvider } from "@krikbuzz/ai";
import {
  checkDatabaseHealth,
  createDatabasePool,
  runMigrations,
  seedDatabase,
  type DbPool
} from "@krikbuzz/database";
import { simulateDeliveries } from "@krikbuzz/match-engine";
import { createRedisBus } from "@krikbuzz/redis";
import { createApp } from "./app.js";
import { loadConfig } from "./config/env.js";
import { createLogger } from "./config/logger.js";
import { attachWebSocketGateway } from "./realtime/ws-gateway.js";

const dbUrl = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
const logger = createLogger("integration-test");

let pool: DbPool | null = null;
let dbReachable = false;

if (dbUrl) {
  const probe = createDatabasePool(dbUrl);
  dbReachable = await checkDatabaseHealth(probe);
  if (dbReachable) {
    pool = probe;
  } else {
    await probe.end().catch(() => {});
  }
}

describe.skipIf(!dbReachable)("DB-backed integration & replay-before-live", () => {
  let server: http.Server;
  let baseUrl: string;
  let wsBaseUrl: string;
  let eventBus: ReturnType<typeof createRedisBus>;
  let wsGateway: ReturnType<typeof attachWebSocketGateway>;
  let fanToken = "";
  let adminToken = "";

  const adminEmail = "integration-admin@example.com";
  const adminPassword = "IntegrationAdmin!1234";

  beforeAll(async () => {
    const activePool = pool!;
    await runMigrations(activePool);
    await seedDatabase(activePool, {
      adminEmail,
      adminPassword,
      adminName: "Integration Admin",
      passwordHashRounds: 4
    });

    const config = loadConfig({
      NODE_ENV: "test",
      DATABASE_URL: dbUrl!,
      JWT_SECRET: "integration-test-secret-value-at-least-32-chars",
      PASSWORD_HASH_ROUNDS: "4",
      EMBED_WORKER: "false",
      SIMULATOR_ENABLED: "false",
      RATE_LIMIT_CHAT_MAX: "5",
      RATE_LIMIT_CHAT_WINDOW_MS: "10000"
    });

    eventBus = createRedisBus(undefined, logger);
    const app = createApp({
      pool: activePool,
      eventBus,
      aiProvider: new NoopAIProvider(),
      config,
      logger,
      getSimulator: () => null,
      getActiveWsConnections: () => wsGateway.getActiveConnectionCount()
    });

    server = http.createServer(app);
    wsGateway = attachWebSocketGateway({
      server,
      pool: activePool,
      eventBus,
      jwtSecret: config.jwtSecret,
      logger
    });

    await new Promise<void>((resolve) => server.listen(0, resolve));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;
    wsBaseUrl = `ws://127.0.0.1:${port}`;

    // Login as seeded admin
    const adminLogin = await request(baseUrl)
      .post("/api/auth/login")
      .send({ email: adminEmail, password: adminPassword });
    expect(adminLogin.status).toBe(200);
    adminToken = adminLogin.body.token;
  });

  afterAll(async () => {
    if (wsGateway) await wsGateway.close();
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    if (eventBus) await eventBus.close();
    if (pool) await pool.end();
  });

  it("forces role = 'fan' on public signup even if role: 'admin' is supplied", async () => {
    const email = `fan-${Date.now()}@example.com`;
    const res = await request(baseUrl)
      .post("/api/auth/signup")
      .send({ email, password: "StrongPassword!123", name: "Test Fan", role: "admin" });

    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe("fan");
    fanToken = res.body.token;

    // Duplicate email must return 409
    const dup = await request(baseUrl)
      .post("/api/auth/signup")
      .send({ email, password: "StrongPassword!123", name: "Test Fan 2" });
    expect(dup.status).toBe(409);

    // Fan cannot invoke admin simulate endpoint
    const forbidden = await request(baseUrl)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${fanToken}`)
      .send({ count: 1 });
    expect(forbidden.status).toBe(403);
  });

  it("commits ball, outbox_events, and ai_jobs atomically with monotonic seq", async () => {
    const before = await pool!.query<{ last_seq: string }>(
      "SELECT last_seq FROM matches WHERE id = 'demo'"
    );
    const startSeq = Number(before.rows[0]?.last_seq ?? 0);

    const sim = await request(baseUrl)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ count: 3 });
    expect(sim.status).toBe(201);
    expect(sim.body.generated).toHaveLength(3);
    expect(sim.body.generated.map((b: { seq: number }) => b.seq)).toEqual([
      startSeq + 1,
      startSeq + 2,
      startSeq + 3
    ]);

    const outboxRes = await pool!.query<{ cnt: string }>(
      "SELECT COUNT(*) AS cnt FROM outbox_events WHERE match_id = 'demo' AND seq > $1",
      [startSeq]
    );
    expect(Number(outboxRes.rows[0]?.cnt)).toBe(3);

    const jobsRes = await pool!.query<{ cnt: string }>(
      "SELECT COUNT(*) AS cnt FROM ai_jobs WHERE match_id = 'demo' AND job_type = 'commentary'"
    );
    expect(Number(jobsRes.rows[0]?.cnt)).toBeGreaterThanOrEqual(3);
  });

  it("replays missed balls ascending and delivers concurrent live balls without gaps", async () => {
    const startRes = await pool!.query<{ last_seq: string }>(
      "SELECT last_seq FROM matches WHERE id = 'demo'"
    );
    const since = Math.max(0, Number(startRes.rows[0]?.last_seq ?? 0) - 2);

    const receivedSeqs: number[] = [];
    const ws = new WebSocket(`${wsBaseUrl}/ws?matchId=demo&since=${since}`);

    await new Promise<void>((resolve, reject) => {
      ws.on("error", reject);
      ws.on("message", (raw) => {
        const msg = JSON.parse(raw.toString()) as { type: string; seq?: number };
        if (msg.type === "ball" && typeof msg.seq === "number") {
          receivedSeqs.push(msg.seq);
          if (receivedSeqs.length >= 3) resolve();
        }
      });
      // Emit a live delivery during replay handoff
      setTimeout(() => {
        void simulateDeliveries(pool!, "demo", 1, "replay-race-seed").then(async ({ generated }) => {
          const last = generated[0];
          if (last) {
            await eventBus.publish("demo", {
              type: "ball",
              matchId: "demo",
              seq: last.seq,
              ball: last
            });
          }
        });
      }, 20);
    });
    ws.close();

    // Assert strictly ascending, contiguous, zero duplicates
    for (let i = 1; i < receivedSeqs.length; i += 1) {
      expect(receivedSeqs[i]).toBe(receivedSeqs[i - 1]! + 1);
    }
  });

  it("enforces chat moderation (422) and rolling rate limit (429)", async () => {
    const modFan = await request(baseUrl)
      .post("/api/auth/signup")
      .send({ email: `mod-${Date.now()}@example.com`, password: "StrongPassword!123", name: "Mod Fan" });
    expect(modFan.status).toBe(201);

    const abusive = await request(baseUrl)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${modFan.body.token}`)
      .send({ text: "you are an idiot" });
    expect(abusive.status).toBe(422);

    // Send 5 approved messages, then verify the 6th hits 429
    for (let i = 0; i < 5; i += 1) {
      const ok = await request(baseUrl)
        .post("/api/matches/demo/chat")
        .set("Authorization", `Bearer ${fanToken}`)
        .send({ text: `Great shot #${i}!` });
      expect(ok.status).toBe(201);
    }
    const limited = await request(baseUrl)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${fanToken}`)
      .send({ text: "One more too fast!" });
    expect(limited.status).toBe(429);
  });
});
