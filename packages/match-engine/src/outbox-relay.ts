import type { DbPool } from "@krikbuzz/database";
import type { MatchEventBus } from "@krikbuzz/redis";
import type { SimulatorLogger } from "./simulator.js";

export interface OutboxRelayHandle {
  stop(): Promise<void>;
}

/**
 * Polls unpublished transactional outbox events and publishes them to the event bus
 * (Redis Pub/Sub when available, or local in-process bus as graceful fallback).
 */
export function startOutboxRelay(options: {
  pool: DbPool;
  eventBus: MatchEventBus;
  pollIntervalMs?: number;
  logger: SimulatorLogger;
}): OutboxRelayHandle {
  const intervalMs = options.pollIntervalMs ?? 120;
  let running = true;
  let processing = false;
  let timer: NodeJS.Timeout | null = null;

  const drainOnce = async () => {
    if (!running || processing) return;
    processing = true;

    try {
      const res = await options.pool.query<{
        id: string;
        match_id: string;
        event_type: string;
        seq: string | null;
        payload: unknown;
        attempts: number;
      }>(
        `SELECT id, match_id, event_type, seq, payload, attempts
         FROM outbox_events
         WHERE published_at IS NULL AND next_attempt_at <= NOW()
         ORDER BY id ASC
         LIMIT 100`
      );

      for (const row of res.rows) {
        try {
          await options.eventBus.publish(row.match_id, row.payload);
          await options.pool.query(
            "UPDATE outbox_events SET published_at = NOW(), attempts = attempts + 1 WHERE id = $1",
            [row.id]
          );
        } catch (err) {
          const backoffSeconds = Math.min(60, Math.pow(2, Math.min(6, row.attempts)));
          await options.pool.query(
            `UPDATE outbox_events
             SET attempts = attempts + 1,
                 last_error = $2,
                 next_attempt_at = NOW() + ($3 || ' seconds')::interval
             WHERE id = $1`,
            [row.id, String(err).slice(0, 300), String(backoffSeconds)]
          );
        }
      }
    } catch (err) {
      options.logger.error("Outbox relay poll error", { error: String(err) });
    } finally {
      processing = false;
    }
  };

  timer = setInterval(() => {
    void drainOnce();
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
