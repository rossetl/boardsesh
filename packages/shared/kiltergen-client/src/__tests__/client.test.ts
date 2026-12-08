import { describe, expect, it, vi } from 'vite-plus/test';
import {
  createKilterGenClient,
  KilterGenError,
  kilterGenBoardFor,
  samplingTimeoutMs,
  toSaveClimbFields,
  type KilterGenClimb,
  type KilterGenInfo,
} from '../index';

// An answer of KilterGen's /v1/generate (trimmed distribution), as the server sends it.
const CLIMB: KilterGenClimb = {
  board: { boardName: 'kilter', layoutId: 1, sizeId: 10, setIds: [1, 20] },
  angle: 40,
  frames: 'p1147r42p1164r42p1201r43p1202r43p1270r43p1324r43p1371r43p1392r44p1468r45p1470r45',
  holds: [
    { holdId: 1147, state: 'STARTING' },
    { holdId: 1164, state: 'STARTING' },
  ],
  grade: {
    difficulty: 20.631,
    difficultyId: 21,
    name: '6c+/V5',
    vGrade: 'V5',
    fontGrade: '6c+',
    distribution: [{ difficultyId: 10, probability: 0.00054 }],
  },
  noMatchProbability: 0.1326,
  seed: 3,
  model: { name: 'kiltergen', version: '0.1.0', id: 'e6429d750fc6' },
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function clientWith(answer: (url: string, init?: RequestInit) => Promise<Response>) {
  const fetch = vi.fn(answer);
  return { fetch, client: createKilterGenClient({ baseUrl: 'http://kg.test:8000/', fetch }) };
}

describe('createKilterGenClient', () => {
  it('posts the request to /v1/generate and returns the climb', async () => {
    const { fetch, client } = clientWith(async () => json(200, CLIMB));
    const climb = await client.generate({ angle: 40, grade: 'V5', seed: 3 });
    expect(climb).toEqual(CLIMB);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('http://kg.test:8000/v1/generate');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(init?.body as string)).toEqual({ angle: 40, grade: 'V5', seed: 3 });
  });

  it('sends frames to /v1/complete and /v1/grade', async () => {
    const { fetch, client } = clientWith(async () => json(200, CLIMB));
    await client.complete({ frames: 'p1147r42', angle: 30 });
    await client.grade({ frames: CLIMB.frames, angle: 50 });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      'http://kg.test:8000/v1/complete',
      'http://kg.test:8000/v1/grade',
    ]);
  });

  it('turns the server error body into a KilterGenError', async () => {
    const { client } = clientWith(async () =>
      json(422, {
        error: {
          code: 'holds_out_of_range',
          message: '1 hold(s) are not on the board: 1',
          retryable: false,
          holdIds: [1],
        },
      }),
    );
    const error = await client.grade({ frames: 'p1r12', angle: 40 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(KilterGenError);
    expect(error).toMatchObject({ code: 'holds_out_of_range', retryable: false, status: 422, holdIds: [1] });
  });

  it('marks sampling failures as retryable', async () => {
    const { client } = clientWith(async () =>
      json(422, { error: { code: 'no_matching_grade', message: 'try again', retryable: true } }),
    );
    await expect(client.generate({ grade: 'V12' })).rejects.toMatchObject({
      code: 'no_matching_grade',
      retryable: true,
    });
  });

  it('reports an unreachable server', async () => {
    const { client } = clientWith(async () => {
      throw new TypeError('Network request failed');
    });
    await expect(client.generate({})).rejects.toMatchObject({ code: 'unreachable', retryable: true, status: null });
  });

  it('reports answers it cannot read', async () => {
    const html = clientWith(async () => new Response('<html>', { status: 502 }));
    await expect(html.client.generate({})).rejects.toMatchObject({
      code: 'bad_response',
      retryable: true,
      status: 502,
    });
    const wrongShape = clientWith(async () => json(200, { frames: 3 }));
    await expect(wrongShape.client.generate({})).rejects.toMatchObject({ code: 'bad_response', retryable: false });
  });

  it('gives up after its own time limit', async () => {
    vi.useFakeTimers();
    try {
      const { client } = clientWith(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
          }),
      );
      const pending = client.generate({ timeoutSeconds: 1 }).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(6_000);
      expect(await pending).toMatchObject({ code: 'client_timeout', retryable: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it('passes the caller abort through unchanged', async () => {
    const { client } = clientWith(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        }),
    );
    const controller = new AbortController();
    const pending = client.generate({}, controller.signal).catch((e: unknown) => e);
    controller.abort();
    const error = await pending;
    expect(error).not.toBeInstanceOf(KilterGenError);
    expect((error as DOMException).name).toBe('AbortError');
  });

  it('checks availability without throwing', async () => {
    expect(await clientWith(async () => json(200, { status: 'ok', apiVersion: '1' })).client.isAvailable()).toBe(true);
    expect(await clientWith(async () => json(200, { status: 'ok', apiVersion: '2' })).client.isAvailable()).toBe(false);
    expect(
      await clientWith(async () => {
        throw new TypeError('down');
      }).client.isAvailable(),
    ).toBe(false);
  });
});

describe('samplingTimeoutMs', () => {
  it('waits for the server limit plus a margin', () => {
    expect(samplingTimeoutMs({}, 120_000)).toBe(35_000);
    expect(samplingTimeoutMs({ timeoutSeconds: 10 }, 120_000)).toBe(15_000);
    expect(samplingTimeoutMs({ timeoutSeconds: null }, 120_000)).toBe(120_000);
  });
});

describe('kilterGenBoardFor', () => {
  const original = { board_name: 'kilter', layout_id: 1, size_id: 10, set_ids: [1, 20] };

  it('accepts the Kilter Original sizes that contain the 12 x 12 holds, with both sets', () => {
    expect(kilterGenBoardFor(original)).toEqual({ boardName: 'kilter', layoutId: 1, sizeId: 10, setIds: [1, 20] });
    expect(kilterGenBoardFor({ ...original, size_id: 7 })?.sizeId).toBe(7);
    expect(kilterGenBoardFor({ ...original, size_id: 28 })?.sizeId).toBe(28);
  });

  it('rejects other boards, layouts, sizes and single sets', () => {
    expect(kilterGenBoardFor({ ...original, board_name: 'tension' })).toBeNull();
    expect(kilterGenBoardFor({ ...original, layout_id: 8 })).toBeNull();
    expect(kilterGenBoardFor({ ...original, size_id: 27 })).toBeNull();
    expect(kilterGenBoardFor({ ...original, set_ids: [1] })).toBeNull();
    expect(kilterGenBoardFor({ ...original, size_id: null })).toBeNull();
  });

  it('follows the server info when given', () => {
    const info = {
      boards: [
        { boardName: 'kilter', layoutId: 1, sizes: [{ sizeId: 27, name: '12 x 12 without kickboard' }], setIds: [1] },
      ],
    } as unknown as KilterGenInfo;
    expect(kilterGenBoardFor({ ...original, size_id: 27, set_ids: [1] }, info)?.sizeId).toBe(27);
    expect(kilterGenBoardFor(original, info)).toBeNull();
  });
});

describe('toSaveClimbFields', () => {
  it('fills saveClimb from a generated climb as a draft', () => {
    expect(toSaveClimbFields(CLIMB, { name: 'KilterGen V5' })).toEqual({
      boardType: 'kilter',
      layoutId: 1,
      name: 'KilterGen V5',
      description: null,
      isDraft: true,
      frames: CLIMB.frames,
      angle: 40,
    });
  });
});
