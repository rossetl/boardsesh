import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createKilterGenClient,
  KilterGenError,
  type KilterGenClimb,
  type KilterGenGrade,
} from '@boardsesh/kiltergen-client';
import {
  FALLBACK_KILTERGEN_OPTIONS,
  kilterGenBoardForEditor,
  kilterGenServerUrl,
  nearestAngle,
  type KilterGenOptions,
} from './kiltergen-editor';
import type { CreateClimbBoard } from './use-create-climb-screen';

type Translate = (key: string, params?: Record<string, number | string>) => string;
type Notify = (message: string, variant: 'success' | 'error' | 'info') => void;

type KilterGenEditor = {
  frameCount: number;
  /** The current frame's holds as a frames string; changes whenever a hold is painted. */
  currentFramesString: string;
  generateFramesString: () => string;
  loadFramesString: (frames: string) => void;
};

/** What KilterGen asks for: a target grade (null lets the model pick), an angle, a hand-hold count (null = any). */
export type KilterGenSettings = { grade: number | null; angle: number; handHolds: number | null };

/** KilterGen's grade prediction for the climb on the board, at `angle`. */
export type KilterGenEstimate = { grade: KilterGenGrade; noMatchProbability: number | null; angle: number };

export type KilterGenActions = {
  /** Whether to offer the AI mode: a server is configured, the board is supported, the climb is one frame. */
  available: boolean;
  /** The editor's AI mode: the panel with KilterGen's controls replaces the form under the board. */
  active: boolean;
  setActive: (active: boolean) => void;
  busy: boolean;
  settings: KilterGenSettings;
  setGrade: (grade: number | null) => void;
  setAngle: (angle: number) => void;
  setHandHolds: (handHolds: number | null) => void;
  options: KilterGenOptions;
  /** The grade prediction for the holds on the board, kept current while the AI mode is open. */
  estimate: KilterGenEstimate | null;
  estimating: boolean;
  generate: () => void;
  complete: () => void;
};

const ESTIMATE_DELAY_MS = 400;

function errorMessage(error: unknown, t: Translate): string {
  const unreachable =
    error instanceof KilterGenError && (error.code === 'unreachable' || error.code === 'client_timeout');
  return unreachable
    ? t('mobile.create.kilterGen.unreachable')
    : t('mobile.create.kilterGen.failed', { message: error instanceof Error ? error.message : String(error) });
}

/**
 * KilterGen in the climb editor: the AI mode's settings, generate / complete
 * (the climb is loaded into the editor as one undoable load) and the grade
 * prediction for the climb on the board. `t` is the `climbs` namespace;
 * `notify` shows a toast.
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
  const available = target !== null && editor.frameCount === 1;
  const [activeRequested, setActive] = useState(false);
  const active = available && activeRequested;

  const [options, setOptions] = useState<KilterGenOptions>(FALLBACK_KILTERGEN_OPTIONS);
  const [settings, setSettings] = useState<KilterGenSettings>(() => ({
    grade: null,
    angle: nearestAngle(FALLBACK_KILTERGEN_OPTIONS.angles, board.angle),
    handHolds: null,
  }));

  // The server's grades, angles and limits, once, when the AI mode first opens.
  const infoLoaded = useRef(false);
  useEffect(() => {
    if (!client || !active || infoLoaded.current) return;
    infoLoaded.current = true;
    const abort = new AbortController();
    client
      .info(abort.signal)
      .then((info) => {
        const next: KilterGenOptions = {
          grades: info.grades.map((g) => ({ difficultyId: g.difficultyId, name: g.name })),
          angles: info.angles.length > 0 ? [...info.angles].sort((a, b) => a - b) : FALLBACK_KILTERGEN_OPTIONS.angles,
          minHandHolds: FALLBACK_KILTERGEN_OPTIONS.minHandHolds,
          maxHandHolds: info.limits.maxHandHolds,
        };
        setOptions(next);
        setSettings((s) => ({ ...s, angle: nearestAngle(next.angles, s.angle) }));
      })
      .catch(() => {
        infoLoaded.current = false;
      });
    return () => abort.abort();
  }, [client, active]);

  // Follow the editor's working angle when it changes.
  useEffect(() => {
    setSettings((s) => ({ ...s, angle: nearestAngle(options.angles, board.angle) }));
  }, [board.angle, options.angles]);

  const setGrade = useCallback((grade: number | null) => setSettings((s) => ({ ...s, grade })), []);
  const setAngle = useCallback((angle: number) => setSettings((s) => ({ ...s, angle })), []);
  const setHandHolds = useCallback((handHolds: number | null) => setSettings((s) => ({ ...s, handHolds })), []);

  const [estimate, setEstimate] = useState<KilterGenEstimate | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const { generateFramesString, loadFramesString, currentFramesString } = editor;
  // Frames (at an angle) whose estimate is already shown, so loading KilterGen's own climb doesn't re-grade it.
  const estimatedKey = useRef<string | null>(null);

  // Re-grade the board's climb while the AI mode is open: after each edit (debounced) and on an angle change.
  useEffect(() => {
    if (!client || !target || !active || busy) return;
    const frames = generateFramesString();
    if (!frames) {
      estimatedKey.current = null;
      setEstimate(null);
      return;
    }
    const key = `${settings.angle}|${frames}`;
    if (estimatedKey.current === key) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      setEstimating(true);
      client
        .grade({ frames, angle: settings.angle, board: target }, abort.signal)
        .then((climb) => {
          estimatedKey.current = key;
          setEstimate({ grade: climb.grade, noMatchProbability: climb.noMatchProbability, angle: climb.angle });
        })
        .catch(() => {
          // A climb KilterGen can't read (say, holds off its board) simply has no estimate.
          if (!abort.signal.aborted) setEstimate(null);
        })
        .finally(() => {
          if (!abort.signal.aborted) setEstimating(false);
        });
    }, ESTIMATE_DELAY_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [client, target, active, busy, settings.angle, currentFramesString, generateFramesString]);

  const run = useCallback(
    async (mode: 'generate' | 'complete') => {
      if (!client || !target || busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      notify(t('mobile.create.kilterGen.working'), 'info');
      try {
        const request = {
          angle: settings.angle,
          board: target,
          grade: settings.grade,
          handHolds: settings.handHolds,
        };
        const climb: KilterGenClimb =
          mode === 'generate'
            ? await client.generate(request)
            : await client.complete({ ...request, frames: generateFramesString() });
        loadFramesString(climb.frames);
        setEstimate({ grade: climb.grade, noMatchProbability: climb.noMatchProbability, angle: climb.angle });
        notify(t('mobile.create.kilterGen.result', { grade: climb.grade.name, angle: climb.angle }), 'success');
      } catch (error) {
        notify(errorMessage(error, t), 'error');
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [client, target, settings, generateFramesString, loadFramesString, notify, t],
  );

  const generate = useCallback(() => void run('generate'), [run]);
  const complete = useCallback(() => void run('complete'), [run]);
  return useMemo(
    () => ({
      available,
      active,
      setActive,
      busy,
      settings,
      setGrade,
      setAngle,
      setHandHolds,
      options,
      estimate,
      estimating,
      generate,
      complete,
    }),
    [
      available,
      active,
      busy,
      settings,
      setGrade,
      setAngle,
      setHandHolds,
      options,
      estimate,
      estimating,
      generate,
      complete,
    ],
  );
}
