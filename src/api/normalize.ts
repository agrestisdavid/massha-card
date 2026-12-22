// Maps raw Music Assistant answers onto the common MediaItem shape. The subtitle rules
// live here and nowhere else.

import { isOneOf } from "../core/values.ts";
import {
  MEDIA_TYPES,
  SEARCH_CATEGORIES,
  type BrowseResult,
  type LibraryPage,
  type MediaItem,
  type MediaType,
  type QueueInfo,
  type QueueItem,
  type QueuePage,
  type RawBrowseItem,
  type RawLibraryResponse,
  type RawMediaItem,
  type RawMediaRef,
  type RawQueue,
  type RawQueueItem,
  type RawSearchResponse,
  type RepeatMode,
  type SearchResults,
} from "./types.ts";

/** Separator between the parts of a subtitle, e.g. "Artist · Album". */
export const SUBTITLE_SEPARATOR = " · ";

/** Separator HA's MA browse uses in track titles: "Artist - Title". */
const BROWSE_TITLE_SEPARATOR = " - ";

/** `media_content_type` of a folder in Music Assistant's browse tree. */
const BROWSE_FOLDER = "folder";

/** HA puts its brand logo on folders without artwork. It needs a token, so the card shows its own icon. */
const BRAND_IMAGES = "/api/brands/";

export function toMediaType(value: unknown): MediaType {
  return isOneOf(MEDIA_TYPES, value) ? value : "unknown";
}

/** Media type from an MA URI such as `library://album/21` or `apple_music://artist/1`. */
export function typeFromUri(uri: string): MediaType {
  const match = /^[^:/]+:\/\/([a-z_]+)\//.exec(uri);
  return toMediaType(match?.[1]);
}

/** HA has no media class for radio, episodes or audiobooks; there the URI names the type. */
function browseMediaType(raw: RawBrowseItem): MediaType {
  if (raw.media_content_type === BROWSE_FOLDER) return "folder";
  const type = toMediaType(raw.media_class);
  return type === "unknown" ? typeFromUri(raw.media_content_id) : type;
}

