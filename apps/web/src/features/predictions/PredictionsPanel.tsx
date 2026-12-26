"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { apiFetch, ApiClientError, getStoredUser } from "@/lib/api";
import type { MatchSummary, PredictionItem } from "@/lib/types";

const BUCKETS: Array<{ value: "0-5" | "6-10" | "11+"; label: string; hint: string }> = [
  { value: "0-5", label: "0–5 runs", hint: "Tight over" },
  { value: "6-10", label: "6–10 runs", hint: "Balanced over" },
  { value: "11+", label: "11+ runs", hint: "Big over" }
];

function badgeFor(p: PredictionItem): { label: string; className: string } {
  const display = p.displayStatus ?? p.status;
  switch (display) {
    case "correct":
      return { label: `Correct (+${p.pointsAwarded} pts)`, className: "bg-emerald-500/20 text-emerald-300" };
    case "adjacent":
      return { label: `Adjacent (+${p.pointsAwarded} pts)`, className: "bg-sky-500/20 text-sky-300" };
    case "incorrect":
      return { label: `Incorrect (${p.pointsAwarded} pts)`, className: "bg-red-500/20 text-red-300" };
    case "locked":
      return { label: "Locked", className: "bg-purple-500/20 text-purple-200" };
    case "void":
      return { label: "Void (0 pts)", className: "bg-slate-700 text-slate-300" };
    default:
      return { label: "Pending", className: "bg-amber-500/15 text-amber-300" };
  }
}

