import type { KilterGenBoard, KilterGenClimb, KilterGenInfo } from './types';

/**
 * The boards KilterGen v1 sets climbs on when /v1/info has not been read yet: the
 * Kilter Board Original (layout 1) with Bolt Ons and Screw Ons (sets 1 and 20), at
 * a size that contains KilterGen's 476 holds. Those holds are exactly size 10
 * ("12 x 12 with kickboard"); sizes 7 ("12 x 14") and 28 ("16 x 12") contain them.
 */
export const KILTERGEN_LAYOUT_ID = 1;
export const KILTERGEN_SET_IDS: readonly number[] = [1, 20];
export const KILTERGEN_SIZE_IDS: readonly number[] = [7, 10, 28];

/** The board fields Boardsesh carries on its board details (`BoardDetails`, `BoardCompatibilityTarget`). */
export type BoardseshBoardRef = {
  board_name: string;
  layout_id: number;
  size_id?: number | null;
  set_ids?: readonly number[] | null;
};

/**
 * The KilterGen board for a Boardsesh board, or null when KilterGen cannot set
 * climbs on it (offer no generate/complete button then). Pass the /v1/info answer
 * when you have it, so the server decides which sizes and sets it supports.
 */
export function kilterGenBoardFor(board: BoardseshBoardRef, info?: KilterGenInfo | null): KilterGenBoard | null {
  if (board.board_name !== 'kilter' || board.size_id == null) return null;
  const supported = info?.boards.find((b) => b.boardName === 'kilter' && b.layoutId === board.layout_id);
  const layoutOk = supported ? true : board.layout_id === KILTERGEN_LAYOUT_ID;
  const sizeIds = supported ? supported.sizes.map((s) => s.sizeId) : KILTERGEN_SIZE_IDS;
  const neededSets = supported ? supported.setIds : KILTERGEN_SET_IDS;
  const sets = board.set_ids ?? [];
  if (!layoutOk || !sizeIds.includes(board.size_id) || !neededSets.every((id) => sets.includes(id))) return null;
  return { boardName: 'kilter', layoutId: board.layout_id, sizeId: board.size_id, setIds: [...sets] };
}

/** The fields of Boardsesh's `SaveClimbInput` that a KilterGen climb fills. */
export type KilterGenSaveClimbFields = {
  boardType: 'kilter';
  layoutId: number;
  name: string;
  description: string | null;
  isDraft: boolean;
  frames: string;
  angle: number;
};

/**
 * `saveClimb` input for a generated climb. Ask KilterGen for the default
 * `roleCodes: 'boardsesh'` so the frames carry the role codes Boardsesh writes.
 */
export function toSaveClimbFields(
  climb: KilterGenClimb,
  options: { name: string; description?: string | null; isDraft?: boolean },
): KilterGenSaveClimbFields {
  return {
    boardType: 'kilter',
    layoutId: climb.board.layoutId,
    name: options.name,
    description: options.description ?? null,
    isDraft: options.isDraft ?? true,
    frames: climb.frames,
    angle: climb.angle,
  };
}
