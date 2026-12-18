/** Starting positions shared by the regression records. */
import { CREW_NAMES, COLORS, card, crewMembers, newGame, validateGame } from "../../src/engine/index.ts";
import type { GameState } from "../../src/engine/index.ts";

/**
 * A legal position in which each side already holds a complete crew, so every
 * crew bonus is in play from the first move instead of only late in some games.
 * Built from a normal deal by moving cards between zones; the save validator
 * must accept the result.
 */
export function crewPosition(seed: number, yourCrew: string, rivalCrew: string): GameState {
  const yours = crewMembers(yourCrew).map((c) => c.id);
  const theirs = crewMembers(rivalCrew).map((c) => c.id);
  if (!yours.length || !theirs.length || yourCrew === rivalCrew) throw new Error("Need two different crews");
  const dealt = newGame(seed, yours[0] as number);
  if (!dealt.ok) throw new Error(dealt.error);
  const s = structuredClone(dealt.state);
  const placed = new Set([...yours, ...theirs]);
  const displaced = s.players.flatMap((p) => p.active).filter((id) => !placed.has(id));
  const without = (ids: number[]) => ids.filter((id) => !placed.has(id));
  s.players.forEach((p, who) => {
    p.hand = without(p.hand);
    p.suspended = without(p.suspended);
    p.active = who === 0 ? yours : theirs;
    for (const color of COLORS) p.res[color] = 1;
  });
  // The draw pile's top is its last element, so displaced starters go to the bottom.
  s.deck = [...displaced, ...without(s.deck)];
  s.discard = without(s.discard);
  // Each side also holds a legit business and an operator, which several bonuses act on.
  for (const p of s.players)
    for (const type of ["legit", "operator"] as const) {
      if (p.hand.some((id) => card(id).type === type)) continue;
      const at = s.deck.findIndex((id) => card(id).type === type);
      if (at >= 0) p.hand.push(...s.deck.splice(at, 1));
    }
  const valid = validateGame(JSON.parse(JSON.stringify(s)));
  if (!valid) throw new Error(`crewPosition(${seed}, ${yourCrew}, ${rivalCrew}) is not a valid save`);
  return valid;
}

/** Every crew for you, each against a few different rival crews. */
export function crewPositions(perCrew: number, firstSeed: number): { seed: number; state: GameState }[] {
  return CREW_NAMES.flatMap((crew, i) =>
    Array.from({ length: perCrew }, (_, k) => {
      const seed = firstSeed + i * 10 + k;
      const rival = CREW_NAMES[(i + 1 + (k % (CREW_NAMES.length - 1))) % CREW_NAMES.length] as string;
      return { seed, state: crewPosition(seed, crew, rival) };
    }),
  );
}
