import {
  KILTERGEN_API_VERSION,
  type KilterGenClimb,
  type KilterGenCompleteRequest,
  type KilterGenErrorBody,
  type KilterGenErrorCode,
  type KilterGenGenerateRequest,
  type KilterGenGradeRequest,
  type KilterGenInfo,
} from './types';

/** Seconds the server spends at most when the request names no `timeoutSeconds` (KilterGen's default). */
export const KILTERGEN_DEFAULT_SERVER_TIMEOUT_SECONDS = 30;
/** Extra time the client waits beyond the server's own limit, for the network and the answer. */
export const KILTERGEN_CLIENT_MARGIN_MS = 5_000;
/** Client limit for the quick routes (health, info). */
export const KILTERGEN_QUICK_TIMEOUT_MS = 5_000;

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type KilterGenClientOptions = {
  /** Server root, e.g. 'http://workstation.tailnet.ts.net:8000'. The client adds '/v1/...'. */
  baseUrl: string;
  /** Defaults to the global fetch. Inject one in tests or to add auth. */
  fetch?: FetchLike;
  /** Extra headers on every request. */
  headers?: Record<string, string>;
  /**
   * Client limit for generate and complete when the request sets `timeoutSeconds: null`
   * (the server then has no limit). Default 120 s.
   */
  unboundedTimeoutMs?: number;
};

/** A failed call. `code` is the server's error code, or a client one (`unreachable`, `client_timeout`, `bad_response`). */
export class KilterGenError extends Error {
  readonly code: KilterGenErrorCode;
  /** True when sending the same request again may succeed; the UI can offer "Try again". */
  readonly retryable: boolean;
  /** HTTP status, when the server answered. */
  readonly status: number | null;
  /** For `holds_out_of_range`: the holds KilterGen does not know. */
  readonly holdIds: number[] | null;

  constructor(
    code: KilterGenErrorCode,
    message: string,
    options: { retryable: boolean; status?: number | null; holdIds?: number[] | null; cause?: unknown },
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'KilterGenError';
    this.code = code;
    this.retryable = options.retryable;
    this.status = options.status ?? null;
    this.holdIds = options.holdIds ?? null;
  }
}

export type KilterGenClient = {
  /** True when the server answers /v1/health with the API version this client speaks. Never throws. */
  isAvailable(signal?: AbortSignal): Promise<boolean>;
  /** Boards, sizes, hold ids, angles, grades, limits and the model id. */
  info(signal?: AbortSignal): Promise<KilterGenInfo>;
  /** A new climb. */
  generate(request: KilterGenGenerateRequest, signal?: AbortSignal): Promise<KilterGenClimb>;
  /** The given frames filled in: their holds keep their states, new holds are added. */
  complete(request: KilterGenCompleteRequest, signal?: AbortSignal): Promise<KilterGenClimb>;
  /** KilterGen's grade and no-match probability for an existing climb. */
  grade(request: KilterGenGradeRequest, signal?: AbortSignal): Promise<KilterGenClimb>;
};

function isErrorBody(value: unknown): value is KilterGenErrorBody {
  if (typeof value !== 'object' || value === null || !('error' in value)) return false;
  const error = (value as { error: unknown }).error;
  return typeof error === 'object' && error !== null && typeof (error as { code?: unknown }).code === 'string';
}

function isClimb(value: unknown): value is KilterGenClimb {
  if (typeof value !== 'object' || value === null) return false;
  const climb = value as Partial<KilterGenClimb>;
  return (
    typeof climb.frames === 'string' &&
    typeof climb.angle === 'number' &&
    Array.isArray(climb.holds) &&
    typeof climb.grade === 'object' &&
    climb.grade !== null
  );
}

/** Client time limit for a sampling request: the server's own limit plus a margin. */
export function samplingTimeoutMs(request: KilterGenGenerateRequest, unboundedTimeoutMs: number): number {
  const server =
    request.timeoutSeconds === undefined ? KILTERGEN_DEFAULT_SERVER_TIMEOUT_SECONDS : request.timeoutSeconds;
  return server === null ? unboundedTimeoutMs : server * 1000 + KILTERGEN_CLIENT_MARGIN_MS;
}

