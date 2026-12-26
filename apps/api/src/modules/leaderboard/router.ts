import { Router } from "express";
import type { LeaderboardEntryDto, LeaderboardMeDto } from "@krikbuzz/contracts";
import type { DbPool } from "@krikbuzz/database";
import type { AppConfig } from "../../config/env.js";
import { createOptionalAuth } from "../../middleware/auth.js";

export function createLeaderboardRouter(pool: DbPool, config: AppConfig) {
  const router = Router({ mergeParams: true });
  const optionalAuth = createOptionalAuth(config.jwtSecret, config.jwtPreviousSecret);

  router.get("/", optionalAuth, async (req, res, next) => {
    try {
      const matchId = String(req.params.id);
      const rowsRes = await pool.query<{
        user_id: string;
        name: string;
        points: string;
        correct_predictions: string;
        incorrect_predictions: string;
      }>(
        `SELECT
           p.user_id,
           u.name,
           COALESCE(SUM(p.points_awarded), 0) AS points,
           COUNT(*) FILTER (WHERE p.points_awarded = 10) AS correct_predictions,
           COUNT(*) FILTER (WHERE p.points_awarded = 0) AS incorrect_predictions
         FROM predictions p
         INNER JOIN users u ON u.id = p.user_id
         WHERE p.match_id = $1 AND p.status = 'scored'
         GROUP BY p.user_id, u.name
         ORDER BY points DESC, correct_predictions DESC, u.name ASC, p.user_id ASC`,
        [matchId]
      );

      const ranked: LeaderboardEntryDto[] = rowsRes.rows.map((row, idx) => ({
        rank: idx + 1,
        userId: row.user_id,
        name: row.name,
        points: Number(row.points),
        correctPredictions: Number(row.correct_predictions),
        incorrectPredictions: Number(row.incorrect_predictions)
      }));

      let me: LeaderboardMeDto | null = null;
      if (req.auth) {
        const entry = ranked.find((item) => item.userId === req.auth!.userId);
        if (entry) {
          me = {
            rank: entry.rank,
            points: entry.points,
            correctPredictions: entry.correctPredictions,
            incorrectPredictions: entry.incorrectPredictions
          };
        } else {
          me = { rank: ranked.length + 1, points: 0, correctPredictions: 0, incorrectPredictions: 0 };
        }
      }

      res.json({ leaderboard: ranked.slice(0, 50), me });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
