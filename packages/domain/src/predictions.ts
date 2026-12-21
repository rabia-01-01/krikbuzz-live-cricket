export const PREDICTION_BUCKETS = ["0-5", "6-10", "11+"] as const;
export type PredictionBucket = (typeof PREDICTION_BUCKETS)[number];

/**
 * Determines which prediction bucket a completed over's total runs falls into.
 */
export function bucketForOverRuns(totalRuns: number): PredictionBucket {
  if (totalRuns <= 5) return "0-5";
  if (totalRuns <= 10) return "6-10";
  return "11+";
}

/**
 * Calculates points for a prediction against the actual winning bucket:
 * - Exact match: 10 points
 * - Adjacent bucket: 3 points (0-5 <-> 6-10 <-> 11+)
 * - Non-adjacent bucket: 0 points
 */
export function scorePredictionBucket(
  predicted: PredictionBucket,
  actual: PredictionBucket
): { points: number; outcome: "exact" | "adjacent" | "miss" } {
  if (predicted === actual) {
    return { points: 10, outcome: "exact" };
  }
  const predictedIdx = PREDICTION_BUCKETS.indexOf(predicted);
  const actualIdx = PREDICTION_BUCKETS.indexOf(actual);
  if (Math.abs(predictedIdx - actualIdx) === 1) {
    return { points: 3, outcome: "adjacent" };
  }
  return { points: 0, outcome: "miss" };
}

/**
 * An over is complete strictly after 6 legal balls.
 */
export function isOverComplete(legalBallsInOver: number): boolean {
  return legalBallsInOver >= 6;
}
