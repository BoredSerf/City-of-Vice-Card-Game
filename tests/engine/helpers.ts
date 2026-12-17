import { readFileSync } from "node:fs";
import { CARDS, COLORS, card, hasCrewBonus, resourceLimit, total } from "../../src/engine/index.ts";
import type { Color, Command, GameState, Side } from "../../src/engine/index.ts";
import type { Rng } from "../../src/engine/rng.ts";
import * as rules from "../../src/engine/rules.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */

/** The prototype's own rules engine, loaded from the untouched index.html. */
export function loadPrototype(): any {
  const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
  const source = html.match(/<script>\s*([\s\S]*?)\s*<\/script>/)?.[1];
  if (!source) throw new Error("Prototype script not found");
  const mod = { exports: {} as any };
  new Function("document", "module", "exports", source)({ getElementById: () => ({}) }, mod, mod.exports);
  return mod.exports;
}

/** A state reduced to what both engines must agree on. */
export function comparable(state: unknown): any {
  const copy = JSON.parse(JSON.stringify(state));
  delete copy.rng;
  delete copy.version;
  delete copy.rngState;
  delete copy.pendingOperatorFX;
  delete copy.zombieIds;
  delete copy.concealedZombieIds;
  return copy;
}

export function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
export const frozenCopy = <T>(value: T): T => deepFreeze(structuredClone(value));

/** The prototype's click handler trimmed like this; it was never an engine function. */
function trimLikePrototype(s: any, who: number, color: Color): void {
  const p = s.players[who];
  if (s.current !== who || s.phase !== "trim" || !(p.res[color] > 0)) return;
  p.res[color]--;
  if (total(p.res) <= resourceLimit(p)) s.phase = "play";
}

/** Runs a command through the new engine's internal rule functions (no public gates). */
export function execMine(s: GameState, who: Side, cmd: Command, rng: Rng): string | null {
  switch (cmd.type) {
    case "collect_income":
      rules.startTurn(s, who, rng);
      return null;
    case "draw":
      return rules.drawCard(s, who, cmd.payment, cmd.useDocksBonus === true, rng);
    case "discard_draw_choice":
      return rules.discardDrawChoice(s, who, cmd.id);
    case "discard_hand":
      return rules.discardFromHand(s, who, cmd.id);
    case "cash_pending_legit":
      return rules.cashPendingLegit(s, who, cmd.id, cmd.color, false, cmd.extraColor);
    case "activate":
      return rules.activateCard(s, who, cmd.id, cmd.picks);
    case "cash":
      return rules.cashCard(s, who, cmd.id, cmd.color, cmd.extraColor);
    case "trade":
      return rules.tradeResources(s, who, cmd.from, cmd.to);
    case "trade_distributors":
      return rules.tradeDistributors(s, who, cmd.ownId, cmd.rivalId, cmd.picks);
    case "use_operator":
      return rules.useOperator(s, who, cmd.opId, cmd.targetIds, cmd.picks);
    case "trim":
      trimLikePrototype(s, who, cmd.color);
      return null;
    case "end_turn":
      throw new Error("end_turn is driven by the test");
  }
}

/** Runs the same command through the prototype's exported helpers. */
export function execProto(P: any, s: any, who: Side, cmd: Command): string | null {
  switch (cmd.type) {
    case "collect_income":
      P.startTurn(s, who);
      return null;
    case "draw":
      return P.drawCard(s, who, cmd.payment, cmd.useDocksBonus === true);
    case "discard_draw_choice":
      return P.discardDrawChoice(s, who, cmd.id);
    case "discard_hand":
      throw new Error("Free hand discard is not part of the reference prototype.");
    case "cash_pending_legit":
      return P.cashPendingLegit(s, who, cmd.id, cmd.color);
    case "activate":
      return P.activateCard(s, who, cmd.id, cmd.picks);
    case "cash":
      return P.cashCard(s, who, cmd.id, cmd.color);
    case "trade":
      return P.tradeResources(s, who, cmd.from, cmd.to);
    case "trade_distributors":
      return P.tradeDistributors(s, who, cmd.ownId, cmd.rivalId, cmd.picks);
    case "use_operator":
      return P.useOperator(s, who, cmd.opId, cmd.targetIds, cmd.picks);
    case "trim":
      trimLikePrototype(s, who, cmd.color);
      return null;
    case "end_turn":
      throw new Error("end_turn is driven by the test");
  }
}

/** Structural rules that must hold in every reachable state. Returns the violations. */
export function invariantViolations(s: GameState): string[] {
  const problems: string[] = [];
  const everywhere = [...s.deck, ...s.discard, ...s.players.flatMap((p) => [...p.active, ...p.hand])];
  if (everywhere.length !== CARDS.length || new Set(everywhere).size !== CARDS.length)
    problems.push("card accounting");
  for (const who of [0, 1] as const) {
    const p = s.players[who];
    const deciding = s.current === who && s.phase === "draw_discard";
    for (const c of COLORS)
      if (!Number.isInteger(p.res[c]) || p.res[c] < 0) problems.push(`resource ${c}:${who}`);
    if (!p.suspended.every((id) => p.hand.includes(id))) problems.push(`suspended not in hand:${who}`);
    if (p.active.filter((id) => card(id).type === "operator").length > 2) problems.push(`operators:${who}`);
    if (p.active.filter((id) => card(id).type === "legit").length > 3) problems.push(`legits:${who}`);
    const distributors = p.active.filter((id) => card(id).type === "illegal").length;
    const legits = p.active.filter((id) => card(id).type === "legit").length;
    if (!hasCrewBonus(p, "Arts District") && distributors > 3 * (legits + 1))
      problems.push(`capacity:${who}`);
    if (p.hand.length > (deciding ? 8 : 7)) problems.push(`hand:${who}`);
    if (!Number.isInteger(p.drawPrice) || p.drawPrice < 1) problems.push(`drawPrice:${who}`);
  }
  if ((s.winner === null) !== (s.phase !== "over")) problems.push("winner/phase");
  if (s.logs.length > 45) problems.push("log length");
  return problems;
}

export const pick = <T>(items: readonly T[], rng: Rng): T => items[Math.floor(rng() * items.length)] as T;
export const randomColor = (rng: Rng): Color => pick(COLORS, rng);
