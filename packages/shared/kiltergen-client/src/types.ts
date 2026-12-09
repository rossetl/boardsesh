/**
 * Wire types of the KilterGen API v1 (KilterGen repo: docs/api.md, `kiltergen.api.http`).
 *
 * KilterGen answers in Boardsesh's own formats: `frames` strings with Kilter role
 * codes, `HoldState` names, board/layout/size/set ids and difficulty ids labelled
 * like `BOULDER_GRADES`. Within v1 the server may add fields; never remove them.
 */

export const KILTERGEN_API_VERSION = '1';

export type KilterGenHoldState = 'STARTING' | 'HAND' | 'FINISH' | 'FOOT';

/** Which role codes the answer's frames use: Boardsesh's Kilter codes 42-45 (default) or the Original's 12-15. */
export type KilterGenRoleCodes = 'boardsesh' | 'original';

export type KilterGenBoard = {
  boardName: 'kilter';
  layoutId: number;
  sizeId: number;
  setIds: number[];
};

export type KilterGenGenerateRequest = {
  /** 0..70 in steps of 5. Default 40. */
  angle?: number;
  /** Difficulty id (18), V grade ('V4'), Font grade ('6b') or label ('6b/V4'). Null lets the model choose. */
  grade?: number | string | null;
  /** Exact number of HAND holds, 0..15. Null lets the model choose. */
  handHolds?: number | null;
  /** Defaults to the Kilter Original, size 10, sets 1 and 20. */
  board?: Partial<KilterGenBoard>;
  /** Climbs sampled to choose from, 1..32. Default 8. More is slower and usually better. */
  candidates?: number;
  /** Non-negative. Null draws one; the answer returns it so the climb can be reproduced. */
  seed?: number | null;
  /** Server-side time limit. Default 30. Null waits as long as sampling takes. */
  timeoutSeconds?: number | null;
  roleCodes?: KilterGenRoleCodes;
};

export type KilterGenCompleteRequest = KilterGenGenerateRequest & {
  /** The holds set so far. Their states are kept and new holds are added. */
  frames: string;
};

export type KilterGenGradeRequest = {
  frames: string;
  angle?: number;
  board?: Partial<KilterGenBoard>;
  roleCodes?: KilterGenRoleCodes;
};

export type KilterGenGrade = {
  /** Expected difficulty id, e.g. 20.63. Same scale as Aurora's and the Boardsesh grade's averages. */
  difficulty: number;
  /** Rounded difficulty id, 10..33. */
  difficultyId: number;
  /** '6c+/V5', the format of Boardsesh's `difficulty` strings. */
  name: string;
  vGrade: string;
  fontGrade: string;
  distribution: { difficultyId: number; probability: number }[];
};

export type KilterGenClimb = {
  board: KilterGenBoard;
  angle: number;
  frames: string;
  holds: { holdId: number; state: KilterGenHoldState }[];
  grade: KilterGenGrade;
  noMatchProbability: number | null;
  /**
   * True when KilterGen's grader trained on this set of holds' crowd grade, so its grade partly repeats the
   * crowd's; null when the server can't tell. Absent from servers older than this field.
   */
  trainedOn?: boolean | null;
  /** Null for /v1/grade. */
  seed: number | null;
  /** `id` changes whenever a model file changes. */
  model: { name: string; version: string; id: string };
};

export type KilterGenInfo = {
  apiVersion: string;
  model: { name: string; version: string; id: string };
  capabilities: string[];
  boards: {
    boardName: 'kilter';
    layoutId: number;
    layoutName: string;
    sizes: { sizeId: number; name: string }[];
    defaultSizeId: number;
    setIds: number[];
    holdIds: number[];
  }[];
  angles: number[];
  grades: { difficultyId: number; fontGrade: string; vGrade: string; name: string }[];
  states: KilterGenHoldState[];
  roleCodes: Record<KilterGenRoleCodes, Record<KilterGenHoldState, number>>;
  defaultRoleCodes: KilterGenRoleCodes;
  limits: { maxCandidates: number; defaultCandidates: number; maxHandHolds: number; defaultTimeoutSeconds: number };
};

/** Error codes the server sends. */
export type KilterGenServerErrorCode =
  | 'invalid_request'
  | 'unsupported_board'
  | 'invalid_angle'
  | 'invalid_grade'
  | 'invalid_frames'
  | 'holds_out_of_range'
  | 'no_matching_grade'
  | 'no_valid_climb'
  | 'timeout'
  | 'model_unavailable'
  | 'internal_error';

/** Error codes the client adds: no answer, no answer in time, or an answer it cannot read. */
export type KilterGenClientErrorCode = 'unreachable' | 'client_timeout' | 'bad_response';

export type KilterGenErrorCode = KilterGenServerErrorCode | KilterGenClientErrorCode;

export type KilterGenErrorBody = {
  error: { code: KilterGenServerErrorCode; message: string; retryable: boolean; holdIds?: number[] };
};
