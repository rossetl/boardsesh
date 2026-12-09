import { describe, expect, it } from 'vitest';
import {
  blendKilterGenWithCrowd,
  KILTERGEN_BLEND,
  kilterGenBias,
  summarizeGradeDistribution,
} from '../kiltergen-grade';

describe('summarizeGradeDistribution', () => {
  it('gives the mean, the spread and the central 80% of the probability', () => {
    const s = summarizeGradeDistribution([
      { difficultyId: 18, probability: 0.05 },
      { difficultyId: 16, probability: 0.1 },
      { difficultyId: 17, probability: 0.6 },
      { difficultyId: 19, probability: 0.25 },
      { difficultyId: 15, probability: 0 },
    ]);
    expect(s?.mean).toBeCloseTo(17.45);
    expect(s?.sd).toBeCloseTo(Math.sqrt(0.1 * 1.45 ** 2 + 0.6 * 0.45 ** 2 + 0.05 * 0.55 ** 2 + 0.25 * 1.55 ** 2));
    // 16 alone holds the bottom 10%; 19 crosses 90%.
    expect(s).toMatchObject({ low: 16, high: 19 });
  });

  it('collapses to one grade when one grade holds the probability', () => {
    expect(summarizeGradeDistribution([{ difficultyId: 20, probability: 1 }])).toEqual({
      mean: 20,
      sd: 0,
      low: 20,
      high: 20,
    });
  });

  it('is null without probability', () => {
    expect(summarizeGradeDistribution([])).toBeNull();
    expect(summarizeGradeDistribution([{ difficultyId: 20, probability: 0 }])).toBeNull();
  });
});

describe('blendKilterGenWithCrowd', () => {
  const { tauUSquared: TU, tauESquared: TE, sigmaWithin: S } = KILTERGEN_BLEND;

  it('is KilterGen (bias-corrected) with its full spread when nothing has been climbed', () => {
    const b = blendKilterGenWithCrowd(40, [{ angle: 40, kilterGen: 20, crowdMean: null, ascents: 0 }]);
    expect(b?.grade).toBeCloseTo(20 + kilterGenBias(20), 10);
    expect(b?.sd).toBeCloseTo(Math.sqrt(TU + TE), 10);
    expect(b?.siblings).toBe(0);
  });

  it('lets a climbed sibling correct KilterGen, then blends with the crowd at this angle', () => {
    const evidence = [
      { angle: 40, kilterGen: 20, crowdMean: 22, ascents: 10 },
      { angle: 50, kilterGen: 22, crowdMean: 24, ascents: 100 },
    ];
    const b = blendKilterGenWithCrowd(40, evidence)!;
    const v = TE + (S * S) / (100 * 0.15);
    const precision = 1 / TU + 1 / v;
    const mu0 = 20 + kilterGenBias(20) + (24 - 22 - kilterGenBias(22)) / v / precision;
    const v0 = 1 / precision + TE;
    const se2 = (S * S) / (10 * 0.15);
    expect(b.grade).toBeCloseTo((v0 * 22 + se2 * mu0) / (v0 + se2), 10);
    expect(b.siblings).toBe(1);
    expect(b.ascents).toBe(10);
  });

  it('never moves an established crowd by more than a grade', () => {
    const b = blendKilterGenWithCrowd(40, [{ angle: 40, kilterGen: 30, crowdMean: 18, ascents: 500 }]);
    expect(Math.abs(b!.grade - 18)).toBeLessThanOrEqual(1);
  });

  it('needs KilterGen at the target angle', () => {
    expect(blendKilterGenWithCrowd(40, [{ angle: 40, kilterGen: null, crowdMean: 18, ascents: 5 }])).toBeNull();
  });
});
