import { Redis } from "ioredis";

export interface RedisLogger {
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

export function matchEventsChannel(matchId: string): string {
  return `krikbuzz:match:${matchId}:events`;
}

/**
 * In-memory rolling-window rate limiter fallback when Redis is unavailable.
 * Guarantees graceful degradation for chat rate limiting.
 */
export class MemoryRateLimiter {
  private readonly buckets = new Map<string, number[]>();

  check(key: string, maxRequests: number, windowMs: number): RateLimitResult {
    const now = Date.now();
    const cutoff = now - windowMs;
    const timestamps = (this.buckets.get(key) ?? []).filter((ts) => ts > cutoff);

    if (timestamps.length >= maxRequests) {
      const oldest = timestamps[0] ?? now;
      this.buckets.set(key, timestamps);
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: Math.max(250, oldest + windowMs - now)
      };
    }

    timestamps.push(now);
    this.buckets.set(key, timestamps);
    return {
      allowed: true,
      remaining: maxRequests - timestamps.length,
      retryAfterMs: 0
    };
  }

  cleanup(maxAgeMs: number): void {
    const cutoff = Date.now() - maxAgeMs;
    for (const [key, list] of this.buckets.entries()) {
      const kept = list.filter((ts) => ts > cutoff);
      if (kept.length === 0) {
        this.buckets.delete(key);
      } else {
        this.buckets.set(key, kept);
      }
    }
  }
}

export interface MatchEventBus {
  publish(matchId: string, payload: unknown): Promise<void>;
  subscribe(matchId: string, handler: (payload: unknown) => void): Promise<() => Promise<void>>;
  checkRateLimit(key: string, maxRequests: number, windowMs: number): Promise<RateLimitResult>;
  isRedisConnected(): boolean;
  close(): Promise<void>;
}

/**
 * Redis-backed Pub/Sub & sliding-window rate limiter with automatic in-process fallback.
 * Redis outages never halt core match delivery.
 */
export function createRedisBus(redisUrl: string | undefined, logger: RedisLogger): MatchEventBus {
  const memoryFallback = new MemoryRateLimiter();
  const localListeners = new Map<string, Set<(payload: unknown) => void>>();

  let pubClient: Redis | null = null;
  let subClient: Redis | null = null;
  let redisReady = false;
  const subscribedChannels = new Set<string>();

  const emitLocal = (matchId: string, payload: unknown) => {
    const listeners = localListeners.get(matchId);
    if (!listeners) return;
    for (const handler of listeners) {
      try {
        handler(payload);
      } catch (err) {
        logger.error("Local event listener threw", { matchId, error: String(err) });
      }
    }
  };

  if (redisUrl) {
    try {
      const options = {
        maxRetriesPerRequest: 2,
        enableReadyCheck: true,
        lazyConnect: true,
        retryStrategy: (times: number) => Math.min(times * 500, 10_000)
      };

      pubClient = new Redis(redisUrl, options);
      subClient = new Redis(redisUrl, options);

      pubClient.on("ready", () => {
        redisReady = true;
        logger.info("Redis publisher ready");
      });
      pubClient.on("error", (err: Error) => {
        if (redisReady) {
          logger.warn("Redis publisher error; falling back to local bus", { error: err.message });
        }
        redisReady = false;
      });
      pubClient.on("end", () => {
        redisReady = false;
      });

      subClient.on("error", () => {
        redisReady = false;
      });
      subClient.on("message", (channel: string, raw: string) => {
        const parts = channel.split(":");
        const matchId = parts[2];
        if (!matchId) return;
        try {
          const parsed: unknown = JSON.parse(raw);
          emitLocal(matchId, parsed);
        } catch (err) {
          logger.warn("Failed to parse Redis pub/sub message", { channel, error: String(err) });
        }
      });

      void Promise.all([pubClient.connect(), subClient.connect()]).catch((err: Error) => {
        logger.warn("Redis unavailable at startup; using in-process fallback", { error: err.message });
        redisReady = false;
      });
    } catch (err) {
      logger.warn("Redis client initialization failed; using in-process fallback", {
        error: String(err)
      });
    }
  }

  return {
    async publish(matchId: string, payload: unknown): Promise<void> {
      if (pubClient && redisReady) {
        try {
          await pubClient.publish(matchEventsChannel(matchId), JSON.stringify(payload));
          return;
        } catch (err) {
          logger.warn("Redis publish failed; emitting locally", { matchId, error: String(err) });
        }
      }
      emitLocal(matchId, payload);
    },

    async subscribe(matchId: string, handler: (payload: unknown) => void): Promise<() => Promise<void>> {
      let listeners = localListeners.get(matchId);
      if (!listeners) {
        listeners = new Set();
        localListeners.set(matchId, listeners);
      }
      listeners.add(handler);

      const channel = matchEventsChannel(matchId);
      if (subClient && redisReady && !subscribedChannels.has(channel)) {
        try {
          await subClient.subscribe(channel);
          subscribedChannels.add(channel);
        } catch (err) {
          logger.warn("Redis subscribe failed; local listener remains active", {
            matchId,
            error: String(err)
          });
        }
      }

      return async () => {
        const set = localListeners.get(matchId);
        if (!set) return;
        set.delete(handler);
        if (set.size === 0) {
          localListeners.delete(matchId);
          if (subClient && redisReady && subscribedChannels.has(channel)) {
            try {
              await subClient.unsubscribe(channel);
              subscribedChannels.delete(channel);
            } catch {
              // ignore unsubscribe errors on shutdown
            }
          }
        }
      };
    },

    async checkRateLimit(key: string, maxRequests: number, windowMs: number): Promise<RateLimitResult> {
      if (pubClient && redisReady) {
        try {
          const now = Date.now();
          const minScore = now - windowMs;
          const member = `${now}-${Math.random().toString(36).slice(2, 10)}`;
          const redisKey = `krikbuzz:rl:${key}`;

          const pipeline = pubClient.multi();
          pipeline.zremrangebyscore(redisKey, 0, minScore);
          pipeline.zcard(redisKey);
          pipeline.zadd(redisKey, now, member);
          pipeline.pexpire(redisKey, windowMs);
          const results = await pipeline.exec();

          const currentCount = Number(results?.[1]?.[1] ?? 0);
          if (currentCount >= maxRequests) {
            await pubClient.zrem(redisKey, member);
            return {
              allowed: false,
              remaining: 0,
              retryAfterMs: Math.max(500, Math.floor(windowMs / 2))
            };
          }
          return {
            allowed: true,
            remaining: Math.max(0, maxRequests - currentCount - 1),
            retryAfterMs: 0
          };
        } catch {
          // fall through to memory fallback
        }
      }
      return memoryFallback.check(key, maxRequests, windowMs);
    },

    isRedisConnected(): boolean {
      return redisReady;
    },

    async close(): Promise<void> {
      localListeners.clear();
      subscribedChannels.clear();
      redisReady = false;
      const closers: Promise<unknown>[] = [];
      if (pubClient) closers.push(pubClient.quit().catch(() => pubClient?.disconnect()));
      if (subClient) closers.push(subClient.quit().catch(() => subClient?.disconnect()));
      await Promise.allSettled(closers);
    }
  };
}
