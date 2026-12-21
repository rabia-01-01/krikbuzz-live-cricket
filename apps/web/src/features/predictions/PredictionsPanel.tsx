"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { apiFetch, ApiClientError, getStoredUser } from "@/lib/api";
import type { BallItem, MatchSummary, PredictionItem } from "@/lib/types";

const BUCKETS: Array<{ value: "0-5" | "6-10" | "11+"; label: string; hint: string }> = [
  { value: "0-5", label: "0–5 runs", hint: "Tight over" },
  { value: "6-10", label: "6–10 runs", hint: "Balanced over" },
  { value: "11+", label: "11+ runs", hint: "Big over" }
];

export function PredictionsPanel({
  matchId,
  match,
  balls,
  lastSettlement
}: {
  matchId: string;
  match: MatchSummary;
  balls: BallItem[];
  lastSettlement: { over: number; totalRuns: number; winningBucket: string } | null;
}) {
  const [user, setUser] = useState(getStoredUser());
  const [selected, setSelected] = useState<"0-5" | "6-10" | "11+">("6-10");
  const [myPredictions, setMyPredictions] = useState<PredictionItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  const innings = match.currentInnings ?? 1;
  const currentInningsBalls = balls.filter((b) => b.innings === innings);
  const legalCount = currentInningsBalls.filter((b) => b.isLegal).length;
  const nextOver = Math.floor(legalCount / 6) + 2;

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
  }, [loadMine, lastSettlement]);

  const existingForNext = myPredictions.find(
    (p) => p.innings === innings && p.over === nextOver
  );

  const handleSubmit = async () => {
    if (existingForNext || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/matches/${encodeURIComponent(matchId)}/predictions`, {
        method: "POST",
        body: JSON.stringify({ innings, over: nextOver, bucket: selected })
      });
      setFeedback({ type: "ok", text: `Prediction locked in: ${selected} runs for Innings ${innings}, Over ${nextOver}.` });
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
              Innings {innings} · Over {nextOver} — locks as soon as the first ball of Over {nextOver} is bowled.
            </p>
          </div>
          <span className="rounded bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-300">
            Exact: 10 pts · Adjacent: 3 pts
          </span>
        </div>

        {lastSettlement && (
          <div className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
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
        ) : existingForNext ? (
          <div className="mt-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-200">
            You picked <strong>{existingForNext.bucket}</strong> runs for Over {nextOver} (status:{" "}
            <strong>{existingForNext.status}</strong>).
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
              disabled={submitting}
              onClick={handleSubmit}
              className="mt-3 w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-emerald-400"
            >
              {submitting ? "Submitting…" : `Lock in ${selected} runs for Over ${nextOver}`}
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
            {myPredictions.slice(0, 10).map((p) => (
              <li key={p.id} className="flex items-center justify-between py-2">
                <span className="text-slate-300">
                  Inn {p.innings} · Over {p.over} — <strong>{p.bucket}</strong>
                </span>
                <span
                  className={`rounded px-2 py-0.5 font-semibold ${
                    p.status === "pending"
                      ? "bg-amber-500/15 text-amber-300"
                      : p.status === "void"
                        ? "bg-slate-700 text-slate-300"
                        : p.pointsAwarded === 10
                          ? "bg-emerald-500/20 text-emerald-300"
                          : p.pointsAwarded === 3
                            ? "bg-sky-500/20 text-sky-300"
                            : "bg-red-500/20 text-red-300"
                  }`}
                >
                  {p.status === "pending"
                    ? "Pending"
                    : p.status === "void"
                      ? "Void (0)"
                      : `+${p.pointsAwarded} pts`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
