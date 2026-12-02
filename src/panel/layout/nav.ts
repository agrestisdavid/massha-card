// Navigation entries, phone overflow and the Home Assistant return link.

import { isExternalPath } from "../../config.ts";
import { ICONS } from "../../components/icons.ts";
import type { MediaAvailability } from "../../core/media-availability.ts";
import { OPTIONAL_NAV_IDS, type OptionalNavId, type PanelNavId } from "../../types.ts";

/** Icons of the navigation entries: search and library as before, favorites a heart. */
export const NAV_ICONS: Record<PanelNavId, string> = {
  discover: "mdi:compass-outline",
  search: ICONS.search,
  library: ICONS.library,
  favorites: "mdi:heart-outline",
  radio: "mdi:radio",
  audiobooks: "mdi:book-open-variant",
};

/** Icon of the "More" entry of the phone navigation bar. */
export const MORE_ICON = "mdi:dots-horizontal";

/** The phone navigation bar shows at most this many entries, the rest behind "More". */
export const PHONE_BAR_MAX = 4;

/** Icon of the home link: a back chevron (it leaves the card like a back button). */
export const HOME_ICON = "mdi:chevron-left";

function isOptional(id: PanelNavId): id is OptionalNavId {
  return (OPTIONAL_NAV_IDS as readonly string[]).includes(id);
}

/**
 * Entries to show: the configured ones; radio and audiobooks only when Music Assistant has such
 * media (`availability`; unknown = not yet).
 */
export function visibleNavItems(tabs: readonly PanelNavId[], availability: MediaAvailability | undefined): PanelNavId[] {
  return tabs.filter((id) => !isOptional(id) || availability?.[id] === true);
}

/**
 * Phone navigation bar: up to PHONE_BAR_MAX entries in the bar, the rest behind "More" (none
 * when everything fits).
 */
export function splitPhoneNav(items: readonly PanelNavId[], max = PHONE_BAR_MAX): { bar: PanelNavId[]; more: PanelNavId[] } {
  if (items.length <= max) return { bar: [...items], more: [] };
  return { bar: items.slice(0, max), more: items.slice(max) };
}

/** The window Home Assistant's router listens on (navigate() in the frontend). */
export interface NavigationWindow {
  location: { pathname: string; assign(url: string): void };
  history: { pushState(data: unknown, unused: string, url?: string): void };
  dispatchEvent(event: Event): boolean;
}

/**
 * Goes to `path` the way Home Assistant's frontend does (home-assistant/frontend 20261028.8,
 * src/common/navigate.ts, performNavigation()): a new history entry whose state names the page
 * it came from (`from`, read by canGoBack() so the back arrows of the target page return here),
 * then `location-changed` on the window with `{ replace: false }`; the app router follows.
 * A full URL (http/https) leaves the frontend: location.assign().
 */
export function navigateTo(path: string, win: NavigationWindow = window): void {
  if (isExternalPath(path)) {
    win.location.assign(path);
    return;
  }
  win.history.pushState({ from: win.location.pathname }, "", path);
  win.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
}
