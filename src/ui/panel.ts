/** The decision box: payment choices, targets, card details and forced steps. */
import {
  gameColors,
  HAND_LIMIT,
  CREW_BONUSES,
  activationCost,
  capacity,
  card,
  crewMembers,
  crewmatesInPlay,
  hasCrewBonus,
  illegalCount,
  isZombie,
  operatorCost,
  operatorTargetLimit,
  resourceLimit,
  resourceName,
  total,
  tradeRate,
} from "../engine/index.ts";
import type { Card, GameState } from "../engine/index.ts";
import { el } from "./context.ts";
import type { Panel, Ui } from "./context.ts";
import {
  cardIdentity,
  textWithCards,
  crewMark,
  abilityLabel,
  operatorBadge,
  operatorIcon,
  blockedAttr,
  costText,
  costTokens,
  escapeHTML,
  fullCardPortrait,
  suit,
  inlineToken,
  phoneLabel,
  phoneOnly,
  mark,
  portrait,
  token,
  typeLabel,
} from "./html.ts";
import {
  activationReason,
  cashReason,
  discardReason,
  gateReason,
  operatorReason,
  operatorSelectionReason,
} from "./reasons.ts";
import { crewCards, forcedLegitCardView, publicLocation } from "./views.ts";

/** The step the player must finish before anything else, if there is one. */
export function forcedPanel(game: GameState): Panel | null {
  if (game.winner !== null || game.current !== 0) return null;
  if (game.phase === "trim") return { type: "trim" };
  if (game.phase === "draw_discard") return { type: "draw_discard" };
  if (game.phase === "legit_cash") return { type: "legit_cash" };
  return null;
}

/** Cards an operator would hit if it targeted `target`. */
export function affectedCards(game: GameState, op: Card, target: Card): number[] {
  return op.ability === "coerce" ? crewmatesInPlay(game, 1, target.id) : [target.id];
}

interface PanelView {
  heading: string;
  text: string;
  body: string;
  phoneText?: string;
  headingCrew?: string;
}

