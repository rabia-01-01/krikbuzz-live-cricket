import "dotenv/config";
import http from "node:http";
import { createAIProvider } from "@krikbuzz/ai";
import { createDatabasePool, runMigrations, seedDatabase } from "@krikbuzz/database";
import { createRedisBus } from "@krikbuzz/redis";
import {
  startCommentaryWorker,
  startDemoSimulator,
  startOutboxRelay,
  type CommentaryWorkerHandle,
  type DemoSimulatorHandle,
  type OutboxRelayHandle
} from "@krikbuzz/match-engine";
import { createApp } from "./app.js";
import { createConfigSummary, loadConfig } from "./config/env.js";
import { createLogger } from "./config/logger.js";
import { attachWebSocketGateway } from "./realtime/ws-gateway.js";

const logger = createLogger("api");
const config = loadConfig();

const pool = createDatabasePool(config.databaseUrl);
await runMigrations(pool);
await seedDatabase(pool, {
  adminEmail: config.adminEmail,
  adminPassword: config.adminPassword,
  adminName: config.adminName,
  passwordHashRounds: config.passwordHashRounds
});

const eventBus = createRedisBus(config.redisUrl, logger);
const aiProvider = createAIProvider({
  provider: config.aiProvider,
  apiKeys: config.aiApiKeys,
  model: config.aiModel,
  timeoutMs: config.aiTimeoutMs
});

let simulator: DemoSimulatorHandle | null = null;
let outboxRelay: OutboxRelayHandle | null = null;
let commentaryWorker: CommentaryWorkerHandle | null = null;
let activeConnections = () => 0;

const app = createApp({
  pool,
  eventBus,
  aiProvider,
  config,
  logger,
  getSimulator: () => simulator,
  getActiveWsConnections: () => activeConnections()
});

const server = http.createServer(app);
const wsGateway = attachWebSocketGateway({
  server,
  pool,
  eventBus,
  jwtSecret: config.jwtSecret,
  jwtPreviousSecret: config.jwtPreviousSecret,
  logger
});
activeConnections = wsGateway.getActiveConnectionCount;

if (config.embedWorker) {
  outboxRelay = startOutboxRelay({ pool, eventBus, logger });
  commentaryWorker = startCommentaryWorker({
    pool,
    aiProvider,
    enabled: config.aiCommentaryEnabled,
    timeoutMs: config.aiTimeoutMs,
    logger
  });
  if (config.simulatorEnabled) {
    simulator = startDemoSimulator({
      pool,
      intervalMs: config.simulatorIntervalMs,
      seed: config.simulatorSeed,
      logger
    });
  }
}

server.listen(config.port, "0.0.0.0", () => {
  logger.info("Krikbuzz Live API listening", createConfigSummary(config));
});

const shutdown = async () => {
  logger.info("Shutting down API gracefully");
  await Promise.allSettled([
    simulator?.stop(),
    outboxRelay?.stop(),
    commentaryWorker?.stop(),
    wsGateway.close()
  ]);
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await Promise.allSettled([eventBus.close(), pool.end()]);
  process.exit(0);
};

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
