import { z } from "zod";

// ── Enums & Constants ────────────────────────────────────────────────────────
export const UserRoleSchema = z.enum(["fan", "admin"]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const MatchStatusSchema = z.enum(["scheduled", "live", "innings_break", "completed"]);
export type MatchStatus = z.infer<typeof MatchStatusSchema>;

export const ExtraTypeSchema = z.enum(["wide", "no_ball", "bye", "leg_bye", "penalty"]);
export type ExtraType = z.infer<typeof ExtraTypeSchema>;

export const PredictionBucketSchema = z.enum(["0-5", "6-10", "11+"]);
export type PredictionBucketDto = z.infer<typeof PredictionBucketSchema>;

export const PredictionStatusSchema = z.enum(["pending", "scored", "void"]);
export type PredictionStatus = z.infer<typeof PredictionStatusSchema>;

// ── Auth Schemas ─────────────────────────────────────────────────────────────
export const SignupRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(255),
  password: z.string().min(8, "Password must be at least 8 characters.").max(128),
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(80)
});
export type SignupRequest = z.infer<typeof SignupRequestSchema>;

export const LoginRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(255),
  password: z.string().min(1, "Password is required.").max(128)
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export interface UserDto {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface AuthResponse {
  token: string;
  user: UserDto;
}

// ── Match & Ball DTOs ────────────────────────────────────────────────────────
export interface TeamSummaryDto {
  id?: string;
  name: string;
  shortName: string;
  score: string;
  overs: string;
}

export interface MatchSummaryDto {
  id: string;
  title: string;
  format: string;
  status: MatchStatus;
  teamA: TeamSummaryDto;
  teamB: TeamSummaryDto;
  venue: string;
  currentInnings?: number;
  battingTeamId?: string | null;
  bowlingTeamId?: string | null;
  target?: number | null;
  runRate?: string;
  requiredRunRate?: string | null;
  lastSeq?: number;
  cycleNumber?: number;
  totalOversPerInnings?: number;
  completedOvers?: number;
  currentOver?: number;
  nextOver?: number | null;
  inningsSummary?: string | null;
  isDemo?: boolean;
}

export interface BallDto {
  id: string;
  matchId: string;
  innings: number;
  seq: number;
  over: number;
  ballInOver: number;
  batterId: string;
  batterName?: string;
  bowlerId: string;
  bowlerName?: string;
  runsBatter: number;
  runsExtras: number;
  totalRuns: number;
  extraType: ExtraType | null;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: string | null;
  dismissedPlayerId: string | null;
  commentary: string | null;
  createdAt: string;
}

// ── Query / Action Schemas ───────────────────────────────────────────────────
export const BallsQuerySchema = z.object({
  since: z.coerce.number().int().min(0).default(0)
});

export const CreatePredictionSchema = z.object({
  innings: z.number().int().min(1).max(4),
  over: z.number().int().min(1).max(100),
  bucket: PredictionBucketSchema
});
export type CreatePredictionRequest = z.infer<typeof CreatePredictionSchema>;

export const ChatMessageRequestSchema = z.object({
  text: z.string().trim().min(1, "Message cannot be empty.").max(400, "Message is too long (max 400 chars).")
});
export type ChatMessageRequest = z.infer<typeof ChatMessageRequestSchema>;

export const AskMatchRequestSchema = z.object({
  question: z.string().trim().min(2, "Question is too short.").max(300, "Question is too long.")
});
export type AskMatchRequest = z.infer<typeof AskMatchRequestSchema>;

export const SimulateRequestSchema = z.object({
  count: z.number().int().min(1).max(30).default(1)
});
export type SimulateRequest = z.infer<typeof SimulateRequestSchema>;

// ── Predictions / Leaderboard / Chat DTOs ────────────────────────────────────
export const PredictionDisplayStatusSchema = z.enum([
  "pending",
  "locked",
  "correct",
  "adjacent",
  "incorrect",
  "void"
]);
export type PredictionDisplayStatus = z.infer<typeof PredictionDisplayStatusSchema>;

export interface PredictionDto {
  id: string;
  matchId: string;
  cycleNumber?: number;
  userId: string;
  innings: number;
  over: number;
  bucket: PredictionBucketDto;
  pointsAwarded: number;
  status: PredictionStatus;
  displayStatus?: PredictionDisplayStatus;
  actualRuns?: number | null;
  winningBucket?: PredictionBucketDto | null;
  createdAt: string;
  scoredAt: string | null;
}

export interface LeaderboardEntryDto {
  rank: number;
  userId: string;
  name: string;
  points: number;
  correctPredictions: number;
  incorrectPredictions?: number;
}

export interface LeaderboardMeDto {
  rank: number;
  points: number;
  correctPredictions: number;
  incorrectPredictions?: number;
}

export interface ChatMessageDto {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

// ── Error Contract ───────────────────────────────────────────────────────────
export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
  };
}

// ── WebSocket Envelopes ──────────────────────────────────────────────────────
export interface WsBallEvent {
  type: "ball";
  matchId: string;
  seq: number;
  emittedAt?: string;
  ball: {
    id?: string;
    innings: number;
    over: number;
    ballInOver: number;
    batterId?: string;
    batterName?: string;
    bowlerId?: string;
    bowlerName?: string;
    runsBatter: number;
    runsExtras: number;
    totalRuns: number;
    extraType: ExtraType | null;
    isLegal: boolean;
    isWicket: boolean;
    wicketType?: string | null;
    dismissedPlayerId?: string | null;
    commentary: string | null;
    createdAt?: string;
  };
}

export interface WsChatEvent {
  type: "chat";
  matchId: string;
  message: ChatMessageDto;
}

export interface WsCommentaryEvent {
  type: "commentary";
  matchId: string;
  seq: number;
  ballId: string;
  commentary: string;
}

export interface WsPredictionUpdateEvent {
  type: "prediction_update";
  matchId: string;
  cycleNumber?: number;
  innings: number;
  over: number;
  totalRuns: number;
  winningBucket: PredictionBucketDto;
  settledCount: number;
  voided?: boolean;
  locked?: boolean;
}

export interface WsLeaderboardUpdateEvent {
  type: "leaderboard_update";
  matchId: string;
  leaderboard: LeaderboardEntryDto[];
}

export interface WsMatchStatusEvent {
  type: "match_status";
  matchId: string;
  status: MatchStatus;
  currentInnings: number;
  target: number | null;
  summary?: string | null;
}

export interface WsErrorEvent {
  type: "error";
  code: string;
  message: string;
}

export type WsEvent =
  | WsBallEvent
  | WsChatEvent
  | WsCommentaryEvent
  | WsPredictionUpdateEvent
  | WsLeaderboardUpdateEvent
  | WsMatchStatusEvent
  | WsErrorEvent;
