"use client";

import Link from "next/link";
import { useState } from "react";
import { apiFetch, ApiClientError, getStoredUser } from "@/lib/api";

const SUGGESTED = [
  "Who is the top scorer?",
  "How many runs have been scored?",
  "How many wickets have fallen?",
  "What happened in the last ball?",
  "Who will win tomorrow?"
];

interface AskEntry {
  question: string;
  answer: string;
  grounded: boolean;
  source: string;
}

export function AskMatchPanel({ matchId }: { matchId: string }) {
  const user = getStoredUser();
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<AskEntry[]>([]);

  const submitQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ answer: string; grounded: boolean; source: string }>(
        `/api/matches/${encodeURIComponent(matchId)}/ask`,
        {
          method: "POST",
          body: JSON.stringify({ question: trimmed })
        }
      );
      setHistory((prev) => [{ question: trimmed, ...res }, ...prev]);
      setQuestion("");
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to answer question."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4 rounded-xl border border-stadium-border bg-stadium-card p-4">
      <div>
        <h2 className="text-base font-bold text-white">Ask the Match</h2>
        <p className="text-xs text-slate-400">
          Answers are strictly grounded in stored PostgreSQL ball data. Unsupported questions are refused.
        </p>
      </div>

      {!user ? (
        <div className="rounded-lg border border-stadium-border bg-stadium-surface p-4 text-sm text-slate-300">
          <Link href={`/login?next=/match/${matchId}`} className="font-semibold text-emerald-400 underline">
            Log in
          </Link>{" "}
          to ask grounded questions about this match.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">
            {SUGGESTED.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void submitQuestion(q)}
                className="rounded-full border border-stadium-border bg-stadium-surface px-3 py-1 text-xs text-slate-200 hover:border-emerald-400 hover:text-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-400"
              >
                {q}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitQuestion(question);
            }}
            className="flex gap-2"
          >
            <label htmlFor="ask-input" className="sr-only">
              Ask a question about the match
            </label>
            <input
              id="ask-input"
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about score, wickets, top scorer, or last ball…"
              className="min-w-0 flex-1 rounded-lg border border-stadium-border bg-stadium-surface px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none focus:ring-1 focus:ring-emerald-400"
            />
            <button
              type="submit"
              disabled={loading || question.trim().length < 2}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-emerald-400"
            >
              {loading ? "Asking…" : "Ask"}
            </button>
          </form>
        </>
      )}

      {error && (
        <p role="alert" className="text-xs font-medium text-red-300">
          {error}
        </p>
      )}

      {history.length > 0 && (
        <div className="space-y-2.5">
          {history.map((item, idx) => (
            <div key={idx} className="rounded-lg border border-stadium-border/70 bg-stadium-surface p-3 text-sm">
              <p className="text-xs font-semibold text-slate-400">Q: {item.question}</p>
              <p className="mt-1 text-slate-100">{item.answer}</p>
              <span
                className={`mt-2 inline-block rounded px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                  item.grounded
                    ? "bg-emerald-500/15 text-emerald-300"
                    : "bg-amber-500/15 text-amber-300"
                }`}
              >
                {item.grounded ? `Grounded · ${item.source}` : "Refused · Not in match data"}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
