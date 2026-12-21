// Validates and normalizes card configuration, including legacy tab lists and layout names.

import { isOneOf, isRecord } from "./core/values.ts";
import {
  DEFAULT_NAV_IDS,
  LAYOUT_SETTINGS,
  LEGACY_LAYOUTS,
  LEGACY_TAB_IDS,
  NAV_IDS,
  TAB_VALUES,
  type HomeAssistant,
  type LayoutSetting,
  type PanelNavId,
  type ResolvedConfig,
  type StartView,
  type TabValue,
} from "./types.ts";

export const DEFAULT_SEARCH_LIMIT = 20;
export const MAX_SEARCH_LIMIT = 100;
export const DEFAULT_LAYOUT: LayoutSetting = "auto";
/** Longest accepted `panel_height` (characters). */
const MAX_PANEL_HEIGHT_LENGTH = 120;
/** Text of the home link without `home_title` (a product name, not translated). */
export const DEFAULT_HOME_TITLE = "Home Assistant";
export const DEFAULT_HOME_ICON = "mdi:home";
/** Target of the home link without `home_path`: the default dashboard. */
export const DEFAULT_HOME_PATH = "/";
/** Longest accepted `home_title` / `home_path` (characters). */
const MAX_HOME_LENGTH = 200;

/** Card-owned fields, in the order the visual editor writes them. Other keys belong to Lovelace. */
export const CARD_FIELDS = [
  "entity", "players", "layout", "tabs", "default_tab", "home_title", "home_icon", "home_path", "search_limit",
  "panel_height", "config_entry_id",
] as const;
export const KNOWN_KEYS: ReadonlySet<string> = new Set(["type", ...CARD_FIELDS]);

/**
 * Characters of a CSS length expression: numbers, units, calc()/min()/max()/clamp(), var(--x)
 * and operators. No `;`, `:`, braces, quotes or `!`, so the value cannot leave its declaration.
 */
const CSS_LENGTH = /^[a-z0-9\s.,%()+\-*/]+$/i;

export function isTabValue(value: unknown): value is TabValue {
  return isOneOf(TAB_VALUES, value);
}

function isNavId(value: unknown): value is PanelNavId {
  return isOneOf(NAV_IDS, value);
}

function isPlayerId(value: unknown): value is string {
  return typeof value === "string" && /^media_player\.[a-z0-9_]+$/.test(value);
}

function isLegacyLayout(value: unknown): value is keyof typeof LEGACY_LAYOUTS {
  return typeof value === "string" && Object.hasOwn(LEGACY_LAYOUTS, value);
}

/** True for a current layout or one of its legacy aliases. */
export function isLayoutSetting(value: unknown): value is LayoutSetting | keyof typeof LEGACY_LAYOUTS {
  return isOneOf(LAYOUT_SETTINGS, value) || isLegacyLayout(value);
}

/** Maps legacy layout names to their current equivalents. Unknown values fall back to auto. */
export function layoutSetting(value: unknown): LayoutSetting {
  if (isLegacyLayout(value)) return LEGACY_LAYOUTS[value];
  return isOneOf(LAYOUT_SETTINGS, value) ? value : DEFAULT_LAYOUT;
}

/**
 * Navigation entries of a `tabs` list: the entries
 * in their order; a list of the former format with `favorites` after `library` and the newer
 * entries added; the original default selection when none is left.
 */
export function navEntries(tabs: readonly unknown[] | undefined): PanelNavId[] {
  if (!tabs) return [...DEFAULT_NAV_IDS];
  let entries = tabs.filter(isNavId);
  if (tabs.some((id) => isOneOf(LEGACY_TAB_IDS, id)) && entries.length > 0) {
    if (!entries.includes("favorites")) {
      const library = entries.indexOf("library");
      if (library >= 0) entries.splice(library + 1, 0, "favorites");
    }
    entries = ["discover", ...entries, "radio", "audiobooks"];
  }
  return entries.length > 0 ? [...new Set(entries)] : [...DEFAULT_NAV_IDS];
}

