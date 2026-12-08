# KilterGen

[KilterGen](https://github.com/rossetl/KilterGen) generates, completes and grades Kilter Board Original climbs
with trained models. It runs as its own HTTP server (Python and PyTorch), for now on a workstation reached over
Tailscale. Boardsesh talks to it through `@boardsesh/kiltergen-client` (`packages/shared/kiltergen-client`), a
pure-TS client with no dependencies that works on web and mobile.

Status: the client package exists. The editor action that uses it is not built yet.

## Contract

KilterGen API v1, reference in KilterGen's `docs/api.md`. It speaks Boardsesh's formats, so nothing needs
converting:

- `frames` strings. KilterGen reads every Kilter role code and writes Boardsesh's canonical Kilter codes 42-45
  (`STATE_TO_PRIMARY_CODE.kilter`).
- Hold states `STARTING`, `HAND`, `FINISH`, `FOOT`.
- Boards are named with `boardName`, `layoutId`, `sizeId` and `setIds`. KilterGen's 476 holds are exactly layout 1,
  size 10 ("12 x 12 with kickboard"). Sizes 7 and 28 contain them. It needs both sets, 1 and 20.
- Grades are difficulty ids labelled like `BOULDER_GRADES` (`"6c+/V5"`). Targets can be ids, V grades or Font
  grades.

Routes: `GET /v1/health`, `GET /v1/info`, `POST /v1/generate`, `POST /v1/complete`, `POST /v1/grade`. Within v1 the
server only adds fields; a breaking change moves to `/v2`.

## Using the client

```ts
import { createKilterGenClient, kilterGenBoardFor, KilterGenError, toSaveClimbFields } from '@boardsesh/kiltergen-client';

const kg = createKilterGenClient({ baseUrl: 'http://workstation.tailnet.ts.net:8000' });
const board = kilterGenBoardFor(boardDetails, await kg.info()); // null: hide the KilterGen actions
const climb = await kg.generate({ angle, grade: 'V5', board });
// climb.frames goes wherever a Boardsesh climb's frames go: renderer, Bluetooth, saveClimb
await kg.complete({ frames: currentFrames, angle, board }); // fill in the climb being set
const fields = toSaveClimbFields(climb, { name }); // SaveClimbInput fields, as a draft
```

Every failure is a `KilterGenError` with:

- `code`: the server's codes (`no_matching_grade`, `holds_out_of_range`, ...), or `unreachable`,
  `client_timeout` and `bad_response` from the client.
- `retryable`: offer "Try again" when true.
- `holdIds`: filled for `holds_out_of_range`.

The client waits for the request's `timeoutSeconds` (server default 30 s) plus 5 s. `isAvailable()` never throws, so
the app can check the server before showing the actions. A caller's `AbortSignal` cancels a request and rethrows the
abort unchanged.

## Running KilterGen

On the workstation, from the KilterGen repo:

```bash
uv run --extra app kiltergen-api --host 0.0.0.0 --port 8000   # trained models
uv run --extra app kiltergen-api --host 0.0.0.0 --mock        # rule-based stand-in, no models: for client work
```

## Next steps

1. An editor action (mobile first) to generate or complete with KilterGen, behind a feature flag. It needs a setting
   for the server URL.
2. Check on a real board that the LEDs match the generated holds and that Bluetooth sends them.
