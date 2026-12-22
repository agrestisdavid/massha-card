// Shared types for Home Assistant, card configuration and the view context.

import type { MaApi } from "./api/ma.ts";

/* ------------------------------------------------------------------ */
/* Minimal Home Assistant frontend types (only what the card uses).    */
/* ------------------------------------------------------------------ */

interface HassEntityAttributes {
  friendly_name?: string;
  supported_features?: number;
  device_class?: string;
  icon?: string;
  entity_picture?: string;
  entity_picture_local?: string | null;
  [key: string]: unknown;
}

export interface HassEntity {
  entity_id: string;
  state: string;
  attributes: HassEntityAttributes;
  last_changed: string;
  last_updated: string;
  context?: { id: string; parent_id?: string | null; user_id?: string | null };
}

/** Entry of `hass.entities` (entity registry display entry, readable without admin rights). */
interface EntityRegistryDisplayEntry {
  entity_id: string;
  name?: string | null;
  icon?: string;
  device_id?: string;
  area_id?: string;
  labels?: string[];
  hidden?: boolean;
  entity_category?: "config" | "diagnostic" | null;
  translation_key?: string;
  platform?: string;
  display_precision?: number;
  has_entity_name?: boolean;
}

/** Entry of `hass.devices` (device registry, readable without admin rights). */
export interface DeviceRegistryEntry {
  id: string;
  config_entries: string[];
  primary_config_entry?: string | null;
  name?: string | null;
  name_by_user?: string | null;
  area_id?: string | null;
  manufacturer?: string | null;
  model?: string | null;
}

export interface ServiceTarget {
  entity_id?: string | string[];
  device_id?: string | string[];
  area_id?: string | string[];
}

export interface ServiceCallResponse<T = unknown> {
  context: { id: string; parent_id?: string | null; user_id?: string | null };
  response: T;
}

