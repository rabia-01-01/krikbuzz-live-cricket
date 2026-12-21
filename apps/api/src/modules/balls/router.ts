import { Router } from "express";
import { BallsQuerySchema } from "@krikbuzz/contracts";
import { queryBallsSince, type DbPool } from "@krikbuzz/database";
import { sendError } from "../../middleware/errors.js";

export function createBallsRouter(pool: DbPool) {
  const router = Router({ mergeParams: true });

  router.get("/", async (req, res, next) => {
    try {
      const matchId = String((req.params as Record<string, string>).id ?? "");
      const parsed = BallsQuerySchema.safeParse({ since: req.query.since ?? 0 });
      if (!parsed.success) {
        sendError(res, 400, "INVALID_SINCE", "Query parameter 'since' must be a non-negative integer.");
        return;
      }

      const exists = await pool.query("SELECT 1 FROM matches WHERE id = $1", [matchId]);
      if (exists.rowCount === 0) {
        sendError(res, 404, "MATCH_NOT_FOUND", `Match '${matchId}' was not found.`);
        return;
      }

      const balls = await queryBallsSince(pool, matchId!, parsed.data.since);
      res.json({ balls });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
