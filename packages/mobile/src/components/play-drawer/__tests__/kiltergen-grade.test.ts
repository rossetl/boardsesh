import { describe, expect, it } from 'vitest';
import { summarizeGradeDistribution } from '../kiltergen-grade';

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
