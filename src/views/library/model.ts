// Library categories, sorting, browse targets and view update rules.

import { toMediaType } from "../../api/normalize.ts";
import type { LibraryOrder, LibraryParams, MediaItem, MediaType } from "../../api/types.ts";
import { MediaPlayerFeature as F, supports } from "../../core/features.ts";
import { canRun } from "../../core/guard.ts";
import { getPlayers, isMaEntity, isPlayerAvailable } from "../../core/players.ts";
import { languageOf } from "../../i18n/index.ts";
import type { HomeAssistant, TabParams } from "../../types.ts";

/** Categories in the order of the chips; the first one is the start category. */
export const LIBRARY_CATEGORIES = ["playlist", "album", "artist", "track", "radio", "podcast", "audiobook"] as const satisfies readonly MediaType[];
export type LibraryCategory = (typeof LIBRARY_CATEGORIES)[number];
export const DEFAULT_CATEGORY: LibraryCategory = "playlist";

export function isLibraryCategory(value: unknown): value is LibraryCategory {
  return typeof value === "string" && (LIBRARY_CATEGORIES as readonly string[]).includes(value);
}

/** Sort orders offered in the menu (MA `order_by` values). */
export const SORT_ORDERS = [
  "sort_name",
  "last_played_desc",
  "timestamp_added_desc",
  "play_count_desc",
  "year_desc",
  "random",
] as const satisfies readonly LibraryOrder[];
export type SortOrder = (typeof SORT_ORDERS)[number];
export const DEFAULT_ORDER: SortOrder = "last_played_desc";

/** Sort orders for a category ("year" only for albums). */
export function sortOrdersFor(category: LibraryCategory): SortOrder[] {
  return SORT_ORDERS.filter((order) => order !== "year_desc" || category === "album");
}

export const PAGE_SIZE = 50;
export const FILTER_DEBOUNCE_MS = 350;

/** Toolbar settings of one category. */
export interface ListQuery {
  favorite: boolean;
  orderBy: SortOrder;
  search: string;
}

export function defaultQuery(): ListQuery {
  return { favorite: false, orderBy: DEFAULT_ORDER, search: "" };
}

export function sameQuery(a: ListQuery | undefined, b: ListQuery | undefined): boolean {
  return Boolean(a && b && a.favorite === b.favorite && a.orderBy === b.orderBy && a.search.trim() === b.search.trim());
}

/**
 * Parameters for api.getLibrary(). `favorite` is only sent when the switch is on
 * (MA reads `favorite: false` as "only non-favorites"); an empty filter is left out.
 */
export function libraryRequest(category: LibraryCategory, query: ListQuery, offset = 0): LibraryParams {
  const params: LibraryParams = { mediaType: category, orderBy: query.orderBy, limit: PAGE_SIZE, offset };
  if (query.favorite) params.favorite = true;
  const search = query.search.trim();
  if (search) params.search = search;
  return params;
}

/**
 * Items whose URI was not seen before (keeps the first occurrence). Lists built with it have
 * unique URIs, the row keys of `repeat()`.
 */
export function uniqueByUri(items: readonly MediaItem[], seen: Set<string> = new Set()): MediaItem[] {
  const out: MediaItem[] = [];
  for (const item of items) {
    if (!item.uri || seen.has(item.uri)) continue;
    seen.add(item.uri);
    out.push(item);
  }
  return out;
}

/** `existing` followed by the items of `more` that are not in it yet. */
export function appendUnique(existing: readonly MediaItem[], more: readonly MediaItem[]): MediaItem[] {
  const seen = new Set(existing.map((i) => i.uri));
  return [...existing, ...uniqueByUri(more, seen)];
}

/* ------------------------------------------------------------------ */
/* Detail targets                                                       */
/* ------------------------------------------------------------------ */

type OpenableType = "album" | "playlist" | "artist";

