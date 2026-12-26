"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import { AskMatchPanel } from "@/features/ask-match/AskMatchPanel";
import { BallFeed } from "@/features/ball-feed/BallFeed";
import { ChatPanel } from "@/features/chat/ChatPanel";
import { LeaderboardPanel } from "@/features/leaderboard/LeaderboardPanel";
import { PredictionsPanel } from "@/features/predictions/PredictionsPanel";
import { Scoreboard } from "@/features/scoreboard/Scoreboard";
import { useMatchRealtime } from "@/lib/use-match-realtime";

type TabId = "live" | "commentary" | "predict" | "leaderboard" | "chat" | "ask";

const TABS: Array<{ id: TabId; label: string }> = [
  { id: "live", label: "Live" },
  { id: "commentary", label: "Commentary" },
  { id: "predict", label: "Predict" },
  { id: "leaderboard", label: "Leaderboard" },
  { id: "chat", label: "Chat" },
  { id: "ask", label: "Ask" }
];

export default function MatchCentrePage() {
  const params = useParams<{ id: string }>();
  const matchId = params?.id || "demo";
  const [activeTab, setActiveTab] = useState<TabId>("live");

  const {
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
    predictionRevision
  } = useMatchRealtime(matchId);

  const isOffline = connectionState === "offline" || isOfflineCached;

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-44 animate-pulse rounded-xl border border-stadium-border bg-stadium-card" />
        <div className="h-10 animate-pulse rounded-lg border border-stadium-border bg-stadium-card" />
        <div className="h-64 animate-pulse rounded-xl border border-stadium-border bg-stadium-card" />
      </div>
    );
  }

  if (error || !match) {
    return (
      <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-6 text-sm text-red-200">
        {error || "Match not found."}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Screen-reader polite live region for concise latest-ball updates only */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      <Scoreboard
        match={match}
        balls={balls}
        connectionState={connectionState}
        isOfflineCached={isOfflineCached}
        cachedAt={cachedAt}
      />

      <div
        role="tablist"
        aria-label="Match centre sections"
        className="flex gap-1.5 overflow-x-auto rounded-xl border border-stadium-border bg-stadium-surface p-1.5"
      >
        {TABS.map((tab) => (
          <button
            key={tab.id}
            role="tab"
            type="button"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-emerald-400 ${
              activeTab === tab.id
                ? "bg-emerald-600 text-white"
                : "text-slate-300 hover:bg-stadium-card hover:text-white"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {activeTab === "live" && (
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <BallFeed balls={balls.slice(-18)} />
            </div>
            <div className="space-y-4">
              <PredictionsPanel
                matchId={matchId}
                match={match}
                lastSettlement={lastPredictionSettlement}
                predictionRevision={predictionRevision}
                isOffline={isOffline}
              />
              <ChatPanel matchId={matchId} messages={chatMessages} isOffline={isOffline} />
            </div>
          </div>
        )}
        {activeTab === "commentary" && <BallFeed balls={balls} />}
        {activeTab === "predict" && (
          <PredictionsPanel
            matchId={matchId}
            match={match}
            lastSettlement={lastPredictionSettlement}
            predictionRevision={predictionRevision}
            isOffline={isOffline}
          />
        )}
        {activeTab === "leaderboard" && (
          <LeaderboardPanel
            matchId={matchId}
            liveLeaderboard={leaderboard}
            predictionRevision={predictionRevision}
          />
        )}
        {activeTab === "chat" && (
          <ChatPanel matchId={matchId} messages={chatMessages} isOffline={isOffline} />
        )}
        {activeTab === "ask" && <AskMatchPanel matchId={matchId} isOffline={isOffline} />}
      </div>
    </div>
  );
}
