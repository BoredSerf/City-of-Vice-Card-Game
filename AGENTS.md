# City of Vice

City of Vice is a browser-based 36-card game for one human player against a
heuristic rival. The application is all TypeScript: a pure rules engine in
`src/engine`, storage in `src/app`, and the browser interface in `src/ui`
([PD-003](docs/decisions/PD-003-typescript-rewrite.md)). The original prototype is
the self-contained `index.html`, kept unchanged as the behavior reference.

## Project contents

| Path | Purpose |
| --- | --- |
| [`README.md`](README.md) | Product overview; how to run, build and check the application. |
| [`docs/MVP_PLAN.md`](docs/MVP_PLAN.md) | Authoritative MVP scope, architecture, acceptance criteria, non-goals, and future delivery tracks. |
| [`IMPLEMENTATION.md`](IMPLEMENTATION.md) | Superseded slice roadmap of the earlier OCaml approach, kept as a record. |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Human and agent workflow for prototype changes, baselines, deltas, and review. |
| [`index.html`](index.html) | Existing playable prototype and behavioral parity reference. |

Read the documents above before changing the application. Run `npm run verify`
before proposing a change, and route any rule conflict or material scope change to
the project owner rather than resolving it by assumption.

## When someone requests a product change

Rules, card data and game behavior are the product owner's to decide. Explain the
impact in plain language and record an accepted change under `docs/decisions/`.
Do not edit `index.html`: the parity tests execute it as the reference, so a
behavior change belongs in `src/` with the tests that pin it, and an intended
difference from the prototype must be written down, not left implicit.
