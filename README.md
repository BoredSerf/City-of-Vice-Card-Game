# City of Vice

A 36-card browser game: one human player against a heuristic rival. This is the
base game, not the expansion.

The game is a small all-TypeScript application: a pure rules engine, a rival AI
that only sees what a player could see, and a browser interface with the
prototype's look. It needs no backend, account, network access or API key.
[PD-003](docs/decisions/PD-003-typescript-rewrite.md) records the rebuild and what
it carried over from the prototype. Rule and interface decisions made since are
PD-004 onward in [`docs/decisions/`](docs/decisions/).

## Play

```bash
npm ci
npm run dev
```

Open the address Vite prints. Choose **New game**, then an opening distributor.
Rules and achievements are on the main menu. An unfinished game is saved in the
browser and can be resumed from the menu after a reload; starting a new game
replaces it. Achievements and the win streak are kept separately.

**Tutorial** on the main menu starts a short guided practice match with three
resource colors. It is not saved and does not count toward achievements or the
win streak. The **Layout** switch chooses between the phone-first board and the
wide board.

## Build

```bash
npm run build
```

- `dist/` — static site for any web host (relative paths, so it works from a
  subdirectory such as GitHub Pages).
- `dist-standalone/index.html` — the whole game in one file. Open it straight
  from disk or send it to a playtester.

Both are generated; edit the sources, not the output.

## Publishing

Every push to `main` that passes the checks publishes `dist/` to GitHub Pages
(the `publish` job in `.github/workflows/verify.yml`). This relies on the
repository's Pages source being **GitHub Actions** under Settings → Pages, which
it is. If that is ever switched back, the job is skipped and the run says why.

## Check

```bash
npm run verify
```

Runs formatting, type-checking, the engine and interface tests, the original
prototype tests, both builds, and a real-browser smoke test of each build. The
browser test needs Chromium once: `npx playwright install chromium`.

| Command | What it covers |
| --- | --- |
| `npm test` | Engine, save, achievement and interface tests (Vitest). |
| `npm run test:prototype` | The prototype's own tests and recorded scenarios. |
| `npm run test:e2e` | Plays the built game in Chromium, hosted and standalone. |
| `npm run typecheck` | Strict TypeScript; the engine also compiles without the DOM. |

`tests/engine/parity.test.ts` loads the prototype's rules engine out of
`index.html` and plays seeded games through it and the TypeScript engine side by
side, comparing every result and the full state after every action. The rules
have since been changed on purpose (PD-005, PD-006, PD-009, PD-011), so a game is
compared only until one of the revised crew bonuses comes into play, and the
recorded prototype scenarios that assert a replaced rule are left out. The
revised rules have their own tests in `tests/engine/engine.test.ts`. Set
`PARITY_GAMES=3000` for a longer run.

## Layout

| Path | Purpose |
| --- | --- |
| `src/engine/` | Rules, cards, seeded shuffle, rival AI, save validation. No DOM, storage, timers or network. |
| `src/app/` | Saved sessions and achievements (browser storage). |
| `src/ui/` | Rendering, input and artwork. Talks to the engine only through commands. |
| `web/` | The page shell and entry point Vite builds from, and card art served only by the hosted build. |
| `scripts/` | The single-file build, and a helper that regenerates phone card previews. |
| `tests/engine`, `tests/app`, `tests/ui`, `tests/e2e` | Tests for the application. |
| `index.html` | The original prototype, kept unchanged as the reference for rules that have not been revised. |
| `tests/*.cjs`, `tests/characterization/` | The prototype's tests and recorded scenarios. |
| `docs/` | Decisions, the MVP plan and the prototype baseline records. |

## How the engine is used

```ts
import { apply, newGame, rivalStep } from "./src/engine/index.ts";

const dealt = newGame(seed, openingDistributorId); // { ok, state } or { ok: false, error }
const next = apply(dealt.state, 0, { type: "collect_income" });
```

`apply(state, side, command)` never changes the state it is given. It returns a
new state, or a plain-language reason the command was refused. The same seed and
the same commands always produce the same game, and a state is plain JSON, so a
save is just the state. The rival chooses its commands from a redacted view
(`viewFor`) that leaves out the player's hand and the order of the draw pile, and
submits them through the same `apply`.

No open-source license is assigned.
