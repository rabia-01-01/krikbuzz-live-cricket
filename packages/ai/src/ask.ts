import type { AIProvider } from "./provider.js";

export interface MatchFactPayload {
  matchId: string;
  innings: number;
  intent: string;
  facts: Record<string, unknown>;
  deterministicAnswer: string;
  numericValues: number[];
  source: string;
}

export const REFUSAL_MESSAGE = "I can't answer that from the match data currently available.";

const ASK_SYSTEM_INSTRUCTION =
  "Answer the cricket question using ONLY the provided JSON facts. Do not invent player names, scores, overs, predictions, or external context. Never alter any number. If the facts do not support the question, reply exactly: I can't answer that from the match data currently available.";

/**
 * Validates that every number mentioned in an AI-generated answer exists
 * inside the retrieved database fact numbers (or simple formatting of them).
 */
export function validateNumbersAgainstFacts(answer: string, allowedNumbers: readonly number[]): boolean {
  const matches = answer.match(/\d+(?:\.\d+)?/g);
  if (!matches) return true;
  const allowedSet = new Set(allowedNumbers.map((n) => String(n)));
  for (const token of matches) {
    const asNumber = Number(token);
    if (!allowedSet.has(token) && !allowedSet.has(String(asNumber))) {
      return false;
    }
  }
  return true;
}

/**
 * Composes a grounded answer from database-retrieved facts only.
 * Prefers deterministic templates for exact numeric reliability, and verifies
 * any LLM-phrased response against the retrieved numeric values.
 */
export async function composeGroundedAnswer(
  provider: AIProvider,
  question: string,
  payload: MatchFactPayload | null,
  enabled: boolean,
  timeoutMs = 3500
): Promise<{ answer: string; grounded: boolean; source: string }> {
  if (!payload) {
    return {
      answer: REFUSAL_MESSAGE,
      grounded: false,
      source: "refusal"
    };
  }

  // Prefer deterministic answers for exact numeric questions or when AI is off/unavailable
  if (!enabled || !provider.configured || payload.intent === "team_total" || payload.intent === "wickets" || payload.intent === "current_over") {
    return {
      answer: payload.deterministicAnswer,
      grounded: true,
      source: payload.source
    };
  }

  try {
    const candidate = await provider.complete({
      systemInstruction: ASK_SYSTEM_INSTRUCTION,
      userPrompt: JSON.stringify({
        question,
        matchId: payload.matchId,
        innings: payload.innings,
        facts: payload.facts
      }),
      maxOutputTokens: 120,
      temperature: 0,
      timeoutMs
    });

    const cleaned = candidate.replace(/\s+/g, " ").trim();
    if (!cleaned || cleaned.toLowerCase().includes("can't answer that")) {
      return { answer: payload.deterministicAnswer, grounded: true, source: payload.source };
    }
    if (!validateNumbersAgainstFacts(cleaned, payload.numericValues)) {
      // Reject hallucinated numbers; fall back to exact DB template.
      return { answer: payload.deterministicAnswer, grounded: true, source: payload.source };
    }
    return { answer: cleaned, grounded: true, source: `${payload.source} + ai` };
  } catch {
    return {
      answer: payload.deterministicAnswer,
      grounded: true,
      source: payload.source
    };
  }
}
