import type { IncomingMessage, Server as HttpServer } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { mergeAndDedupeEvents } from "@krikbuzz/domain";
import type { WsBallEvent, WsEvent } from "@krikbuzz/contracts";
import { queryBallsSince, type DbPool } from "@krikbuzz/database";
import type { MatchEventBus } from "@krikbuzz/redis";
import type { Logger } from "../config/logger.js";
import { verifyToken } from "../middleware/auth.js";

const MAX_BUFFERED_EVENTS = 500;
const HEARTBEAT_INTERVAL_MS = 25_000;
const MAX_OUTGOING_BUFFERED_BYTES = 1_024 * 1_024; // 1 MB backpressure policy

interface ClientState {
  socket: WebSocket;
  matchId: string;
  mode: "buffering" | "live";
  buffer: WsBallEvent[];
  nonBallBuffer: WsEvent[];
  lastSentSeq: number;
  isAlive: boolean;
  authenticatedUserId: string | null;
}

export interface RealtimeGatewayHandle {
  getActiveConnectionCount(): number;
  close(): Promise<void>;
}

function sendJsonSafe(client: ClientState, event: WsEvent): boolean {
  if (client.socket.readyState !== WebSocket.OPEN) return false;
  // Backpressure policy: disconnect slow clients instead of silently dropping balls.
  if (client.socket.bufferedAmount > MAX_OUTGOING_BUFFERED_BYTES) {
    client.socket.close(1013, "Slow consumer — please reconnect and replay");
    return false;
  }
  client.socket.send(JSON.stringify(event));
  return true;
}

/**
 * Attaches `/ws?matchId=<id>&since=<seq>` implementing the mandatory
 * replay-before-live algorithm:
 * 1. Register socket in `buffering` mode BEFORE querying history.
 * 2. Subscribe to the match room on the event bus (Redis Pub/Sub or local).
 * 3. Query persisted balls with `seq > since` ascending.
 * 4. Stream replay in ascending order.
 * 5. Merge + deduplicate buffered live ball events, sort by `seq`, and send.
 * 6. Drain non-ball events buffered during replay.
 * 7. Atomically switch socket to `live` mode.
 */
