import { describe, expect, it } from "vitest";
import {
  bucketForOverRuns,
  buildInningsHighlights,
  calculateRequiredRunRate,
  calculateRunRate,
  classifySequenceEvent,
  computeInningsScore,
  createSeededRng,
  formatOvers,
  isOverComplete,
  mergeAndDedupeEvents,
  scorePredictionBucket
} from "./index.js";

describe("scoring rules", () => {
  it("formats legal balls into overs notation without floating-point drift", () => {
    expect(formatOvers(0)).toBe("0.0");
    expect(formatOvers(5)).toBe("0.5");
    expect(formatOvers(6)).toBe("1.0");
    expect(formatOvers(9)).toBe("1.3");
    expect(formatOvers(120)).toBe("20.0");
  });

  it("handles run rate with zero legal balls safely", () => {
    expect(calculateRunRate(0, 0).formatted).toBe("0.00");
    expect(calculateRunRate(12, 6).formatted).toBe("12.00");
    expect(calculateRunRate(9, 9).formatted).toBe("6.00");
  });

  it("excludes wides and no-balls from legal ball count while adding runs", () => {
    const score = computeInningsScore([
      { runsBatter: 1, runsExtras: 0, totalRuns: 1, extraType: null, isLegal: true, isWicket: false, over: 1, ballInOver: 1 },
      { runsBatter: 0, runsExtras: 1, totalRuns: 1, extraType: "wide", isLegal: false, isWicket: false, over: 1, ballInOver: 2 },
      { runsBatter: 4, runsExtras: 1, totalRuns: 5, extraType: "no_ball", isLegal: false, isWicket: false, over: 1, ballInOver: 3 },
      { runsBatter: 0, runsExtras: 0, totalRuns: 0, extraType: null, isLegal: true, isWicket: true, over: 1, ballInOver: 4 },
      { runsBatter: 0, runsExtras: 1, totalRuns: 1, extraType: "leg_bye", isLegal: true, isWicket: false, over: 1, ballInOver: 5 }
    ]);

    expect(score.runs).toBe(8);
    expect(score.wickets).toBe(1);
    expect(score.legalBalls).toBe(3);
    expect(score.overs).toBe("0.3");
  });

  it("computes required run rate accurately", () => {
    expect(calculateRequiredRunRate(181, 100, 60, 120)).toBe("8.10");
    expect(calculateRequiredRunRate(100, 100, 60, 120)).toBe("0.00");
    expect(calculateRequiredRunRate(100, 90, 120, 120)).toBeNull();
  });
});

describe("prediction rules", () => {
  it("maps over runs to buckets accurately", () => {
    expect(bucketForOverRuns(0)).toBe("0-5");
    expect(bucketForOverRuns(5)).toBe("0-5");
    expect(bucketForOverRuns(6)).toBe("6-10");
    expect(bucketForOverRuns(10)).toBe("6-10");
    expect(bucketForOverRuns(11)).toBe("11+");
    expect(bucketForOverRuns(24)).toBe("11+");
  });

  it("awards 10 exact, 3 adjacent, and 0 non-adjacent points", () => {
    expect(scorePredictionBucket("0-5", "0-5")).toEqual({ points: 10, outcome: "exact" });
    expect(scorePredictionBucket("0-5", "6-10")).toEqual({ points: 3, outcome: "adjacent" });
    expect(scorePredictionBucket("6-10", "0-5")).toEqual({ points: 3, outcome: "adjacent" });
    expect(scorePredictionBucket("6-10", "11+")).toEqual({ points: 3, outcome: "adjacent" });
    expect(scorePredictionBucket("11+", "6-10")).toEqual({ points: 3, outcome: "adjacent" });
    expect(scorePredictionBucket("0-5", "11+")).toEqual({ points: 0, outcome: "miss" });
    expect(scorePredictionBucket("11+", "0-5")).toEqual({ points: 0, outcome: "miss" });
  });

  it("considers an over complete only at 6 legal balls", () => {
    expect(isOverComplete(5)).toBe(false);
    expect(isOverComplete(6)).toBe(true);
  });
});

describe("replay and determinism", () => {
  it("merges, deduplicates, and sorts buffered events strictly ascending", () => {
    const merged = mergeAndDedupeEvents(5, [
      { seq: 8 },
      { seq: 4 },
      { seq: 5 },
      { seq: 7 },
      { seq: 7 },
      { seq: 6 }
    ]);
    expect(merged.map((e) => e.seq)).toEqual([6, 7, 8]);
  });

  it("classifies contiguous, duplicate, and gap events correctly", () => {
    expect(classifySequenceEvent(10, 10)).toBe("duplicate");
    expect(classifySequenceEvent(10, 9)).toBe("duplicate");
    expect(classifySequenceEvent(10, 11)).toBe("apply");
    expect(classifySequenceEvent(10, 13)).toBe("gap");
  });

  it("seeded RNG produces repeatable sequences", () => {
    const a = createSeededRng("krikbuzz-seed");
    const b = createSeededRng("krikbuzz-seed");
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});

describe("Phase 11: fact-checkable innings highlights", () => {
  it("returns empty array when no deliveries exist", () => {
    expect(buildInningsHighlights([])).toEqual([]);
  });

  it("returns up to 3 grounded highlights with exact source references", () => {
    const highlights = buildInningsHighlights([
      { seq: 10, innings: 1, over: 1, ballInOver: 1, runsBatter: 1, totalRuns: 1, isLegal: true, isWicket: false, wicketType: null },
      { seq: 11, innings: 1, over: 1, ballInOver: 2, runsBatter: 6, totalRuns: 6, isLegal: true, isWicket: false, wicketType: null },
      { seq: 12, innings: 1, over: 1, ballInOver: 3, runsBatter: 0, totalRuns: 0, isLegal: true, isWicket: true, wicketType: "bowled" }
    ]);

    expect(highlights).toHaveLength(3);
    expect(highlights[0]).toEqual({
      text: "Innings total: 7/1 in 0.3 overs.",
      source: "aggregate:3_deliveries"
    });
    expect(highlights[1]?.source).toBe("ball:seq:11");
    expect(highlights[2]?.source).toBe("ball:seq:12");
  });

  it("returns fewer than 3 highlights rather than inventing missing boundaries or wickets", () => {
    const highlights = buildInningsHighlights([
      { seq: 1, innings: 1, over: 1, ballInOver: 1, runsBatter: 1, totalRuns: 1, isLegal: true, isWicket: false, wicketType: null }
    ]);
    expect(highlights).toHaveLength(1);
    expect(highlights[0]?.text).toBe("Innings total: 1/0 in 0.1 overs.");
  });
});
