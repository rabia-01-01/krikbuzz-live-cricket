import { Router } from "express";
import { simulateDeliveries, type DemoSimulatorHandle } from "@krikbuzz/match-engine";
import { SimulateRequestSchema } from "@krikbuzz/contracts";
import { checkDatabaseHealth, type DbPool } from "@krikbuzz/database";
import type { MatchEventBus } from "@krikbuzz/redis";
import type { AIProvider } from "@krikbuzz/ai";
import type { AppConfig } from "../../config/env.js";
import { createRequireAuth, requireRole } from "../../middleware/auth.js";
import { sendError } from "../../middleware/errors.js";

export function createSimulateRouter(pool: DbPool, config: AppConfig) {
  const router = Router({ mergeParams: true });
  const requireAuth = createRequireAuth(config.jwtSecret, config.jwtPreviousSecret);

  router.post("/", requireAuth, requireRole("admin"), async (req, res, next) => {
    try {
      const matchId = String(req.params.id);
      const parsed = SimulateRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        sendError(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid simulate payload.");
        return;
      }

      const result = await simulateDeliveries(pool, matchId, parsed.data.count, config.simulatorSeed);
      res.status(201).json(result);
    } catch (err: unknown) {
      if (typeof err === "object" && err !== null && "code" in err) {
        const code = (err as { code?: string }).code;
        if (code === "MATCH_NOT_FOUND") {
          sendError(res, 404, "MATCH_NOT_FOUND", `Match '${req.params.id}' was not found.`);
          return;
        }
        if (code === "MATCH_COMPLETED") {
          sendError(res, 409, "MATCH_COMPLETED", "Match is already completed.");
          return;
        }
      }
      next(err);
    }
  });

  return router;
}

export function createAdminRouter(options: {
  pool: DbPool;
  eventBus: MatchEventBus;
  aiProvider: AIProvider;
  config: AppConfig;
  getSimulator: () => DemoSimulatorHandle | null;
  getActiveWsConnections: () => number;
}) {
  const router = Router();
  const requireAuth = createRequireAuth(options.config.jwtSecret, options.config.jwtPreviousSecret);

  router.use(requireAuth, requireRole("admin"));

  router.get("/status", async (_req, res, next) => {
    try {
      const dbOk = await checkDatabaseHealth(options.pool);
      const matchRes = await options.pool.query<{
        last_seq: string;
        status: string;
        current_innings: number;
        simulator_paused: boolean;
      }>(
        "SELECT last_seq, status, current_innings, simulator_paused FROM matches WHERE id = 'demo'"
      );
      const demo = matchRes.rows[0];
      const sim = options.getSimulator();
      const paused = Boolean(demo?.simulator_paused);

      res.json({
        services: {
          database: dbOk ? "ok" : "error",
          redis: options.eventBus.isRedisConnected() ? "connected" : "fallback_local",
          ai: options.aiProvider.configured ? options.aiProvider.name : "fallback_deterministic"
        },
        realtime: {
          activeConnections: options.getActiveWsConnections()
        },
        simulator: {
          embedded: options.config.embedWorker,
          running: !paused && (sim ? sim.isRunning() : true),
          paused,
          isLeader: sim ? sim.isLeader() : false,
          intervalMs: sim ? sim.getIntervalMs() : options.config.simulatorIntervalMs,
          demoLastSeq: Number(demo?.last_seq ?? 0),
          demoStatus: demo?.status ?? "unknown",
          demoInnings: demo?.current_innings ?? 1
        }
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/simulator/pause", async (_req, res, next) => {
    try {
      await options.pool.query(
        "UPDATE matches SET simulator_paused = TRUE, updated_at = NOW() WHERE id = 'demo'"
      );
      const sim = options.getSimulator();
      if (sim) sim.pause();
      res.json({ running: false, paused: true });
    } catch (err) {
      next(err);
    }
  });

  router.post("/simulator/resume", async (_req, res, next) => {
    try {
      await options.pool.query(
        "UPDATE matches SET simulator_paused = FALSE, updated_at = NOW() WHERE id = 'demo'"
      );
      const sim = options.getSimulator();
      if (sim) sim.resume();
      res.json({ running: true, paused: false });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