function panelView(game: GameState, panel: Panel): PanelView {
  const p = game.players[0];
  const colors = gameColors(game);
  const rival = game.players[1];
  switch (panel.type) {
    case "draw": {
      const docks = hasCrewBonus(p, "The Docks");
      const spent = total(panel.picks);
      return {
        heading: "Pay for your draw",
        text:
          "Spend " +
          p.drawPrice +
          " resource" +
          (p.drawPrice === 1 ? "" : "s") +
          ". The next draw this turn costs " +
          (p.drawPrice + 1) +
          ".",
        body:
          (docks
            ? '<div class="v-choice-row"><button type="button" class="v-button" data-action="docks-toggle">' +
              (panel.useDocksBonus ? "Draw 2, discard 1" : "Draw 1") +
              "</button></div>"
            : "") +
          '<div class="v-payment">' +
          colors
            .map(
              (c) =>
                '<div class="v-pay-option"><span>' +
                token(c) +
                '<span class="v-desktop-word"> · </span>' +
                p.res[c] +
                '<span class="v-desktop-word"> held</span></span><div class="v-stepper"><button type="button" data-action="pay-minus" data-color="' +
                c +
                '" aria-label="Spend one less ' +
                resourceName(c) +
                '"' +
                blockedAttr(!panel.picks[c]) +
                ">&minus;</button><b>" +
                panel.picks[c] +
                '</b><button type="button" data-action="pay-plus" data-color="' +
                c +
                '" aria-label="Spend one more ' +
                resourceName(c) +
                '"' +
                blockedAttr(panel.picks[c] >= p.res[c] || spent >= p.drawPrice) +
                ">+</button></div></div>",
            )
            .join("") +
          '</div><button type="button" class="v-button v-primary" data-action="draw-confirm"' +
          blockedAttr(spent !== p.drawPrice) +
          ">Spend " +
          spent +
          " &amp; draw " +
          (panel.useDocksBonus ? "2" : "1") +
          "</button>",
      };
    }
    case "draw_discard": {
      const ids = game.pendingDrawDiscard?.ids ?? [];
      return {
        heading: "Choose one card to discard",
        text: "The Docks let you draw two cards for one paid draw. Keep one and discard the other.",
        body:
          '<div class="v-choice-row">' +
          ids
            .map(
              (id) =>
                '<button type="button" class="v-button" data-action="draw-discard" data-id="' +
                id +
                '">Discard ' +
                cardIdentity(card(id)) +
                "</button>",
            )
            .join("") +
          "</div>",
      };
    }
    case "payment": {
      const fixed = panel.cost.filter((c) => c !== "Any");
      const count = panel.cost.length - fixed.length;
      return {
        heading: "Activate " + card(panel.id).name,
        text: "Pay " + costText(fixed) + " plus " + count + " of any color. Choose the extra resource.",
        body:
          costTokens(fixed) +
          '<div class="v-choice-row">' +
          colors
            .map((c) => {
              const available =
                p.res[c] - fixed.filter((x) => x === c).length - panel.picks.filter((x) => x === c).length;
              return (
                '<button type="button" class="v-button" data-action="generic-pick" data-color="' +
                c +
                '"' +
                blockedAttr(available <= 0 || panel.picks.length >= count) +
                ">" +
                token(c) +
                " · " +
                Math.max(0, available) +
                " available</button>"
              );
            })
            .join("") +
          "</div><p>Chosen: " +
          (panel.picks.length ? costText(panel.picks) : "None") +
          '</p><div class="v-choice-row"><button type="button" class="v-button" data-action="generic-reset">Clear</button><button type="button" class="v-button v-primary" data-action="generic-confirm"' +
          blockedAttr(panel.picks.length !== count) +
          ">Pay &amp; activate</button></div>",
      };
    }
    case "trade": {
      const rate = tradeRate(p);
      return {
        heading: "Trade resources",
        text: "Give " + rate + " resources of one type to receive one of another.",
        body:
          '<p>Give:</p><div class="v-choice-row">' +
          colors
            .map(
              (c) =>
                '<button type="button" class="v-button' +
                (c === panel.from ? " v-card-primary" : "") +
                '" data-action="trade-from" data-color="' +
                c +
                '"' +
                blockedAttr(p.res[c] < rate) +
                ">" +
                inlineToken(c, rate + " " + resourceName(c)) +
                " · " +
                p.res[c] +
                " held</button>",
            )
            .join("") +
          '</div><p>Receive:</p><div class="v-choice-row">' +
          colors
            .map(
              (c) =>
                '<button type="button" class="v-button' +
                (c === panel.to ? " v-card-primary" : "") +
                '" data-action="trade-to" data-color="' +
                c +
                '"' +
                blockedAttr(c === panel.from) +
                ">" +
                inlineToken(c, "1 " + resourceName(c)) +
                "</button>",
            )
            .join("") +
          '</div><div class="v-choice-row"><button type="button" class="v-button v-primary" data-action="trade-confirm"' +
          blockedAttr(!panel.from || !panel.to || panel.from === panel.to) +
          ">Confirm trade</button></div>",
      };
    }
    case "swap": {
      const distributors = (ids: readonly number[]) => ids.filter((id) => card(id).type === "illegal");
      const choiceName = (id: number): string =>
        '<span class="v-swap-identity">' + cardIdentity(card(id)) + "</span>";
      return {
        heading: "Trade distributors",
        text: "Once per turn, swap one of your active distributors for one of the rival’s. No resource cost.",
        body:
          '<p>Your distributor:</p><div class="v-choice-row">' +
          distributors(p.active)
            .map(
              (id) =>
                '<button class="v-button v-swap-choice" data-action="swap-own" data-id="' +
                id +
                '" aria-label="' +
                escapeHTML(card(id).name + ", " + resourceName(card(id).color) + ", " + card(id).crew) +
                '" aria-pressed="' +
                (panel.ownId === id) +
                '">' +
                choiceName(id) +
                "</button>",
            )
            .join("") +
          "</div>" +
          (panel.ownId !== undefined
            ? '<p>Rival distributor:</p><div class="v-choice-row">' +
              distributors(rival.active)
                .map(
                  (id) =>
                    '<button class="v-button v-swap-choice" data-action="swap-confirm" data-id="' +
                    id +
                    '" aria-label="' +
                    escapeHTML(
                      "Swap for " +
                        card(id).name +
                        ", " +
                        resourceName(card(id).color) +
                        ", " +
                        card(id).crew,
                    ) +
                    '">' +
                    choiceName(id) +
                    "</button>",
                )
                .join("") +
              "</div>"
            : ""),
      };
    }
    case "discard": {
      const c = card(panel.id);
      return {
        heading: "Discard " + c.name + "?",
        text: "No cost. No resources gained.",
        body:
          '<div class="v-choice-row"><button type="button" class="v-button" data-action="discard-confirm" data-id="' +
          c.id +
          '">Discard card</button></div>',
      };
    }
    case "cash": {
      const c = card(panel.id);
      return {
        heading: "Cash " + c.name,
        text:
          "Discard this unactivated card to gain one resource." +
          (c.type === "legit" ? " Choose any type." : ""),
        body:
          (c.type === "legit"
            ? ""
            : "<p>You receive " + inlineToken(c.color, "1 " + resourceName(c.color)) + ".</p>") +
          '<div class="v-choice-row">' +
          (c.type === "legit" ? colors : [c.color])
            .map(
              (color) =>
                '<button type="button" class="v-button v-primary" data-action="cash-confirm" data-id="' +
                c.id +
                '" data-color="' +
                color +
                '">Cash for ' +
                inlineToken(color, "1 " + resourceName(color)) +
                "</button>",
            )
            .join("") +
          "</div>",
      };
    }
    case "operator": {
      const op = card(panel.id);
      const targets = rival.active.map(card).filter((c) => c.type === "illegal");
      const two = operatorTargetLimit(p, op) === 2;
      return {
        heading: "Choose a target · " + op.biz,
        phoneText:
          op.name +
          ": " +
          abilityLabel(op) +
          (two ? ". Pick a target, then optionally add a second." : ". Pick a target to see the cost."),
        text:
          op.name +
          (two
            ? ". Choose one or two targets, paying for each. Each choice shows the ability cost"
            : ". Select a rival distributor below. Each choice shows the ability cost") +
          (op.ability === "coerce" ? " and how many crew members will return to hand" : "") +
          ". Activation is already paid. Legit businesses are protected.",
        body:
          '<div class="v-targets">' +
          targets
            .map((c) => {
              const reason = operatorReason(game, op, c);
              const ids = affectedCards(game, op, c);
              return (
                '<button type="button" class="v-target" data-action="target" data-id="' +
                c.id +
                '">' +
                portrait(c, isZombie(game, c.id)) +
                "<span><strong>" +
                cardIdentity(c) +
                '</strong><span class="v-desktop-word">' +
                escapeHTML(op.ability === "coerce" ? c.crew + " · " + ids.length + " affected" : c.crew) +
                "</span>" +
                (op.ability === "coerce" ? phoneOnly(" ×" + ids.length) : "") +
                costTokens(operatorCost(op, c)) +
                '<span class="v-target-help' +
                (reason ? "" : " v-desktop-word") +
                '">' +
                escapeHTML(reason || "Select target") +
                "</span></span></button>"
              );
            })
            .join("") +
          "</div>" +
          (targets.length ? "" : "<p>No rival distributors can be targeted.</p>"),
      };
    }
    case "preview": {
      const op = card(panel.opId);
      const targetIds = panel.targetIds;
      const targets = targetIds.map(card);
      const cost = targets.flatMap((target) => operatorCost(op, target));
      const reason = operatorSelectionReason(game, op, targets);
      const ids = [...new Set(targets.flatMap((target) => affectedCards(game, op, target)))];
      const spareSlots = Math.max(0, capacity(p) - illegalCount(p));
      const destination = (i: number) =>
        op.ability === "kill" && !hasCrewBonus(rival, "Trailer Park")
          ? "Discard"
          : op.ability === "buy"
            ? i < spareSlots
              ? "Your businesses"
              : "Your hand"
            : "Rival’s hand";
      const extras =
        operatorTargetLimit(p, op) === 2 && targetIds.length === 1
          ? rival.active.map(card).filter((c) => c.type === "illegal" && !targetIds.includes(c.id))
          : [];
      const extraPicker = extras.length
        ? '<p><strong>Optional second target</strong></p><div class="v-choice-row">' +
          extras
            .map((c) => {
              const blocked = operatorSelectionReason(game, op, [...targets, c]);
              return (
                '<button type="button" class="v-button" data-action="operator-add-target" data-id="' +
                c.id +
                '" title="' +
                escapeHTML(blocked || "Add " + c.name) +
                '"' +
                blockedAttr(blocked) +
                ">" +
                cardIdentity(c) +
                " " +
                costTokens(operatorCost(op, c)) +
                "</button>"
              );
            })
            .join("") +
          "</div>"
        : targetIds.length === 2
          ? '<button type="button" class="v-button" data-action="operator-remove-target">Remove second target</button>'
          : "";
      return {
        heading: abilityLabel(op),
        text: op.name + " · " + op.biz,
        body:
          '<div class="v-payment-summary"><div class="v-desktop-word"><span>Activation already paid</span>' +
          costTokens(op.cost) +
          '</div><div class="v-pay-now"><strong class="v-desktop-word">Pay now</strong>' +
          phoneOnly(mark("cash") + '<span class="v-phone-label">Cost</span>') +
          costTokens(cost) +
          '</div></div><div class="v-affected">' +
          ids
            .map((id, i) => {
              const c = card(id);
              return (
                '<div class="v-affected-card" data-affected-id="' +
                id +
                '">' +
                portrait(c, isZombie(game, c.id)) +
                "<strong>" +
                cardIdentity(c) +
                "</strong><span>" +
                destination(i) +
                "</span></div>"
              );
            })
            .join("") +
          "</div>" +
          extraPicker +
          '<p class="v-secondary v-desktop-word">' +
          cardIdentity(op) +
          ' is discarded after use.</p><div class="v-choice-row"><button type="button" class="v-button" data-action="operator" aria-label="Change target" data-id="' +
          op.id +
          '">' +
          phoneLabel("Change target", "target", undefined, "Targets") +
          '</button><button type="button" class="v-button v-danger-button" data-action="operator-confirm" aria-label="' +
          escapeHTML("Pay " + costText(cost) + " & use operator") +
          '"' +
          blockedAttr(reason) +
          ">" +
          phoneLabel("Pay " + costText(cost) + " & use operator", operatorIcon(op), undefined, "Use") +
          "</button></div>" +
          (reason ? '<p class="v-block-reason">' + escapeHTML(reason) + "</p>" : ""),
      };
    }
    case "crew": {
      const crew = card(panel.id).crew;
      const count = crewMembers(crew).filter((x) => p.active.includes(x.id)).length;
      return {
        heading: crew,
        headingCrew: crew,
        text: count + "/3 active for you. " + CREW_BONUSES[crew],
        body: crewCards(game, crew),
      };
    }
    case "inspect": {
      const c = card(panel.id);
      const activation = activationReason(game, c);
      const isUndead = isZombie(game, c.id);
      const cost = activationCost(c, p);
      const mobileStats = [
        ["Type", escapeHTML(typeLabel(c))],
        ["Resource", suit(c.color) + " " + escapeHTML(resourceName(c.color))],
        ["Activation cost", cost.length ? costTokens(cost) : "Free with The Burbs"],
        [
          "Income",
          c.type === "illegal" || (c.type === "legit" && hasCrewBonus(p, "Night Shift"))
            ? inlineToken(c.color, "1 " + resourceName(c.color)) + " per turn"
            : "None",
        ],
        ...(c.type === "legit" ? [["Distributor slots", "+3"]] : []),
        ...(c.type === "operator"
          ? [
              [
                "Ability",
                operatorBadge(c, true) + (c.ability === "buy" ? " · 2× target cost" : " · target cost"),
              ],
            ]
          : []),
      ]
        .map(([label, value]) => "<div><dt>" + label + "</dt><dd>" + value + "</dd></div>")
        .join("");
      return {
        heading: c.name + (isUndead ? " · Zombie" : ""),
        phoneText:
          c.type === "legit"
            ? "Protected from operators."
            : c.type === "operator"
              ? "One use, then discarded."
              : c.biz,
        text:
          c.type === "illegal"
            ? c.biz
            : c.type === "legit"
              ? "You need three active legit businesses for an expansion win. Normally adds three distributor slots. Protected from operators."
              : "Maximum two active operators per player. Produces no resources and does not count toward victory. Discarded after use, freeing a slot.",
        body:
          (c.type === "illegal"
            ? '<p class="v-desktop-word">Produces ' +
              inlineToken(c.color, "1 " + resourceName(c.color)) +
              " per turn while active.</p>"
            : "") +
          '<div class="v-inspect-grid"><div class="v-inspect-art"><div class="v-desktop-word">' +
          portrait(c, isUndead) +
          '</div><div class="v-phone-only v-inspect-full">' +
          fullCardPortrait(c, isUndead) +
          '</div></div><div class="v-inspect-content"><dl class="v-phone-only v-inspect-stats" aria-label="Card stats">' +
          mobileStats +
          '</dl><div class="v-desktop-word v-inspect-cost"><span class="v-secondary">Activation cost</span>' +
          (cost.length ? costTokens(cost) : "Free with The Burbs") +
          "</div>" +
          (c.type === "operator"
            ? '<p class="v-desktop-word">' +
              operatorBadge(c, true) +
              ". After activation, pay " +
              (c.ability === "buy" ? "twice the target’s cost." : "the target’s cost.") +
              "</p>"
            : "") +
          '<div class="v-inspect-actions">' +
          (c.type === "illegal" && !game.tutorial
            ? '<button type="button" class="v-button" data-action="crew" data-id="' +
              c.id +
              '">' +
              crewMark(c.crew) +
              " Inspect " +
              escapeHTML(c.crew) +
              "</button><p>" +
              publicLocation(game, c.id) +
              "</p>"
            : "") +
          (p.hand.includes(c.id)
            ? '<p class="v-block-reason">' +
              escapeHTML(activation || "Ready to activate") +
              '</p><div class="v-choice-row"><button type="button" class="v-button v-primary" data-action="activate" data-id="' +
              c.id +
              '"' +
              blockedAttr(activation) +
              '>Activate</button><button type="button" class="v-button" data-action="cash" data-id="' +
              c.id +
              '"' +
              blockedAttr(cashReason(game, c)) +
              ">Cash card</button>" +
              (p.hand.length >= HAND_LIMIT
                ? '<button type="button" class="v-button" data-action="discard" data-id="' +
                  c.id +
                  '"' +
                  blockedAttr(discardReason(game)) +
                  ">Discard</button>"
                : "") +
              "</div>"
            : "") +
          (c.type === "operator" && p.active.includes(c.id)
            ? '<button type="button" class="v-button v-danger-button" data-action="operator" data-id="' +
              c.id +
              '"' +
              blockedAttr(gateReason(game)) +
              ">See Targets</button>"
            : "") +
          "</div></div></div>",
      };
    }
    case "trim": {
      const limit = resourceLimit(p);
      const excess = total(p.res) - limit;
      return {
        heading: "Keep your best " + limit + " resources",
        text:
          "Discard " + excess + " excess resource" + (excess === 1 ? "" : "s") + " before taking actions.",
        body:
          '<div class="v-choice-row">' +
          colors
            .map(
              (color) =>
                '<button type="button" class="v-button" data-action="trim" data-color="' +
                color +
                '"' +
                blockedAttr(!p.res[color]) +
                ">Discard " +
                inlineToken(color, "1 " + resourceName(color)) +
                " · " +
                p.res[color] +
                " held</button>",
            )
            .join("") +
          "</div>",
      };
    }
    case "legit_cash": {
      const choices = p.hand.filter((id) => card(id).type === "legit");
      return {
        heading: "Cash one legit business",
        text: "You drew a fourth legit business. Choose any inactive legit business, including the one just drawn, and take your resources.",
        body:
          '<div class="v-forced-legit-grid">' +
          choices.map((id) => forcedLegitCardView(game, id)).join("") +
          "</div>",
      };
    }
    case "new":
      return {
        heading: "Deal a new game?",
        text: "Your current game will be replaced by a fresh deal.",
        body: '<button type="button" class="v-button v-primary" data-action="restart">Deal new game</button>',
      };
  }
}

