import { Router } from "express";
import {
  CreatePredictionSchema,
  type PredictionDisplayStatus,
  type PredictionDto
} from "@krikbuzz/contracts";
import { withTransaction, type DbPool } from "@krikbuzz/database";
import type { AppConfig } from "../../config/env.js";
import { createRequireAuth } from "../../middleware/auth.js";
import { AppError, sendError } from "../../middleware/errors.js";

function computeDisplayStatus(row: {
  status: PredictionDto["status"];
  points_awarded: number;
  over_started: boolean;
}): PredictionDisplayStatus {
  if (row.status === "void") return "void";
  if (row.status === "scored") {
    if (row.points_awarded === 10) return "correct";
    if (row.points_awarded === 3) return "adjacent";
    return "incorrect";
  }
  return row.over_started ? "locked" : "pending";
}

export function createPredictionsRouter(pool: DbPool, config: AppConfig) {
  const router = Router({ mergeParams: true });
  const requireAuth = createRequireAuth(config.jwtSecret, config.jwtPreviousSecret);

  router.post("/", requireAuth, async (req, res, next) => {
    try {
      const matchId = String(req.params.id);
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
          total_overs_per_innings: number;
        }>(
          "SELECT id, cycle_number, current_innings, total_overs_per_innings FROM matches WHERE id = $1 FOR UPDATE",
          [matchId]
        );

        const match = matchRes.rows[0];
        if (!match) {
          throw new AppError(404, "MATCH_NOT_FOUND", `Match '${matchId}' was not found.`);
        }

        // Prevent predicting impossible overs beyond match format (regression guard for Over 446 bug)
        if (over > match.total_overs_per_innings) {
          throw new AppError(
            400,
            "INVALID_OVER",
            `Over must be between 1 and ${match.total_overs_per_innings} for this match.`
          );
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
            cycle_number: number;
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
            cycleNumber: row.cycle_number,
            userId: row.user_id,
            innings: row.innings,
            over: row.over_number,
            bucket: row.bucket,
            pointsAwarded: row.points_awarded,
            status: row.status,
            displayStatus: "pending",
            actualRuns: null,
            winningBucket: null,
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
      const matchId = String(req.params.id);
      const userId = req.auth!.userId;
      const result = await pool.query<{
        id: string;
        match_id: string;
        cycle_number: number;
        user_id: string;
        innings: number;
        over_number: number;
        bucket: PredictionDto["bucket"];
        points_awarded: number;
        status: PredictionDto["status"];
        created_at: Date;
        scored_at: Date | null;
        actual_runs: number | null;
        winning_bucket: PredictionDto["bucket"] | null;
        over_started: boolean;
      }>(
        `SELECT
           p.id,
           p.match_id,
           p.cycle_number,
           p.user_id,
           p.innings,
           p.over_number,
           p.bucket,
           p.points_awarded,
           p.status,
           p.created_at,
           p.scored_at,
           r.total_runs AS actual_runs,
           r.winning_bucket,
           EXISTS (
             SELECT 1 FROM balls b
             WHERE b.match_id = p.match_id
               AND b.cycle_number = p.cycle_number
               AND b.innings = p.innings
               AND b.over_number = p.over_number
           ) AS over_started
         FROM predictions p
         LEFT JOIN prediction_over_results r
           ON r.match_id = p.match_id
          AND r.cycle_number = p.cycle_number
          AND r.innings = p.innings
          AND r.over_number = p.over_number
         WHERE p.match_id = $1 AND p.user_id = $2
         ORDER BY p.cycle_number DESC, p.innings DESC, p.over_number DESC
         LIMIT 50`,
        [matchId, userId]
      );

      res.json({
        predictions: result.rows.map((row) => ({
          id: row.id,
          matchId: row.match_id,
          cycleNumber: row.cycle_number,
          userId: row.user_id,
          innings: row.innings,
          over: row.over_number,
          bucket: row.bucket,
          pointsAwarded: row.points_awarded,
          status: row.status,
          displayStatus: computeDisplayStatus(row),
          actualRuns: row.actual_runs,
          winningBucket: row.winning_bucket,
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
