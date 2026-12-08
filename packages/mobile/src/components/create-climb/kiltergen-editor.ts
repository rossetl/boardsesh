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
