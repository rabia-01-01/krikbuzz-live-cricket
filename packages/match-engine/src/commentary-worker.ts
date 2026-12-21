import { generateBallCommentary, type AIProvider } from "@krikbuzz/ai";
import type { WsCommentaryEvent } from "@krikbuzz/contracts";
import type { DbPool } from "@krikbuzz/database";
import type { SimulatorLogger } from "./simulator.js";

export interface CommentaryWorkerHandle {
  stop(): Promise<void>;
}

/**
 * Processes pending `ai_jobs` asynchronously so AI latency NEVER delays the ball feed.
 */
export function startCommentaryWorker(options: {
  pool: DbPool;
  aiProvider: AIProvider;
  enabled: boolean;
  timeoutMs: number;
  pollIntervalMs?: number;
  logger: SimulatorLogger;
}): CommentaryWorkerHandle {
  const intervalMs = options.pollIntervalMs ?? 800;
  let running = true;
  let processing = false;
  let timer: NodeJS.Timeout | null = null;

  const tick = async () => {
    if (!running || processing) return;
    processing = true;

    try {
      const jobsRes = await options.pool.query<{
        job_id: string;
        match_id: string;
        ball_id: string;
        attempts: number;
        seq: string;
        innings: number;
        over_number: number;
        ball_in_over: number;
        runs_batter: number;
        runs_extras: number;
        total_runs: number;
        extra_type: string | null;
        is_legal: boolean;
        is_wicket: boolean;
        wicket_type: string | null;
      }>(
        `SELECT
           j.id AS job_id,
           j.match_id,
           j.ball_id,
           j.attempts,
           b.seq,
           b.innings,
           b.over_number,
           b.ball_in_over,
           b.runs_batter,
           b.runs_extras,
           b.total_runs,
           b.extra_type,
           b.is_legal,
           b.is_wicket,
           b.wicket_type
         FROM ai_jobs j
         INNER JOIN balls b ON b.id = j.ball_id
         WHERE j.status = 'pending' AND j.job_type = 'commentary'
         ORDER BY j.created_at ASC
         LIMIT 10`
      );

      for (const job of jobsRes.rows) {
        const claimed = await options.pool.query(
          "UPDATE ai_jobs SET status = 'processing', attempts = attempts + 1, updated_at = NOW() WHERE id = $1 AND status = 'pending'",
          [job.job_id]
        );
        if (claimed.rowCount === 0) continue;

        try {
          const result = await generateBallCommentary(
            options.aiProvider,
            {
              innings: job.innings,
              over: job.over_number,
              ballInOver: job.ball_in_over,
              runsBatter: job.runs_batter,
              runsExtras: job.runs_extras,
              totalRuns: job.total_runs,
              extraType: job.extra_type,
              isLegal: job.is_legal,
              isWicket: job.is_wicket,
              wicketType: job.wicket_type
            },
            options.enabled,
            options.timeoutMs
          );

          await options.pool.query("UPDATE balls SET commentary = $2 WHERE id = $1", [
            job.ball_id,
            result.text
          ]);

          await options.pool.query(
            "UPDATE ai_jobs SET status = 'completed', result = $2::jsonb, updated_at = NOW() WHERE id = $1",
            [job.job_id, JSON.stringify(result)]
          );

          // Only emit update event if AI produced an upgraded line or commentary is enabled
          if (result.source === "ai") {
            const event: WsCommentaryEvent = {
              type: "commentary",
              matchId: job.match_id,
              seq: Number(job.seq),
              ballId: job.ball_id,
              commentary: result.text
            };
            await options.pool.query(
              `INSERT INTO outbox_events (match_id, event_type, seq, payload)
               VALUES ($1, 'commentary', $2, $3::jsonb)`,
              [job.match_id, Number(job.seq), JSON.stringify(event)]
            );
          }
        } catch (err) {
          const nextStatus = job.attempts + 1 >= 3 ? "failed" : "pending";
          await options.pool.query(
            "UPDATE ai_jobs SET status = $2, last_error = $3, updated_at = NOW() WHERE id = $1",
            [job.job_id, nextStatus, String(err).slice(0, 300)]
          );
        }
      }
    } catch (err) {
      options.logger.error("Commentary worker error", { error: String(err) });
    } finally {
      processing = false;
    }
  };

  timer = setInterval(() => {
    void tick();
  }, intervalMs);

  return {
    stop: async () => {
      running = false;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    }
  };
}
