/**
 * KilterGen's grade for a climb in the play drawer's Boardsesh grade section:
 * a separate, experimental estimate from the holds alone, next to the crowd's
 * and the Boardsesh grade. Developer builds with EXPO_PUBLIC_KILTERGEN_URL only.
 * See docs/integrations/kiltergen.md.
 */

export type GradeDistributionSummary = {
  /** Expected difficulty id (fractional). */
  mean: number;
  /** Standard deviation, in difficulty ids. */
  sd: number;
  /** The difficulty ids bounding the central `coverage` of the probability. */
  low: number;
  high: number;
};

/**
 * Mean, spread and central interval of a predicted grade distribution. `low`
 * and `high` are the grades where the cumulative probability first reaches
 * (1 − coverage)/2 and (1 + coverage)/2. Null for an empty or all-zero one.
 */
export function summarizeGradeDistribution(
  distribution: readonly { difficultyId: number; probability: number }[],
  coverage = 0.8,
): GradeDistributionSummary | null {
  const sorted = [...distribution].sort((a, b) => a.difficultyId - b.difficultyId);
  const total = sorted.reduce((sum, d) => sum + Math.max(0, d.probability), 0);
  if (!(total > 0)) return null;
  const p = sorted.map((d) => ({ id: d.difficultyId, p: Math.max(0, d.probability) / total }));
  const mean = p.reduce((sum, d) => sum + d.id * d.p, 0);
  const sd = Math.sqrt(p.reduce((sum, d) => sum + d.p * (d.id - mean) ** 2, 0));
  const tail = (1 - coverage) / 2;
  let cumulative = 0;
  let low: number | null = null;
  let high = p[p.length - 1].id;
  for (const d of p) {
    cumulative += d.p;
    if (low === null && cumulative >= tail - 1e-9) low = d.id;
    if (cumulative >= 1 - tail - 1e-9) {
      high = d.id;
      break;
    }
  }
  return { mean, sd, low: low ?? p[0].id, high };
}