export function createKilterGenClient(options: KilterGenClientOptions): KilterGenClient {
  const root = `${options.baseUrl.replace(/\/+$/, '')}/v${KILTERGEN_API_VERSION}`;
  const doFetch: FetchLike = options.fetch ?? ((input, init) => fetch(input, init));
  const unboundedTimeoutMs = options.unboundedTimeoutMs ?? 120_000;

  async function call<T>(
    path: string,
    init: { method: 'GET' | 'POST'; body?: unknown },
    timeoutMs: number,
    signal: AbortSignal | undefined,
    isValid: (value: unknown) => value is T,
  ): Promise<T> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort);
    try {
      let response: Response;
      try {
        response = await doFetch(`${root}${path}`, {
          method: init.method,
          headers: {
            Accept: 'application/json',
            ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
            ...options.headers,
          },
          body: init.body === undefined ? undefined : JSON.stringify(init.body),
          signal: controller.signal,
        });
      } catch (cause) {
        if (timedOut) {
          throw new KilterGenError(
            'client_timeout',
            `KilterGen did not answer within ${Math.round(timeoutMs / 1000)} s`,
            {
              retryable: true,
              cause,
            },
          );
        }
        if (signal?.aborted) throw cause;
        throw new KilterGenError('unreachable', 'Cannot reach the KilterGen server', { retryable: true, cause });
      }

      let body: unknown;
      try {
        body = await response.json();
      } catch (cause) {
        if (timedOut) {
          throw new KilterGenError(
            'client_timeout',
            `KilterGen did not answer within ${Math.round(timeoutMs / 1000)} s`,
            {
              retryable: true,
              cause,
            },
          );
        }
        throw new KilterGenError('bad_response', `KilterGen sent an unreadable answer (HTTP ${response.status})`, {
          retryable: response.status >= 500,
          status: response.status,
          cause,
        });
      }

      if (!response.ok) {
        if (isErrorBody(body)) {
          throw new KilterGenError(body.error.code, body.error.message, {
            retryable: body.error.retryable,
            status: response.status,
            holdIds: body.error.holdIds ?? null,
          });
        }
        throw new KilterGenError('bad_response', `KilterGen answered HTTP ${response.status}`, {
          retryable: response.status >= 500,
          status: response.status,
        });
      }
      if (!isValid(body)) {
        throw new KilterGenError('bad_response', 'KilterGen sent an answer this app does not understand', {
          retryable: false,
          status: response.status,
        });
      }
      return body;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  const isInfo = (value: unknown): value is KilterGenInfo =>
    typeof value === 'object' && value !== null && Array.isArray((value as KilterGenInfo).boards);
  const isHealth = (value: unknown): value is { status: string; apiVersion: string } =>
    typeof value === 'object' && value !== null && typeof (value as { status?: unknown }).status === 'string';

  return {
    async isAvailable(signal) {
      try {
        const health = await call('/health', { method: 'GET' }, KILTERGEN_QUICK_TIMEOUT_MS, signal, isHealth);
        return health.status === 'ok' && health.apiVersion === KILTERGEN_API_VERSION;
      } catch {
        return false;
      }
    },
    info(signal) {
      return call('/info', { method: 'GET' }, KILTERGEN_QUICK_TIMEOUT_MS, signal, isInfo);
    },
    generate(request, signal) {
      return call(
        '/generate',
        { method: 'POST', body: request },
        samplingTimeoutMs(request, unboundedTimeoutMs),
        signal,
        isClimb,
      );
    },
    complete(request, signal) {
      return call(
        '/complete',
        { method: 'POST', body: request },
        samplingTimeoutMs(request, unboundedTimeoutMs),
        signal,
        isClimb,
      );
    },
    grade(request, signal) {
      return call('/grade', { method: 'POST', body: request }, KILTERGEN_QUICK_TIMEOUT_MS * 2, signal, isClimb);
    },
  };
}
