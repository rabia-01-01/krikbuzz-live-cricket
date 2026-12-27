import crypto from "node:crypto";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import type { AIProvider } from "@krikbuzz/ai";
import type { DbPool } from "@krikbuzz/database";
import type { MatchEventBus } from "@krikbuzz/redis";
import type { DemoSimulatorHandle } from "@krikbuzz/match-engine";
import type { AppConfig } from "./config/env.js";
import type { Logger } from "./config/logger.js";
import { createErrorHandler, sendError } from "./middleware/errors.js";
import { createAdminRouter, createSimulateRouter } from "./modules/admin/router.js";
import { createAskRouter } from "./modules/ask/router.js";
import { createAuthRouter } from "./modules/auth/router.js";
import { createBallsRouter } from "./modules/balls/router.js";
import { createChatRouter } from "./modules/chat/router.js";
import { createHealthRouter } from "./modules/health/router.js";
import { createLeaderboardRouter } from "./modules/leaderboard/router.js";
import { createMatchesRouter } from "./modules/matches/router.js";
import { createPredictionsRouter } from "./modules/predictions/router.js";

export interface CreateAppDeps {
  pool: DbPool;
  eventBus: MatchEventBus;
  aiProvider: AIProvider;
  config: AppConfig;
  logger: Logger;
  getSimulator: () => DemoSimulatorHandle | null;
  getActiveWsConnections: () => number;
}

export function createApp(deps: CreateAppDeps) {
  const app = express();

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        if (deps.config.webOrigins.includes(origin) || deps.config.webOrigins.includes("*")) {
          return cb(null, true);
        }
        return cb(null, false);
      },
      credentials: true
    })
  );
  app.use(express.json({ limit: "256kb" }));

  // Attach request ID for structured logs
  app.use((req, _res, next) => {
    req.requestId = crypto.randomUUID();
    next();
  });

  // Root status endpoint (prevents 404 on bare service URL)
  app.get("/", (_req, res) => {
    res.status(200).json({
      status: "ok",
      service: "Krikbuzz Live API",
      message: "Backend is running",
      health: "/api/health"
    });
  });

  // REST Routes (exact paths per specification)
  app.use("/api/health", createHealthRouter());
  app.use("/api/auth", createAuthRouter(deps.pool, deps.config));
  app.use("/api/matches", createMatchesRouter(deps.pool));
  app.use("/api/matches/:id/balls", createBallsRouter(deps.pool));
  app.use("/api/matches/:id/predictions", createPredictionsRouter(deps.pool, deps.config));
  app.use("/api/matches/:id/leaderboard", createLeaderboardRouter(deps.pool, deps.config));
  app.use("/api/matches/:id/chat", createChatRouter(deps.pool, deps.eventBus, deps.aiProvider, deps.config));
  app.use("/api/matches/:id/ask", createAskRouter(deps.pool, deps.aiProvider, deps.config));
  app.use("/api/matches/:id/simulate", createSimulateRouter(deps.pool, deps.config));
  app.use(
    "/api/admin",
    createAdminRouter({
      pool: deps.pool,
      eventBus: deps.eventBus,
      aiProvider: deps.aiProvider,
      config: deps.config,
      getSimulator: deps.getSimulator,
      getActiveWsConnections: deps.getActiveWsConnections
    })
  );

  app.use((_req, res) => {
    sendError(res, 404, "NOT_FOUND", "Endpoint not found.");
  });

  app.use(createErrorHandler(deps.logger));

  return app;
}
