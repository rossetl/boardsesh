import { useCallback, useMemo, useRef, useState } from 'react';
import { createKilterGenClient, KilterGenError, type KilterGenClimb } from '@boardsesh/kiltergen-client';
import { kilterGenBoardForEditor, kilterGenServerUrl } from './kiltergen-editor';
import type { CreateClimbBoard } from './use-create-climb-screen';

type Translate = (key: string, params?: Record<string, number | string>) => string;
type Notify = (message: string, variant: 'success' | 'error' | 'info') => void;

type KilterGenEditor = {
  frameCount: number;
  generateFramesString: () => string;
  loadFramesString: (frames: string) => void;
};

export type KilterGenActions = {
  /** Whether to offer the actions: a server is configured, the board is supported, the climb is one frame. */
  available: boolean;
  busy: boolean;
  generate: () => void;
  complete: () => void;
};

/**
 * Generate a climb, or complete the one being set, with KilterGen, and load it
 * into the editor. `t` is the `climbs` namespace; `notify` shows a toast.
 */
export function useKilterGen(
  board: CreateClimbBoard,
  editor: KilterGenEditor,
  t: Translate,
  notify: Notify,
): KilterGenActions {
  const url = kilterGenServerUrl();
  const client = useMemo(() => (url ? createKilterGenClient({ baseUrl: url }) : null), [url]);
  const target = useMemo(
    () => (client ? kilterGenBoardForEditor(board) : null),
    [client, board.boardName, board.layoutId, board.sizeId, board.setIds],
  );
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const { generateFramesString, loadFramesString } = editor;

  const run = useCallback(
    async (mode: 'generate' | 'complete') => {
      if (!client || !target || busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      notify(t('mobile.create.kilterGen.working'), 'info');
      try {
        const request = { angle: board.angle, board: target };
        const climb: KilterGenClimb =
          mode === 'generate'
            ? await client.generate(request)
            : await client.complete({ ...request, frames: generateFramesString() });
        loadFramesString(climb.frames);
        notify(t('mobile.create.kilterGen.result', { grade: climb.grade.name, angle: climb.angle }), 'success');
      } catch (error) {
        const unreachable =
          error instanceof KilterGenError && (error.code === 'unreachable' || error.code === 'client_timeout');
        notify(
          unreachable
            ? t('mobile.create.kilterGen.unreachable')
            : t('mobile.create.kilterGen.failed', { message: error instanceof Error ? error.message : String(error) }),
          'error',
        );
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [client, target, board.angle, generateFramesString, loadFramesString, notify, t],
  );

  const generate = useCallback(() => void run('generate'), [run]);
  const complete = useCallback(() => void run('complete'), [run]);
  const available = target !== null && editor.frameCount === 1;
  return useMemo(() => ({ available, busy, generate, complete }), [available, busy, generate, complete]);
}
