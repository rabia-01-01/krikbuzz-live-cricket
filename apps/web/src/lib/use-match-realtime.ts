"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "./api";
import { getCachedScorecard, saveCachedScorecard } from "./offline-store";
import {
  WS_BASE_URL,
  type BallItem,
  type ChatMessage,
  type LeaderboardEntry,
  type MatchSummary
} from "./types";

export type ConnectionState =
  | "connecting"
  | "live"
  | "reconnecting"
  | "offline"
  | "lost"
  | "polling";

function cursorKey(matchId: string) {
  return `krikbuzz_last_seq_${matchId}`;
}

export function useMatchRealtime(matchId: string) {
  const [match, setMatch] = useState<MatchSummary | null>(null);
  const [balls, setBalls] = useState<BallItem[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[] | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>("connecting");
  const [isOfflineCached, setIsOfflineCached] = useState(false);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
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
  const inBFCacheRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (pollingTimerRef.current) {
      clearInterval(pollingTimerRef.current);
      pollingTimerRef.current = null;
    }
  }, []);

  const closeWsCleanly = useCallback((code = 1000, reason = "Client cleanup") => {
    const ws = wsRef.current;
    if (!ws) return;
    wsRef.current = null;
    // Detach handlers before closing so BFCache/unmount closes never trigger reconnect loops
    ws.onopen = null;
    ws.onmessage = null;
    ws.onclose = null;
    ws.onerror = null;
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
      try {
        ws.close(code, reason);
      } catch {
        // ignore close errors on already-tearing-down sockets
      }
    }
  }, []);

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
      const data = await apiFetch<{ match: MatchSummary }>(
        `/api/matches/${encodeURIComponent(matchId)}`,
        { auth: false }
      );
      if (!mountedRef.current) return;
      setMatch(data.match);
      setIsOfflineCached(false);
      setCachedAt(null);
      void saveCachedScorecard(matchId, data.match, lastSeqRef.current);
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
    inBFCacheRef.current = false;
    ballsBySeqRef.current.clear();
    lastSeqRef.current = 0;

    const shouldStayDisconnected = () =>
      !mountedRef.current ||
      inBFCacheRef.current ||
      (typeof document !== "undefined" && document.visibilityState === "hidden") ||
      (typeof navigator !== "undefined" && !navigator.onLine);

    const connectWs = () => {
      if (shouldStayDisconnected()) {
        if (typeof navigator !== "undefined" && !navigator.onLine && mountedRef.current) {
          setConnectionState("offline");
        }
        return;
      }

      if (!WS_BASE_URL) {
        if (mountedRef.current) setConnectionState("lost");
        return;
      }

      closeWsCleanly(1000, "Replacing connection");
      if (retryCountRef.current > 0) {
        setConnectionState("reconnecting");
      } else {
        setConnectionState("connecting");
      }

      const since = lastSeqRef.current;
      const ws = new WebSocket(
        `${WS_BASE_URL}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`
      );
      wsRef.current = ws;

      ws.onopen = () => {
        if (!mountedRef.current || wsRef.current !== ws) return;
        retryCountRef.current = 0;
        clearTimers();
        setConnectionState("live");
        setIsOfflineCached(false);
        setCachedAt(null);
        setPredictionRevision((v) => v + 1);
        void refreshMatchSummary();
      };

      ws.onmessage = (event) => {
        if (!mountedRef.current || wsRef.current !== ws) return;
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
              closeWsCleanly(4001, "Sequence gap resync");
              reconnectTimerRef.current = setTimeout(connectWs, 150);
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
        if (wsRef.current === ws) wsRef.current = null;
        if (!mountedRef.current || inBFCacheRef.current) return;
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          setConnectionState("offline");
          return;
        }
        if (typeof document !== "undefined" && document.visibilityState === "hidden") {
          return;
        }

        const attempt = retryCountRef.current;
        retryCountRef.current = Math.min(attempt + 1, 6);

        if (attempt >= 2 && !pollingTimerRef.current) {
          setConnectionState("polling");
          pollingTimerRef.current = setInterval(() => {
            if (shouldStayDisconnected()) return;
            void drainHistorySince(lastSeqRef.current)
              .then(() => refreshMatchSummary())
              .catch(() => {
                if (mountedRef.current) setConnectionState("lost");
              });
          }, 3000);
        } else {
          setConnectionState("reconnecting");
        }

        // Exponential backoff with jitter (prevents thundering herd on restarts)
        const baseDelay = Math.min(12_000, 600 * Math.pow(2, attempt));
        const jitter = Math.floor(Math.random() * 400);
        reconnectTimerRef.current = setTimeout(connectWs, baseDelay + jitter);
      };

      ws.onerror = () => {
        // Let onclose handle cleanup & backoff cleanly
        if (wsRef.current === ws) {
          try {
            ws.close();
          } catch {
            // ignore
          }
        }
      };
    };

    const handlePageHide = () => {
      // Close cleanly BEFORE entering Back-Forward Cache (prevents Chromium BFCache error)
      inBFCacheRef.current = true;
      clearTimers();
      closeWsCleanly(1000, "Page entering BFCache");
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      if (!mountedRef.current) return;
      if (event.persisted || inBFCacheRef.current) {
        inBFCacheRef.current = false;
        retryCountRef.current = 0;
        clearTimers();
        void drainHistorySince(lastSeqRef.current)
          .then(() => refreshMatchSummary())
          .finally(() => {
            if (mountedRef.current) connectWs();
          });
      }
    };

    const handleVisibilityChange = () => {
      if (!mountedRef.current) return;
      if (document.visibilityState === "hidden") {
        // Do not churn reconnect timers while tab is hidden
        if (reconnectTimerRef.current) {
          clearTimeout(reconnectTimerRef.current);
          reconnectTimerRef.current = null;
        }
        return;
      }
      if (!inBFCacheRef.current && (!wsRef.current || wsRef.current.readyState === WebSocket.CLOSED)) {
        if (typeof navigator === "undefined" || navigator.onLine) {
          retryCountRef.current = 0;
          void drainHistorySince(lastSeqRef.current)
            .then(() => refreshMatchSummary())
            .finally(() => {
              if (mountedRef.current) connectWs();
            });
        }
      }
    };

    const handleOffline = () => {
      if (!mountedRef.current) return;
      clearTimers();
      closeWsCleanly(1000, "Browser went offline");
      setConnectionState("offline");
    };

    const handleOnline = () => {
      if (!mountedRef.current || inBFCacheRef.current) return;
      retryCountRef.current = 0;
      clearTimers();
      setConnectionState("reconnecting");
      void drainHistorySince(lastSeqRef.current)
        .then(() => refreshMatchSummary())
        .then(() => {
          if (mountedRef.current) {
            setIsOfflineCached(false);
            setCachedAt(null);
            connectWs();
          }
        })
        .catch(() => {
          if (mountedRef.current) connectWs();
        });
    };

    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("pageshow", handlePageShow);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    const bootstrap = async () => {
      try {
        setLoading(true);
        setError(null);
        const [matchRes, chatRes] = await Promise.all([
          apiFetch<{ match: MatchSummary }>(`/api/matches/${encodeURIComponent(matchId)}`, {
            auth: false
          }),
          apiFetch<{ messages: ChatMessage[] }>(
            `/api/matches/${encodeURIComponent(matchId)}/chat`,
            { auth: false }
          )
        ]);
        if (!mountedRef.current) return;
        setMatch(matchRes.match);
        setChatMessages(chatRes.messages);
        setIsOfflineCached(false);
        setCachedAt(null);
        await drainHistorySince(0);
        if (!mountedRef.current) return;
        void saveCachedScorecard(matchId, matchRes.match, lastSeqRef.current);
        setLoading(false);
        connectWs();
      } catch (err) {
        if (!mountedRef.current) return;
        const cached = await getCachedScorecard(matchId);
        if (cached && mountedRef.current) {
          setMatch(cached.match);
          lastSeqRef.current = cached.lastSeq;
          setIsOfflineCached(true);
          setCachedAt(cached.updatedAt);
          setConnectionState("offline");
          setError(null);
          setLoading(false);
          return;
        }
        setError(err instanceof Error ? err.message : "Failed to load match data.");
        setConnectionState("lost");
        setLoading(false);
      }
    };

    void bootstrap();

    return () => {
      mountedRef.current = false;
      clearTimers();
      closeWsCleanly(1000, "Component unmounted");
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [applyBall, clearTimers, closeWsCleanly, drainHistorySince, flushBalls, matchId, refreshMatchSummary]);

  return {
    match,
    balls,
    chatMessages,
    leaderboard,
    connectionState,
    isOfflineCached,
    cachedAt,
    loading,
    error,
    announcement,
    lastPredictionSettlement,
    predictionRevision,
    refreshMatchSummary
  };
}
