// Builds the flat service payloads expected by Home Assistant's Music Assistant integration.
// `username` (config `ma_users`) is added only when a Music Assistant user is mapped to the
// current Home Assistant user; without it the integration acts as before (linked/household).
// Only search, get_library and play_media accept a username (schema >= 44 in MA 2.11.1).

import type { LibraryParams, MediaItem, PlayOptions, QueuePageParams, SearchParams } from "./types.ts";

/** Request data for music_assistant.search. `limit` and `library_only` stay flat in `data`. */
export function searchData(configEntryId: string, params: SearchParams, username?: string): Record<string, unknown> {
  const data: Record<string, unknown> = { config_entry_id: configEntryId, name: params.query };
  if (params.mediaTypes?.length) data.media_type = [...params.mediaTypes];
  if (params.limit !== undefined) data.limit = params.limit;
  if (params.libraryOnly !== undefined) data.library_only = params.libraryOnly;
  if (params.artist) data.artist = params.artist;
  if (params.album) data.album = params.album;
  if (username) data.username = username;
  return data;
}

/** Request data for music_assistant.get_library (all flat in `data`). */
export function libraryData(configEntryId: string, params: LibraryParams, username?: string): Record<string, unknown> {
  const data: Record<string, unknown> = { config_entry_id: configEntryId, media_type: params.mediaType };
  if (params.favorite !== undefined) data.favorite = params.favorite;
  if (params.search) data.search = params.search;
  if (params.limit !== undefined) data.limit = params.limit;
  if (params.offset !== undefined) data.offset = params.offset;
  if (params.orderBy) data.order_by = params.orderBy;
  if (params.albumType !== undefined) data.album_type = params.albumType;
  if (params.albumArtistsOnly !== undefined) data.album_artists_only = params.albumArtistsOnly;
  if (username) data.username = username;
  return data;
}

/** Largest page accepted by the get_queue limit selector. */
const QUEUE_PAGE_MAX = 500;

function wholeNumber(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

/** Never send an offset alone: without a positive limit HA expects an empty payload. */
export function queuePaging(options: QueuePageParams = {}): { limit: number; offset: number } | undefined {
  const limit = Math.min(QUEUE_PAGE_MAX, wholeNumber(options.limit));
  return limit ? { limit, offset: wholeNumber(options.offset) } : undefined;
}

/** Request data for music_assistant.play_media. */
export function playData(media: MediaItem | string | readonly string[], options: PlayOptions = {}, username?: string): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  if (typeof media === "string") data.media_id = media;
  else if ("uri" in media) {
    data.media_id = media.uri;
    if (media.mediaType !== "unknown") data.media_type = media.mediaType;
  } else data.media_id = [...media];
  if (options.mediaType) data.media_type = options.mediaType;
  if (options.enqueue) data.enqueue = options.enqueue;
  if (options.radioMode !== undefined) data.radio_mode = options.radioMode;
  if (options.startItem) data.start_item = options.startItem;
  if (username) data.username = username;
  return data;
}
