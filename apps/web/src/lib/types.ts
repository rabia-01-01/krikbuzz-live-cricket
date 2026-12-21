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

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:4000";

export const WS_BASE_URL =
  process.env.NEXT_PUBLIC_WS_BASE_URL || "ws://localhost:4000";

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