/**
 * Normalized `panel_height`: a positive number becomes `<n>px`; a string must look like a CSS
 * length (digits, units, calc()/var() and operators only) and, where the browser can tell, be
 * one. Undefined when invalid.
 */
export function panelHeightValue(value: unknown): string | undefined {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? `${value}px` : undefined;
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (text === "" || text.length > MAX_PANEL_HEIGHT_LENGTH || !CSS_LENGTH.test(text) || !/\d/.test(text)) return undefined;
  const css = globalThis.CSS;
  if (typeof css?.supports === "function" && !css.supports("height", text)) return undefined;
  return text;
}

/**
 * Normalized `home_path`: "" (no link), a path inside Home Assistant starting with one `/`, or a
 * full http(s) URL. Undefined when invalid (also `javascript:` and protocol-relative `//host`).
 */
export function homePathValue(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (text === "") return "";
  if (text.length > MAX_HOME_LENGTH || /\s/.test(text)) return undefined;
  if (text.startsWith("/") && !text.startsWith("//")) return text;
  if (/^https?:\/\/[^/]/i.test(text)) return text;
  return undefined;
}

/** True when `path` leaves Home Assistant's frontend (a full URL). */
export function isExternalPath(path: string): boolean {
  return /^https?:\/\//i.test(path);
}

/**
 * The Music Assistant username mapped to the current Home Assistant user by the `ma_users`
 * option: the stable user id first, then the display name. Undefined without the option,
 * without a user or without a match — the calls then carry no username and act as before
 * (the integration's linked or household user).
 */
export function resolveMaUsername(
  hass: Pick<HomeAssistant, "user"> | undefined,
  maUsers: Record<string, string> | undefined,
): string | undefined {
  const user = hass?.user;
  if (!user || !maUsers) return undefined;
  // Own keys only: a key like "constructor" must never resolve through the prototype.
  const byId = user.id !== undefined && Object.hasOwn(maUsers, user.id) ? maUsers[user.id] : undefined;
  if (byId) return byId;
  const byName = user.name !== undefined && Object.hasOwn(maUsers, user.name) ? maUsers[user.name] : undefined;
  return byName || undefined;
}

