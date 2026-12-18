/**
 * The City of Vice interface. `mount` wires one root element to the rules
 * engine: it draws the screens, turns clicks into engine commands, runs the
 * rival's turn on a timer and saves after every change. All state lives in
 * this call's closure, so several mounts can coexist.
 */
import {
  gameColors,
  activationCost,
  apply,
  autoPayment,
  card,
  emptyBank,
  findCard,
  hasCrewBonus,
  isColor,
  isZombie,
  legalTurn,
  newGame,
  newTutorial,
  resourceLimit,
  rivalStep,
  total,
  tradeRate,
} from "../engine/index.ts";
import type { Color, Command, GameState, LogEntry } from "../engine/index.ts";
import {
  ACHIEVEMENTS,
  loadAchievements,
  recordOutcome,
  saveAchievements,
  unlockAchievement,
} from "../app/achievements.ts";
import { clearSession, loadSession, newSession, saveSession } from "../app/storage.ts";
import type { Session } from "../app/storage.ts";
import { renderBoard, renderCatalog, renderStockpile } from "./board.ts";
import { el, focusOn, scrollTo } from "./context.ts";
import type { Panel, Screen, Ui } from "./context.ts";
import { fadeToOutcome, playOperatorFX, showVictoryWarning } from "./fx.ts";
import { escapeHTML } from "./html.ts";
import { warmCardArt } from "./art.ts";
import { phonePreview } from "./phone-previews.ts";
import { achievementBadge, renderLobby } from "./lobby.ts";
import { forcedPanel, renderPanel } from "./panel.ts";
import {
  activationReason,
  drawReason,
  discardReason,
  guidance,
  operatorReason,
  stockpileTradeAllowed,
  swapReason,
  tradeReason,
  tutorialHint,
} from "./reasons.ts";

export interface MountOptions {
  /** Where saves and achievements are kept. Defaults to the page's localStorage. */
  storage?: Storage;
  /** Supplies the seed for each new game. Defaults to a random 32-bit number. */
  seed?: () => number;
}

export interface Mounted {
  /** Stops timers and click handling. The markup is left as it is. */
  destroy(): void;
}

/** Used when the browser refuses storage: play continues, nothing is kept. */
function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: (key, value) => void items.set(key, String(value)),
  };
}

function pageStorage(root: HTMLElement): Storage {
  try {
    const storage = root.ownerDocument.defaultView?.localStorage;
    if (storage) return storage;
  } catch {
    // Storage can be blocked outright (private modes, sandboxed frames).
  }
  return memoryStorage();
}

function randomSeed(): number {
  try {
    const words = new Uint32Array(1);
    globalThis.crypto.getRandomValues(words);
    return words[0] ?? 0;
  } catch {
    return Math.floor(Math.random() * 0x100000000);
  }
}

const sameEntry = (a: LogEntry, b: LogEntry | undefined): boolean =>
  !!b && a.turn === b.turn && a.side === b.side && a.msg === b.msg;

/** What was logged on the rival's turn between two states, oldest first. */
function rivalEvents(before: GameState, after: GameState): string[] {
  const old = before.logs;
  const now = after.logs;
  // Logs are newest-first and capped, so the old log reappears shifted down.
  let added = Math.max(0, now.length - old.length);
  while (added < now.length && !now.slice(added).every((entry, i) => sameEntry(entry, old[i]))) added++;
  return now
    .slice(0, added)
    .filter((entry) => entry.side === 1)
    .reverse()
    .map((entry) => entry.msg);
}

interface FocusKey {
  action: string;
  id: string | undefined;
  color: string | undefined;
  direction: string | undefined;
}

