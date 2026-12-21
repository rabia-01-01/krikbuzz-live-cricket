"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiFetch, getStoredUser } from "@/lib/api";
import type { AuthUser, PredictionItem } from "@/lib/types";

export default function ProfilePage() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [predictions, setPredictions] = useState<PredictionItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const stored = getStoredUser();
    setUser(stored);
    if (!stored) {
      setLoading(false);
      return;
    }
    void apiFetch<{ predictions: PredictionItem[] }>("/api/matches/demo/predictions/me")
      .then((res) => setPredictions(res.predictions))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (!loading && !user) {
    return (
      <div className="rounded-xl border border-stadium-border bg-stadium-card p-6 text-center text-sm text-slate-300">
        Please{" "}
        <Link href="/login?next=/profile" className="font-semibold text-emerald-400 underline">
          log in
        </Link>{" "}
        to view your profile and prediction history.
      </div>
    );
  }

  const totalPoints = predictions.reduce((sum, p) => sum + p.pointsAwarded, 0);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-stadium-border bg-stadium-card p-5">
        <h1 className="text-xl font-bold text-white">{user?.name || "Loading…"}</h1>
        <p className="text-sm text-slate-400">{user?.email}</p>
        <div className="mt-3 flex flex-wrap gap-3 text-xs">
          <span className="rounded bg-slate-800 px-2.5 py-1 font-semibold uppercase text-slate-300">
            Role: {user?.role}
          </span>
          <span className="rounded bg-emerald-500/15 px-2.5 py-1 font-semibold text-emerald-300">
            Demo Match Points: {totalPoints}
          </span>
        </div>
      </div>

      <div className="rounded-xl border border-stadium-border bg-stadium-card p-5">
        <h2 className="mb-3 text-base font-bold text-white">Prediction History (Demo Match)</h2>
        {predictions.length === 0 ? (
          <p className="text-sm text-slate-400">
            No predictions yet. Head to the{" "}
            <Link href="/match/demo" className="text-emerald-400 underline">
              live demo match
            </Link>{" "}
            to make your first pick!
          </p>
        ) : (
          <ul className="divide-y divide-stadium-border/60 text-sm">
            {predictions.map((p) => (
              <li key={p.id} className="flex items-center justify-between py-2.5">
                <span className="text-slate-200">
                  Innings {p.innings} · Over {p.over} — <strong>{p.bucket}</strong>
                </span>
                <span className="tabular-nums text-xs font-semibold text-emerald-300">
                  {p.status === "pending" ? "Pending" : `${p.status.toUpperCase()} (${p.pointsAwarded} pts)`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
