/** Fills the game board from the current session. Reads state; never changes it. */
import {
  CARDS,
  CREW_NAMES,
  TUTORIAL_CARDS,
  gameColors,
  victoryTarget,
  victoryProgress,
  capacity,
  card,
  crewBonus,
  hasCrewBonus,
  illegalCount,
  income,
  legitCount,
  legitPossessionCount,
  operatorCount,
  operatorLimit,
  resourceLimit,
  resourceName,
  total,
  tradeRate,
} from "../engine/index.ts";
import type { GameState } from "../engine/index.ts";
import type { Session } from "../app/storage.ts";
import { buttonEl, el } from "./context.ts";
import type { Ui } from "./context.ts";
import {
  CREW_SYMBOLS,
  cardKind,
  colorStyle,
  dot,
  escapeHTML,
  mark,
  phoneLabel,
  phoneOnly,
  portrait,
  suit,
  token,
  typeClass,
  typeLabel,
} from "./html.ts";
import { drawReason, guidance, swapReason, tradeReason } from "./reasons.ts";
import { cardView } from "./views.ts";

function setAction(ui: Ui, id: string, label: string, reason: string): void {
  const button = buttonEl(ui, id);
  const price = label.match(/\d+/g)?.at(id === "v-draw" ? 1 : 0);
  button.innerHTML =
    id === "v-draw"
      ? phoneLabel(label, "draw", undefined, "Draw") +
        phoneOnly('<span class="v-draw-cost" aria-hidden="true">' + mark("cash") + (price ?? "") + "</span>")
      : phoneLabel(label, "trade", price ? price + "→1" : undefined, "Trade");
  button.setAttribute("aria-label", label);
  button.disabled = !!reason;
  el(ui, id + "-help").textContent = reason || "";
}

const pips = (count: number, goal = 12): string =>
  Array.from({ length: goal }, (_, i) => '<span class="v-pip ' + (i < count ? "on" : "") + '"></span>').join(
    "",
  );

/** Rival log lines that count as an action (income and bookkeeping do not). */
const isRivalAction = (msg: string): boolean =>
  /Rival (cashes|draws|activates|trades)| kills | bounces | buys /.test(msg);

export function renderRecap(ui: Ui, session: Session): void {
  const recap = session.aiRecap;
  const game = session.game;
  el(ui, "v-recap").hidden = !recap;
  if (!recap) return;
  el(ui, "v-recap-title").textContent =
    game.current === 1 && game.winner === null ? "Rival is playing" : "Rival’s last turn · " + recap.turn;
  const actions = recap.events.filter(isRivalAction);
  const last = recap.events[recap.events.length - 1];
  el(ui, "v-recap-count").textContent = actions.length + " action" + (actions.length === 1 ? "" : "s");
  el(ui, "v-recap-latest").textContent =
    (game.current === 1 ? [last] : actions.slice(-3)).filter(Boolean).join(" → ") ||
    last ||
    "Collecting income…";
  el(ui, "v-recap-list").innerHTML = recap.events.map((msg) => "<li>" + escapeHTML(msg) + "</li>").join("");
}

export function renderCatalog(ui: Ui): void {
  const page = ui.catalogPage;
  const cards = ui.session?.game.tutorial ? TUTORIAL_CARDS : CARDS;
  el(ui, "v-roster").innerHTML = cards
    .slice(page * 12, page * 12 + 12)
    .map(
      (c) =>
        '<button type="button" class="v-catalog-card ' +
        typeClass(c) +
        '" data-action="inspect" data-id="' +
        c.id +
        '" style="' +
        colorStyle(c.type === "operator" ? "Operator" : c.color) +
        '">' +
        portrait(c) +
        "<span><strong>" +
        escapeHTML(c.name) +
        "</strong>" +
        token(c.color) +
        (c.type === "illegal" ? phoneOnly(escapeHTML(CREW_SYMBOLS[c.crew])) : phoneOnly(cardKind(c))) +
        '<span class="v-secondary v-desktop-word">' +
        escapeHTML(c.type === "illegal" ? c.crew : typeLabel(c)) +
        "</span></span></button>",
    )
    .join("");
  el(ui, "v-page-label").textContent =
    page * 12 + 1 + "–" + Math.min(page * 12 + 12, cards.length) + " of " + cards.length;
  buttonEl(ui, "v-prev-page").disabled = page === 0;
  buttonEl(ui, "v-next-page").disabled = (page + 1) * 12 >= cards.length;
}

function endLabel(game: GameState): string {
  const p = game.players[0];
  if (game.winner !== null) return "Play Again";
  if (game.current === 1) return "Rival is playing…";
  if (game.phase === "ready") return "Collect income · " + total(income(p));
  if (game.phase === "trim") return "Keep " + resourceLimit(p) + " resources";
  return "End turn";
}

