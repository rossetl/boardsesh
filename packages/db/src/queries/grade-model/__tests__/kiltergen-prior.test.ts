import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { computePosteriorGrade } from '../blend';
import { CONFIDENCE } from '../constants';
import {
  KILTERGEN_PRIOR_TAU_E_SQUARED as TE,
  KILTERGEN_PRIOR_TAU_U_SQUARED as TU,
  kilterGenPriorDetailed,
  parseKilterGenPriorLine,
} from '../kiltergen-prior';
import type { ClimbAngleObservation, GradeCoefficients } from '../types';

const coefficients: GradeCoefficients = {
  coeffVersion: 'test',
  echoFraction: { kilter: 0.8 },
  sigmaWithin: { kilter: { 'v0-2': 0.8, 'v3-5': 0.8, 'v6-8': 0.8, 'v9+': 0.8 } },
  tauSquared: { kilter: { 'v0-2': 0.25, 'v3-5': 0.25, 'v6-8': 0.25, 'v9+': 0.25 } },
  angleOffset: { kilter: { all: { 20: -1.0, 40: 0.0, 50: 1.0 } } },
  boardOffset: { kilter: { offset: -1.0, sd: 0.4, users: 50, looMaxDelta: 0.1 } },
  raterModel: {},
  behaviorModel: {},
  bridgeReadiness: {},
};

function observation(partial: Partial<ClimbAngleObservation>): ClimbAngleObservation {
  return {
    boardType: 'kilter',
    climbUuid: 'climb-1',
    angle: 40,
    difficultyAverage: null,
    displayDifficulty: null,
    ascensionistCount: 0,
    ...partial,
  };
}

const nEff = (count: number) => Math.max(1, count * 0.2);

void describe('kilterGenPriorDetailed', () => {
  void test('no prior on the target → null (cross-angle prior stays in charge)', () => {
    assert.equal(kilterGenPriorDetailed(observation({}), [], 0.8, nEff), null);
  });

  void test('no climbed sibling → KilterGen with its full variance', () => {
    const result = kilterGenPriorDetailed(observation({ kilterGenPrior: 20 }), [], 0.8, nEff);
    assert.equal(result?.mean, 20);
    assert.ok(Math.abs((result?.variance ?? 0) - (TU + TE)) < 1e-12);
    assert.equal(result?.siblings, 0);
  });

  void test('a sibling the model misjudged pulls the prior by the shrunk shared error', () => {
    const sibling = observation({ angle: 50, kilterGenPrior: 22, difficultyAverage: 24, ascensionistCount: 100 });
    const result = kilterGenPriorDetailed(observation({ kilterGenPrior: 20 }), [sibling], 0.8, nEff);
    const v = TE + 0.64 / 20;
    const precision = 1 / TU + 1 / v;
    assert.ok(Math.abs((result?.mean ?? 0) - (20 + 2 / v / precision)) < 1e-12);
    assert.ok(Math.abs((result?.variance ?? 0) - (1 / precision + TE)) < 1e-12);
    assert.ok((result?.mean ?? 0) > 20 && (result?.mean ?? 0) < 22, 'partial correction, never the full residual');
  });

  void test('siblings without a KilterGen prior or a crowd mean are ignored', () => {
    const siblings = [
      observation({ angle: 50, difficultyAverage: 24, ascensionistCount: 100 }),
      observation({ angle: 20, kilterGenPrior: 18 }),
    ];
    assert.equal(kilterGenPriorDetailed(observation({ kilterGenPrior: 20 }), siblings, 0.8, nEff)?.siblings, 0);
  });
});

void describe('computePosteriorGrade with a KilterGen prior', () => {
  void test('an unclimbed climb gets a provisional KilterGen grade instead of the setter number', () => {
    const result = computePosteriorGrade(observation({ kilterGenPrior: 21, displayDifficulty: 18 }), [], coefficients);
    assert.equal(result.localGrade, 21);
    assert.equal(result.universalGrade, 20);
    assert.equal(result.confidence, CONFIDENCE.provisional);
    assert.ok(Math.abs((result.postSd ?? 0) - Math.sqrt(TU + TE)) < 1e-12);
  });

  void test('blends with the crowd by the normal–normal rule', () => {
    const target = observation({ kilterGenPrior: 20, difficultyAverage: 22, ascensionistCount: 5 });
    const result = computePosteriorGrade(target, [], coefficients);
    const se2 = 0.64 / 1; // n_eff = 5·(1−0.8) = 1
    const v0 = TU + TE;
    assert.ok(Math.abs((result.localGrade ?? 0) - (v0 * 22 + se2 * 20) / (v0 + se2)) < 1e-12);
  });

  void test('replaces the cross-angle prior when the target has a KilterGen prior', () => {
    const sibling = observation({ angle: 50, difficultyAverage: 25, ascensionistCount: 100 });
    const withoutKg = computePosteriorGrade(observation({}), [sibling], coefficients);
    assert.equal(withoutKg.localGrade, 24); // cross-angle: 25 − 1 (surface)
    const withKg = computePosteriorGrade(observation({ kilterGenPrior: 20 }), [sibling], coefficients);
    assert.equal(withKg.localGrade, 20); // sibling has no KilterGen prior, so no correction
  });

  void test('still never moves an established crowd by more than the no-shock bound', () => {
    const target = observation({ kilterGenPrior: 30, difficultyAverage: 18, ascensionistCount: 200 });
    const result = computePosteriorGrade(target, [], coefficients);
    assert.ok(result.localGrade !== null && Math.abs(result.localGrade - 18) <= 1.0);
  });
});

void describe('parseKilterGenPriorLine', () => {
  void test('reads a record, skips other boards, flags bad lines', () => {
    assert.deepEqual(parseKilterGenPriorLine('{"climbUuid":"a","angle":40,"prior":20.5,"board":"kilter"}', 'kilter'), {
      status: 'ok',
      key: 'a\u000040',
      prior: 20.5,
    });
    assert.deepEqual(parseKilterGenPriorLine('{"climbUuid":"a","angle":40,"prior":20,"board":"tension"}', 'kilter'), {
      status: 'skip',
    });
    assert.deepEqual(parseKilterGenPriorLine('{"climbUuid":"a","angle":40}', 'kilter'), { status: 'malformed' });
    assert.deepEqual(parseKilterGenPriorLine('not json', 'kilter'), { status: 'malformed' });
  });
});
