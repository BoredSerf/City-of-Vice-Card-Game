/** Everything one mounted interface remembers. Created by `mount`; never shared. */
import type { Bank, Color, CostColor, OperatorFx } from "../engine/index.ts";
import type { AchievementRecord } from "../app/achievements.ts";
import type { Session } from "../app/storage.ts";

export type Screen = "menu" | "choose" | "rules" | "achievements" | "game" | "outcome";

/** The decision box under the turn guide: one question at a time. */
export type Panel =
  | { type: "draw"; picks: Bank; useDocksBonus: boolean }
  | { type: "draw_discard" }
  | { type: "payment"; id: number; cost: readonly CostColor[]; picks: Color[] }
  | { type: "trade"; from: Color; to: Color | undefined }
  | { type: "swap"; ownId?: number }
  | { type: "cash"; id: number }
  | { type: "discard"; id: number }
  | { type: "operator"; id: number }
  | { type: "preview"; opId: number; targetIds: number[] }
  | { type: "crew"; id: number }
  | { type: "inspect"; id: number }
  | { type: "trim" }
  | { type: "legit_cash" }
  | { type: "new" };

export interface Ui {
  readonly root: HTMLElement;
  readonly storage: Storage;
  /** The game being played, or null until one is started or restored. */
  session: Session | null;
  /** Something is stored that could not be read; a new game will replace it. */
  savedUnreadable: boolean;
  achievements: AchievementRecord;
  screen: Screen;
  panel: Panel | null;
  notice: string;
  isError: boolean;
  catalogPage: number;
  /** Operator effects waiting to be shown. */
  fxQueue: OperatorFx[];
  /** While any of these is set the board is frozen and the rival waits. */
  fxPlaying: boolean;
  fxAwaitingOK: boolean;
  endTransition: boolean;
  warningAwaiting: boolean;
  /** `setTimeout` that `destroy` can cancel. Returns its own cancel function. */
  later(run: () => void, ms: number): () => void;
}

export function el(ui: Ui, id: string): HTMLElement {
  const node = ui.root.querySelector<HTMLElement>("#" + id);
  if (!node) throw new Error("City of Vice markup is missing #" + id);
  return node;
}

export const buttonEl = (ui: Ui, id: string): HTMLButtonElement => el(ui, id) as HTMLButtonElement;

// Layout and focus calls are niceties: a browser (or test DOM) without them
// must not stop the game.
export function scrollTo(node: Element | null, options: ScrollIntoViewOptions): void {
  try {
    if (node && typeof node.scrollIntoView === "function") node.scrollIntoView(options);
  } catch {
    // Scrolling is optional.
  }
}

export function focusOn(node: HTMLElement | null | undefined): void {
  try {
    if (node && typeof node.focus === "function") node.focus({ preventScroll: true });
  } catch {
    // Focus is optional.
  }
}

export function prefersReducedMotion(ui: Ui): boolean {
  try {
    const view = ui.root.ownerDocument.defaultView;
    return (
      !!view &&
      typeof view.matchMedia === "function" &&
      view.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  } catch {
    return false;
  }
}
