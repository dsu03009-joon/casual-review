// Points per cell and per team.

export const POINTS = { full: 2, cardOnly: 1, hintPenalty: 1, crossBonus: 2 };

export function cellPoints({ hasReasonStep, reasonCorrect, hintUsed }) {
  const base = !hasReasonStep || reasonCorrect ? POINTS.full : POINTS.cardOnly;
  return Math.max(0, base - (hintUsed ? POINTS.hintPenalty : 0));
}

export function teamScore(team, settings) {
  const blanks = settings?.blanks ?? {};
  let score = 0;
  for (const [nodeId, cell] of Object.entries(team?.cells ?? {})) {
    if (blanks[nodeId]) score += cell.points;
  }
  for (const x of Object.values(team?.cross ?? {})) {
    if (x.done && x.correct) score += POINTS.crossBonus;
  }
  return score;
}
