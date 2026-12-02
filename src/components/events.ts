// Custom events shared by rows, menus and the card. All bubble and cross shadow roots
// (composed). The card handles them unless a view stops propagation first.

import type { MediaItem, PlayOptions } from "../api/types.ts";

export interface PlayEventDetail {
  item: MediaItem;
  /** Defaults to `{ enqueue: "play" }`. */
  options?: PlayOptions;
}

/** Actions of <massha-play-menu>. */
export type MenuActionId = "play" | "next" | "add" | "replace" | "radio" | "open";

export interface ItemEventDetail {
  item: MediaItem;
  /**
   * massha-menu only: offer just these actions (in the menu's own order; "open" still only
   * for album/playlist/artist). Undefined: all actions.
   */
  actions?: readonly MenuActionId[];
}

export const PLAY_EVENT = "massha-play";
export const OPEN_EVENT = "massha-open";
export const MENU_EVENT = "massha-menu";
export const MENU_CLOSE_EVENT = "massha-menu-close";

/**
 * Layout shell. Fired by <massha-player-bar> and the full-card player; the
 * layout shell handles them (and stops them).
 * massha-speakers: open/close the speaker panel (detail.open undefined = toggle).
 */
export interface ToggleEventDetail {
  open?: boolean;
}
export const SPEAKERS_EVENT = "massha-speakers";
/**
 * Open or close the full-card player (<massha-now-playing-full>), detail.open undefined
 * = toggle. Fired by the player bar (tap outside its buttons), the phone mini player and the
 * overlay's own close button; the layout shell handles it and restores focus on close.
 */
export const FULLSCREEN_EVENT = "massha-fullscreen";

declare global {
  interface HTMLElementEventMap {
    "massha-play": CustomEvent<PlayEventDetail>;
    "massha-open": CustomEvent<ItemEventDetail>;
    "massha-menu": CustomEvent<ItemEventDetail>;
    "massha-menu-close": CustomEvent<undefined>;
    "massha-speakers": CustomEvent<ToggleEventDetail>;
    "massha-fullscreen": CustomEvent<ToggleEventDetail>;
  }
}

export function fire<T>(node: EventTarget, type: string, detail?: T): boolean {
  return node.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true, cancelable: true }));
}
