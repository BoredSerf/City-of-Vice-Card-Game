/** Interruptions that freeze the board: operator effects, the 11-business warning, the ending. */
import { bizCount, card, isZombie, legitCount } from "../engine/index.ts";
import type { OperatorFx } from "../engine/index.ts";
import type { Session } from "../app/storage.ts";
import { buttonEl, el, focusOn, prefersReducedMotion, scrollTo } from "./context.ts";
import type { Ui } from "./context.ts";
import { cardIdentity, escapeHTML, operatorGlyph, phoneOnly, portrait } from "./html.ts";

/**
 * Announces, once per side, that an empire has reached 11 businesses.
 * Returns true while the announcement is waiting for its OK.
 */
export function showVictoryWarning(ui: Ui, session: Session, dismiss: () => void): boolean {
  if (session.game.tutorial) return false;
  const [you, rival] = session.game.players;
  const nearWin = (p: typeof you) => bizCount(p) >= 11 && legitCount(p) >= 2;
  const near: [boolean, boolean] = [nearWin(you), nearWin(rival)];
  const old = session.victoryWarnings;
  session.victoryWarnings = near;
  if (!near.some((v, i) => v && !old[i])) return false;
  ui.warningAwaiting = true;
  const box = el(ui, "v-victory-alert");
  const title =
    near[0] && near[1]
      ? "Both empires are one business from victory"
      : near[1]
        ? "The rival is one business from victory"
        : "You are one business from victory";
  box.innerHTML =
    '<h1 id="v-alert-title">' +
    title +
    '</h1><p>12 businesses, including 3 legit businesses, to win</p><button type="button" class="v-button v-primary" data-action="warning-ok">OK</button>';
  box.hidden = false;
  el(ui, "v-game-board").hidden = true;
  el(ui, "v-lobby").hidden = true;
  scrollTo(box, { behavior: "instant", block: "start" });
  const button = box.querySelector("button");
  focusOn(button);
  if (session.game.current === 1) {
    ui.later(() => {
      if (ui.session === session && ui.warningAwaiting && !box.hidden && button && box.contains(button))
        dismiss();
    }, 2800);
  }
  return true;
}

/**
 * Fades the board out and the outcome in. `showOutcome` draws the outcome
 * screen at the midpoint; `finished` runs once the board is interactive again.
 */
export function fadeToOutcome(ui: Ui, showOutcome: () => void, finished: () => void): void {
  ui.endTransition = true;
  const reduced = prefersReducedMotion(ui);
  const outgoing = el(ui, "v-game-board");
  const duration = reduced ? 0 : 1800;
  outgoing.style.animation = reduced ? "none" : "v-end-out 1.8s ease-in forwards";
  ui.later(
    () => {
      const effect = ui.root.querySelector<HTMLElement>("#v-operator-fx");
      if (effect) {
        effect.hidden = true;
        effect.innerHTML = "";
      }
      outgoing.style.animation = "";
      showOutcome();
      const incoming = el(ui, "v-lobby");
      scrollTo(incoming, { behavior: "instant", block: "start" });
      incoming.style.animation = reduced ? "none" : "v-end-in 1.8s ease-out both";
      ui.later(() => {
        incoming.style.animation = "";
        ui.endTransition = false;
        finished();
      }, duration);
    },
    duration + (reduced ? 0 : 300),
  );
}

const FX_TITLES = {
  kill: "Hitman · Eliminate",
  coerce: "Ruffian · Bounce crew",
  buy: "Fixer · Steal",
} as const;
const FX_STAMPS = { kill: "ELIMINATED", coerce: "BOUNCED", buy: "STOLEN" } as const;

/**
 * Shows what an operator just did, next to the operator's card as it stood
 * before the action. The board stays frozen until the player presses OK.
 */
export function playOperatorFX(ui: Ui, fx: OperatorFx, dismiss: () => void): void {
  ui.fxPlaying = true;
  ui.fxAwaitingOK = false;
  const op = card(fx.opId);
  const kind = op.ability ?? "kill";
  const box = el(ui, "v-operator-fx");
  const reduced = prefersReducedMotion(ui);
  box.className = "v-fx v-fx-" + kind + (reduced ? " v-fx-still" : "");
  box.innerHTML =
    '<p class="v-fx-owner">' +
    (fx.who === 0 ? "Your operator" : "Rival operator") +
    "</p><h2>" +
    operatorGlyph(op) +
    FX_TITLES[kind] +
    '</h2><div class="v-fx-operator">' +
    portrait(op) +
    "<strong>" +
    cardIdentity(op) +
    '</strong></div><div class="v-fx-targets">' +
    fx.targets
      .map(
        (id, i) =>
          '<div class="v-fx-target" style="--delay:' +
          i * 70 +
          'ms"><div class="v-fx-image">' +
          portrait(card(id), isZombie(ui.session?.game, id)) +
          '<span class="v-fx-stamp">' +
          (kind === "kill" && !fx.killedIds?.includes(id) ? "ESCAPED" : FX_STAMPS[kind]) +
          "</span></div><strong>" +
          cardIdentity(card(id)) +
          '</strong><span class="v-desktop-word">' +
          escapeHTML(fx.destinations[i] ?? "") +
          "</span>" +
          phoneOnly('<span class="v-fx-destination">' + escapeHTML(fx.destinations[i] ?? "") + "</span>") +
          "</div>",
      )
      .join("") +
    '</div><p class="v-fx-note">' +
    cardIdentity(op) +
    " is discarded after use.</p>" +
    '<button type="button" id="v-fx-ok" class="v-button v-primary" data-action="operator-ok" disabled>OK</button>';
  // Keep the result out of hidden board sections on phones.
  // render() has already moved this box to the game shell.
  if (ui.root.dataset.layout !== "mobile") {
    const actor = ui.root.querySelector('[data-card-id="' + fx.opId + '"][data-owner="' + fx.who + '"]');
    if (actor) actor.after(box);
    else
      (fx.who === 0 ? el(ui, "v-operators-section") : ui.root.querySelector(".v-rival-section"))?.appendChild(
        box,
      );
  }
  el(ui, "v-decision").hidden = true;
  el(ui, "v-game-board").hidden = false;
  el(ui, "v-lobby").hidden = true;
  box.hidden = false;
  scrollTo(box, { behavior: "smooth", block: "nearest" });
  const session = ui.session;
  const ok = buttonEl(ui, "v-fx-ok");
  const stillShowing = () => ui.session === session && ui.fxPlaying && !box.hidden && box.contains(ok);
  if (fx.who === 1) {
    // Rival effects are informational. They must not require a tap to keep playing.
    ok.textContent = "Continue";
    ok.disabled = false;
    ui.fxAwaitingOK = true;
    ui.later(
      () => {
        if (stillShowing()) dismiss();
      },
      reduced ? 750 : 2300 + fx.targets.length * 80,
    );
  } else {
    ui.later(
      () => {
        if (!stillShowing()) return;
        ui.fxAwaitingOK = true;
        ok.disabled = false;
        // This result interrupts board rendering, so the tutorial guide
        // cannot put its usual gold highlight on the next button.
        if (session?.game.tutorial && kind === "kill") ok.classList.add("v-tutorial-focus");
        focusOn(ok);
      },
      reduced ? 100 : 1450 + fx.targets.length * 80,
    );
  }
}
