"use client";

import { useEffect, useState } from "react";
import { apiFetch, getStoredUser } from "@/lib/api";
import type { LeaderboardEntry, LeaderboardResponse } from "@/lib/types";

export function LeaderboardPanel({
  matchId,
  liveLeaderboard,
  predictionRevision = 0
}: {
  matchId: string;
  liveLeaderboard: LeaderboardEntry[] | null;
  predictionRevision?: number;
}) {
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const user = getStoredUser();

  useEffect(() => {
    void apiFetch<LeaderboardResponse>(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`)
      .then(setData)
      .catch(() => {});
  }, [matchId, liveLeaderboard, predictionRevision]);

  const rows = liveLeaderboard ?? data?.leaderboard ?? [];

  return (
    <div className="rounded-xl border border-stadium-border bg-stadium-card p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-base font-bold text-white">Live Leaderboard</h2>
        {data?.me && (
          <span className="text-xs text-emerald-300">
            You: Rank #{data.me.rank} · {data.me.points} pts
          </span>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="rounded-lg bg-stadium-surface p-4 text-center text-sm text-slate-400">
          No scored predictions yet. Make a prediction and wait for an over to finish!
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-stadium-border text-xs uppercase tracking-wider text-slate-400">
                <th className="py-2 pr-2">Rank</th>
                <th className="py-2 pr-2">Fan</th>
                <th className="py-2 pr-2 text-right">Correct</th>
                <th className="py-2 pr-2 text-right">Incorrect</th>
                <th className="py-2 text-right">Points</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stadium-border/50">
              {rows.map((entry) => {
                const isMe = user?.id === entry.userId;
                return (
                  <tr
                    key={entry.userId}
                    className={isMe ? "bg-emerald-500/10 font-semibold text-emerald-200" : "text-slate-200"}
                  >
                    <td className="py-2 pr-2 tabular-nums">#{entry.rank}</td>
                    <td className="py-2 pr-2">
                      {entry.name} {isMe && <span className="text-xs text-emerald-400">(you)</span>}
                    </td>
                    <td className="py-2 pr-2 text-right tabular-nums text-emerald-300">
                      {entry.correctPredictions}
                    </td>
                    <td className="py-2 pr-2 text-right tabular-nums text-slate-400">
                      {entry.incorrectPredictions ?? 0}
                    </td>
                    <td className="py-2 text-right tabular-nums font-bold text-emerald-400">
                      {entry.points}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
