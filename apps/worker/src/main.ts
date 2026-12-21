import "dotenv/config";
import { createAIProvider } from "@krikbuzz/ai";
import { createDatabasePool, runMigrations, seedDatabase } from "@krikbuzz/database";
import {
  startCommentaryWorker,
  startDemoSimulator,
  startOutboxRelay
} from "@krikbuzz/match-engine";
import { createRedisBus } from "@krikbuzz/redis";

const logger = {
  info: (msg: string, meta?: Record<string, unknown>) =>
    console.log(JSON.stringify({ level: "info", service: "worker", msg, ...meta, ts: new Date().toISOString() })),
  warn: (msg: string, meta?: Record<string, unknown>) =>
    console.warn(JSON.stringify({ level: "warn", service: "worker", msg, ...meta, ts: new Date().toISOString() })),
  error: (msg: string, meta?: Record<string, unknown>) =>
    console.error(JSON.stringify({ level: "error", service: "worker", msg, ...meta, ts: new Date().toISOString() }))
};

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  logger.error("DATABASE_URL is required");
  process.exit(1);
}

const pool = createDatabasePool(databaseUrl);
await runMigrations(pool);
await seedDatabase(pool, {
  adminEmail: process.env.ADMIN_EMAIL,
  adminPassword: process.env.ADMIN_PASSWORD,
  adminName: process.env.ADMIN_NAME,
  passwordHashRounds: Number(process.env.PASSWORD_HASH_ROUNDS ?? 12)
});

const eventBus = createRedisBus(process.env.REDIS_URL, logger);
const aiProvider = createAIProvider({
  provider: (process.env.AI_PROVIDER as "gemini" | "groq" | "openrouter" | "none") || "none",
  apiKeys: [process.env.AI_API_KEY || "", process.env.AI_API_KEY_FALLBACK || ""],
  model: process.env.AI_MODEL,
  timeoutMs: Number(process.env.AI_TIMEOUT_MS ?? 5000)
});

const simulator =
  process.env.SIMULATOR_ENABLED !== "false"
    ? startDemoSimulator({
        pool,
        intervalMs: Number(process.env.SIMULATOR_INTERVAL_MS ?? 2500),
        seed: process.env.SIMULATOR_SEED,
        logger
      })
    : null;

const outbox = startOutboxRelay({ pool, eventBus, logger });
const commentary = startCommentaryWorker({
  pool,
  aiProvider,
  enabled: process.env.AI_COMMENTARY_ENABLED !== "false",
  timeoutMs: Number(process.env.AI_TIMEOUT_MS ?? 5000),
  logger
});

const shutdown = async () => {
  logger.info("Shutting down worker gracefully");
  await Promise.allSettled([
    simulator?.stop(),
    outbox.stop(),
    commentary.stop(),
    eventBus.close(),
    pool.end()
  ]);
  process.exit(0);
};

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