/** One service description in `hass.services` (only what the card reads). */
interface HassServiceDescription {
  fields?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface HomeAssistant {
  states: Record<string, HassEntity>;
  /**
   * Service descriptions as the frontend loads them for every user: domain → service →
   * {fields, target, response}. Read by core/capabilities.ts (queue list and jump).
   */
  services?: Record<string, Record<string, HassServiceDescription>>;
  entities: Record<string, EntityRegistryDisplayEntry>;
  devices: Record<string, DeviceRegistryEntry>;
  locale?: { language: string; [key: string]: unknown };
  language?: string;
  themes?: { darkMode?: boolean; [key: string]: unknown };
  user?: { id?: string; name?: string; is_admin: boolean };
  config?: { version?: string; [key: string]: unknown };
  callService(
    domain: string,
    service: string,
    serviceData?: Record<string, unknown>,
    target?: ServiceTarget,
    notifyOnError?: boolean,
    returnResponse?: boolean,
  ): Promise<unknown>;
  callWS<T>(msg: { type: string; [key: string]: unknown }): Promise<T>;
  hassUrl?(path?: string): string;
}

/* ------------------------------------------------------------------ */
/* Card configuration                                                  */
/* ------------------------------------------------------------------ */

/**
 * Entries of the navigation (config `tabs`), in their default order: the side
 * column (wide, tablet) or the bar at the bottom (phone). Each shows its view in the content area.
 */
export const DEFAULT_NAV_IDS = ["discover", "search", "library", "favorites", "radio", "audiobooks"] as const;
export const LIBRARY_TAB_CATEGORIES = { playlists: "playlist", podcasts: "podcast" } as const;
export type LibraryTab = keyof typeof LIBRARY_TAB_CATEGORIES;
export const NAV_IDS = [...DEFAULT_NAV_IDS, "playlists", "podcasts", "folders"] as const;
export type PanelNavId = (typeof NAV_IDS)[number];
/**
 * Entries shown only when Music Assistant has such media (library items or a provider with
 * results; src/core/media-availability.ts).
 */
export const OPTIONAL_NAV_IDS = ["radio", "audiobooks"] as const;
export type OptionalNavId = (typeof OPTIONAL_NAV_IDS)[number];

/**
 * Former tabs of the compact card. Still accepted in `tabs` and `default_tab` (existing
 * configurations), but they are no navigation entries any more: `tabs` ignores them silently,
 * `default_tab: speakers` is ignored, `default_tab: now_playing` opens the full-card player.
 */
export const LEGACY_TAB_IDS = ["now_playing", "speakers"] as const;
type LegacyTabId = (typeof LEGACY_TAB_IDS)[number];
/** Every value accepted in `tabs`. */
export const TAB_VALUES = [...NAV_IDS, ...LEGACY_TAB_IDS] as const;
export type TabValue = (typeof TAB_VALUES)[number];

/** Start view (`default_tab`): a navigation entry or the full-card player. */
export type StartView = PanelNavId | "now_playing";

/**
 * Target of `ctx.openTab()`: a navigation entry, `now_playing` (opens the
 * full-card player) or `speakers` (opens the speaker panel).
 */
export type TabId = PanelNavId | LegacyTabId;

/** Config `layout`: choose by width (`auto`) or force the phone or the wide layout. */
export const LAYOUT_SETTINGS = ["auto", "phone", "wide"] as const;
export type LayoutSetting = (typeof LAYOUT_SETTINGS)[number];
/** Former `layout` values (panel version 1), still accepted: compact → phone, panel → wide. */
export const LEGACY_LAYOUTS = { compact: "phone", panel: "wide" } as const satisfies Record<string, LayoutSetting>;

/** Configuration as written in YAML / the dashboard editor. */
export interface MasshaCardConfig {
  type: string;
  /** Preferred player. Default: the first playing MA player. */
  entity?: string;
  /** Players offered in the card, in this order. Default: all MA speakers. */
  players?: string[];
  /** Music Assistant config entry. Default: derived from the device registry. */
  config_entry_id?: string;
  /**
   * Music Assistant user per Home Assistant user: key = Home Assistant user id (stable,
   * preferred) or display name, value = Music Assistant username. Library, favorites, search
   * and playback then act as that user; without a match the card acts as before (the
   * integration's linked or household user). YAML only (the visual editor keeps the value);
   * media_player/browse_media has no username, so browsing ignores the mapping.
   */
  ma_users?: Record<string, string>;
  /** Navigation entries in this order. Playlists, Podcasts and Folders are opt-in. */
  tabs?: TabValue[];
  /** View shown first (`now_playing`: the full-card player). Default: the first entry. */
  default_tab?: StartView | "speakers";
  /** Results per category in the search (1–100). Default: 20. */
  search_limit?: number;
  /** Phone or wide layout. Default: `auto` (by the width of the card). */
  layout?: LayoutSetting | keyof typeof LEGACY_LAYOUTS;
  /** Text of the link back to Home Assistant. Default: "Home Assistant". */
  home_title?: string;
  /** Home Assistant icon ID for the return link. Default: mdi:home. */
  home_icon?: string;
  /** Target of that link: a path (`/lovelace/0`) or a full URL; empty: no link. Default: `/`. */
  home_path?: string;
  /**
   * Height of the card where the dashboard gives it none (masonry view, sections with
   * `rows: auto`); a CSS length, a number means px. Default: src/panel/layout/mode.ts.
   */
  panel_height?: string | number;
}

/** Configuration after validation, with defaults applied. Tabs receive this. */
export interface ResolvedConfig {
  type: string;
  entity?: string;
  players?: string[];
  config_entry_id?: string;
  /** Normalized `ma_users` (trimmed, entries without a username dropped); undefined = no mapping. */
  ma_users?: Record<string, string>;
  /** Navigation entries (legacy values resolved, never empty). */
  tabs: PanelNavId[];
  /** Start view: a visible navigation entry or `now_playing`. */
  default_tab: StartView;
  search_limit: number;
  /** Canonical layout setting (legacy values mapped). */
  layout: LayoutSetting;
  /** Text of the home link. */
  home_title: string;
  home_icon: string;
  /** Target of the home link; "" = no link. */
  home_path: string;
  /** Normalized CSS length (numbers became `<n>px`); undefined = default. */
  panel_height?: string;
}

/* ------------------------------------------------------------------ */
/* Shared view context                                                 */
/* ------------------------------------------------------------------ */

/** Parameters passed with `ctx.openTab(tab, params)`. See docs/ARCHITECTURE.md#library-navigation for library parameters. */
export type TabParams = Record<string, unknown>;

export type NotifyLevel = "info" | "warning" | "error";

/** Stable context object the card hands to every view. */
export interface CardContext {
  /** Make `id` the selected player of the card. */
  selectPlayer(id: string): void;
  /** Switch to `tab` (if visible) and hand it `params`. */
  openTab(tab: TabId, params?: TabParams): void;
  /** Show a short hint at the bottom of the card. */
  notify(text: string, level?: NotifyLevel): void;
}

/** Properties every view element receives. */
export interface PanelProps {
  hass?: HomeAssistant;
  config?: ResolvedConfig;
  playerId?: string;
  api?: MaApi;
  ctx?: CardContext;
  params?: TabParams;
}
