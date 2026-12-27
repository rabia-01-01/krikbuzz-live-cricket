import type {
  BallDto,
  ChatMessageDto,
  LeaderboardEntryDto,
  LeaderboardMeDto,
  MatchSummaryDto,
  PredictionDto,
  TeamSummaryDto,
  UserDto
} from "@krikbuzz/contracts";

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

const rawApiBase = process.env.NEXT_PUBLIC_API_BASE_URL?.trim();
const rawWsBase = process.env.NEXT_PUBLIC_WS_BASE_URL?.trim();
const isProdBuild = process.env.NODE_ENV === "production";

export const isBackendConfigured = Boolean(rawApiBase && rawWsBase) || !isProdBuild;

export const API_BASE_URL = stripTrailingSlash(
  rawApiBase || (isProdBuild ? "" : "http://localhost:4000")
);

export const WS_BASE_URL = stripTrailingSlash(
  rawWsBase || (isProdBuild ? "" : "ws://localhost:4000")
);

// Single source of truth: re-export DTOs directly from @krikbuzz/contracts
export type AuthUser = UserDto;
export type TeamSummary = TeamSummaryDto;
export type MatchSummary = MatchSummaryDto;
export type BallItem = BallDto;
export type PredictionItem = PredictionDto;
export type LeaderboardEntry = LeaderboardEntryDto;
export type ChatMessage = ChatMessageDto;

export interface LeaderboardResponse {
  leaderboard: LeaderboardEntryDto[];
  me: LeaderboardMeDto | null;
}
