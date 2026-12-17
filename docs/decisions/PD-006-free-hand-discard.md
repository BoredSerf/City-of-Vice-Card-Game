# PD-006: Free hand discard

Requested by the product owner on December 17, 2026.

- During their normal action phase, a player may discard any card in their hand at no cost and for no resources, including when their hand or resource bank is full. The card goes into the ordinary discard pile.
- Discard is separate from Cash. It cannot discard an active card or bypass a required choice. Guided tutorial moves remain unchanged; Discard is available during free play.
- The TypeScript game and player-facing rules implement this change. The reference prototype and historical fixtures remain unchanged.

**Narrowed the same day (commit `bcd49bc`).** The discard is available only when
the hand is full, at seven cards. Otherwise the game refuses it with “You can only
discard when your hand is full.”, and the in-game rules say the same. The first
point above describes the earlier, wider version. This note was added by a
maintainer from the code, for the product owner to confirm or correct.
