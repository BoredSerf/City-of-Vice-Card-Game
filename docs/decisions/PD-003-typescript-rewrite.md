# PD-003 — Rebuild the MVP in TypeScript

- **Proposed:** 2026-12-12, by the maintainer leading the rebuild
- **Disposition:** Merged by the product owner on 2026-12-14
  ([#104](https://github.com/BoredSerf/City-of-Vice-Card-Game/pull/104)). The
  application on `main` is this build, and PD-004 onward build on it

After a review of the OCaml-engine delivery, the maintainer built the MVP directly
in TypeScript and put it to the product owner, who merged it. The sections below
are kept as written for that proposal. [Since the merge](#since-the-merge) lists
what later decisions have changed.

The reasons for proposing it: the OCaml route passed its checks but had
integrated nothing since October, its verification runs took 34 to 63 minutes,
and its interface was far from the prototype's. The TypeScript build reproduces
the prototype's rules and look and verifies in under a minute.

## What would change

The MVP becomes one TypeScript application: a pure engine in `src/engine`, storage
in `src/app`, the interface in `src/ui`. This would replace the OCaml engine, the Melange
JavaScript boundary and the generated facade described in sections 3–5 of the
[MVP plan](../MVP_PLAN.md), and the fifteen-slice sequence in
[IMPLEMENTATION.md](../../IMPLEMENTATION.md). The product outcome, principles and
non-goals of the plan are unchanged: same game, same look, deterministic engine,
no backend, hosted and single-file builds.

Nothing from the OCaml branches is used. The maintainer closed that work's pull
requests on 2026-12-13; the branches are kept, so it can be reopened if the owner
prefers the earlier route.

## What is kept

- The prototype `index.html` at commit `4ccb19703d4af1a1c202d922b514a58a17d0e537`
  remains the behavior reference ([PD-001](PD-001-reference-and-crews.md)), with
  eight distinct crew bonuses.
- [PD-002](PD-002-public-command-boundary.md): invalid opening choices and
  repeated income collection are rejected without changing state, and ending a
  turn collects the next player's income.
- The prototype's tests and the 92 recorded scenarios still run unchanged.

Parity is checked directly rather than through transcribed expectations: the
prototype's rules engine is executed from `index.html` next to the TypeScript
engine, with the same shuffle, and every result and state must match.

## Behavior carried over from the prototype as it is

RD-002 to RD-006 and RD-008 to RD-012 in the
[rule decision register](../../tests/characterization/rule_decisions.json) are
still unresolved. Until the owner rules on them the application does what the
prototype does, including these points that look like candidates for a ruling:

- A Pipeline crew interception happens automatically; the player is not asked.
- A Fixer used on two targets with a complete Club Circuit can leave eight cards
  in hand.
- When a turn starts both over the resource limit and with a fourth legit
  business drawn, only the resource trim is asked for.
- The rival plans its funding at four-for-one even when it holds Hill Country,
  and never uses the Club Circuit second target or the Arts District trade.

## Deliberate differences from the prototype

These are meant as defect fixes, not rule changes. Each needs the owner's
confirmation along with the proposal itself.

1. **Resuming works.** The prototype saved the game but could not load it back
   (it checked for save version 6 while writing version 7). The application
   restores an unfinished game from the menu, which is what the prototype's own
   README describes. Prototype saves are not read; achievements are.
2. **A forced legit cash cannot freeze the game.** With three legit businesses
   and a full resource bank, drawing a fourth legit left the prototype's player
   with no available move. The player now cashes the card anyway and then trims
   back to the limit.
3. **The dead intercept panel is gone.** The prototype contained an interception
   prompt that nothing could open.
4. **Draw and Fixer limits are enforced by the engine.** The prototype enforced
   "no draw into a full hand" and "no Fixer buy with nowhere to put the card"
   only in the interface. The rival was already bound by both.
5. **A forced choice cannot be dismissed.** Closing a card or crew view during a
   trim, draw-discard or forced legit cash returns to that choice. The prototype
   hid it with no way back.
6. **Income is collected by hand only on the opening turn** (PD-002). After that
   it arrives when the rival hands the turn back, so the "Collect income" button
   appears once per game.

## Since the merge

The product owner has changed rules and the interface since 2026-12-14
(PD-004 to PD-011). Where this record and a later one disagree, the later one
holds. In particular:

- **Interception no longer exists** ([PD-011](PD-011-crew-bonus-revision.md)). The
  carried-over point about automatic Pipeline interception, difference 3 above and
  rule decision RD-006 have no subject any more. The crew is now The Rust Belt
  ([PD-009](PD-009-rust-belt.md)).
- **Operators have one target** ([PD-005](PD-005-club-circuit-cashing.md)). The
  carried-over point about a Fixer with two targets and rule decision RD-009 have
  no subject any more.
- **The distributor swap moved from Arts District to The Rust Belt**
  (PD-011), and the rival now uses it.
- **The application no longer matches the prototype everywhere.** The parity test
  compares the two only where the rules are unchanged; see the
  [README](../../README.md#check).
- **The six differences above went in with the merge.** None has been ruled on
  individually; the remaining open rule decisions are tracked in
  [issue #105](https://github.com/BoredSerf/City-of-Vice-Card-Game/issues/105).
