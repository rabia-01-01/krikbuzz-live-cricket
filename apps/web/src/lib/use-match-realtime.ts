"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "./api";
import {
  WS_BASE_URL,
  type BallItem,
  type ChatMessage,
  type LeaderboardEntry,
  type MatchSummary
} from "./types";

export type ConnectionState = "connecting" | "live" | "reconnecting" | "polling";

function cursorKey(matchId: string) {
  return `krikbuzz_last_seq_${matchId}`;
}

export function useMatchRealtime(matchId: string) {
  const [match, setMatch] = useState<MatchSummary | null>(null);
  const [balls, setBalls] = useState<BallItem[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[] | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>("connecting");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [lastPredictionSettlement, setLastPredictionSettlement] = useState<{
    innings: number;
    over: number;
    totalRuns: number;
    winningBucket: string;
    locked?: boolean;
  } | null>(null);
  const [predictionRevision, setPredictionRevision] = useState(0);

  const lastSeqRef = useRef<number>(0);
  const ballsBySeqRef = useRef<Map<number, BallItem>>(new Map());
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const retryCountRef = useRef(0);
  const mountedRef = useRef(true);

  const persistCursor = useCallback(
    (seq: number) => {
      if (typeof window !== "undefined") {
        window.localStorage.setItem(cursorKey(matchId), String(seq));
      }
    },
    [matchId]
  );

  const flushBalls = useCallback(() => {
    const sorted = Array.from(ballsBySeqRef.current.values()).sort((a, b) => a.seq - b.seq);
    setBalls(sorted);
  }, []);

  const refreshMatchSummary = useCallback(async () => {
    try {
      const data = await apiFetch<{ match: MatchSummary }>(`/api/matches/${encodeURIComponent(matchId)}`, {
        auth: false
      });
      if (mountedRef.current) setMatch(data.match);
    } catch {
      // ignore transient summary refresh failures
    }
  }, [matchId]);

  const applyBall = useCallback(
    (ball: BallItem, announce: boolean): "applied" | "duplicate" | "gap" => {
      if (ball.seq <= lastSeqRef.current) {
        return "duplicate";
      }
      if (lastSeqRef.current > 0 && ball.seq > lastSeqRef.current + 1) {
        return "gap";
      }
      ballsBySeqRef.current.set(ball.seq, ball);
      lastSeqRef.current = ball.seq;
      persistCursor(ball.seq);
      flushBalls();
      if (announce) {
        const notation = `${Math.max(0, ball.over - 1)}.${ball.ballInOver}`;
        const label = ball.isWicket
          ? "WICKET"
          : ball.extraType
            ? `${ball.extraType.replace(/_/g, " ")} +${ball.totalRuns}`
            : `${ball.totalRuns} run${ball.totalRuns === 1 ? "" : "s"}`;
        setAnnouncement(`Over ${notation}: ${label}`);
      }
      return "applied";
    },
    [flushBalls, persistCursor]
  );

  const drainHistorySince = useCallback(
    async (since: number) => {
      const data = await apiFetch<{ balls: BallItem[] }>(
        `/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`,
        { auth: false }
      );
      for (const b of data.balls) {
        ballsBySeqRef.current.set(b.seq, b);
        if (b.seq === lastSeqRef.current + 1 || lastSeqRef.current === 0) {
          lastSeqRef.current = Math.max(lastSeqRef.current, b.seq);
        }
      }
      // Recompute contiguous cursor from 0 upward cleanly
      let contiguous = 0;
      const seqs = Array.from(ballsBySeqRef.current.keys()).sort((a, b) => a - b);
      for (const s of seqs) {
        if (s === contiguous + 1) contiguous = s;
        else if (s > contiguous + 1) break;
      }
      if (contiguous > 0) {
        lastSeqRef.current = contiguous;
        persistCursor(contiguous);
      }
      flushBalls();
    },
    [flushBalls, matchId, persistCursor]
  );

  useEffect(() => {
    mountedRef.current = true;
    ballsBySeqRef.current.clear();
    lastSeqRef.current = 0;

    const connectWs = () => {
      if (!mountedRef.current) return;
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }

      const since = lastSeqRef.current;
      const ws = new WebSocket(`${WS_BASE_URL}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!mountedRef.current) return;
        retryCountRef.current = 0;
        if (pollingTimerRef.current) {
          clearInterval(pollingTimerRef.current);
          pollingTimerRef.current = null;
        }
        setConnectionState("live");
        setPredictionRevision((v) => v + 1);
        void refreshMatchSummary();
      };

      ws.onmessage = (event) => {
        if (!mountedRef.current) return;
        try {
          const msg = JSON.parse(event.data as string);
          if (msg.type === "ball" && msg.ball) {
            const incoming: BallItem = {
              id: msg.ball.id || `${msg.matchId}-${msg.seq}`,
              matchId: msg.matchId,
              innings: msg.ball.innings,
              seq: msg.seq,
              over: msg.ball.over,
              ballInOver: msg.ball.ballInOver,
              batterId: msg.ball.batterId ?? "",
              batterName: msg.ball.batterName,
              bowlerId: msg.ball.bowlerId ?? "",
              bowlerName: msg.ball.bowlerName,
              runsBatter: msg.ball.runsBatter,
              runsExtras: msg.ball.runsExtras,
              totalRuns: msg.ball.totalRuns,
              extraType: msg.ball.extraType,
              isLegal: msg.ball.isLegal,
              isWicket: msg.ball.isWicket,
              wicketType: msg.ball.wicketType ?? null,
              dismissedPlayerId: msg.ball.dismissedPlayerId ?? null,
              commentary: msg.ball.commentary,
              createdAt: msg.ball.createdAt ?? new Date().toISOString()
            };
            const result = applyBall(incoming, true);
            if (result === "gap") {
              // Pause applying later balls and reconnect from last contiguous seq
              setConnectionState("reconnecting");
              ws.close();
            } else if (result === "applied") {
              void refreshMatchSummary();
            }
          } else if (msg.type === "commentary") {
            const existing = ballsBySeqRef.current.get(msg.seq);
            if (existing) {
              ballsBySeqRef.current.set(msg.seq, { ...existing, commentary: msg.commentary });
              flushBalls();
            }
          } else if (msg.type === "chat" && msg.message) {
            setChatMessages((prev) =>
              prev.some((m) => m.id === msg.message.id) ? prev : [...prev, msg.message]
            );
          } else if (msg.type === "leaderboard_update" && Array.isArray(msg.leaderboard)) {
            setLeaderboard(msg.leaderboard);
          } else if (msg.type === "prediction_update") {
            setPredictionRevision((v) => v + 1);
            if (!msg.locked) {
              setLastPredictionSettlement({
                innings: msg.innings ?? 1,
                over: msg.over,
                totalRuns: msg.totalRuns,
                winningBucket: msg.winningBucket
              });
            }
          } else if (msg.type === "match_status") {
            setPredictionRevision((v) => v + 1);
            void refreshMatchSummary();
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (!mountedRef.current) return;
        const attempt = retryCountRef.current;
        retryCountRef.current = Math.min(attempt + 1, 6);
        if (attempt >= 2 && !pollingTimerRef.current) {
          setConnectionState("polling");
          pollingTimerRef.current = setInterval(() => {
            void drainHistorySince(lastSeqRef.current).then(() => refreshMatchSummary());
          }, 3000);
        } else {
          setConnectionState("reconnecting");
        }
        const delay = Math.min(8000, 600 * Math.pow(2, attempt));
        reconnectTimerRef.current = setTimeout(connectWs, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    const bootstrap = async () => {
      try {
        setLoading(true);
        setError(null);
        const [matchRes, chatRes] = await Promise.all([
          apiFetch<{ match: MatchSummary }>(`/api/matches/${encodeURIComponent(matchId)}`, { auth: false }),
          apiFetch<{ messages: ChatMessage[] }>(`/api/matches/${encodeURIComponent(matchId)}/chat`, { auth: false })
        ]);
        if (!mountedRef.current) return;
        setMatch(matchRes.match);
        setChatMessages(chatRes.messages);
        await drainHistorySince(0);
        if (!mountedRef.current) return;
        setLoading(false);
        connectWs();
      } catch (err) {
        if (!mountedRef.current) return;
        setError(err instanceof Error ? err.message : "Failed to load match data.");
        setLoading(false);
      }
    };

    void bootstrap();

    return () => {
      mountedRef.current = false;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (pollingTimerRef.current) clearInterval(pollingTimerRef.current);
      if (wsRef.current) wsRef.current.close();
    };
  }, [applyBall, drainHistorySince, flushBalls, matchId, refreshMatchSummary]);

  return {
    match,
    balls,
    chatMessages,
    leaderboard,
    connectionState,
    loading,
    error,
    announcement,
    lastPredictionSettlement,
    predictionRevision,
    refreshMatchSummary
  };
}