export function attachWebSocketGateway(options: {
  server: HttpServer;
  pool: DbPool;
  eventBus: MatchEventBus;
  jwtSecret: string;
  jwtPreviousSecret?: string;
  logger: Logger;
}): RealtimeGatewayHandle {
  const wss = new WebSocketServer({ server: options.server, path: "/ws" });
  const rooms = new Map<string, Set<ClientState>>();
  const roomUnsubscribers = new Map<string, () => Promise<void>>();
  let totalConnections = 0;

  const broadcastToRoom = (matchId: string, event: WsEvent) => {
    const clients = rooms.get(matchId);
    if (!clients) return;

    for (const client of clients) {
      if (client.mode === "buffering") {
        if (event.type === "ball") {
          if (client.buffer.length >= MAX_BUFFERED_EVENTS) {
            client.socket.close(1013, "Replay buffer overflow — reconnect");
            continue;
          }
          client.buffer.push(event);
        } else {
          if (client.nonBallBuffer.length < 100) {
            client.nonBallBuffer.push(event);
          }
        }
      } else {
        if (event.type === "ball") {
          if (event.seq <= client.lastSentSeq) continue;
          if (sendJsonSafe(client, event)) {
            client.lastSentSeq = event.seq;
          }
        } else {
          sendJsonSafe(client, event);
        }
      }
    }
  };

  const ensureRoomSubscribed = async (matchId: string) => {
    if (roomUnsubscribers.has(matchId)) return;
    const unsub = await options.eventBus.subscribe(matchId, (payload) => {
      if (payload && typeof payload === "object" && "type" in payload) {
        broadcastToRoom(matchId, payload as WsEvent);
      }
    });
    roomUnsubscribers.set(matchId, unsub);
  };

  const removeClient = async (client: ClientState) => {
    const room = rooms.get(client.matchId);
    if (!room) return;
    room.delete(client);
    totalConnections = Math.max(0, totalConnections - 1);
    if (room.size === 0) {
      rooms.delete(client.matchId);
      const unsub = roomUnsubscribers.get(client.matchId);
      if (unsub) {
        roomUnsubscribers.delete(client.matchId);
        await unsub();
      }
    }
  };

  wss.on("connection", async (socket: WebSocket, req: IncomingMessage) => {
    const reqUrl = new URL(req.url || "/ws", "http://localhost");
    const matchId = reqUrl.searchParams.get("matchId")?.trim() || "demo";
    const sinceRaw = reqUrl.searchParams.get("since") ?? "0";
    const sinceParsed = Number(sinceRaw);
    const since = Number.isInteger(sinceParsed) && sinceParsed >= 0 ? sinceParsed : 0;

    // Optional auth via Authorization header (read-only match feed stays publicly readable)
    let authenticatedUserId: string | null = null;
    const authHeader = req.headers.authorization;
    if (typeof authHeader === "string" && authHeader.toLowerCase().startsWith("bearer ")) {
      const principal = verifyToken(
        authHeader.slice(7),
        options.jwtSecret,
        options.jwtPreviousSecret
      );
      authenticatedUserId = principal?.userId ?? null;
    }

    const client: ClientState = {
      socket,
      matchId,
      mode: "buffering",
      buffer: [],
      nonBallBuffer: [],
      lastSentSeq: since,
      isAlive: true,
      authenticatedUserId
    };

    // Step 1: Register in buffering mode BEFORE reading history
    let room = rooms.get(matchId);
    if (!room) {
      room = new Set();
      rooms.set(matchId, room);
    }
    room.add(client);
    totalConnections += 1;

    socket.on("pong", () => {
      client.isAlive = true;
    });

    socket.on("close", () => {
      void removeClient(client);
    });

    socket.on("error", () => {
      void removeClient(client);
    });

    try {
      // Step 2: Subscribe to room events while still buffering
      await ensureRoomSubscribed(matchId);

      // Step 3 & 4: Query persisted balls strictly after `since`, ascending
      const history = await queryBallsSince(options.pool, matchId, since);
      for (const ball of history) {
        if (socket.readyState !== WebSocket.OPEN) return;
        const event: WsBallEvent = {
          type: "ball",
          matchId,
          seq: ball.seq,
          ball: {
            id: ball.id,
            innings: ball.innings,
            over: ball.over,
            ballInOver: ball.ballInOver,
            batterId: ball.batterId,
            batterName: ball.batterName,
            bowlerId: ball.bowlerId,
            bowlerName: ball.bowlerName,
            runsBatter: ball.runsBatter,
            runsExtras: ball.runsExtras,
            totalRuns: ball.totalRuns,
            extraType: ball.extraType,
            isLegal: ball.isLegal,
            isWicket: ball.isWicket,
            wicketType: ball.wicketType,
            dismissedPlayerId: ball.dismissedPlayerId,
            commentary: ball.commentary,
            createdAt: ball.createdAt
          }
        };
        if (sendJsonSafe(client, event)) {
          client.lastSentSeq = ball.seq;
        }
      }

      // Step 5 & 6: Drain buffered live balls, deduplicate & sort ascending
      let safety = 0;
      while (client.buffer.length > 0 && safety < 5) {
        const pending = client.buffer;
        client.buffer = [];
        const ordered = mergeAndDedupeEvents(client.lastSentSeq, pending);
        for (const evt of ordered) {
          if (socket.readyState !== WebSocket.OPEN) return;
          if (sendJsonSafe(client, evt)) {
            client.lastSentSeq = evt.seq;
          }
        }
        safety += 1;
      }

      const bufferedNonBall = client.nonBallBuffer;
      client.nonBallBuffer = [];
      for (const evt of bufferedNonBall) {
        sendJsonSafe(client, evt);
      }

      // Step 7: Atomically flip to live mode on the single JS event loop turn
      client.mode = "live";
    } catch (err) {
      options.logger.error("WebSocket replay failed", { matchId, since, error: String(err) });
      if (socket.readyState === WebSocket.OPEN) {
        sendJsonSafe(client, {
          type: "error",
          code: "REPLAY_FAILED",
          message: "Unable to replay match deliveries. Please reconnect."
        });
        socket.close(1011, "Replay failed");
      }
      await removeClient(client);
    }
  });

  const heartbeat = setInterval(() => {
    for (const room of rooms.values()) {
      for (const client of room) {
        if (!client.isAlive) {
          client.socket.terminate();
          void removeClient(client);
          continue;
        }
        client.isAlive = false;
        if (client.socket.readyState === WebSocket.OPEN) {
          client.socket.ping();
        }
      }
    }
  }, HEARTBEAT_INTERVAL_MS);

  return {
    getActiveConnectionCount: () => totalConnections,
    close: async () => {
      clearInterval(heartbeat);
      for (const unsub of roomUnsubscribers.values()) {
        await unsub();
      }
      roomUnsubscribers.clear();
      rooms.clear();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
    }
  };
}
