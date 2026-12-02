// Invented search answers for the search tab tests (structure of music_assistant.search).
// Names are made up; images are local data URIs, except one LAN-style MA image proxy URL
// on a reserved .invalid host to exercise the cover fallback.

import type { RawMediaItem, RawSearchResponse, SearchCategory } from "../../../src/api/types.ts";
import { CATEGORY_MEDIA_TYPE, SEARCH_CATEGORIES } from "../../../src/api/types.ts";

export const DATA_IMAGE = "data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%2F%3E";
/** How Music Assistant hands out radio/podcast artwork: its own image proxy on the LAN. */
export const LAN_IMAGE = "http://music-assistant.invalid:8095/imageproxy?path=station-logo&provider=demo_radio&size=256";

const ARTIST = { media_type: "artist", uri: "test://artist/1", name: "Test Artist", version: "", image: null };

function item(category: SearchCategory, index: number, name: string, extra: Partial<RawMediaItem> = {}): RawMediaItem {
  const mediaType = CATEGORY_MEDIA_TYPE[category];
  return {
    media_type: mediaType,
    uri: `test://${mediaType}/${index}`,
    name,
    version: "",
    image: DATA_IMAGE,
    favorite: false,
    explicit: false,
    ...extra,
  };
}

/** Pool: 12 tracks, 3 artists, 2 albums, 1 radio station (LAN image), 1 audiobook; no playlists/podcasts. */
export function pool(): Required<RawSearchResponse> {
  return {
    tracks: Array.from({ length: 12 }, (_, i) =>
      item("tracks", i + 1, `Test Track ${String(i + 1).padStart(2, "0")}`, {
        artists: [ARTIST],
        album: { media_type: "album", uri: "test://album/1", name: "Test Album One", version: "", image: DATA_IMAGE },
      }),
    ),
    artists: [item("artists", 1, "Test Artist"), item("artists", 2, "Test Artist Two"), item("artists", 3, "Test Trio")],
    albums: [item("albums", 1, "Test Album One", { artists: [ARTIST] }), item("albums", 2, "Test Album Two", { artists: [ARTIST] })],
    playlists: [],
    radio: [item("radio", 1, "Test Radio", { image: LAN_IMAGE })],
    audiobooks: [item("audiobooks", 1, "Test Audiobook", { artists: [ARTIST] })],
    podcasts: [],
  };
}

/** Answers a search call like Music Assistant: per media type, filtered by name, cut at `limit`. */
export function respond(data: Record<string, unknown> | undefined, source: Required<RawSearchResponse> = pool()): RawSearchResponse {
  const query = String(data?.name ?? "").toLowerCase();
  const limit = typeof data?.limit === "number" ? data.limit : 5;
  const types = Array.isArray(data?.media_type) ? (data.media_type as string[]) : undefined;
  const libraryOnly = data?.library_only === true;
  const out: RawSearchResponse = {};
  for (const category of SEARCH_CATEGORIES) {
    const wanted = !types || types.includes(CATEGORY_MEDIA_TYPE[category]);
    // "Library only" keeps only the albums in this invented library.
    const inLibrary = !libraryOnly || category === "albums";
    const list = source[category].filter((entry) => entry.name.toLowerCase().includes(query));
    out[category] = wanted && inLibrary ? list.slice(0, limit) : [];
  }
  return out;
}
