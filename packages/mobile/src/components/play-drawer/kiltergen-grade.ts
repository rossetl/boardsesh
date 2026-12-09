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

/**
 * KilterGen + crowd: the Boardsesh blend with KilterGen as its prior, computed
 * on the device as a second, experimental estimate next to the Boardsesh grade
 * (which keeps its own cross-angle prior). Same model as the server's
 * `kiltergen-prior.ts` in packages/db: KilterGen's error is shared by a climb's
 * angles (random effect u, variance τu²) plus a per-angle part (τe²), so the
 * other climbed angles correct KilterGen, and the result is blended with this
 * angle's crowd mean by the normal–normal rule. Constants: the grade model's
 * defaults for σ and λ, and τu², τe² and KilterGen's per-band bias fitted on
 * KilterGen's validation split (docs/integrations/kiltergen.md).
 */
export const KILTERGEN_BLEND = {
  sigmaWithin: 0.9,
  echoFraction: 0.85,
  tauUSquared: 0.27,
  tauESquared: 0.98,
  /** A prior never moves a crowd of this many ascents by more than `noShockMaxMove`. */
  noShockMinAscents: 50,
  noShockMaxMove: 1,
} as const;

/** KilterGen minus crowd, by KilterGen's own band (validation split). */
export function kilterGenBias(prediction: number): number {
  if (prediction < 16) return -0.087;
  if (prediction < 22) return 0.097;
  return 0.11;
}

export type AngleEvidence = {
  angle: number;
  /** KilterGen's expected difficulty at this angle, before bias correction. */
  kilterGen: number | null;
  /** Crowd mean difficulty and its ascent count, when the angle has been climbed. */
  crowdMean: number | null;
  ascents: number;
};

export type KilterGenBlend = {
  /** Posterior difficulty (fractional) and its standard deviation. */
  grade: number;
  sd: number;
  /** Climbed other angles that corrected KilterGen. */
  siblings: number;
  /** Ascents at this angle that went into the blend. */
  ascents: number;
};

function effectiveN(ascents: number): number {
  return ascents <= 0 ? 0 : Math.max(1, ascents * (1 - KILTERGEN_BLEND.echoFraction));
}

/** The blend at `angle`, or null without a KilterGen prediction there. */
export function blendKilterGenWithCrowd(angle: number, evidence: readonly AngleEvidence[]): KilterGenBlend | null {
  const { sigmaWithin: sigma, tauUSquared, tauESquared, noShockMinAscents, noShockMaxMove } = KILTERGEN_BLEND;
  const target = evidence.find((e) => e.angle === angle);
  if (!target || target.kilterGen === null || !Number.isFinite(target.kilterGen)) return null;
  const prior = (e: AngleEvidence) => e.kilterGen! + kilterGenBias(e.kilterGen!);

  let precision = 1 / tauUSquared;
  let weighted = 0;
  let siblings = 0;
  for (const e of evidence) {
    if (e.angle === angle || e.kilterGen === null || e.crowdMean === null) continue;
    const nEff = effectiveN(e.ascents);
    if (nEff <= 0) continue;
    const v = tauESquared + (sigma * sigma) / nEff;
    weighted += (e.crowdMean - prior(e)) / v;
    precision += 1 / v;
    siblings += 1;
  }
  const mu0 = prior(target) + weighted / precision;
  const v0 = 1 / precision + tauESquared;

  const nEff = target.crowdMean === null ? 0 : effectiveN(target.ascents);
  if (nEff <= 0) return { grade: mu0, sd: Math.sqrt(v0), siblings, ascents: 0 };
  const se2 = (sigma * sigma) / nEff;
  const crowd = target.crowdMean!;
  let grade = (v0 * crowd + se2 * mu0) / (v0 + se2);
  if (target.ascents >= noShockMinAscents) {
    grade = Math.min(crowd + noShockMaxMove, Math.max(crowd - noShockMaxMove, grade));
  }
  return { grade, sd: Math.sqrt((v0 * se2) / (v0 + se2)), siblings, ascents: target.ascents };
}
