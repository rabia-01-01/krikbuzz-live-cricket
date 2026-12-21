import { Router } from "express";
import { moderateChatMessage, type AIProvider } from "@krikbuzz/ai";
import {
  ChatMessageRequestSchema,
  type ChatMessageDto,
  type WsChatEvent
} from "@krikbuzz/contracts";
import type { DbPool } from "@krikbuzz/database";
import type { MatchEventBus } from "@krikbuzz/redis";
import type { AppConfig } from "../../config/env.js";
import { createRequireAuth } from "../../middleware/auth.js";
import { sendError } from "../../middleware/errors.js";

export function createChatRouter(
  pool: DbPool,
  eventBus: MatchEventBus,
  aiProvider: AIProvider,
  config: AppConfig
) {
  const router = Router({ mergeParams: true });
  const requireAuth = createRequireAuth(config.jwtSecret, config.jwtPreviousSecret);

  router.get("/", async (req, res, next) => {
    try {
      const matchId = String((req.params as Record<string, string>).id ?? "");
      const rows = await pool.query<{
        id: string;
        match_id: string;
        user_id: string;
        user_name: string;
        text: string;
        created_at: Date;
      }>(
        `SELECT c.id, c.match_id, c.user_id, u.name AS user_name, c.text, c.created_at
         FROM chat_messages c
         INNER JOIN users u ON u.id = c.user_id
         WHERE c.match_id = $1 AND c.moderation_status = 'approved'
         ORDER BY c.created_at DESC
         LIMIT 50`,
        [matchId]
      );

      const messages: ChatMessageDto[] = rows.rows
        .reverse()
        .map((row) => ({
          id: row.id,
          matchId: row.match_id,
          userId: row.user_id,
          userName: row.user_name,
          text: row.text,
          createdAt: row.created_at.toISOString()
        }));

      res.json({ messages });
    } catch (err) {
      next(err);
    }
  });

  router.post("/", requireAuth, async (req, res, next) => {
    try {
      const matchId = String((req.params as Record<string, string>).id ?? "");
      const userId = req.auth!.userId;

      const parsed = ChatMessageRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(res, 400, "VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid chat message.");
        return;
      }

      const matchExists = await pool.query("SELECT 1 FROM matches WHERE id = $1", [matchId]);
      if (matchExists.rowCount === 0) {
        sendError(res, 404, "MATCH_NOT_FOUND", `Match '${matchId}' was not found.`);
        return;
      }

      // Rolling rate limit: 5 messages per user per match per 10 seconds
      const rl = await eventBus.checkRateLimit(
        `chat:${matchId}:${userId}`,
        config.chatRateLimitMax,
        config.chatRateLimitWindowMs
      );
      if (!rl.allowed) {
        res.setHeader("Retry-After", String(Math.ceil(rl.retryAfterMs / 1000)));
        sendError(res, 429, "RATE_LIMITED", "You are sending messages too quickly. Please wait a moment.");
        return;
      }

      const text = parsed.data.text;

      // Moderation pipeline: deterministic checks + AI moderation with strict timeout
      const moderation = await moderateChatMessage(
        aiProvider,
        text,
        config.aiModerationEnabled,
        Math.min(config.aiTimeoutMs, 2500)
      );

      if (moderation.decision === "block") {
        // Do NOT broadcast or persist as approved
        sendError(res, 422, "MESSAGE_BLOCKED", "Your message violates community guidelines and was not posted.");
        return;
      }

      const userRes = await pool.query<{ name: string }>("SELECT name FROM users WHERE id = $1", [userId]);
      const userName = userRes.rows[0]?.name || "Fan";

      const insertRes = await pool.query<{ id: string; created_at: Date }>(
        `INSERT INTO chat_messages (match_id, user_id, text, moderation_status)
         VALUES ($1, $2, $3, 'approved')
         RETURNING id, created_at`,
        [matchId, userId, text]
      );

      const message: ChatMessageDto = {
        id: insertRes.rows[0]!.id,
        matchId,
        userId,
        userName,
        text,
        createdAt: insertRes.rows[0]!.created_at.toISOString()
      };

      const wsEvent: WsChatEvent = { type: "chat", matchId, message };
      await eventBus.publish(matchId, wsEvent);

      res.status(201).json({ message });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