/** Validates `config` and applies defaults. Throws Error on invalid input. */
export function validateConfig(c: unknown): ResolvedConfig {
  if (!isRecord(c)) {
    throw new Error("massha-card: the configuration must be an object.");
  }

  if (c.entity !== undefined && !isPlayerId(c.entity)) {
    throw new Error("massha-card: 'entity' must be a media_player entity id.");
  }

  let players: string[] | undefined;
  if (c.players !== undefined) {
    if (!Array.isArray(c.players) || !c.players.every(isPlayerId)) {
      throw new Error("massha-card: 'players' must be a list of media_player entity ids.");
    }
    players = c.players.length > 0 ? [...new Set(c.players)] : undefined;
  }

  if (c.config_entry_id !== undefined && (typeof c.config_entry_id !== "string" || c.config_entry_id.trim() === "")) {
    throw new Error("massha-card: 'config_entry_id' must be a non-empty string.");
  }

  // The messages quote 'ma_users' although it is no CARD_FIELD: localizeConfigError() only
  // maps quoted CARD_FIELDS keys, so the editor shows these messages unchanged (no translation).
  let maUsers: Record<string, string> | undefined;
  if (c.ma_users !== undefined) {
    if (!isRecord(c.ma_users)) {
      throw new Error("massha-card: 'ma_users' must be a mapping of a Home Assistant user to a Music Assistant username.");
    }
    const entries: Record<string, string> = {};
    for (const [key, value] of Object.entries(c.ma_users)) {
      if (typeof value !== "string") {
        throw new Error("massha-card: 'ma_users' values must be Music Assistant usernames (text).");
      }
      const name = value.trim();
      if (key.trim() !== "" && name !== "") entries[key.trim()] = name;
    }
    if (Object.keys(entries).length > 0) maUsers = entries;
  }

  let tabs: PanelNavId[] = [...DEFAULT_NAV_IDS];
  if (c.tabs !== undefined) {
    if (!Array.isArray(c.tabs) || c.tabs.length === 0 || !c.tabs.every(isTabValue)) {
      throw new Error(`massha-card: 'tabs' must be a non-empty list of: ${NAV_IDS.join(", ")}.`);
    }
    if (new Set(c.tabs).size !== c.tabs.length) {
      throw new Error("massha-card: 'tabs' must not contain duplicates.");
    }
    tabs = navEntries(c.tabs);
  }

  let defaultTab: StartView | undefined;
  if (c.default_tab !== undefined && c.default_tab !== "speakers") {
    const value = c.default_tab;
    if (value !== "now_playing" && !isOneOf(tabs, value)) {
      throw new Error("massha-card: 'default_tab' must be now_playing or one of the visible tabs.");
    }
    defaultTab = value;
  }

  let searchLimit = DEFAULT_SEARCH_LIMIT;
  if (c.search_limit !== undefined) {
    const n = c.search_limit;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > MAX_SEARCH_LIMIT) {
      throw new Error(`massha-card: 'search_limit' must be an integer from 1 to ${MAX_SEARCH_LIMIT}.`);
    }
    searchLimit = n;
  }

  if (c.layout !== undefined && !isLayoutSetting(c.layout)) {
    throw new Error(`massha-card: 'layout' must be one of: ${LAYOUT_SETTINGS.join(", ")}.`);
  }

  let homeTitle = DEFAULT_HOME_TITLE;
  if (c.home_title !== undefined) {
    if (typeof c.home_title !== "string" || c.home_title.length > MAX_HOME_LENGTH) {
      throw new Error(`massha-card: 'home_title' must be a text of up to ${MAX_HOME_LENGTH} characters.`);
    }
    if (c.home_title.trim() !== "") homeTitle = c.home_title.trim();
  }

  let homeIcon = DEFAULT_HOME_ICON;
  if (c.home_icon !== undefined) {
    const icon = typeof c.home_icon === "string" ? c.home_icon.trim() : undefined;
    if (icon === undefined || icon.length > MAX_HOME_LENGTH || (icon && !/^[a-z][\w-]*:\w[\w.-]*$/i.test(icon))) {
      throw new Error("massha-card: 'home_icon' must be an icon ID such as mdi:home.");
    }
    if (icon) homeIcon = icon;
  }

  let homePath = DEFAULT_HOME_PATH;
  if (c.home_path !== undefined) {
    const path = homePathValue(c.home_path);
    if (path === undefined) {
      throw new Error("massha-card: 'home_path' must be empty, a path starting with / or a full http(s) URL.");
    }
    homePath = path;
  }

  let panelHeight: string | undefined;
  if (c.panel_height !== undefined) {
    panelHeight = panelHeightValue(c.panel_height);
    if (panelHeight === undefined) {
      throw new Error("massha-card: 'panel_height' must be a CSS length such as 800px, 80vh or calc(100vh - 120px).");
    }
  }

  const resolved: ResolvedConfig = {
    // ma_users is validated and normalized above (and never passes through raw).
    ...Object.fromEntries(Object.entries(c).filter(([key]) => !KNOWN_KEYS.has(key) && key !== "ma_users")),
    type: typeof c.type === "string" ? c.type : "custom:massha-card",
    tabs,
    default_tab: defaultTab ?? tabs[0] ?? NAV_IDS[0],
    search_limit: searchLimit,
    layout: layoutSetting(c.layout),
    home_title: homeTitle,
    home_icon: homeIcon,
    home_path: homePath,
  };
  if (c.entity) resolved.entity = c.entity;
  if (players) resolved.players = players;
  if (c.config_entry_id) resolved.config_entry_id = c.config_entry_id.trim();
  if (maUsers) resolved.ma_users = maUsers;
  if (panelHeight) resolved.panel_height = panelHeight;
  return resolved;
}