export function mount(root: HTMLElement, options: MountOptions = {}): Mounted {
  const storage = options.storage ?? pageStorage(root);
  const seed = options.seed ?? randomSeed;
  const pending = new Set<() => void>();
  let rivalTimer: (() => void) | null = null;
  let rivalWatchdog: (() => void) | null = null;
  let beforeTutorial: Session | null = null;
  let previousTutorialHint: ReturnType<typeof tutorialHint> = null;

  const loaded = loadSession(storage);
  const ui: Ui = {
    root,
    storage,
    session: loaded.status === "ok" ? loaded.session : null,
    savedUnreadable: loaded.status === "invalid",
    achievements: loadAchievements(storage),
    screen: "menu",
    panel: null,
    notice: "Collect your income to begin.",
    isError: false,
    catalogPage: 0,
    fxQueue: [],
    fxPlaying: false,
    fxAwaitingOK: false,
    endTransition: false,
    warningAwaiting: false,
    later(run, ms) {
      const id = setTimeout(() => {
        pending.delete(cancel);
        run();
      }, ms);
      const cancel = (): void => {
        clearTimeout(id);
        pending.delete(cancel);
      };
      pending.add(cancel);
      return cancel;
    },
  };

  const toast = root.ownerDocument.createElement("div");
  toast.className = "v-achievement-toast";
  toast.setAttribute("role", "status");
  toast.setAttribute("aria-live", "polite");
  toast.setAttribute("aria-atomic", "true");
  root.append(toast);
  let clearToast: (() => void) | null = null;
  let shownBadges: string[] = [];

  function announceAchievements(ids: readonly string[]): void {
    if (!ids.length) return;
    clearToast?.();
    shownBadges = [...shownBadges, ...ids];
    const badges = shownBadges.flatMap((id) => ACHIEVEMENTS.filter((item) => item.id === id));
    toast.innerHTML =
      "<strong>" +
      (badges.length === 1 ? "Achievement unlocked" : "Achievements unlocked") +
      "</strong><ul>" +
      badges
        .map(
          (item) =>
            '<li><span class="v-achievement-toast-badge" aria-hidden="true">' +
            achievementBadge(item) +
            "</span>" +
            escapeHTML(item.name) +
            "</li>",
        )
        .join("") +
      "</ul>";
    clearToast = ui.later(() => {
      toast.replaceChildren();
      shownBadges = [];
      clearToast = null;
    }, 6000);
  }

  function recordAchievements(session: Session): void {
    if (session.game.tutorial || session.game.winner === null || session.achievementsRecorded) return;
    session.achievementsRecorded = true;
    const { record, unlocked } = recordOutcome(ui.achievements, session.game, session.usedOperator);
    ui.achievements = record;
    saveAchievements(storage, record);
    session.newAchievements = unlocked;
    announceAchievements(unlocked);
  }

  const tutorialTip = el(ui, "v-tutorial-tip");
  const doneDialog = el(ui, "v-tutorial-done") as HTMLDialogElement;
  const viewport = root.ownerDocument.defaultView;
  // Move the original controls to their phone slots without duplicating them.
  // On desktop and in the lobby they keep their original homes.
  const mobileChrome = [
    [root.querySelector("#v-recap"), root.querySelector("#v-tools-recap")],
    [root.querySelector("#v-swap-control"), root.querySelector("#v-hand-crew-action")],
  ].flatMap(([element, slot]) => {
    if (!element || !slot) return [];
    const home = root.ownerDocument.createComment("mobile control home");
    element.before(home);
    return [{ element, slot, home }];
  });

  function syncMobileChrome(inMatch = ui.screen === "game"): void {
    const dockOnPhone = root.dataset.layout === "mobile" && inMatch;
    for (const { element, slot, home } of mobileChrome) {
      if (dockOnPhone) {
        if (element.parentElement !== slot) slot.append(element);
      } else if (element.previousSibling !== home) home.after(element);
    }
  }
  let tutorialAnchor: HTMLButtonElement | null = null;
  const frozen = (): boolean => ui.fxPlaying || ui.endTransition || ui.warningAwaiting;

  function tell(text: string, error = false): void {
    ui.notice = text;
    ui.isError = error;
  }

  // Redrawing replaces the buttons, so remember which one had the keyboard
  // focus and hand it back to its replacement.
  function focusedAction(): FocusKey | null {
    const active = root.ownerDocument.activeElement as HTMLElement | null;
    const action = active?.dataset?.action;
    if (!active || !action || !root.contains(active)) return null;
    return {
      action,
      id: active.dataset.id,
      color: active.dataset.color,
      direction: active.dataset.direction,
    };
  }

  function restoreFocus(key: FocusKey | null): void {
    if (!key || frozen()) return;
    for (const button of root.querySelectorAll<HTMLButtonElement>("button[data-action]")) {
      const data = button.dataset;
      if (data.action !== key.action || data.id !== key.id || data.color !== key.color) continue;
      if (data.direction !== key.direction || button.disabled || button.closest("[hidden]")) continue;
      if (root.ownerDocument.activeElement !== button) focusOn(button);
      return;
    }
  }

  function save(): void {
    if (ui.session && !ui.session.game.tutorial) saveSession(storage, ui.session);
  }

  let stockpileFrom: Color | undefined;

  function updateStockpile(from?: Color): void {
    stockpileFrom = from;
    if (!ui.session || ui.screen !== "game") return;
    const focus = focusedAction();
    renderStockpile(ui, ui.session.game, from);
    restoreFocus(focus);
  }

  function render(): void {
    if (frozen()) return;
    stockpileFrom = undefined;
    const focus = focusedAction();
    clearTutorialControls();
    // Keep the reusable effect panel outside card grids before they are redrawn.
    let fxBox = root.querySelector<HTMLElement>("#v-operator-fx");
    if (!fxBox) {
      fxBox = root.ownerDocument.createElement("section");
      fxBox.id = "v-operator-fx";
      fxBox.hidden = true;
      fxBox.setAttribute("aria-live", "polite");
    }
    root.insertBefore(fxBox, el(ui, "v-game-board"));

    const session = ui.session;
    if (session && ui.screen === "game") {
      const fx = ui.fxQueue.shift();
      if (fx) {
        playOperatorFX(ui, fx, dismissOperatorResult);
        return;
      }
      if (session.game.winner !== null) {
        // Count the result and store it before the fade, so a reload during
        // the animation can neither lose the outcome nor count it twice.
        recordAchievements(session);
        save();
        fadeToOutcome(
          ui,
          () => {
            ui.screen = "outcome";
            syncMobileChrome();
            renderLobby(ui);
          },
          save,
        );
        return;
      }
      if (showVictoryWarning(ui, session, dismissVictoryWarning)) return;
    }
    syncMobileChrome();
    if (renderLobby(ui) || !session) {
      restoreFocus(focus);
      return;
    }
    renderBoard(ui, session);
    syncHandNavigation();
    const forced = forcedPanel(session.game);
    if (forced) ui.panel = forced;
    else if (ui.panel && ["trim", "draw_discard", "legit_cash"].includes(ui.panel.type)) ui.panel = null;
    renderStockpile(ui, session.game);
    renderPanel(ui, session.game);
    renderCatalog(ui);
    highlightTutorial(session.game);
    save();
    restoreFocus(focus);
  }

  function positionTutorialTip(): void {
    if (!tutorialAnchor || tutorialTip.hidden || !viewport) return;
    const rect = tutorialAnchor.getBoundingClientRect();
    const width = tutorialTip.offsetWidth;
    const height = tutorialTip.offsetHeight;
    tutorialTip.style.left = Math.max(8, Math.min(rect.left, viewport.innerWidth - width - 8)) + "px";
    tutorialTip.style.top =
      Math.max(
        8,
        rect.bottom + height + 16 < viewport.innerHeight ? rect.bottom + 8 : rect.top - height - 8,
      ) + "px";
  }

  function clearTutorialControls(): void {
    tutorialAnchor = null;
    tutorialTip.hidden = true;
    root
      .querySelectorAll(".v-tutorial-focus")
      .forEach((button) => button.classList.remove("v-tutorial-focus"));
    for (const button of root.querySelectorAll<HTMLButtonElement>("button[data-tutorial-locked]")) {
      button.disabled = false;
      delete button.dataset.tutorialLocked;
    }
  }

  function setPhoneView(view: "hand" | "board" | "operators" | "tools"): void {
    if (stockpileFrom !== undefined) updateStockpile();
    root.dataset.phoneView = view;
    for (const tab of root.querySelectorAll<HTMLButtonElement>('[data-action="phone-view"]'))
      tab.setAttribute("aria-pressed", String(tab.dataset.view === view));
    syncHandNavigation();
  }

  const handRail = el(ui, "v-hand");
  function handPosition(): { cards: HTMLElement[]; index: number } {
    const cards = [...handRail.querySelectorAll<HTMLElement>(":scope > .v-character")];
    const left = handRail.getBoundingClientRect().left;
    let index = 0;
    for (let i = 1; i < cards.length; i++) {
      if (
        Math.abs(cards[i]!.getBoundingClientRect().left - left) <
        Math.abs(cards[index]!.getBoundingClientRect().left - left)
      )
        index = i;
    }
    return { cards, index };
  }
  // Keep the same framing at every resolution and keep decoded neighbors around.
  // The cache lives only as long as the cards remain in the player's hand.
  const handArt = new Map<number, { preview: HTMLImageElement; sharp?: HTMLImageElement }>();
  function handImage(className: string): HTMLImageElement {
    const image = root.ownerDocument.createElement("img");
    image.className = className;
    image.alt = "";
    image.draggable = false;
    image.decoding = "async";
    return image;
  }

  function syncPhonePortrait(cards: HTMLElement[], index: number): void {
    const uri = root.ownerDocument.baseURI;
    const onPhoneHand =
      root.dataset.layout === "mobile" &&
      root.dataset.phoneView === "hand" &&
      !el(ui, "v-game-board").hidden &&
      /^https?:/.test(uri);
    const stillHeld = new Set(cards.map((item) => Number(item.dataset.cardId)));
    for (const id of handArt.keys()) if (!stillHeld.has(id)) handArt.delete(id);

    for (let i = 0; i < cards.length; i++) {
      const item = cards[i]!;
      const portrait = item.querySelector(".v-portrait");
      const id = Number(item.dataset.cardId);
      const previewUrl = phonePreview(id);
      if (!portrait) continue;
      if (!onPhoneHand || !previewUrl || portrait.classList.contains("v-portrait-zombie")) {
        portrait
          .querySelectorAll(".v-phone-portrait-preview, .v-phone-portrait-image")
          .forEach((image) => image.remove());
        continue;
      }
      let art = handArt.get(id);
      if (!art) {
        const preview = handImage("v-phone-portrait-preview");
        preview.src = previewUrl;
        art = { preview };
        handArt.set(id, art);
      }
      if (art.preview.parentElement !== portrait) portrait.append(art.preview);
      if (!art.sharp && Math.abs(i - index) <= 1) {
        const sharp = handImage("v-phone-portrait-image");
        sharp.setAttribute("fetchpriority", i === index ? "high" : "low");
        sharp.src = new URL("phone-art/card-" + id + ".webp", uri).href;
        sharp.decode().then(
          () => sharp.classList.add("is-ready"),
          () => {
            /* The matching preview is still available if the HD download fails. */
          },
        );
        art.sharp = sharp;
      }
      if (art.sharp && art.sharp.parentElement !== portrait) portrait.append(art.sharp);
      if (i === index && art.sharp?.getAttribute("fetchpriority") !== "high")
        art.sharp?.setAttribute("fetchpriority", "high");
    }
  }

  function syncHandNavigation(): void {
    const { cards, index } = handPosition();
    syncPhonePortrait(cards, index);
    el(ui, "v-phone-card-position").textContent = cards.length ? `${index + 1}/${cards.length}` : "0";
    for (const chip of el(ui, "v-phone-jump").querySelectorAll<HTMLButtonElement>("button")) {
      chip.setAttribute("aria-pressed", String(cards[index]?.dataset.cardId === chip.dataset.id));
    }
    for (const arrow of root.querySelectorAll<HTMLButtonElement>('[data-action="phone-card"]'))
      arrow.disabled = !cards[index + Number(arrow.dataset.direction)];
  }

  let handScrollFrame: number | undefined;
  function queueHandNavigation(): void {
    if (!viewport?.requestAnimationFrame) return syncHandNavigation();
    if (handScrollFrame !== undefined) return;
    handScrollFrame = viewport.requestAnimationFrame(() => {
      handScrollFrame = undefined;
      syncHandNavigation();
    });
  }

  function highlightTutorial(game: GameState): void {
    const hint = tutorialHint(game);
    const changed = hint !== previousTutorialHint;
    previousTutorialHint = hint;
    if (!hint) return;
    if (changed && root.dataset.layout === "mobile") setPhoneView(hint === "use" ? "operators" : "hand");
    const selector =
      hint === "activate"
        ? '#v-hand [data-action="activate"]:not(:disabled)'
        : hint === "draw"
          ? ui.panel?.type === "draw"
            ? '[data-action="draw-confirm"]:not(:disabled), [data-action="pay-plus"]:not(:disabled)'
            : "#v-draw:not(:disabled)"
          : "#v-end:not(:disabled)";
    const lesson = game.tutorialLesson;
    const lessonSelector =
      hint === "cash" && lesson
        ? ui.panel?.type === "cash"
          ? '[data-action="cash-confirm"]:not(:disabled)'
          : '#v-hand [data-action="cash"][data-id="' + lesson.cashId + '"]:not(:disabled)'
        : hint === "third" && lesson
          ? '#v-hand [data-action="activate"][data-id="' + lesson.activateId + '"]:not(:disabled)'
          : hint === "hire" && lesson
            ? '#v-hand [data-action="activate"][data-id="' + lesson.operatorId + '"]:not(:disabled)'
            : hint === "use" && lesson
              ? ui.panel?.type === "operator"
                ? '[data-action="target"][data-id="' + lesson.targetId + '"]:not(:disabled)'
                : ui.panel?.type === "preview"
                  ? '[data-action="operator-confirm"]:not(:disabled)'
                  : '#v-operators [data-action="operator"][data-id="' +
                    lesson.operatorId +
                    '"]:not(:disabled)'
              : hint === "buy" && lesson
                ? ui.panel?.type === "payment"
                  ? (ui.panel.picks.length
                      ? '[data-action="generic-confirm"]'
                      : '[data-action="generic-pick"]') + ":not(:disabled)"
                  : '#v-hand [data-action="activate"][data-id="' + lesson.legitId + '"]:not(:disabled)'
                : selector;
    // Prefer the confirm button over the resource buttons once a payment is ready.
    const button =
      (hint === "draw" && ui.panel?.type === "draw"
        ? root.querySelector<HTMLButtonElement>('[data-action="draw-confirm"]:not(:disabled)')
        : null) ?? root.querySelector<HTMLButtonElement>(lessonSelector);
    if (!button) return;

    for (const control of root.querySelectorAll<HTMLButtonElement>(
      'button:is([data-action="end"], [data-action="activate"], [data-action="cash"], [data-action="draw"], [data-action="trade"], [data-action="swap"], [data-action="operator"], [data-action="target"], [data-action="generic-pick"])',
    )) {
      if (control === button || control.disabled) continue;
      control.disabled = true;
      control.dataset.tutorialLocked = "true";
    }
    button.classList.add("v-tutorial-focus");
    if (changed) scrollTo(button, { behavior: "instant", block: "nearest" });
    const [title, copy] = guidance(game);
    el(ui, "v-tutorial-tip-title").textContent = title;
    el(ui, "v-tutorial-tip-copy").textContent = copy;
    tutorialAnchor = button;
    tutorialTip.hidden = false;
    positionTutorialTip();
  }

  /** Redraws only the decision box. */
  function refreshPanel(): void {
    if (!ui.session) return;
    const focus = focusedAction();
    clearTutorialControls();
    updateStockpile();
    renderPanel(ui, ui.session.game);
    highlightTutorial(ui.session.game);
    restoreFocus(focus);
  }

  function showPanel(value: Panel): void {
    ui.panel = value;
    refreshPanel();
    scrollTo(el(ui, "v-decision"), { behavior: "auto", block: "start" });
  }

  function dismissVictoryWarning(): void {
    if (!ui.warningAwaiting) return;
    ui.warningAwaiting = false;
    el(ui, "v-victory-alert").hidden = true;
    render();
  }

  function dismissOperatorResult(): void {
    if (!ui.fxAwaitingOK || ui.endTransition) return;
    ui.fxAwaitingOK = false;
    ui.fxPlaying = false;
    const box = el(ui, "v-operator-fx");
    box.hidden = true;
    box.innerHTML = "";
    render();
  }

  function stopRival(): void {
    rivalTimer?.();
    rivalTimer = null;
    rivalWatchdog?.();
    rivalWatchdog = null;
  }

  function show(screen: Screen): void {
    stopRival();
    if (screen === "menu" && ui.session?.game.tutorial) {
      ui.session = beforeTutorial;
      beforeTutorial = null;
      previousTutorialHint = null;
      ui.fxQueue = [];
      ui.catalogPage = 0;
    }
    ui.panel = null;
    ui.screen = screen;
    render();
  }

  function startTutorial(): void {
    stopRival();
    setPhoneView("hand");
    if (!ui.session?.game.tutorial) beforeTutorial = ui.session;
    ui.session = newSession(newTutorial(seed()));
    ui.fxQueue = [];
    ui.catalogPage = 0;
    ui.panel = null;
    ui.screen = "game";
    tell(
      "Start by collecting income from your starting distributor. Then activate a matching card or cash a card for another resource.",
    );
    render();
  }

  /** Leaves the current game for the opening choice. */
  function openingScreen(): void {
    // An unreadable save stays put until a new game actually replaces it.
    if (!ui.savedUnreadable) clearSession(storage);
    ui.session = null;
    ui.fxQueue = [];
    show("choose");
  }

  /** Sends one of the player's commands to the engine and shows the result. */
  function act(command: Command, success?: string): void {
    const session = ui.session;
    if (!session) return;
    const finalLesson =
      tutorialHint(session.game) === "buy" &&
      command.type === "activate" &&
      command.id === session.game.tutorialLesson?.legitId;
    const result = apply(session.game, 0, command);
    if (!result.ok) tell(result.error, true);
    else {
      session.game = result.state;
      if (command.type === "use_operator") session.usedOperator = true;
      if (!session.game.tutorial && command.type === "activate" && isZombie(session.game, command.id)) {
        const record = unlockAchievement(ui.achievements, "zombie-attack");
        if (record !== ui.achievements) {
          ui.achievements = record;
          saveAchievements(storage, record);
          announceAchievements(["zombie-attack"]);
        }
      }
      if (result.fx) ui.fxQueue.push(result.fx);
      tell(success || result.state.logs[0]?.msg || "Done.");
      ui.panel = null;
      recordAchievements(session);
      save(); // before any result animation, so a reload cannot undo the action
    }
    render();
    if (finalLesson && result.ok && !doneDialog.open) doneDialog.showModal();
  }

  function refuse(reason: string): void {
    tell(reason, true);
    render();
  }

  /**
   * Hands the turn to the rival and plays it one action at a time. With
   * `resume`, continues a rival turn that was already under way.
   */
  function beginRival(resume = false): void {
    const session = ui.session;
    if (!session) return;
    stopRival();
    ui.panel = null;
    if (!resume) {
      const before = session.game;
      const result = apply(before, 0, { type: "end_turn" });
      if (!result.ok) {
        refuse(result.error);
        return;
      }
      session.game = result.state;
      session.rivalSteps = 0;
      session.aiRecap = { turn: before.turn, events: rivalEvents(before, result.state) };
      save();
    } else if (!session.aiRecap) session.aiRecap = { turn: session.game.turn, events: [] };
    tell("Rival’s turn. Follow the recap below.");

    const stillRivalsTurn = (): boolean =>
      ui.session === session &&
      ui.screen === "game" &&
      session.game.current === 1 &&
      session.game.winner === null;
    const armWatchdog = (): void => {
      rivalWatchdog?.();
      rivalWatchdog = ui.later(() => {
        rivalWatchdog = null;
        if (!stillRivalsTurn()) return;
        if (frozen() || root.ownerDocument.hidden) armWatchdog();
        else beginRival(true);
      }, 4200);
    };

    const step = (): void => {
      rivalTimer = null;
      if (!stillRivalsTurn()) {
        stopRival();
        return;
      }
      if (frozen()) {
        rivalTimer = ui.later(step, 100);
        return;
      }
      armWatchdog();
      const before = session.game;
      const result = rivalStep(before, session.rivalSteps);
      session.game = result.state;
      session.aiRecap?.events.push(...rivalEvents(before, result.state));
      if (result.fx) ui.fxQueue.push(result.fx);
      if (!result.done) session.rivalSteps++;
      else if (result.state.winner === null) session.rivalSteps = 0;
      recordAchievements(session);
      save();
      if (!result.done) {
        rivalTimer = ui.later(step, session.rivalSteps > 10 ? 50 : 140);
        render();
        return;
      }
      stopRival();
      if (result.state.winner === null) tell("Your turn. Income collected.");
      else tell(result.state.logs[0]?.msg || "Game over.");
      render();
    };
    armWatchdog();
    rivalTimer = ui.later(step, 180);
    render();
  }

  function resumeVisibleRival(): void {
    const game = ui.session?.game;
    if (
      !root.ownerDocument.hidden &&
      ui.screen === "game" &&
      game?.current === 1 &&
      game.winner === null &&
      !frozen()
    ) {
      beginRival(true);
    }
  }

  function onClick(event: Event): void {
    const origin = event.target as Element | null;
    const button =
      origin && typeof origin.closest === "function"
        ? origin.closest<HTMLButtonElement>("button[data-action]")
        : null;
    if (!button || button.disabled) return;
    const pressed = button.dataset.action;
    if (pressed === "tutorial-continue") {
      doneDialog.close();
      return;
    }

    if (pressed === "warning-ok") return dismissVictoryWarning();
    if (pressed === "operator-ok") return dismissOperatorResult();
    if (frozen()) return;

    const id = Number(button.dataset.id);
    const color = button.dataset.color;

    // Screens.
    if (pressed === "phone-view") {
      const view = button.dataset.view;
      if (view === "hand" || view === "board" || view === "operators" || view === "tools") {
        setPhoneView(view);
        if (view !== "hand" && ui.panel?.type === "swap") {
          ui.panel = null;
          refreshPanel();
        }
      }
      return;
    }
    if (pressed === "phone-card") {
      const { cards, index } = handPosition();
      const destination = cards[index + Number(button.dataset.direction)];
      if (destination)
        handRail.scrollLeft +=
          destination.getBoundingClientRect().left - handRail.getBoundingClientRect().left;
      syncHandNavigation();
      return;
    }
    if (pressed === "phone-jump") {
      const destination = handPosition().cards.find((tile) => tile.dataset.cardId === button.dataset.id);
      if (destination) {
        handRail.scrollLeft +=
          destination.getBoundingClientRect().left - handRail.getBoundingClientRect().left;
        syncHandNavigation();
      }
      return;
    }
    if (pressed === "mobile-fold") {
      const section = button.closest<HTMLElement>(".v-mobile-fold");
      if (!section) return;
      const expanded = button.getAttribute("aria-expanded") !== "true";
      section.dataset.mobileExpanded = String(expanded);
      button.setAttribute("aria-expanded", String(expanded));
      const label = button.querySelector(".v-desktop-word");
      if (label) label.textContent = expanded ? "Hide cards" : "Show cards";
      return;
    }
    if (pressed === "main-menu") return show("menu");
    if (pressed === "show-rules") return show("rules");
    if (pressed === "show-achievements") return show("achievements");
    if (pressed === "opening") return openingScreen();
    if (pressed === "tutorial") return startTutorial();
    if (pressed === "resume") {
      const session = ui.session;
      if (!session || session.game.winner !== null) return;
      ui.screen = "game";
      ui.panel = null;
      tell("Your game has been restored.");
      if (session.game.current === 1) beginRival(true);
      else render();
      return;
    }
    if (pressed === "choose-opening") {
      if (ui.screen !== "choose") return;
      const started = newGame(seed(), id);
      if (!started.ok) return;
      setPhoneView("hand");
      stopRival();
      ui.session = newSession(started.state);
      ui.savedUnreadable = false;
      ui.fxQueue = [];
      ui.panel = null;
      ui.screen = "game";
      const rivalOpening = started.state.players[1].active[0];
      tell(
        "You start with " +
          card(id).name +
          ". Rival chose " +
          (rivalOpening === undefined ? "a distributor" : card(rivalOpening).name) +
          ". Collect your income to begin.",
      );
      render();
      return;
    }

    const session = ui.session;
    if (!session) return;
    const game = session.game;
    const p = game.players[0];
    const action = pressed === "end" && game.winner !== null ? "restart" : pressed;
    const panel = ui.panel;

    // Looking around: allowed at any time.
    if (action === "close") {
      // A forced step cannot be dismissed; closing a card or crew view returns to it.
      ui.panel = forcedPanel(game);
      refreshPanel();
      return;
    }
    if (action === "inspect") {
      if (findCard(id)) showPanel({ type: "inspect", id });
      return;
    }
    if (action === "crew") {
      if (findCard(id)?.type === "illegal") showPanel({ type: "crew", id });
      return;
    }
    if (action === "rules") {
      const rules = el(ui, "v-rules") as HTMLDetailsElement;
      rules.open = true;
      scrollTo(rules, { behavior: "instant", block: "nearest" });
      return;
    }
    if (action === "catalog-page") {
      const direction = Number(button.dataset.direction) || 0;
      ui.catalogPage = Math.max(0, Math.min(game.tutorial ? 1 : 2, ui.catalogPage + direction));
      const focus = focusedAction();
      renderCatalog(ui);
      restoreFocus(focus);
      return;
    }
    if (action === "new") return showPanel({ type: "new" });
    if (action === "restart") return game.tutorial ? startTutorial() : openingScreen();

    // Turn flow.
    if (action === "end") {
      if (game.winner !== null || game.current !== 0) return;
      if (game.phase === "ready")
        return act(
          { type: "collect_income" },
          game.tutorial
            ? "Use your income to activate the matching distributor, or cash a card to get another color."
            : "Income collected. Take as many actions as you can afford.",
        );
      if (game.phase === "trim") return showPanel({ type: "trim" });
      if (legalTurn(game, 0)) beginRival();
      return;
    }
    if (action === "trim") {
      if (game.current !== 0 || game.phase !== "trim" || !isColor(color) || p.res[color] <= 0) return;
      const result = apply(game, 0, { type: "trim", color });
      if (!result.ok) return refuse(result.error);
      session.game = result.state;
      if (result.state.phase !== "trim") {
        ui.panel = null;
        tell("You kept " + resourceLimit(result.state.players[0]) + " resources. Your actions are ready.");
      }
      render();
      return;
    }
    if (action === "draw-discard")
      return act({ type: "discard_draw_choice", id }, "Card discarded. Continue your turn.");
    if (action === "legit-cash-confirm" || action === "cash-confirm") {
      const choices = button.closest(".v-cash-choices");
      const [first, extra] = Array.from(
        choices?.querySelectorAll<HTMLSelectElement>("[data-cash-choice]") ?? [],
        (select) => select.value,
      );
      const selected = choices ? first : color;
      if (choices && (!isColor(first) || !isColor(extra))) {
        const missing = Array.from(choices.querySelectorAll<HTMLSelectElement>("select")).find(
          (select) => !select.value,
        );
        focusOn(missing);
        return;
      }
      if (isColor(selected))
        act({
          type: action === "legit-cash-confirm" ? "cash_pending_legit" : "cash",
          id,
          color: selected,
          ...(isColor(extra) ? { extraColor: extra } : {}),
        });
      return;
    }
    if (!legalTurn(game, 0)) return;

    // Cards in hand.
    if (action === "activate") {
      const c = findCard(id);
      if (!c) return;
      const reason = activationReason(game, c);
      if (reason) return refuse(reason);
      const cost = activationCost(c, p);
      if (cost.includes("Any")) showPanel({ type: "payment", id, cost, picks: [] });
      else act({ type: "activate", id });
      return;
    }
    if (action === "generic-pick" && panel?.type === "payment") {
      if (!isColor(color)) return;
      const fixed = panel.cost.filter((c) => c !== "Any");
      const available =
        p.res[color] -
        fixed.filter((x) => x === color).length -
        panel.picks.filter((x) => x === color).length;
      if (available > 0 && panel.picks.length < panel.cost.length - fixed.length) panel.picks.push(color);
      refreshPanel();
      return;
    }
    if (action === "generic-reset" && panel?.type === "payment") {
      panel.picks = [];
      refreshPanel();
      return;
    }
    if (action === "generic-confirm" && panel?.type === "payment")
      return act({ type: "activate", id: panel.id, picks: panel.picks });
    if (action === "cash") {
      if (findCard(id)) showPanel({ type: "cash", id });
      return;
    }

    if (action === "discard") {
      if (p.hand.includes(id) && !discardReason(game)) showPanel({ type: "discard", id });
      return;
    }
    if (action === "discard-confirm" && panel?.type === "discard" && panel.id === id && !discardReason(game))
      return act({ type: "discard_hand", id });

    // Drawing.
    if (action === "draw") {
      const reason = drawReason(game);
      if (reason) return refuse(reason);
      const picks = emptyBank();
      for (const c of autoPayment(p, p.drawPrice)) picks[c]++;
      showPanel({ type: "draw", picks, useDocksBonus: hasCrewBonus(p, "The Docks") });
      return;
    }
    if (action === "pay-minus" && panel?.type === "draw") {
      if (isColor(color) && panel.picks[color] > 0) panel.picks[color]--;
      refreshPanel();
      return;
    }
    if (action === "pay-plus" && panel?.type === "draw") {
      if (isColor(color) && panel.picks[color] < p.res[color] && total(panel.picks) < p.drawPrice)
        panel.picks[color]++;
      refreshPanel();
      return;
    }
    if (action === "docks-toggle" && panel?.type === "draw") {
      panel.useDocksBonus = !panel.useDocksBonus;
      refreshPanel();
      return;
    }
    if (action === "draw-confirm" && panel?.type === "draw") {
      const payment = gameColors(game).flatMap((c) => Array<Color>(panel.picks[c]).fill(c));
      return act({ type: "draw", payment, useDocksBonus: panel.useDocksBonus });
    }

    // A phone stockpile trade is two taps, with the price shown between taps.
    if (action === "stockpile-cancel") return updateStockpile();
    if (action === "stockpile-trade") {
      if (
        root.dataset.layout !== "mobile" ||
        panel ||
        !stockpileTradeAllowed(game) ||
        !isColor(color) ||
        !gameColors(game).includes(color)
      )
        return;
      if (stockpileFrom === color) return updateStockpile();
      if (stockpileFrom !== undefined) return act({ type: "trade", from: stockpileFrom, to: color });
      if (p.res[color] >= tradeRate(p)) updateStockpile(color);
      return;
    }

    // Desktop keeps its Trade panel.
    if (action === "trade") {
      const rate = tradeRate(p);
      const from = gameColors(game).find((c) => p.res[c] >= rate);
      if (!from) return refuse(tradeReason(game));
      showPanel({ type: "trade", from, to: gameColors(game).find((c) => c !== from) });
      return;
    }
    if (action === "trade-from" && panel?.type === "trade") {
      if (!isColor(color)) return;
      panel.from = color;
      if (panel.to === color) panel.to = gameColors(game).find((c) => c !== color);
      refreshPanel();
      return;
    }
    if (action === "trade-to" && panel?.type === "trade") {
      if (!isColor(color) || color === panel.from) return;
      panel.to = color;
      refreshPanel();
      return;
    }
    if (action === "trade-confirm" && panel?.type === "trade") {
      if (panel.to) act({ type: "trade", from: panel.from, to: panel.to });
      return;
    }
    if (action === "swap") {
      const reason = swapReason(game);
      if (reason) return refuse(reason);
      showPanel({ type: "swap" });
      return;
    }
    if (action === "swap-own" && panel?.type === "swap") {
      panel.ownId = id;
      refreshPanel();
      return;
    }
    if (action === "swap-confirm" && panel?.type === "swap" && panel.ownId !== undefined)
      return act({ type: "trade_distributors", ownId: panel.ownId, rivalId: id }, "Distributors traded.");

    // Operators.
    if (action === "operator") {
      if (findCard(id)?.type === "operator" && p.active.includes(id)) showPanel({ type: "operator", id });
      return;
    }
    if (action === "target" && panel?.type === "operator") {
      if (findCard(id)) showPanel({ type: "preview", opId: panel.id, targetIds: [id] });
      return;
    }
    if (action === "operator-confirm" && panel?.type === "preview") {
      const { opId, targetIds } = panel;
      const reason = targetIds
        .map((target) => operatorReason(game, card(opId), findCard(target)))
        .find(Boolean);
      if (reason) return refuse(reason);
      act({ type: "use_operator", opId, targetIds });
    }
  }

  const layoutSelect = root.querySelector<HTMLSelectElement>("#v-layout");
  const layoutKey = "city-of-vice-layout";
  const phoneWidth = root.ownerDocument.defaultView?.matchMedia?.("(max-width: 600px)");
  try {
    const saved = storage.getItem(layoutKey);
    if (layoutSelect && (saved === "mobile" || saved === "desktop")) layoutSelect.value = saved;
  } catch {
    // Storage can be blocked in private or sandboxed contexts; the choice still works.
  }
  const syncLayout = (): void => {
    const chosen = layoutSelect?.value;
    root.dataset.layout =
      chosen === "desktop" ? "desktop" : chosen === "mobile" || phoneWidth?.matches ? "mobile" : "auto";
    if (root.dataset.layout === "mobile") {
      warmCardArt(root.ownerDocument);
      root.querySelector(".v-guide-copy")?.appendChild(tutorialTip);
    } else {
      if (tutorialTip.parentElement !== root) root.prepend(tutorialTip);
      if (stockpileFrom !== undefined) updateStockpile();
    }
    syncMobileChrome();
    syncHandNavigation();
  };
  const changeLayout = (): void => {
    syncLayout();
    try {
      storage.setItem(layoutKey, layoutSelect?.value ?? "auto");
    } catch {
      // Apply the choice for this visit even if it cannot be saved.
    }
  };
  layoutSelect?.addEventListener("change", changeLayout);
  phoneWidth?.addEventListener?.("change", syncLayout);
  syncLayout();
  setPhoneView("hand");
  handRail.addEventListener("scroll", queueHandNavigation, { passive: true });
  viewport?.addEventListener("scroll", positionTutorialTip, { capture: true, passive: true });
  viewport?.addEventListener("resize", positionTutorialTip);
  root.addEventListener("click", onClick);
  root.ownerDocument.addEventListener("visibilitychange", resumeVisibleRival);
  viewport?.addEventListener("pageshow", resumeVisibleRival);
  render();

  return {
    destroy() {
      toast.remove();
      syncMobileChrome(false);
      mobileChrome.forEach(({ home }) => home.remove());
      handRail.removeEventListener("scroll", queueHandNavigation);
      if (handScrollFrame !== undefined) viewport?.cancelAnimationFrame(handScrollFrame);
      layoutSelect?.removeEventListener("change", changeLayout);
      phoneWidth?.removeEventListener?.("change", syncLayout);
      root.removeEventListener("click", onClick);
      root.ownerDocument.removeEventListener("visibilitychange", resumeVisibleRival);
      viewport?.removeEventListener("pageshow", resumeVisibleRival);
      viewport?.removeEventListener("scroll", positionTutorialTip, true);
      viewport?.removeEventListener("resize", positionTutorialTip);
      for (const cancel of [...pending]) cancel();
      rivalTimer = null;
      rivalWatchdog = null;
    },
  };
}
