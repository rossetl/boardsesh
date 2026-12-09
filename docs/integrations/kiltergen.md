# KilterGen

[KilterGen](https://github.com/rossetl/KilterGen) generates, completes and grades Kilter Board Original climbs
with trained models. It runs as its own HTTP server (Python and PyTorch), for now on a workstation reached over
Tailscale. Boardsesh talks to it through `@boardsesh/kiltergen-client` (`packages/shared/kiltergen-client`), a
pure-TS client with no dependencies that works on web and mobile.

Status: the climb editor has an AI mode. An "AI" button next to the ⋯ menu opens it
(`packages/mobile/src/components/create-climb/KilterGenPanel.tsx`, state in `use-kiltergen.ts`). The board stays
on top, and the panel under it replaces the form:

- Generate and Complete. Complete keeps the holds on the board and adds new ones.
- The target grade, picked from a popup menu (or Any); a stepper for the angle KilterGen sets for; and the number of
  hand holds, typed in a box (empty for any). The
  angle starts at the editor's working angle. The grades, angles and limits come from `/v1/info`.
- The grade distribution KilterGen's grader predicts for the climb on the board, with its expected grade and the
  chance it's a no-match climb. It updates as holds are painted (`/v1/grade`, debounced) and when the angle changes.

The AI button shows only when:

- the bundle was built with `EXPO_PUBLIC_KILTERGEN_URL` set to a KilterGen server. Store builds never set it.
- the board is a supported Kilter Original.
- the climb is a single frame.

A generated or completed climb replaces the climb being set, as one undoable load. A toast shows the predicted grade.

The play drawer's Boardsesh grade section also gets a "KilterGen estimate" line
(`packages/mobile/src/components/play-drawer/KilterGenGradeEstimate.tsx`). It grades the climb from its holds
with `/v1/grade` at the drawer's angle and shows the expected grade, the central 80% of the predicted distribution
and the no-match chance. It's on Kilter's own scale, like the crowd's grade, not the cross-board one, and it feeds
nothing: it is a separate estimate to compare against the Boardsesh grade. Same conditions as the AI mode, plus
the `boardsesh-grade` feature flag the section itself needs (Settings > Developer > Feature Flags in a dev build).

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
uv run --extra app kiltergen-api --host 0.0.0.0 --port 8100   # trained models
uv run --extra app kiltergen-api --host 0.0.0.0 --mock        # rule-based stand-in, no models: for client work
```

KilterGen's `scripts/boardsesh-dev.sh` starts both servers: the KilterGen API on port 8100, and this repo's Metro
with `EXPO_PUBLIC_KILTERGEN_URL` set. It also prints the address to enter in the Boardsesh Dev app.

## KilterGen as the prior of the Boardsesh grade

The nightly grade job can use KilterGen's prediction as the prior of the Kilter blend, corrected by the climb's
other angles (docs/data/boardsesh-grade.md, "KilterGen prior"). To recompute the dev database's grades with it:

```bash
# in the KilterGen repo: grade every Kilter Original climb-angle of the dev database (about 4 minutes on a GPU)
uv run --extra app python scripts/boardsesh_prior/export_priors.py runs/kiltergen-priors.jsonl
# here, in packages/db
DATABASE_URL=postgresql://postgres:password@localhost:5432/main npx tsx scripts/refresh-climb-grades.ts \
  --allow-empty-backtest --fallback-kilter-offset=-1.0 \
  --kiltergen-prior-file=$HOME/Documents/KilterGen/runs/kiltergen-priors.jsonl
```

`--fallback-kilter-offset` keeps universal grades in a dev database, which lacks the shared Kilter/Tension users
the offset is fitted on. The run refits all coefficients from the dev data, so grades on other boards move a
little too. The app reads grades from the backend, so it shows them only when it talks to the local backend
(the browser app via `vp run dev:mobile:web`), not the production one.

## Next steps

1. A grade picker for the KilterGen rows. They currently let the model choose the grade.
2. Check on a real board that the LEDs match the generated holds and that Bluetooth sends them.
3. The browser version of the app needs the local stack (`vp run dev:mobile:web`, Docker). The production servers
   only accept browser pages from boardsesh.com origins.
