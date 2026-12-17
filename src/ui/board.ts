/** Fills the game board from the current session. Reads state; never changes it. */
import {
  CARDS,
  CREW_NAMES,
  LEGIT_BUSINESSES_TO_WIN,
  RUST_BELT,
  TUTORIAL_CARDS,
  gameColors,
  victoryTarget,
  victoryProgress,
  capacity,
  card,
  crewBonus,
  crewMembers,
  hasCrewBonus,
  illegalCount,
  income,
  isZombie,
  legitCount,
  legitPossessionCount,
  operatorCount,
  operatorLimit,
  resourceLimit,
  resourceName,
  total,
  tradeRate,
} from "../engine/index.ts";
import type { Color, GameState } from "../engine/index.ts";
import type { Session } from "../app/storage.ts";
import { buttonEl, el } from "./context.ts";
import type { Ui } from "./context.ts";
import {
  crewMark,
  cardKind,
  operatorBadge,
  colorStyle,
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
import { drawReason, guidance, stockpileTradeAllowed, swapReason, tradeReason } from "./reasons.ts";
import { cardView } from "./views.ts";
import { symbolLegend } from "./symbols.ts";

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

function progressGauge(
  side: "You" | "Rival",
  kind: "distributors" | "legit businesses",
  owned: number,
  target: number,
): string {
  const progress = Math.min(owned, target);
  return (
    '<div class="v-phone-gauge' +
    (kind === "distributors" ? " v-dealer-gauge" : " v-legit-gauge") +
    (owned >= target ? " is-full" : "") +
    '" role="progressbar" aria-label="' +
    side +
    ": " +
    kind +
    '" aria-valuemin="0" aria-valuemax="' +
    target +
    '" aria-valuenow="' +
    progress +
    '" aria-valuetext="' +
    owned +
    " active; " +
    target +
    ' needed"><span class="v-phone-gauge-track" style="--v-gauge-units:' +
    target +
    '" aria-hidden="true">' +
    pips(progress, target) +
    "</span><strong>" +
    progress +
    "/" +
    target +
    "</strong></div>"
  );
}

function renderExpansionRace(ui: Ui, game: GameState): void {
  const box = el(ui, "v-expansion-race");
  const legitGoal = game.tutorial ? 0 : LEGIT_BUSINESSES_TO_WIN;
  const dealerGoal = victoryTarget(game) - legitGoal;
  box.dataset.tutorial = String(!!game.tutorial);
  const player = game.players[0];
  const limit = capacity(player);
  const owned = illegalCount(player);
  const limitCue = el(ui, "v-distributor-limit");
  const blocked = game.winner === null && owned >= limit && limit < 24;
  limitCue.hidden = !blocked;
  const text = blocked
    ? owned + "/" + limit + " distributor slots full. Activate a legit business for 3 more."
    : "";
  if (limitCue.textContent !== text) limitCue.textContent = text;
  box.innerHTML =
    '<span class="v-desktop-word v-expansion-label">Expansion</span>' +
    '<span class="v-phone-only" aria-hidden="true"></span><span class="v-phone-race-key">' +
    mark("dealer") +
    "Distributors</span>" +
    (legitGoal
      ? '<span class="v-phone-race-key">' +
        mark("board") +
        '<span class="v-phone-only">Legit biz</span><span class="v-desktop-word">Legit businesses</span></span>'
      : "") +
    game.players
      .map((player, index) => {
        const side = index === 0 ? "You" : "Rival";
        return (
          '<span class="v-phone-race-side"><span class="v-desktop-word">' +
          mark(index === 0 ? "player" : "rival") +
          "</span>" +
          side +
          "</span>" +
          progressGauge(side, "distributors", illegalCount(player), dealerGoal) +
          (legitGoal ? progressGauge(side, "legit businesses", legitCount(player), legitGoal) : "")
        );
      })
      .join("");
}

function renderHandCrewTracker(ui: Ui, game: GameState): void {
  const tracker = el(ui, "v-hand-crew-tracker");
  const you = game.players[0];
  const state = (id: number): "active" | "in hand" | "missing" =>
    you.active.includes(id) ? "active" : you.hand.includes(id) ? "in hand" : "missing";
  const stamp = (status: ReturnType<typeof state>) =>
    status === "active"
      ? mark("cityBlocks")
      : status === "in hand"
        ? mark("hand")
        : '<span aria-hidden="true">−</span>';
  const rows = game.tutorial
    ? []
    : CREW_NAMES.flatMap((crew) => {
        const members = crewMembers(crew);
        const owned = members.find((c) => state(c.id) !== "missing");
        if (!owned) return [];
        const slots = members.map((c) => ({ card: c, status: state(c.id) }));
        const description = [
          crew,
          ...slots.map(({ card, status }) => resourceName(card.color) + " " + status),
        ].join(", ");
        return [
          '<button type="button" class="v-button v-crew-track-row" data-action="crew" data-id="' +
            owned.id +
            '" aria-label="' +
            escapeHTML(description) +
            '" title="' +
            escapeHTML(description) +
            '">' +
            crewMark(crew) +
            slots
              .map(
                ({ card, status }) =>
                  '<span class="v-crew-track-slot" data-status="' +
                  status +
                  '" aria-hidden="true">' +
                  suit(card.color) +
                  '<span class="v-crew-track-state">' +
                  stamp(status) +
                  "</span></span>",
              )
              .join("") +
            "</button>",
        ];
      });
  tracker.hidden = rows.length === 0;
  tracker.innerHTML = rows.length
    ? '<div class="v-crew-track-key" aria-label="Tracker key">' +
      (["active", "in hand", "missing"] as const)
        .map(
          (status) =>
            '<span title="' +
            status +
            '" aria-label="' +
            status +
            '" role="img">' +
            stamp(status) +
            "</span>",
        )
        .join("") +
      '</div><div class="v-crew-track-grid">' +
      rows.join("") +
      "</div>"
    : "";
}

/** Rival log lines that count as an action (income and bookkeeping do not). */
const isRivalAction = (msg: string): boolean =>
  /Rival (cashes|draws|activates|trades)| kills | bounces | buys | steals /.test(msg);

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
        portrait(c, isZombie(ui.session?.game, c.id)) +
        "<span><strong>" +
        escapeHTML(c.name) +
        "</strong>" +
        token(c.color) +
        (c.type === "illegal"
          ? phoneOnly(crewMark(c.crew))
          : c.type === "operator"
            ? operatorBadge(c)
            : phoneOnly(cardKind(c))) +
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

export function renderStockpile(ui: Ui, game: GameState, from?: Color): void {
  const p = game.players[0];
  const colors = gameColors(game);
  const incomeNext = income(p);
  const rate = tradeRate(p);
  const allowed = stockpileTradeAllowed(game) && ui.panel === null;
  const prompt = from
    ? '<div class="v-phone-only v-stockpile-prompt"><span role="status">Trade ' +
      rate +
      " " +
      escapeHTML(resourceName(from)) +
      ' → 1. Tap what you want.</span><button type="button" data-action="stockpile-cancel" aria-label="Cancel trade">×</button></div>'
    : "";
  const stockpile = el(ui, "v-resources");
  stockpile.dataset.stockpileColors = String(colors.length);
  stockpile.innerHTML =
    prompt +
    colors
      .map((c) => {
        const name = resourceName(c);
        const selected = from === c;
        const enabled = allowed && (from !== undefined || p.res[c] >= rate);
        const label = selected
          ? "Cancel trade from " + name
          : from
            ? "Get 1 " + name + " for " + rate + " " + resourceName(from)
            : name + ": " + p.res[c] + (enabled ? ". Trade " + rate + " for 1." : "");
        return (
          '<div class="v-resource" style="' +
          colorStyle(c) +
          '"><span class="v-resource-title v-desktop-word"><span class="v-token-desktop">' +
          '<span aria-hidden="true">' +
          suit(c) +
          "</span>" +
          escapeHTML(name) +
          '</span></span><strong class="v-desktop-word">' +
          p.res[c] +
          '</strong><span class="v-secondary">+' +
          incomeNext[c] +
          ' / turn</span><button type="button" class="v-phone-only v-stockpile-button" data-action="stockpile-trade" data-color="' +
          c +
          '" aria-pressed="' +
          selected +
          '" aria-label="' +
          escapeHTML(label) +
          '"' +
          (enabled ? "" : " disabled") +
          ">" +
          suit(c) +
          '<strong aria-hidden="true">' +
          p.res[c] +
          "</strong>" +
          (enabled && !from
            ? '<span class="v-stockpile-trade-mark" aria-hidden="true">' + mark("trade") + "</span>"
            : "") +
          "</button></div>"
        );
      })
      .join("");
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
  el(ui, "v-symbol-legend").innerHTML = symbolLegend(game);
  renderExpansionRace(ui, game);
  el(ui, "v-game-mode").textContent = game.tutorial
    ? "Tutorial · Leaf, Crystal & Powder"
    : "36-card base game";
  el(ui, "v-standard-rules").hidden = game.tutorial === true;
  el(ui, "v-tutorial-rules").hidden = game.tutorial !== true;

  el(ui, "v-resource-total").textContent = total(p.res) + " / " + resourceLimit(p);
  el(ui, "v-next-income").textContent =
    "Each turn: " +
    total(inc) +
    " resources" +
    (hasCrewBonus(p, "Night Shift") ? " + 1 Night Shift bonus" : "");

  setAction(ui, "v-draw", "Draw 1 (Cost " + p.drawPrice + ")", drawReason(game));
  setAction(ui, "v-trade", "Trade " + tradeRate(p) + " for 1", tradeReason(game));
  const activeBonuses = game.tutorial ? [] : CREW_NAMES.filter((crew) => hasCrewBonus(p, crew));
  el(ui, "v-hand-bonuses").hidden = activeBonuses.length === 0;
  el(ui, "v-hand-bonus-list").innerHTML = activeBonuses
    .map((crew) => {
      const member = p.active.find((id) => card(id).type === "illegal" && card(id).crew === crew);
      return (
        '<button type="button" class="v-button v-hand-bonus" data-action="crew" data-id="' +
        member +
        '" aria-label="' +
        escapeHTML(crew + " bonus") +
        '">' +
        crewMark(crew) +
        "<span>" +
        escapeHTML(crew) +
        '</span><span aria-hidden="true">›</span></button>'
      );
    })
    .join("");
  el(ui, "v-hand-crew-action").hidden = !activeBonuses.includes(RUST_BELT);
  const swapHelp = swapReason(game);
  buttonEl(ui, "v-swap").disabled = !!swapHelp;
  el(ui, "v-swap-help").textContent = swapHelp;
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
      const kind = c.type === "illegal" && !game.tutorial ? crewMark(c.crew) : cardKind(c);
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
  renderHandCrewTracker(ui, game);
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
