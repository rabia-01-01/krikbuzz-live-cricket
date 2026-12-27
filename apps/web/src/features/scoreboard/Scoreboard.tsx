"use client";

import type { BallItem, MatchSummary } from "@/lib/types";
import type { ConnectionState } from "@/lib/use-match-realtime";

function ballChipStyle(ball: BallItem) {
  if (ball.isWicket) return "bg-red-600/25 text-red-300 ring-red-500/50";
  if (ball.runsBatter === 6) return "bg-amber-500/25 text-amber-200 ring-amber-400/50";
  if (ball.runsBatter === 4) return "bg-sky-500/25 text-sky-200 ring-sky-400/50";
  if (ball.extraType === "wide" || ball.extraType === "no_ball") {
    return "bg-purple-500/20 text-purple-200 ring-purple-400/40";
  }
  return "bg-stadium-surface text-slate-200 ring-stadium-border";
}

function ballChipLabel(ball: BallItem) {
  if (ball.isWicket) return "W";
  if (ball.extraType === "wide") return `${ball.totalRuns}wd`;
  if (ball.extraType === "no_ball") return `${ball.totalRuns}nb`;
  if (ball.extraType === "bye") return `${ball.runsExtras}b`;
  if (ball.extraType === "leg_bye") return `${ball.runsExtras}lb`;
  return String(ball.totalRuns);
}

export function Scoreboard({
  match,
  balls,
  connectionState,
  isOfflineCached = false,
  cachedAt = null
}: {
  match: MatchSummary;
  balls: BallItem[];
  connectionState: ConnectionState;
  isOfflineCached?: boolean;
  cachedAt?: string | null;
}) {
  const recentBalls = balls.slice(-12);
  const latestBall = balls[balls.length - 1];
  const battingTeam =
    match.battingTeamId === match.teamA.id ? match.teamA : match.teamB;
  const bowlingTeam =
    match.battingTeamId === match.teamA.id ? match.teamB : match.teamA;

  const badgeStyles: Record<ConnectionState, string> = {
    live: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/40",
    connecting: "bg-slate-500/15 text-slate-300 ring-slate-500/40",
    reconnecting: "bg-amber-500/15 text-amber-300 ring-amber-500/40",
    polling: "bg-orange-500/15 text-orange-300 ring-orange-500/40",
    offline: "bg-red-500/15 text-red-300 ring-red-500/40",
    lost: "bg-red-500/15 text-red-300 ring-red-500/40"
  };

  const badgeText: Record<ConnectionState, string> = {
    live: "Live",
    connecting: "Connecting…",
    reconnecting: "Reconnecting…",
    polling: "Polling fallback",
    offline: "Offline",
    lost: "Connection lost"
  };

  return (
    <section
      aria-label="Live scoreboard"
      className="rounded-xl border border-stadium-border bg-gradient-to-br from-stadium-card via-stadium-surface to-stadium-bg p-4 shadow-lg sm:p-5"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-slate-800 px-2 py-0.5 text-xs font-semibold text-slate-300">
            {match.format}
          </span>
          {match.isDemo && (
            <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-500/30">
              DEMO SIMULATION
            </span>
          )}
          <span className="text-xs text-slate-400">{match.venue}</span>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${badgeStyles[connectionState]}`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              connectionState === "live"
                ? "animate-pulse bg-emerald-400"
                : connectionState === "reconnecting"
                  ? "bg-amber-400"
                  : "bg-slate-400"
            }`}
          />
          {badgeText[connectionState]}
        </span>
      </div>

      {isOfflineCached && (
        <div
          role="status"
          className="mb-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
        >
          <strong>OFFLINE</strong> — Showing cached scorecard
          {cachedAt ? ` (last updated ${new Date(cachedAt).toLocaleTimeString()})` : ""}. Reconnecting when online.
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 sm:items-end">
        <div>
          <p className="text-xs uppercase tracking-wider text-slate-400">
            Innings {match.currentInnings ?? 1} · Batting
          </p>
          <div className="mt-1 flex items-baseline gap-3">
            <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              {battingTeam.shortName}
            </h1>
            <span className="tabular-nums text-3xl font-black text-emerald-400 sm:text-4xl">
              {battingTeam.score}
            </span>
            <span className="tabular-nums text-sm font-medium text-slate-300">
              ({battingTeam.overs} ov)
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            vs {bowlingTeam.name} ({bowlingTeam.score !== "—" ? `${bowlingTeam.score} in ${bowlingTeam.overs} ov` : "yet to bat"})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs sm:justify-end">
          <div className="rounded-lg border border-stadium-border/70 bg-stadium-bg/70 px-3 py-2">
            <div className="text-slate-400">CRR</div>
            <div className="tabular-nums text-base font-bold text-slate-100">
              {match.runRate ?? "0.00"}
            </div>
          </div>
          {match.target !== null && match.target !== undefined && (
            <div className="rounded-lg border border-stadium-border/70 bg-stadium-bg/70 px-3 py-2">
              <div className="text-slate-400">Target</div>
              <div className="tabular-nums text-base font-bold text-amber-300">
                {match.target}
              </div>
            </div>
          )}
          {match.requiredRunRate && (
            <div className="rounded-lg border border-stadium-border/70 bg-stadium-bg/70 px-3 py-2">
              <div className="text-slate-400">RRR</div>
              <div className="tabular-nums text-base font-bold text-sky-300">
                {match.requiredRunRate}
              </div>
            </div>
          )}
        </div>
      </div>

      {match.inningsSummary && (
        <div className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">
          <span className="font-semibold text-emerald-300">Innings Summary:</span>{" "}
          {match.inningsSummary}
        </div>
      )}

      {latestBall && (
        <div className="mt-4 rounded-lg border border-stadium-border/70 bg-stadium-bg/60 px-3 py-2 text-xs text-slate-200">
          <span className="font-semibold text-emerald-400">
            Latest ({Math.max(0, latestBall.over - 1)}.{latestBall.ballInOver}):
          </span>{" "}
          {latestBall.commentary || "Delivery recorded."}
        </div>
      )}

      {recentBalls.length > 0 && (
        <div className="mt-3 flex items-center gap-1.5 overflow-x-auto pb-1" aria-label="Recent deliveries">
          <span className="mr-1 shrink-0 text-[11px] uppercase tracking-wider text-slate-500">
            Recent
          </span>
          {recentBalls.map((ball) => (
            <span
              key={ball.seq}
              title={`Seq #${ball.seq} — ${ball.commentary || ""}`}
              className={`tabular-nums inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full px-2 text-xs font-bold ring-1 ${ballChipStyle(ball)}`}
            >
              {ballChipLabel(ball)}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
