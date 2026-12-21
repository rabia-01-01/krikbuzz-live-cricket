export type AskIntent =
  | "top_scorer"
  | "team_total"
  | "wickets"
  | "current_over"
  | "last_ball"
  | "unsupported";

export function detectAskIntent(question: string): AskIntent {
  const q = question.toLowerCase();
  if (/(will win|tomorrow|predict who wins|weather|umpire|crowd|salary|history|career|next year)/.test(q)) {
    return "unsupported";
  }
  if (/(top scorer|highest scorer|most runs|leading run|best batter|who scored the most)/.test(q)) {
    return "top_scorer";
  }
  if (/(last ball|latest ball|previous ball|what happened in the last|recent delivery)/.test(q)) {
    return "last_ball";
  }
  if (/(how many wickets|wickets fallen|wickets down|wicket count)/.test(q)) {
    return "wickets";
  }
  if (/(what over|current over|overs bowled|how many overs)/.test(q)) {
    return "current_over";
  }
  if (/(score|how many runs|total runs|team total|run rate|current score)/.test(q)) {
    return "team_total";
  }
  return "unsupported";
}
