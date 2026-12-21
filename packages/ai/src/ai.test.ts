import { describe, expect, it } from "vitest";
import {
  buildDeterministicCommentary,
  composeGroundedAnswer,
  NoopAIProvider,
  REFUSAL_MESSAGE,
  runDeterministicModeration,
  validateNumbersAgainstFacts
} from "./index.js";

describe("AI safety and deterministic fallbacks", () => {
  it("builds deterministic commentary using only single-ball fields", () => {
    expect(
      buildDeterministicCommentary({
        innings: 1,
        over: 2,
        ballInOver: 3,
        runsBatter: 4,
        runsExtras: 0,
        totalRuns: 4,
        extraType: null,
        isLegal: true,
        isWicket: false,
        wicketType: null
      })
    ).toContain("Four runs");

    expect(
      buildDeterministicCommentary({
        innings: 1,
        over: 3,
        ballInOver: 1,
        runsBatter: 0,
        runsExtras: 0,
        totalRuns: 0,
        extraType: null,
        isLegal: true,
        isWicket: true,
        wicketType: "caught"
      })
    ).toContain("Wicket");
  });

  it("blocks abusive and spam messages deterministically", () => {
    expect(runDeterministicModeration("you are an idiot")?.decision).toBe("block");
    expect(runDeterministicModeration("free crypto click here to win")?.decision).toBe("block");
    expect(runDeterministicModeration("What a great cover drive!"))?.toBeNull();
  });

  it("refuses unsupported Ask questions and validates generated numbers", async () => {
    const noop = new NoopAIProvider();
    const refused = await composeGroundedAnswer(noop, "Who will win tomorrow?", null, true);
    expect(refused.answer).toBe(REFUSAL_MESSAGE);
    expect(refused.grounded).toBe(false);

    expect(validateNumbersAgainstFacts("India have 86 runs and 2 wickets.", [86, 2])).toBe(true);
    expect(validateNumbersAgainstFacts("India have 99 runs and 2 wickets.", [86, 2])).toBe(false);
  });
});
