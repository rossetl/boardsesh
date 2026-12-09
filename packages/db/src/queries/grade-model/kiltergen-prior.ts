import type { ClimbAngleObservation } from './types';

/**
 * KilterGen as the prior of the blend (Kilter Original only).
 *
 * KilterGen predicts a climb's crowd grade from its holds and angle. Its errors at two angles of the same
 * climb are correlated (the model misjudges the climb, not just the angle), so the climb's other angles are
 * not a second, independent prior: they estimate KilterGen's error on this climb. Random-effects model:
 *
 *   θ_a = KG_a + u + e_a,   u ~ N(0, τu²) shared by the climb's angles,   e_a ~ N(0, τe²) per angle
 *   r_s = x̄_s − KG_s,       Var(r_s | u) = v_s = τe² + σ²/n_eff(s)        for each climbed sibling s
 *
 *   û = Σ(r_s/v_s) / (1/τu² + Σ 1/v_s),   Var(u | siblings) = 1 / (1/τu² + Σ 1/v_s)
 *   μ0 = KG_a + û,                          V0 = Var(u | siblings) + τe²
 *
 * With no climbed sibling this is KG_a with V0 = τu² + τe². μ0, V0 then go through the usual normal–normal
 * blend with the target angle's own crowd mean (computePosteriorGrade).
 *
 * τu² and τe² were fitted on KilterGen's validation split against Boardsesh crowd means (KilterGen repo,
 * scripts/boardsesh_prior/backtest.py, Dec 2026): τu² is the covariance of the residuals at two angles of
 * the same climb, τe² the rest of the residual variance after the crowd's own noise. On the held-out test
 * split this prior cut the error of the current cross-angle prior by about 13% where siblings exist, and
 * gives a prior where none exists today.
 *
 * Priors are only supplied for climbs KilterGen did not train on (the export leaves its training labels out):
 * for those a KilterGen prediction partly memorises the crowd mean, and blending it in would count the crowd
 * twice. Rows without a prior keep the cross-angle prior.
 */
export const KILTERGEN_PRIOR_TAU_U_SQUARED = 0.27;
export const KILTERGEN_PRIOR_TAU_E_SQUARED = 0.98;

export interface KilterGenPriorEstimate {
  mean: number;
  variance: number;
  /** Climbed siblings whose residual corrected the prior. */
  siblings: number;
}

/**
 * KilterGen prior for one climb+angle, corrected by the residuals of the climb's other climbed angles.
 * `effectiveN` and `sigma` are the blend's own (echo-discounted count, within-climb SD). Returns null when the
 * target has no KilterGen prior.
 */
export function kilterGenPriorDetailed(
  target: ClimbAngleObservation,
  siblings: readonly ClimbAngleObservation[],
  sigma: number,
  effectiveN: (ascensionistCount: number) => number,
): KilterGenPriorEstimate | null {
  if (target.kilterGenPrior == null || !Number.isFinite(target.kilterGenPrior)) return null;
  let precision = 1 / KILTERGEN_PRIOR_TAU_U_SQUARED;
  let weighted = 0;
  let used = 0;
  for (const sibling of siblings) {
    if (sibling.angle === target.angle) continue;
    if (sibling.kilterGenPrior == null || !Number.isFinite(sibling.kilterGenPrior)) continue;
    if (sibling.difficultyAverage === null || sibling.ascensionistCount <= 0) continue;
    const nEff = effectiveN(sibling.ascensionistCount);
    if (nEff <= 0) continue;
    const v = KILTERGEN_PRIOR_TAU_E_SQUARED + (sigma * sigma) / nEff;
    weighted += (sibling.difficultyAverage - sibling.kilterGenPrior) / v;
    precision += 1 / v;
    used += 1;
  }
  return {
    mean: target.kilterGenPrior + weighted / precision,
    variance: 1 / precision + KILTERGEN_PRIOR_TAU_E_SQUARED,
    siblings: used,
  };
}

export type KilterGenPriorLineResult = { status: 'ok'; key: string; prior: number } | { status: 'skip' | 'malformed' };

/**
 * Parse one JSONL record `{climbUuid, angle, prior, board?}` of a KilterGen prior file (KilterGen repo,
 * scripts/boardsesh_prior/export_priors.py). Same key as the content prior map.
 */
export function parseKilterGenPriorLine(line: string, boardType: string): KilterGenPriorLineResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return { status: 'malformed' };
  }
  if (typeof parsed !== 'object' || parsed === null) return { status: 'malformed' };
  const { climbUuid, angle, prior, board } = parsed as Record<string, unknown>;
  if (typeof climbUuid !== 'string' || climbUuid.length === 0) return { status: 'malformed' };
  if (typeof angle !== 'number' || !Number.isFinite(angle)) return { status: 'malformed' };
  if (typeof prior !== 'number' || !Number.isFinite(prior)) return { status: 'malformed' };
  if (typeof board === 'string' && board !== boardType) return { status: 'skip' };
  return { status: 'ok', key: `${climbUuid}\u0000${angle}`, prior };
}