export function renderPanel(ui: Ui, game: GameState): void {
  const d = el(ui, "v-decision");
  const panel = ui.panel;
  // Target choices sit with the operators; every other decision sits above the hand.
  if (panel && (panel.type === "operator" || panel.type === "preview")) {
    const section = el(ui, "v-operators-section");
    if (d.parentElement !== section) section.appendChild(d);
  } else {
    const handSection = el(ui, "v-hand").parentElement;
    if (handSection && d.parentElement !== handSection.parentElement) handSection.before(d);
  }
  d.hidden = !panel;
  if (!panel) {
    d.innerHTML = "";
    return;
  }
  const { heading, text, body, phoneText, headingCrew } = panelView(game, panel);
  d.dataset.panel = panel.type;
  const forced = panel.type === "trim" || panel.type === "legit_cash";
  d.innerHTML =
    '<div class="v-decision-head"><h2 id="v-decision-title">' +
    (headingCrew ? crewMark(headingCrew) : "") +
    textWithCards(heading) +
    "</h2>" +
    (!forced
      ? '<button type="button" class="v-button v-close" data-action="close" aria-label="Close">' +
        phoneLabel("Close", "close") +
        "</button>"
      : "") +
    "</div>" +
    (text
      ? phoneText
        ? '<p class="v-desktop-word">' +
          textWithCards(text) +
          '</p><p class="v-phone-only v-panel-brief">' +
          textWithCards(phoneText) +
          "</p>"
        : "<p>" + textWithCards(text) + "</p>"
      : "") +
    body;
}
