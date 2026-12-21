"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import type { MatchSummary } from "@/lib/types";

export default function HomePage() {
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await apiFetch<{ matches: MatchSummary[] }>("/api/matches", { auth: false });
      setMatches(data.matches);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load matches.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-stadium-border bg-gradient-to-br from-stadium-card via-stadium-surface to-stadium-bg p-6">
        <p className="text-xs font-semibold uppercase tracking-widest text-emerald-400">
          Real-Time Match Centre
        </p>
        <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
          Every ball, live and replay-safe.
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-300">
          Follow the always-live simulated demo fixture with zero missed deliveries on reconnect,
          next-over predictions, live leaderboard, moderated fan chat, and database-grounded Q&amp;A.
        </p>
        <div className="mt-4">
          <Link
            href="/match/demo"
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-400"
          >
            <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
            Open Live Demo Match
          </Link>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">Matches</h2>
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-md border border-stadium-border px-2.5 py-1 text-xs text-slate-300 hover:bg-stadium-card"
          >
            Refresh
          </button>
        </div>

        {loading && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="h-40 animate-pulse rounded-xl border border-stadium-border bg-stadium-card" />
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-200">
            {error}{" "}
            <button type="button" onClick={() => void load()} className="ml-2 underline">
              Retry
            </button>
          </div>
        )}

        {!loading && !error && matches.length === 0 && (
          <div className="rounded-xl border border-stadium-border bg-stadium-card p-6 text-center text-sm text-slate-400">
            No matches are currently available.
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          {matches.map((match) => (
            <Link
              key={match.id}
              href={`/match/${match.id}`}
              className="group block rounded-xl border border-stadium-border bg-stadium-card p-4 transition hover:border-emerald-500/60 focus:outline-none focus:ring-2 focus:ring-emerald-400"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-400">{match.format}</span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-300 ring-1 ring-emerald-500/30">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  {match.status.toUpperCase()}
                </span>
              </div>
              <h3 className="mt-2 text-base font-bold text-white group-hover:text-emerald-300">
                {match.title}
              </h3>
              <div className="mt-3 space-y-1.5 text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200">{match.teamA.shortName}</span>
                  <span className="tabular-nums font-bold text-white">
                    {match.teamA.score}{" "}
                    <span className="text-xs font-normal text-slate-400">({match.teamA.overs})</span>
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200">{match.teamB.shortName}</span>
                  <span className="tabular-nums font-bold text-white">
                    {match.teamB.score}{" "}
                    <span className="text-xs font-normal text-slate-400">({match.teamB.overs})</span>
                  </span>
                </div>
              </div>
              <p className="mt-3 text-xs text-slate-400">{match.venue}</p>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
