import { Router } from "express";
import { composeGroundedAnswer, type AIProvider } from "@krikbuzz/ai";
import { AskMatchRequestSchema } from "@krikbuzz/contracts";
import type { DbPool } from "@krikbuzz/database";
import type { AppConfig } from "../../config/env.js";
import { createRequireAuth } from "../../middleware/auth.js";
import { sendError } from "../../middleware/errors.js";
import { retrieveMatchFacts } from "./facts.repository.js";

export function createAskRouter(pool: DbPool, aiProvider: AIProvider, config: AppConfig) {
  const router = Router({ mergeParams: true });
  const requireAuth = createRequireAuth(config.jwtSecret, config.jwtPreviousSecret);

  router.post("/", requireAuth, async (req, res, next) => {
    try {
      const matchId = String(req.params.id);
      const parsed = AskMatchRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid question.");
        return;
      }

      const matchExists = await pool.query("SELECT 1 FROM matches WHERE id = $1", [matchId]);
      if (matchExists.rowCount === 0) {
        sendError(res, 404, "MATCH_NOT_FOUND", `Match '${matchId}' was not found.`);
        return;
      }

      const factPayload = await retrieveMatchFacts(pool, matchId, parsed.data.question);
      const composed = await composeGroundedAnswer(
        aiProvider,
        parsed.data.question,
        factPayload,
        config.aiAskEnabled,
        config.aiTimeoutMs
      );

      res.json({
        answer: composed.answer,
        grounded: composed.grounded,
        source: composed.source
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
