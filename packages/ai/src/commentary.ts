import type { AIProvider } from "./provider.js";

export interface BallCommentaryInput {
  innings: number;
  over: number;
  ballInOver: number;
  runsBatter: number;
  runsExtras: number;
  totalRuns: number;
  extraType: string | null;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: string | null;
}

const COMMENTARY_SYSTEM_INSTRUCTION =
  "Write one short cricket commentary sentence using only the supplied delivery fields. Do not infer intent, emotion, match situation, player reputation, or facts not present in the fields. If the fields are insufficient, describe only the recorded outcome. Never alter numeric values.";

/**
 * Deterministic fallback line derived strictly from the single ball payload.
 */
export function buildDeterministicCommentary(ball: BallCommentaryInput): string {
  const notation = `${Math.max(0, ball.over - 1)}.${ball.ballInOver}`;
  if (ball.isWicket) {
    const how = ball.wicketType ? ball.wicketType.replace(/_/g, " ") : "out";
    return `Over ${notation}: Wicket (${how}), ${ball.totalRuns} run${ball.totalRuns === 1 ? "" : "s"} recorded.`;
  }
  if (ball.extraType === "wide") {
    return `Over ${notation}: Wide ball, ${ball.totalRuns} extra run${ball.totalRuns === 1 ? "" : "s"} recorded.`;
  }
  if (ball.extraType === "no_ball") {
    return `Over ${notation}: No-ball, ${ball.totalRuns} run${ball.totalRuns === 1 ? "" : "s"} recorded (${ball.runsBatter} off the bat).`;
  }
  if (ball.extraType === "bye" || ball.extraType === "leg_bye") {
    const label = ball.extraType === "bye" ? "bye" : "leg bye";
    return `Over ${notation}: ${ball.runsExtras} ${label}${ball.runsExtras === 1 ? "" : "s"} recorded.`;
  }
  if (ball.runsBatter === 6) {
    return `Over ${notation}: Six runs scored off the delivery.`;
  }
  if (ball.runsBatter === 4) {
    return `Over ${notation}: Four runs scored off the delivery.`;
  }
  if (ball.totalRuns === 0) {
    return `Over ${notation}: Dot ball, no run scored.`;
  }
  return `Over ${notation}: ${ball.runsBatter} run${ball.runsBatter === 1 ? "" : "s"} scored.`;
}

/**
 * Generates concise ball-specific commentary using ONLY the ball's own fields.
 * Never throws; returns deterministic fallback when AI is unavailable or times out.
 */
export async function generateBallCommentary(
  provider: AIProvider,
  ball: BallCommentaryInput,
  enabled: boolean,
  timeoutMs = 3500
): Promise<{ text: string; source: "ai" | "fallback" }> {
  const fallback = buildDeterministicCommentary(ball);
  if (!enabled || !provider.configured) {
    return { text: fallback, source: "fallback" };
  }

  try {
    // Strictly pass ONLY this ball's fields — no match totals, history, or chat.
    const raw = await provider.complete({
      systemInstruction: COMMENTARY_SYSTEM_INSTRUCTION,
      userPrompt: JSON.stringify({
        innings: ball.innings,
        over: ball.over,
        ballInOver: ball.ballInOver,
        runsBatter: ball.runsBatter,
        runsExtras: ball.runsExtras,
        totalRuns: ball.totalRuns,
        extraType: ball.extraType,
        isLegal: ball.isLegal,
        isWicket: ball.isWicket,
        wicketType: ball.wicketType
      }),
      maxOutputTokens: 60,
      temperature: 0.2,
      timeoutMs
    });
    const cleaned = raw.replace(/\s+/g, " ").trim().slice(0, 220);
    return cleaned ? { text: cleaned, source: "ai" } : { text: fallback, source: "fallback" };
  } catch {
    return { text: fallback, source: "fallback" };
  }
}
