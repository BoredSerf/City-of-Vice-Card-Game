# PD-011: Crew bonus revision and the legit business win condition

Recorded by a maintainer on December 17, 2026, from commit `9902a8b`
(December 15, 2026). The product owner made these changes without a decision
record. This note describes what the game does so the record is complete, for the
product owner to confirm or correct.

- **The Burbs.** Before: draw a card when you collect income. Now: activate
  operators for free; using an ability still costs.
- **Pipeline**, since renamed The Rust Belt ([PD-009](PD-009-rust-belt.md)).
  Before: intercept a rival operator by paying its activation cost. Now: once per
  turn, swap one of your active distributors with one of the rival’s and pay both
  cards’ activation costs. Interception no longer exists.
- **Arts District.** Before: the distributor swap that The Rust Belt now has.
  Now: play distributors without the slot limit that legit businesses raise.
- **Winning by expansion** needs 12 active businesses including 3 active legit
  businesses. Before, 12 active businesses were enough. Under the normal slot
  limit 12 businesses already meant 3 legit businesses, so this matters once Arts
  District lifts the limit. The practice match keeps its own goal
  ([PD-004](PD-004-three-color-tutorial.md)).
- Club Circuit changed the next day; see
  [PD-005](PD-005-club-circuit-cashing.md).
- The rival uses the revised bonuses: free operator activation, the swap, and the
  lifted slot limit.
- The reference prototype and its historical fixtures are unchanged. The parity
  test stops comparing a game once a revised bonus is in play, and the revised
  rules have direct tests in `tests/engine/engine.test.ts`.
- Rule decisions RD-006 (interception consent) and RD-009 (two Ruffian targets
  in one crew) no longer have a subject.
