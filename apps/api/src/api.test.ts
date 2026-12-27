import request from "supertest";
import { describe, expect, it } from "vitest";
import { NoopAIProvider } from "@krikbuzz/ai";
import { createApp } from "./app.js";
import { loadConfig } from "./config/env.js";
import { createLogger } from "./config/logger.js";
import { signAuthToken } from "./middleware/auth.js";

function makeTestApp() {
  const config = loadConfig({
    NODE_ENV: "test",
    DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/krikbuzz_test",
    JWT_SECRET: "test-secret-value-at-least-32-characters-long"
  });

  const noopPool = {
    query: async () => ({ rows: [], rowCount: 0 }),
    connect: async () => {
      throw new Error("DB not connected in unit contract test");
    }
  } as unknown as Parameters<typeof createApp>[0]["pool"];

  const noopBus = {
    publish: async () => {},
    subscribe: async () => async () => {},
    checkRateLimit: async () => ({ allowed: true, remaining: 4, retryAfterMs: 0 }),
    isRedisConnected: () => false,
    close: async () => {}
  };

  const app = createApp({
    pool: noopPool,
    eventBus: noopBus,
    aiProvider: new NoopAIProvider(),
    config,
    logger: createLogger("api-test"),
    getSimulator: () => null,
    getActiveWsConnections: () => 0
  });

  return { app, config };
}

describe("API contract and role enforcement", () => {
  it("GET / returns HTTP 200 service status without leaking sensitive data", async () => {
    const { app } = makeTestApp();
    const res = await request(app).get("/");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      status: "ok",
      service: "Krikbuzz Live API",
      message: "Backend is running",
      health: "/api/health"
    });
  });

  it("GET /api/health returns exactly { status: 'ok' }", async () => {
    const { app } = makeTestApp();
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("enforces 401 on protected endpoints when unauthenticated", async () => {
    const { app } = makeTestApp();
    expect((await request(app).post("/api/matches/demo/predictions").send({ innings: 1, over: 2, bucket: "6-10" })).status).toBe(401);
    expect((await request(app).post("/api/matches/demo/chat").send({ text: "hello" })).status).toBe(401);
    expect((await request(app).post("/api/matches/demo/ask").send({ question: "score?" })).status).toBe(401);
    expect((await request(app).post("/api/matches/demo/simulate").send({ count: 1 })).status).toBe(401);
    expect((await request(app).get("/api/admin/status")).status).toBe(401);
  });

  it("enforces 403 when a fan attempts admin-only simulate or status routes", async () => {
    const { app, config } = makeTestApp();
    const fanToken = signAuthToken(
      { id: "11111111-1111-1111-1111-111111111111", role: "fan", email: "fan@example.com" },
      config.jwtSecret,
      "1h"
    );

    const simRes = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${fanToken}`)
      .send({ count: 1 });
    expect(simRes.status).toBe(403);
    expect(simRes.body.error.code).toBe("FORBIDDEN");

    const statusRes = await request(app)
      .get("/api/admin/status")
      .set("Authorization", `Bearer ${fanToken}`);
    expect(statusRes.status).toBe(403);
    expect(statusRes.body.error.code).toBe("FORBIDDEN");
  });

  it("returns consistent error envelope for validation failures and unknown routes", async () => {
    const { app } = makeTestApp();
    const badSignup = await request(app)
      .post("/api/auth/signup")
      .send({ email: "not-an-email", password: "short", name: "A" });
    expect(badSignup.status).toBe(400);
    expect(badSignup.body.error.code).toBe("VALIDATION_ERROR");

    const notFound = await request(app).get("/api/does-not-exist");
    expect(notFound.status).toBe(404);
    expect(notFound.body.error.code).toBe("NOT_FOUND");
  });
});
