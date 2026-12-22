export interface SummaryDelivery {
  seq: number;
  innings: number;
  over: number;
  ballInOver: number;
  runsBatter: number;
  totalRuns: number;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: string | null;
}

export interface InningsHighlight {
  text: string;
  source: string;
}

/**
 * Generates up to 3 strictly fact-checkable highlights from committed innings deliveries.
 * Returns fewer than 3 when fewer meaningful facts exist — never invents highlights.
 */
export function buildInningsHighlights(deliveries: readonly SummaryDelivery[]): InningsHighlight[] {
  if (deliveries.length === 0) return [];

  const highlights: InningsHighlight[] = [];
  let totalRuns = 0;
  let wickets = 0;
  let legalBalls = 0;
  let biggestHit: SummaryDelivery | null = null;
  let lastWicket: SummaryDelivery | null = null;

  for (const ball of deliveries) {
    totalRuns += ball.totalRuns;
    if (ball.isWicket) {
      wickets += 1;
      lastWicket = ball;
    }
    if (ball.isLegal) {
      legalBalls += 1;
    }
    if (ball.runsBatter >= 4 && (!biggestHit || ball.runsBatter > biggestHit.runsBatter)) {
      biggestHit = ball;
    }
  }

  // Highlight 1: Authoritative innings total
  const overs = `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
  highlights.push({
    text: `Innings total: ${totalRuns}/${wickets} in ${overs} overs.`,
    source: `aggregate:${deliveries.length}_deliveries`
  });

  // Highlight 2: Highest boundary struck (only if a 4 or 6 occurred)
  if (biggestHit) {
    highlights.push({
      text: `Biggest boundary: ${biggestHit.runsBatter} runs off delivery ${Math.max(0, biggestHit.over - 1)}.${biggestHit.ballInOver}.`,
      source: `ball:seq:${biggestHit.seq}`
    });
  }

  // Highlight 3: Most recent wicket (only if a wicket fell)
  if (lastWicket) {
    const how = lastWicket.wicketType ? lastWicket.wicketType.replace(/_/g, " ") : "out";
    highlights.push({
      text: `Key wicket: ${how} at ${Math.max(0, lastWicket.over - 1)}.${lastWicket.ballInOver}.`,
      source: `ball:seq:${lastWicket.seq}`
    });
  }

  return highlights.slice(0, 3);
}
