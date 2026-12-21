import { Router } from "express";
import { CreatePredictionSchema, type PredictionDto } from "@krikbuzz/contracts";
import { withTransaction, type DbPool } from "@krikbuzz/database";
import type { AppConfig } from "../../config/env.js";
import { createRequireAuth } from "../../middleware/auth.js";
import { AppError, sendError } from "../../middleware/errors.js";

export function createPredictionsRouter(pool: DbPool, config: AppConfig) {
  const router = Router({ mergeParams: true });
  const requireAuth = createRequireAuth(config.jwtSecret, config.jwtPreviousSecret);

  router.post("/", requireAuth, async (req, res, next) => {
    try {
      const matchId = req.params.id!;
      const parsed = CreatePredictionSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(
          res,
          400,
          "VALIDATION_ERROR",
          parsed.error.issues[0]?.message || "Prediction must specify innings, over, and bucket (0-5, 6-10, 11+)."
        );
        return;
      }

      const { innings, over, bucket } = parsed.data;
      const userId = req.auth!.userId;

      const prediction = await withTransaction(pool, async (client) => {
        const matchRes = await client.query<{
          id: string;
          cycle_number: number;
          current_innings: number;
        }>("SELECT id, cycle_number, current_innings FROM matches WHERE id = $1 FOR UPDATE", [matchId]);

        const match = matchRes.rows[0];
        if (!match) {
          throw new AppError(404, "MATCH_NOT_FOUND", `Match '${matchId}' was not found.`);
        }

        // Prevent predicting an over that has already started (at least one delivery committed)
        const startedRes = await client.query<{ cnt: string }>(
          `SELECT COUNT(*) AS cnt
           FROM balls
           WHERE match_id = $1 AND cycle_number = $2 AND innings = $3 AND over_number = $4`,
          [matchId, match.cycle_number, innings, over]
        );
        if (Number(startedRes.rows[0]?.cnt ?? 0) > 0) {
          throw new AppError(409, "PREDICTION_LOCKED", "Predictions for this over are closed.");
        }

        try {
          const insertRes = await client.query<{
            id: string;
            match_id: string;
            user_id: string;
            innings: number;
            over_number: number;
            bucket: PredictionDto["bucket"];
            points_awarded: number;
            status: PredictionDto["status"];
            created_at: Date;
            scored_at: Date | null;
          }>(
            `INSERT INTO predictions (match_id, cycle_number, user_id, innings, over_number, bucket, status)
             VALUES ($1, $2, $3, $4, $5, $6, 'pending')
             RETURNING *`,
            [matchId, match.cycle_number, userId, innings, over, bucket]
          );
          const row = insertRes.rows[0]!;
          return {
            id: row.id,
            matchId: row.match_id,
            userId: row.user_id,
            innings: row.innings,
            over: row.over_number,
            bucket: row.bucket,
            pointsAwarded: row.points_awarded,
            status: row.status,
            createdAt: row.created_at.toISOString(),
            scoredAt: row.scored_at ? row.scored_at.toISOString() : null
          } satisfies PredictionDto;
        } catch (err: unknown) {
          if (typeof err === "object" && err !== null && "code" in err && (err as { code?: string }).code === "23505") {
            throw new AppError(409, "PREDICTION_EXISTS", "You have already submitted a prediction for this over.");
          }
          throw err;
        }
      });

      res.status(201).json({ prediction });
    } catch (err) {
      next(err);
    }
  });

  router.get("/me", requireAuth, async (req, res, next) => {
    try {
      const matchId = req.params.id!;
      const userId = req.auth!.userId;
      const result = await pool.query<{
        id: string;
        match_id: string;
        user_id: string;
        innings: number;
        over_number: number;
        bucket: PredictionDto["bucket"];
        points_awarded: number;
        status: PredictionDto["status"];
        created_at: Date;
        scored_at: Date | null;
      }>(
        `SELECT * FROM predictions
         WHERE match_id = $1 AND user_id = $2
         ORDER BY innings DESC, over_number DESC
         LIMIT 50`,
        [matchId, userId]
      );

      res.json({
        predictions: result.rows.map((row) => ({
          id: row.id,
          matchId: row.match_id,
          userId: row.user_id,
          innings: row.innings,
          over: row.over_number,
          bucket: row.bucket,
          pointsAwarded: row.points_awarded,
          status: row.status,
          createdAt: row.created_at.toISOString(),
          scoredAt: row.scored_at ? row.scored_at.toISOString() : null
        }))
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
