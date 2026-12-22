// Models Music Assistant responses from Home Assistant and the normalized media used by the UI.

export const MEDIA_TYPES = [
  "track",
  "album",
  "artist",
  "playlist",
  "radio",
  "podcast",
  "podcast_episode",
  "audiobook",
  "folder",
  "genre",
  "unknown",
] as const;
export type MediaType = (typeof MEDIA_TYPES)[number];

/** Keys of a `music_assistant.search` response. */
export const SEARCH_CATEGORIES = ["artists", "albums", "tracks", "playlists", "radio", "audiobooks", "podcasts"] as const;
export type SearchCategory = (typeof SEARCH_CATEGORIES)[number];

export const CATEGORY_MEDIA_TYPE: Record<SearchCategory, MediaType> = {
  artists: "artist",
  albums: "album",
  tracks: "track",
  playlists: "playlist",
  radio: "radio",
  audiobooks: "audiobook",
  podcasts: "podcast",
};

/** Media types that open a list of their contents. */
export const OPENABLE_TYPES: readonly MediaType[] = ["album", "playlist", "artist", "folder"];

export type Enqueue = "play" | "replace" | "next" | "replace_next" | "add";
export type RepeatMode = "off" | "all" | "one";

export type LibraryOrder =
  | "name"
  | "name_desc"
  | "sort_name"
  | "sort_name_desc"
  | "timestamp_added"
  | "timestamp_added_desc"
  | "last_played"
  | "last_played_desc"
  | "play_count"
  | "play_count_desc"
  | "year"
  | "year_desc"
  | "position"
  | "position_desc"
  | "artist_name"
  | "artist_name_desc"
  | "random"
  | "random_play_count";

type AlbumType = "album" | "single" | "compilation" | "ep" | "unknown";

/* ------------------------------------------------------------------ */
/* Raw shapes (as returned by HA)                                      */
/* ------------------------------------------------------------------ */

export interface RawMediaRef {
  media_type: string;
  uri: string;
  name: string;
  version?: string;
  image?: string | null;
  favorite?: boolean;
  explicit?: boolean | null;
  [key: string]: unknown;
}

export interface RawMediaItem extends RawMediaRef {
  artists?: RawMediaRef[];
  album?: RawMediaRef | null;
  fanart_image?: string | null;
  discart_image?: string | null;
}

export type RawSearchResponse = Partial<Record<SearchCategory, RawMediaItem[]>>;

export interface RawLibraryResponse {
  items: RawMediaItem[];
  limit: number;
  offset: number;
  order_by: string;
  media_type: string;
}

export interface RawQueueItem {
  queue_item_id: string;
  name: string;
  duration: number | null;
  media_item: RawMediaItem | null;
  stream_title?: string | null;
  stream_details?: Record<string, unknown> | null;
}

export interface RawQueue {
  queue_id: string;
  active: boolean;
  name: string;
  /** Number of items in the queue (not the items themselves). */
  items: number;
  shuffle_enabled: boolean;
  repeat_mode: string;
  current_index: number | null;
  elapsed_time: number;
  current_item: RawQueueItem | null;
  next_item: RawQueueItem | null;
  /** Page of up to `limit` queue entries starting at `offset`; absent on basic responses. */
  queue_items?: RawQueueItem[];
}

/** `music_assistant.get_queue` response: keyed by entity id. */
export type RawQueueResponse = Record<string, RawQueue>;

export interface RawBrowseItem {
  title: string;
  media_class: string;
  media_content_type: string;
  media_content_id: string;
  children_media_class?: string | null;
  can_play: boolean;
  can_expand: boolean;
  can_search?: boolean;
  search_media_classes?: string[] | null;
  thumbnail?: string | null;
  not_shown?: number;
  children?: RawBrowseItem[];
}

/* ------------------------------------------------------------------ */
/* Normalized shapes                                                    */
/* ------------------------------------------------------------------ */

/** Common item of search results, library pages, queue entries and browse children. */
export interface MediaItem {
  uri: string;
  mediaType: MediaType;
  /** Display name (version appended in parentheses). */
  name: string;
  /** Secondary line built by the central subtitle rules (may be empty). */
  subtitle: string;
  /** Original image URL (use smallImage() / massha-cover for display). */
  image?: string;
  favorite: boolean;
  explicit: boolean;
  /** Untouched source object. */
  raw: RawMediaItem | RawBrowseItem;
}

export type SearchResults = Record<SearchCategory, MediaItem[]>;

export interface LibraryPage {
  items: MediaItem[];
  limit: number;
  offset: number;
  orderBy: string;
  mediaType: MediaType;
  /** True when a full page came back, so "load more" may find more. */
  hasMore: boolean;
}

export interface QueueItem {
  queueItemId: string;
  name: string;
  duration?: number;
  media?: MediaItem;
}

/** A page of queue items (get_queue with `limit`/`offset`). */
export interface QueuePage {
  /** Absolute index of the first item (0 = start of the queue). */
  offset: number;
  /** Requested page size. */
  limit: number;
  items: QueueItem[];
}

export interface QueueInfo {
  entityId: string;
  queueId: string;
  active: boolean;
  name: string;
  itemCount: number;
  shuffle: boolean;
  repeat: RepeatMode;
  currentIndex?: number;
  elapsed: number;
  current?: QueueItem;
  next?: QueueItem;
  /** Requested page of items; only when get_queue was asked with a `limit` and HA sent them. */
  page?: QueuePage;
}

/** Paging of get_queue (HA core PR 191243). Without `limit` the call stays the basic one. */
export interface QueuePageParams {
  /** Items to return (1–500); 0 or missing = details only. */
  limit?: number;
  /** Absolute index of the first item; only sent with a limit. */
  offset?: number;
}

export interface BrowseResult {
  title: string;
  uri: string;
  mediaType: MediaType;
  image?: string;
  canPlay: boolean;
  children: MediaItem[];
  notShown: number;
}

/* ------------------------------------------------------------------ */
/* Request parameters                                                   */
/* ------------------------------------------------------------------ */

export interface SearchParams {
  query: string;
  mediaTypes?: MediaType[];
  limit?: number;
  libraryOnly?: boolean;
  artist?: string;
  album?: string;
}

export interface LibraryParams {
  mediaType: MediaType;
  favorite?: boolean;
  search?: string;
  limit?: number;
  offset?: number;
  orderBy?: LibraryOrder;
  albumType?: AlbumType | AlbumType[];
  albumArtistsOnly?: boolean;
}

export interface PlayOptions {
  enqueue?: Enqueue;
  /** Endless mix: MA keeps adding similar tracks. */
  radioMode?: boolean;
  /** URI of the track to start with inside an album/playlist. */
  startItem?: string;
  mediaType?: MediaType;
}
