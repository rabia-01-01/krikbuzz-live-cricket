export interface DeliveryForScore {
  runsBatter: number;
  runsExtras: number;
  totalRuns: number;
  extraType: string | null;
  isLegal: boolean;
  isWicket: boolean;
  over: number;
  ballInOver: number;
}

export interface InningsScore {
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: string;
  runRateNumeric: number;
  completedOvers: number;
  currentOverNumber: number;
  ballsInCurrentOver: number;
}

/**
 * Formats integer legal-ball count into standard cricket overs notation.
 * Example: 9 legal balls -> "1.3". Never uses floating-point overs as source of truth.
 */
export function formatOvers(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  const completedOvers = Math.floor(safeBalls / 6);
  const remainder = safeBalls % 6;
  return `${completedOvers}.${remainder}`;
}

/**
 * Formats run rate from total runs and integer legal balls.
 * Returns "0.00" when zero legal balls have been bowled.
 */
export function calculateRunRate(runs: number, legalBalls: number): { value: number; formatted: string } {
  if (legalBalls <= 0) {
    return { value: 0, formatted: "0.00" };
  }
  const value = runs / (legalBalls / 6);
  return {
    value: Math.round(value * 100) / 100,
    formatted: value.toFixed(2)
  };
}

/**
 * Calculates required run rate to reach target within totalLegalBalls.
 */
export function calculateRequiredRunRate(
  target: number,
  currentRuns: number,
  legalBallsBowled: number,
  totalInningsLegalBalls: number
): string | null {
  const remainingBalls = totalInningsLegalBalls - legalBallsBowled;
  const remainingRuns = Math.max(0, target - currentRuns);
  if (remainingBalls <= 0) return null;
  if (remainingRuns === 0) return "0.00";
  return (remainingRuns / (remainingBalls / 6)).toFixed(2);
}

/**
 * Authoritatively aggregates innings score from persisted deliveries.
 */
export function computeInningsScore(deliveries: readonly DeliveryForScore[]): InningsScore {
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;

  for (const ball of deliveries) {
    runs += ball.totalRuns;
    if (ball.isWicket) {
      wickets += 1;
    }
    if (ball.isLegal) {
      legalBalls += 1;
    }
  }

  const completedOvers = Math.floor(legalBalls / 6);
  const ballsInCurrentOver = legalBalls % 6;
  const rr = calculateRunRate(runs, legalBalls);

  return {
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: rr.formatted,
    runRateNumeric: rr.value,
    completedOvers,
    currentOverNumber: completedOvers + 1,
    ballsInCurrentOver
  };
}

export function formatScoreShort(runs: number, wickets: number): string {
  return `${runs}/${wickets}`;
}