export function PredictionsPanel({
  matchId,
  match,
  lastSettlement,
  predictionRevision = 0,
  isOffline = false
}: {
  matchId: string;
  match: MatchSummary;
  lastSettlement: { innings?: number; over: number; totalRuns: number; winningBucket: string } | null;
  predictionRevision?: number;
  isOffline?: boolean;
}) {
  const [user, setUser] = useState(getStoredUser());
  const [selected, setSelected] = useState<"0-5" | "6-10" | "11+">("6-10");
  const [myPredictions, setMyPredictions] = useState<PredictionItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  // Authoritative server-computed innings, cycle & next over (never sum cross-cycle balls on client!)
  const innings = match.currentInnings ?? 1;
  const cycleNumber = match.cycleNumber ?? 1;
  const nextOver =
    match.nextOver !== undefined
      ? match.nextOver
      : match.completedOvers !== undefined
        ? match.completedOvers + 2 <= (match.totalOversPerInnings ?? 20)
          ? match.completedOvers + 2
          : null
        : null;

  const loadMine = useCallback(async () => {
    if (!getStoredUser()) return;
    try {
      const data = await apiFetch<{ predictions: PredictionItem[] }>(
        `/api/matches/${encodeURIComponent(matchId)}/predictions/me`
      );
      setMyPredictions(data.predictions);
    } catch {
      // ignore if unauthenticated
    }
  }, [matchId]);

  useEffect(() => {
    setUser(getStoredUser());
    void loadMine();
  }, [loadMine, lastSettlement, predictionRevision]);

  const existingForNext =
    nextOver !== null
      ? myPredictions.find(
          (p) =>
            (p.cycleNumber ?? cycleNumber) === cycleNumber &&
            p.innings === innings &&
            p.over === nextOver
        )
      : undefined;

  const handleSubmit = async () => {
    if (nextOver === null || existingForNext || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
        method: "POST",
        body: JSON.stringify({ innings, over: nextOver, bucket: selected })
      });
      setFeedback({
        type: "ok",
        text: `Prediction locked in: ${selected} runs for Innings ${innings}, Over ${nextOver}.`
      });
      await loadMine();
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiClientError ? err.message : "Could not submit prediction."
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-stadium-border bg-stadium-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-white">Predict Next Over</h2>
            <p className="text-xs text-slate-400">
              {nextOver !== null
                ? `Innings ${innings} · Over ${nextOver} — locks as soon as the first ball of Over ${nextOver} is bowled.`
                : `Innings ${innings} is on its final over — next predictions open when the next innings starts.`}
            </p>
          </div>
          <span className="rounded bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-300">
            Exact: 10 pts · Adjacent: 3 pts
          </span>
        </div>

        {lastSettlement && (
          <div className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
            {lastSettlement.innings ? `Innings ${lastSettlement.innings} · ` : ""}
            Over {lastSettlement.over} settled: <strong>{lastSettlement.totalRuns} runs</strong> (winning bucket{" "}
            <strong>{lastSettlement.winningBucket}</strong>).
          </div>
        )}

        {!user ? (
          <div className="mt-4 rounded-lg border border-stadium-border bg-stadium-surface p-4 text-sm text-slate-300">
            <Link href={`/login?next=/match/${matchId}`} className="font-semibold text-emerald-400 underline">
              Log in
            </Link>{" "}
            or{" "}
            <Link href={`/signup?next=/match/${matchId}`} className="font-semibold text-emerald-400 underline">
              create a free account
            </Link>{" "}
            to submit predictions and climb the leaderboard.
          </div>
        ) : nextOver === null ? (
          <div className="mt-4 rounded-lg border border-stadium-border bg-stadium-surface p-3 text-xs text-slate-300">
            Waiting for the next innings to begin before accepting predictions.
          </div>
        ) : existingForNext ? (
          <div className="mt-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-200">
            You picked <strong>{existingForNext.bucket}</strong> runs for Over {nextOver} (status:{" "}
            <strong>{badgeFor(existingForNext).label}</strong>).
          </div>
        ) : (
          <>
            <div className="mt-4 grid grid-cols-3 gap-2">
              {BUCKETS.map((b) => (
                <button
                  key={b.value}
                  type="button"
                  onClick={() => setSelected(b.value)}
                  className={`rounded-lg border p-3 text-center transition focus:outline-none focus:ring-2 focus:ring-emerald-400 ${
                    selected === b.value
                      ? "border-emerald-400 bg-emerald-500/15 text-emerald-200"
                      : "border-stadium-border bg-stadium-surface text-slate-200 hover:border-slate-500"
                  }`}
                >
                  <div className="text-sm font-bold">{b.label}</div>
                  <div className="mt-0.5 text-[11px] text-slate-400">{b.hint}</div>
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={submitting || isOffline}
              onClick={handleSubmit}
              className="mt-3 w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-emerald-400"
            >
              {isOffline
                ? "Offline — reconnect to predict"
                : submitting
                  ? "Submitting…"
                  : `Lock in ${selected} runs for Over ${nextOver}`}
            </button>
          </>
        )}

        {feedback && (
          <p
            role="status"
            className={`mt-3 text-xs font-medium ${
              feedback.type === "ok" ? "text-emerald-300" : "text-red-300"
            }`}
          >
            {feedback.text}
          </p>
        )}
      </div>

      {myPredictions.length > 0 && (
        <div className="rounded-xl border border-stadium-border bg-stadium-card p-4">
          <h3 className="mb-2 text-sm font-bold text-slate-100">Your Predictions</h3>
          <ul className="divide-y divide-stadium-border/60 text-xs">
            {myPredictions.slice(0, 15).map((p) => {
              const badge = badgeFor(p);
              return (
                <li key={p.id} className="space-y-1 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-200">
                      Inn {p.innings} · Over {p.over} — picked <strong>{p.bucket}</strong>
                    </span>
                    <span className={`shrink-0 rounded px-2 py-0.5 font-semibold ${badge.className}`}>
                      {badge.label}
                    </span>
                  </div>
                  {p.status === "scored" && p.actualRuns !== null && p.actualRuns !== undefined && (
                    <p className="text-[11px] text-slate-400">
                      Actual: <strong>{p.actualRuns} runs</strong> · Winning bucket:{" "}
                      <strong>{p.winningBucket}</strong>
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