export function renderBoard(ui: Ui, session: Session): void {
  const game = session.game;
  const p = game.players[0];
  const a = game.players[1];
  const inc = income(p);
  const over = game.winner !== null;
  const [heading, help] = guidance(game);

  el(ui, "v-turn").textContent = over
    ? "Game over"
    : "Turn " + game.turn + (game.current === 1 ? " · Rival" : " · You");
  el(ui, "v-guide-title").textContent = heading;
  el(ui, "v-guide-help").textContent = help;
  const steps = [
    ["ready", "1 · Collect"],
    ["play", "2 · Actions"],
  ] as const;
  el(ui, "v-steps").innerHTML = steps
    .map(
      ([phase, label]) =>
        '<span class="v-step ' +
        (game.current === 0 && (game.phase === phase || (phase === "play" && game.phase === "trim"))
          ? "is-current"
          : "") +
        '"' +
        (game.current === 0 && game.phase === phase ? ' aria-current="step"' : "") +
        ">" +
        label +
        "</span>",
    )
    .join("");

  const goal = victoryTarget(game);
  const playerProgress = victoryProgress(game, p);
  const rivalProgress = victoryProgress(game, a);
  el(ui, "v-suit-legend").innerHTML =
    gameColors(game)
      .map((c) => "<span>" + suit(c) + escapeHTML(resourceName(c)) + "</span>")
      .join("") +
    "<span>" +
    mark("dealer") +
    "Distributor</span><span>" +
    mark("board") +
    "Legit business</span><span>" +
    mark("operator") +
    "Operator</span>" +
    (game.tutorial
      ? ""
      : CREW_NAMES.map(
          (crew) => "<span><b>" + escapeHTML(CREW_SYMBOLS[crew]) + "</b>" + escapeHTML(crew) + "</span>",
        ).join(""));
  el(ui, "v-phone-goal").innerHTML = game.tutorial ? mark("dealer") + goal : mark("board") + 3;
  el(ui, "v-phone-goal").setAttribute(
    "aria-label",
    game.tutorial
      ? "First to 6 active distributors wins"
      : "Win with 12 businesses, including 3 legit businesses",
  );
  el(ui, "v-game-mode").textContent = game.tutorial
    ? "Tutorial · Leaf, Crystal & Powder"
    : "36-card base game";
  el(ui, "v-game-goal").textContent = game.tutorial
    ? "First to " + victoryTarget(game) + " active distributors wins"
    : "Win with 12 businesses, including 3 legit businesses";
  el(ui, "v-standard-rules").hidden = game.tutorial === true;
  el(ui, "v-tutorial-rules").hidden = game.tutorial !== true;
  el(ui, "v-player-score-label").textContent = game.tutorial ? "Your distributors" : "Your businesses";
  el(ui, "v-rival-score-label").textContent = game.tutorial ? "Rival’s distributors" : "Rival’s businesses";
  el(ui, "v-player-score").textContent = playerProgress + " / " + goal;
  el(ui, "v-player-pips").innerHTML = pips(playerProgress, goal);
  el(ui, "v-rival-score").textContent = rivalProgress + " / " + goal;
  el(ui, "v-rival-pips").innerHTML = pips(rivalProgress, goal);

  el(ui, "v-resource-total").textContent = total(p.res) + " / " + resourceLimit(p);
  el(ui, "v-next-income").textContent =
    "Each turn: " +
    total(inc) +
    " resources" +
    (hasCrewBonus(p, "Night Shift") ? " + 1 Night Shift bonus" : "");
  el(ui, "v-resources").innerHTML = gameColors(game)
    .map(
      (c) =>
        '<div class="v-resource" style="' +
        colorStyle(c) +
        '"><span class="v-resource-title">' +
        '<span class="v-token-desktop">' +
        dot(c) +
        escapeHTML(resourceName(c)) +
        "</span>" +
        phoneOnly(suit(c)) +
        "</span><strong>" +
        p.res[c] +
        '</strong><span class="v-secondary">+' +
        inc[c] +
        " / turn</span></div>",
    )
    .join("");

  setAction(ui, "v-draw", "Draw 1 (Cost " + p.drawPrice + ")", drawReason(game));
  setAction(ui, "v-trade", "Trade " + tradeRate(p) + " for 1", tradeReason(game));
  buttonEl(ui, "v-swap").disabled = !!swapReason(game);
  el(ui, "v-new-game").hidden = over || game.tutorial === true;
  const end = buttonEl(ui, "v-end");
  const endText = endLabel(game);
  end.innerHTML = phoneLabel(
    endText,
    over
      ? "activate"
      : game.current === 1
        ? "waiting"
        : game.phase === "ready"
          ? "income"
          : game.phase === "trim"
            ? "cash"
            : "end",
    game.current === 0 && !over
      ? game.phase === "ready"
        ? "+" + total(inc)
        : game.phase === "trim"
          ? resourceLimit(p)
          : undefined
      : undefined,
    over
      ? "Replay"
      : game.current === 1
        ? "Rival"
        : game.phase === "ready"
          ? "Collect"
          : game.phase === "trim"
            ? "Keep"
            : "End",
  );
  end.setAttribute("aria-label", endText);
  end.disabled = game.current === 1 && !over;

  const message = el(ui, "v-message");
  message.textContent = ui.notice;
  message.className = "v-message" + (ui.isError ? " v-error" : "");

  el(ui, "v-hand-count").textContent = p.hand.length + " / 7";
  el(ui, "v-hand").innerHTML =
    p.hand.map((id) => cardView(game, id)).join("") ||
    '<p class="v-empty">No cards in hand. Draw a card to grow your businesses.</p>';
  el(ui, "v-phone-jump").innerHTML = p.hand
    .map((id, i) => {
      const c = card(id);
      const kind = c.type === "illegal" && !game.tutorial ? escapeHTML(CREW_SYMBOLS[c.crew]) : cardKind(c);
      return (
        '<button type="button" class="v-button" data-action="phone-jump" data-id="' +
        id +
        '" aria-label="Show ' +
        escapeHTML(c.name) +
        '" aria-pressed="' +
        (i === 0) +
        '">' +
        kind +
        suit(c.color) +
        "</button>"
      );
    })
    .join("");
  el(ui, "v-empire-count").textContent = playerProgress + " / " + goal;
  el(ui, "v-capacity").textContent = game.tutorial
    ? "Win with " +
      victoryTarget(game) +
      " active distributors. Activate a legit business for 3 more distributor slots."
    : "Legit businesses: " +
      legitPossessionCount(p) +
      " / 3 possessed · " +
      legitCount(p) +
      " / 3 active to win · " +
      (hasCrewBonus(p, "Arts District")
        ? "Distributor slots: unlimited"
        : "Distributor slots: " +
          illegalCount(p) +
          " / " +
          capacity(p) +
          " · " +
          Math.max(0, capacity(p) - illegalCount(p)) +
          " open");
  el(ui, "v-empire").innerHTML =
    p.active
      .filter((id) => card(id).type !== "operator")
      .map((id) => cardView(game, id, "active"))
      .join("") || '<p class="v-empty">No active businesses.</p>';
  el(ui, "v-crew-status").hidden = game.tutorial === true;
  const bonuses = crewBonus(p);
  el(ui, "v-crew-status").textContent = bonuses
    ? bonuses + " crew bonus" + (bonuses === 1 ? "" : "es") + " active"
    : "Tap a crew symbol to find its other members.";

  const operators = p.active.filter((id) => card(id).type === "operator");
  el(ui, "v-operator-count").textContent = operators.length + " / " + operatorLimit(p) + " active";
  const bay = el(ui, "v-operators-section");
  bay.hidden = false;
  bay.dataset.operatorCount = String(operators.length);
  el(ui, "v-operator-empty").hidden = operators.length > 0;
  const badge = el(ui, "v-phone-op-badge");
  badge.hidden = operators.length === 0;
  badge.textContent = String(operators.length);
  const tab = badge.closest("button");
  tab?.setAttribute(
    "aria-label",
    operators.length ? "Operators, " + operators.length + " active" : "Operators",
  );

  el(ui, "v-operators").innerHTML = operators.map((id) => cardView(game, id, "operator")).join("");

  el(ui, "v-rival-count").textContent =
    rivalProgress +
    " / " +
    goal +
    (game.tutorial ? " distributors · " : " businesses · ") +
    a.hand.length +
    " / 7 in hand · " +
    legitPossessionCount(a) +
    " / 3 legit businesses held · " +
    operatorCount(a) +
    " / " +
    operatorLimit(a) +
    " operators";
  el(ui, "v-rival-resources").innerHTML = gameColors(game)
    .map((c) => token(c, a.res[c] + " " + resourceName(c)))
    .join("");
  el(ui, "v-rival-cards").innerHTML =
    a.active.map((id) => cardView(game, id, "active", 1)).join("") ||
    '<p class="v-empty">No active businesses.</p>';

  renderRecap(ui, session);
  el(ui, "v-log").innerHTML =
    game.logs
      .slice(0, 30)
      .map(
        (l) =>
          '<li><span class="v-secondary">Turn ' +
          l.turn +
          " · " +
          (l.side === 0 ? "You" : "Rival") +
          "</span> " +
          escapeHTML(l.msg) +
          "</li>",
      )
      .join("") || "<li>No actions yet.</li>";
  el(ui, "v-catalog-title").textContent =
    "Card gallery · " +
    (game.tutorial ? TUTORIAL_CARDS.length : CARDS.length) +
    " cards · " +
    game.deck.length +
    " in draw pile";

  const winner = el(ui, "v-winner");
  winner.hidden = !over;
  winner.innerHTML = !over
    ? ""
    : "<h2>" +
      (game.winner === 0 ? "The city is yours." : "The rival takes the city.") +
      "</h2><p>" +
      (game.winReason === "elimination"
        ? game.winner === 0
          ? "The rival has no active distributors."
          : "You have no active distributors."
        : game.tutorial
          ? victoryTarget(game) + " active distributors reached."
          : "12 active businesses, including 3 legit businesses.") +
      "</p>";
}