/** Normalized library detail target; see docs/ARCHITECTURE.md#library-navigation. */
export interface OpenTarget {
  uri: string;
  mediaType: OpenableType;
  name: string;
  item: MediaItem;
}

function openableType(value: unknown): OpenableType | undefined {
  return value === "album" || value === "playlist" || value === "artist" ? value : undefined;
}

/** Media type from an MA URI such as `library://album/21` or `apple_music://artist/1`. */
export function typeFromUri(uri: string): MediaType {
  const match = /^[^:/]+:\/\/([a-z_]+)\//.exec(uri);
  return toMediaType(match?.[1]);
}

/** Builds an OpenTarget from a MediaItem (only album, playlist and artist). */
export function targetFromItem(item: MediaItem): OpenTarget | undefined {
  const mediaType = openableType(item.mediaType) ?? openableType(typeFromUri(item.uri));
  if (!item.uri || !mediaType) return undefined;
  return { uri: item.uri, mediaType, name: item.name, item };
}

/** Reads `params.open`; tolerates a missing item or media type. */
export function parseOpen(params: TabParams | undefined): OpenTarget | undefined {
  const open = params?.open;
  if (!open || typeof open !== "object") return undefined;
  const o = open as Record<string, unknown>;
  const given = o.item && typeof o.item === "object" ? (o.item as MediaItem) : undefined;
  const uri = typeof o.uri === "string" && o.uri ? o.uri : given?.uri;
  if (!uri) return undefined;
  const mediaType = openableType(o.mediaType) ?? openableType(given?.mediaType) ?? openableType(typeFromUri(uri));
  if (!mediaType) return undefined;
  const name = (typeof o.name === "string" && o.name) || given?.name || "";
  const item: MediaItem =
    given && given.uri === uri
      ? given
      : { uri, mediaType, name, subtitle: "", favorite: false, explicit: false, raw: { media_type: mediaType, uri, name } };
  return { uri, mediaType, name, item };
}

/** True when the entity can serve media_player/browse_media for MA URIs. */
function canBrowse(hass: HomeAssistant, entityId: string | undefined): boolean {
  return isPlayerAvailable(hass, entityId) && isMaEntity(hass, entityId) && supports(hass.states[entityId!], F.BROWSE_MEDIA);
}

/**
 * Entity used for media_player/browse_media: only available players of the `music_assistant`
 * platform with BROWSE_MEDIA (another integration would get MA URIs, HA rejects browse without
 * the bit). The selected player first, then the offered ones, then any MA speaker (browse only
 * reads). Undefined when none qualifies (the view retries once one does).
 */
export function browsePlayer(hass: HomeAssistant | undefined, playerId: string | undefined, players: readonly string[]): string | undefined {
  if (!hass) return undefined;
  if (canBrowse(hass, playerId)) return playerId;
  return players.find((id) => canBrowse(hass, id)) ?? getPlayers(hass).find((id) => canBrowse(hass, id));
}

/* ------------------------------------------------------------------ */
/* Re-rendering                                                   */
/* ------------------------------------------------------------------ */

/**
 * True when a hass update concerns the library tab. Player updates (position, volume, another
 * player's track) do not: the tab shows no player state except whether the selected player can
 * play ("Play" button) and which player serves browse (retry after "no player"). Language and
 * registry changes (config entry retry) count.
 */
export function libraryHassRelevant(
  previous: HomeAssistant | undefined,
  next: HomeAssistant | undefined,
  playerId: string | undefined,
  players: readonly string[],
): boolean {
  if (!previous || !next) return previous !== next;
  if (previous === next) return false;
  if (languageOf(previous) !== languageOf(next)) return true;
  if (previous.entities !== next.entities || previous.devices !== next.devices) return true;
  if (canRun(previous, playerId, F.PLAY_MEDIA).ok !== canRun(next, playerId, F.PLAY_MEDIA).ok) return true;
  return browsePlayer(previous, playerId, players) !== browsePlayer(next, playerId, players);
}
