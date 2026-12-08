import { kilterGenBoardFor, type KilterGenBoard } from '@boardsesh/kiltergen-client';
import type { CreateClimbBoard } from './use-create-climb-screen';

/**
 * The KilterGen server the editor talks to, or null when KilterGen is off.
 *
 * Set only at bundle time (`EXPO_PUBLIC_KILTERGEN_URL`, e.g. by KilterGen's
 * `scripts/boardsesh-dev.sh`), so store builds, which never set it, never show
 * the KilterGen actions. See docs/integrations/kiltergen.md.
 */
export function kilterGenServerUrl(value: string | undefined = process.env.EXPO_PUBLIC_KILTERGEN_URL): string | null {
  return value && /^https?:\/\/\S+$/.test(value) ? value : null;
}

/** The KilterGen board for the editor's board, or null when KilterGen cannot set climbs on it. */
export function kilterGenBoardForEditor(board: CreateClimbBoard): KilterGenBoard | null {
  return kilterGenBoardFor({
    board_name: board.boardName,
    layout_id: board.layoutId,
    size_id: board.sizeId,
    set_ids: board.setIds
      .split(',')
      .map((id) => Number(id))
      .filter((id) => Number.isInteger(id)),
  });
}

/** One grade KilterGen can aim for, as the AI panel lists it. */
export type KilterGenGradeChoice = { difficultyId: number; name: string };

/** What the AI panel's selectors offer: the server's grades and angles, and its hand-hold limit. */
export type KilterGenOptions = {
  grades: KilterGenGradeChoice[];
  angles: number[];
  minHandHolds: number;
  maxHandHolds: number;
};

/** Used until (or unless) the server's /v1/info answers: no grade list, Kilter's 0-70° in 5° steps. */
export const FALLBACK_KILTERGEN_OPTIONS: KilterGenOptions = {
  grades: [],
  angles: Array.from({ length: 15 }, (_, i) => i * 5),
  minHandHolds: 2,
  maxHandHolds: 15,
};

/** The angle in `angles` nearest to `angle` (the editor's working angle may be one KilterGen doesn't list). */
export function nearestAngle(angles: readonly number[], angle: number): number {
  if (angles.length === 0) return angle;
  return angles.reduce((best, a) => (Math.abs(a - angle) < Math.abs(best - angle) ? a : best), angles[0]);
}

/** One bar of the predicted grade distribution. `share` is the bar's height relative to the tallest bar. */
export type GradeBar = { difficultyId: number; label: string; probability: number; share: number; top: boolean };

/**
 * The predicted grade distribution as bars, trimmed to the grades that carry
 * probability: every grade from the first to the last one at `floor` or above.
 * 24 grades don't fit across a phone with readable labels, and the tails are
 * zeros anyway. `labelFor` names a difficulty id (the Font grade, say).
 */
export function gradeBars(
  distribution: readonly { difficultyId: number; probability: number }[],
  labelFor: (difficultyId: number) => string,
  floor = 0.01,
): GradeBar[] {
  const sorted = [...distribution].sort((a, b) => a.difficultyId - b.difficultyId);
  const kept = sorted.map((d) => d.probability >= floor);
  const first = kept.indexOf(true);
  const last = kept.lastIndexOf(true);
  if (first < 0) return [];
  const window = sorted.slice(first, last + 1);
  const max = Math.max(...window.map((d) => d.probability));
  return window.map((d) => ({
    difficultyId: d.difficultyId,
    label: labelFor(d.difficultyId),
    probability: d.probability,
    share: max > 0 ? d.probability / max : 0,
    top: d.probability === max,
  }));
}

/**
 * The hand-hold count typed in the AI panel: digits only, empty for any. `value`
 * is what to send (clamped into [min, max] when `final`, i.e. when the field is
 * left; left alone while typing, so "1" on the way to "12" isn't bumped to 2).
 */
export function parseHandHolds(
  text: string,
  min: number,
  max: number,
  final: boolean,
): { text: string; value: number | null } {
  const digits = text.replace(/\D/g, '').slice(0, 2);
  if (digits === '') return { text: '', value: null };
  const n = Number(digits);
  if (final) {
    const clamped = Math.min(max, Math.max(min, n));
    return { text: String(clamped), value: clamped };
  }
  return { text: digits, value: n >= min && n <= max ? n : null };
}