/** "A, B" from a list of artist refs (empty names skipped). */
export function joinArtists(artists: readonly RawMediaRef[] | undefined | null): string {
  return (artists ?? [])
    .map((a) => a?.name)
    .filter((n): n is string => typeof n === "string" && n.length > 0)
    .join(", ");
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/**
 * Subtitle rules:
 * - track, podcast_episode: "Artists · Album" (each part optional)
 * - album, audiobook:       "Artists"
 * - playlist:               owner, when present
 * - podcast:                publisher, when present
 * - artist, radio, other:   "" (the UI may show the type instead)
 */
export function subtitleFor(raw: RawMediaItem): string {
  switch (raw.media_type) {
    case "track":
    case "podcast_episode":
      return [joinArtists(raw.artists), str(raw.album?.name)].filter(Boolean).join(SUBTITLE_SEPARATOR);
    case "album":
    case "audiobook":
      return joinArtists(raw.artists);
    case "playlist":
      return str(raw.owner) ?? "";
    case "podcast":
      return str(raw.publisher) ?? "";
    default:
      return "";
  }
}

/** Name with the version appended: "Song (Live)". */
export function displayName(raw: { name?: unknown; version?: unknown }): string {
  const name = str(raw.name) ?? "";
  const version = str(raw.version);
  return version ? `${name} (${version})` : name;
}

export function normalizeItem(raw: RawMediaItem): MediaItem {
  return {
    uri: raw.uri,
    mediaType: toMediaType(raw.media_type),
    name: displayName(raw),
    subtitle: subtitleFor(raw),
    image: str(raw.image) ?? str(raw.album?.image),
    favorite: raw.favorite === true,
    explicit: raw.explicit === true,
    raw,
  };
}

function normalizeList(list: unknown): MediaItem[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((x): x is RawMediaItem => Boolean(x && typeof x === "object" && typeof x.uri === "string"))
    .map(normalizeItem);
}

export function emptySearchResults(): SearchResults {
  return { artists: [], albums: [], tracks: [], playlists: [], radio: [], audiobooks: [], podcasts: [] };
}

export function normalizeSearch(raw: RawSearchResponse | null | undefined): SearchResults {
  const result = emptySearchResults();
  if (!raw) return result;
  for (const category of SEARCH_CATEGORIES) result[category] = normalizeList(raw[category]);
  return result;
}

export function normalizeLibrary(raw: RawLibraryResponse | null | undefined, requested?: { limit?: number; offset?: number }): LibraryPage {
  const items = normalizeList(raw?.items);
  const limit = typeof raw?.limit === "number" ? raw.limit : (requested?.limit ?? items.length);
  const offset = typeof raw?.offset === "number" ? raw.offset : (requested?.offset ?? 0);
  return {
    items,
    limit,
    offset,
    orderBy: typeof raw?.order_by === "string" ? raw.order_by : "",
    mediaType: toMediaType(raw?.media_type),
    hasMore: limit > 0 && items.length >= limit,
  };
}

function toRepeat(value: unknown): RepeatMode {
  return value === "all" || value === "one" ? value : "off";
}

function normalizeQueueItem(raw: RawQueueItem): QueueItem {
  return {
    queueItemId: raw.queue_item_id,
    name: raw.name,
    duration: typeof raw.duration === "number" && raw.duration > 0 ? raw.duration : undefined,
    media: raw.media_item ? normalizeItem(raw.media_item) : undefined,
  };
}

/** Page of `queue_items` (absolute from `requested.offset`), or undefined when HA sent none. */
function normalizeQueuePage(raw: RawQueue, requested?: { limit: number; offset: number }): QueuePage | undefined {
  if (!requested || !Array.isArray(raw.queue_items)) return undefined;
  const items = raw.queue_items
    .filter((x): x is RawQueueItem => Boolean(x && typeof x === "object" && typeof x.queue_item_id === "string"))
    .map(normalizeQueueItem);
  return { offset: requested.offset, limit: requested.limit, items };
}

/**
 * Queue answer of get_queue. `requested` is the paging the call was made with (only with a
 * limit); then `queue_items` becomes `page`.
 */
export function normalizeQueue(
  raw: RawQueue | null | undefined,
  entityId: string,
  requested?: { limit: number; offset: number },
): QueueInfo | undefined {
  if (!raw) return undefined;
  const page = normalizeQueuePage(raw, requested);
  return {
    entityId,
    queueId: raw.queue_id,
    active: raw.active === true,
    name: raw.name,
    itemCount: typeof raw.items === "number" ? raw.items : 0,
    shuffle: raw.shuffle_enabled === true,
    repeat: toRepeat(raw.repeat_mode),
    currentIndex: typeof raw.current_index === "number" ? raw.current_index : undefined,
    elapsed: typeof raw.elapsed_time === "number" ? raw.elapsed_time : 0,
    current: raw.current_item ? normalizeQueueItem(raw.current_item) : undefined,
    next: raw.next_item ? normalizeQueueItem(raw.next_item) : undefined,
    ...(page ? { page } : {}),
  };
}

/**
 * Splits HA browse titles of the form "Artist - Title" into separate name and subtitle fields.
 */
export function normalizeBrowseChild(raw: RawBrowseItem): MediaItem {
  const mediaType = browseMediaType(raw);
  const image = str(raw.thumbnail);
  let name = raw.title ?? "";
  let subtitle = "";
  if (mediaType === "track" || mediaType === "album") {
    const cut = name.indexOf(BROWSE_TITLE_SEPARATOR);
    if (cut > 0) {
      subtitle = name.slice(0, cut);
      name = name.slice(cut + BROWSE_TITLE_SEPARATOR.length);
    }
  }
  return {
    uri: raw.media_content_id,
    mediaType,
    name,
    subtitle,
    image: image?.startsWith(BRAND_IMAGES) ? undefined : image,
    favorite: false,
    explicit: false,
    raw,
  };
}

export function normalizeBrowse(raw: RawBrowseItem): BrowseResult {
  return {
    title: raw.title ?? "",
    uri: raw.media_content_id,
    mediaType: browseMediaType(raw),
    image: str(raw.thumbnail),
    canPlay: raw.can_play === true,
    children: (raw.children ?? []).map(normalizeBrowseChild),
    notShown: typeof raw.not_shown === "number" ? raw.not_shown : 0,
  };
}
