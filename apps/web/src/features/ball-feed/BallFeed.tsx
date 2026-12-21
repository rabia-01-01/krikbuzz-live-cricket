"use client";

import type { BallItem } from "@/lib/types";

export function BallFeed({ balls }: { balls: BallItem[] }) {
  if (balls.length === 0) {
    return (
      <div className="rounded-xl border border-stadium-border bg-stadium-card p-6 text-center text-sm text-slate-400">
        No deliveries recorded yet. Waiting for the first ball…
      </div>
    );
  }

  // Group deliveries by innings + over, newest over first
  const grouped = new Map<string, { innings: number; over: number; items: BallItem[] }>();
  for (const ball of balls) {
    const key = `${ball.innings}-${ball.over}`;
    let group = grouped.get(key);
    if (!group) {
      group = { innings: ball.innings, over: ball.over, items: [] };
      grouped.set(key, group);
    }
    group.items.push(ball);
  }

  const overs = Array.from(grouped.values()).reverse();

  return (
    <div className="space-y-4">
      {overs.map((group) => {
        const overRuns = group.items.reduce((sum, b) => sum + b.totalRuns, 0);
        const overWickets = group.items.filter((b) => b.isWicket).length;
        const itemsNewestFirst = [...group.items].reverse();

        return (
          <div
            key={`${group.innings}-${group.over}`}
            className="overflow-hidden rounded-xl border border-stadium-border bg-stadium-card"
          >
            <div className="flex items-center justify-between border-b border-stadium-border/80 bg-stadium-surface px-4 py-2 text-xs">
              <span className="font-bold text-slate-100">
                Innings {group.innings} · Over {group.over}
              </span>
              <span className="tabular-nums text-slate-300">
                {overRuns} runs{overWickets > 0 ? ` · ${overWickets} wkt` : ""}
              </span>
            </div>
            <ul className="divide-y divide-stadium-border/50">
              {itemsNewestFirst.map((ball) => (
                <li key={ball.seq} className="flex items-start gap-3 px-4 py-3 text-sm">
                  <div className="w-12 shrink-0 pt-0.5 tabular-nums text-xs font-semibold text-slate-400">
                    {Math.max(0, ball.over - 1)}.{ball.ballInOver}
                  </div>
                  <span
                    className={`mt-0.5 inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded px-1.5 text-xs font-bold ${
                      ball.isWicket
                        ? "bg-red-600/30 text-red-200 ring-1 ring-red-500/50"
                        : ball.runsBatter === 6
                          ? "bg-amber-500/25 text-amber-200"
                          : ball.runsBatter === 4
                            ? "bg-sky-500/25 text-sky-200"
                            : !ball.isLegal
                              ? "bg-purple-500/20 text-purple-200"
                              : "bg-slate-800 text-slate-200"
                    }`}
                  >
                    {ball.isWicket
                      ? "W"
                      : ball.extraType === "wide"
                        ? `${ball.totalRuns}wd`
                        : ball.extraType === "no_ball"
                          ? `${ball.totalRuns}nb`
                          : ball.totalRuns}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-slate-100">{ball.commentary || "Delivery recorded."}</p>
                    {(ball.batterName || ball.bowlerName) && (
                      <p className="mt-0.5 text-xs text-slate-400">
                        {ball.bowlerName ? `${ball.bowlerName} to ` : ""}
                        {ball.batterName || "Batter"}
                        {!ball.isLegal ? " · Illegal delivery (does not count toward over)" : ""}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
