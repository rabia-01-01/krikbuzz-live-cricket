import { describe, expect, it } from "vitest";
import { signAuthToken, verifyToken } from "../middleware/auth.js";
import { ConfigValidationError, createConfigSummary, loadConfig } from "./env.js";
import { redactValue } from "./logger.js";

describe("environment config validation & secret hygiene", () => {
  it("fails startup in production if JWT_SECRET is missing, short, or placeholder", () => {
    expect(() =>
      loadConfig({
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://user:pass@localhost:5432/krikbuzz"
      })
    ).toThrow(ConfigValidationError);

    expect(() =>
      loadConfig({
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://user:pass@localhost:5432/krikbuzz",
        JWT_SECRET: "replace-with-a-long-random-secret-at-least-32-chars"
      })
    ).toThrow(ConfigValidationError);
  });

  it("rejects invalid DATABASE_URL and REDIS_URL schemes", () => {
    expect(() =>
      loadConfig({
        NODE_ENV: "development",
        DATABASE_URL: "mysql://user:pass@localhost:3306/db"
      })
    ).toThrow(ConfigValidationError);

    expect(() =>
      loadConfig({
        NODE_ENV: "development",
        DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
        REDIS_URL: "http://localhost:6379"
      })
    ).toThrow(ConfigValidationError);
  });

  it("supports provider switching, fallback keys, and safe non-secret summary", () => {
    const config = loadConfig({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://user:pass@localhost:5432/krikbuzz",
      JWT_SECRET: "x".repeat(48),
      JWT_PREVIOUS_SECRET: "y".repeat(48),
      AI_PROVIDER: "groq",
      AI_API_KEY: "primary-key-value",
      AI_API_KEY_FALLBACK: "secondary-key-value"
    });

    expect(config.aiProvider).toBe("groq");
    expect(config.aiApiKeys).toEqual(["primary-key-value", "secondary-key-value"]);

    const summary = createConfigSummary(config);
    expect(summary.aiKeysConfigured).toBe(2);
    expect(summary.jwtRotationActive).toBe(true);
    expect(JSON.stringify(summary)).not.toContain("primary-key-value");
    expect(JSON.stringify(summary)).not.toContain("x".repeat(48));
  });

  it("supports zero-downtime JWT verification with JWT_PREVIOUS_SECRET", () => {
    const oldSecret = "old-secret-value-at-least-32-characters-long";
    const newSecret = "new-secret-value-at-least-32-characters-long";

    const oldToken = signAuthToken(
      { id: "user-1", role: "fan", email: "fan@example.com" },
      oldSecret,
      "1h"
    );

    expect(verifyToken(oldToken, newSecret)).toBeNull();
    expect(verifyToken(oldToken, newSecret, oldSecret)?.userId).toBe("user-1");
  });

  it("redacts sensitive keys and credential patterns from logs", () => {
    const redacted = redactValue({
      msg: "Failed calling Bearer super-secret-jwt-token",
      apiKey: "should-hide",
      database_url: "postgresql://admin:pass@db:5432/app",
      nested: { password: "secret", ok: "visible" }
    }) as Record<string, unknown>;

    expect(redacted.msg).toBe("Failed calling [REDACTED]");
    expect(redacted.apiKey).toBe("[REDACTED]");
    expect(redacted.database_url).toBe("[REDACTED]");
    expect((redacted.nested as Record<string, unknown>).password).toBe("[REDACTED]");
    expect((redacted.nested as Record<string, unknown>).ok).toBe("visible");
  });

  it("validates PORT strictly across Render-style and invalid values", () => {
    const base = {
      NODE_ENV: "development",
      DATABASE_URL: "postgresql://user:pass@localhost:5432/krikbuzz"
    };

    expect(loadConfig({ ...base }).port).toBe(4000);
    expect(loadConfig({ ...base, PORT: "4000" }).port).toBe(4000);
    expect(loadConfig({ ...base, PORT: "10000" }).port).toBe(10000);

    // Render-style production env
    const prod = loadConfig({
      NODE_ENV: "production",
      PORT: "10000",
      DATABASE_URL: "postgresql://user:pass@db.internal:5432/krikbuzz?sslmode=require",
      REDIS_URL: "rediss://redis.internal:6379",
      WEB_ORIGIN: "https://krikbuzz-live-cricket-beta.vercel.app",
      JWT_SECRET: "r".repeat(48),
      EMBED_WORKER: "false",
      SIMULATOR_ENABLED: "false"
    });
    expect(prod.port).toBe(10000);
    expect(prod.embedWorker).toBe(false);

    for (const badPort of ["", "   ", "0", "-1", "abc", "65536", "4000.5"]) {
      expect(() => loadConfig({ ...base, PORT: badPort }), `PORT=${JSON.stringify(badPort)}`).toThrow(
        ConfigValidationError
      );
    }
  });
});
