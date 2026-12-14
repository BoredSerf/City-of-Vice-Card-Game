# PD-003 — Proposal: rebuild the MVP in TypeScript

- **Proposed:** 2026-12-12
- **Proposed by:** Maintainer leading the rebuild
- **Disposition:** Proposed. Awaiting the product owner's decision

This is not yet an owner decision. After a review of the OCaml-engine delivery,
the maintainer built the MVP directly in TypeScript and is putting it to the
product owner as the new direction. Until the owner accepts it, the accepted
[MVP plan](../MVP_PLAN.md), [PD-001](PD-001-reference-and-crews.md) and
[PD-002](PD-002-public-command-boundary.md) remain the authority, and nothing
here should be read as approved.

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
