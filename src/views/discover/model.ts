// Library queries and display order for discovery shelves.

import type { LibraryParams } from "../../api/types.ts";
import type { ShelfDef } from "../shelves/shelf.ts";

/** Items per tile row. */
export const ROW_LIMIT = 12;
/** Items per type in the mixed "Recently played" row (three types, at most MIXED_MAX). */
export const MIXED_LIMIT = 8;
const MIXED_MAX = 20;

const req = (mediaType: LibraryParams["mediaType"], orderBy: LibraryParams["orderBy"], extra: Partial<LibraryParams> = {}): LibraryParams => ({
  mediaType,
  orderBy,
  limit: ROW_LIMIT,
  ...extra,
});

export const DISCOVER_ROWS = [
  {
    id: "recent",
    view: "tiles",
    requests: (["playlist", "album", "artist"] as const).map((type) => req(type, "last_played_desc", { limit: MIXED_LIMIT })),
    max: MIXED_MAX,
  },
  { id: "most_played", view: "tracks", requests: [req("track", "play_count_desc")] },
  { id: "added", view: "tiles", requests: [req("album", "timestamp_added_desc")] },
  { id: "random_albums", view: "tiles", requests: [req("album", "random")], random: true },
  {
    id: "favorite_playlists",
    view: "tiles",
    requests: [req("playlist", "random", { favorite: true })],
    random: true,
    showAll: { mediaType: "playlist", favorite: true },
  },
  { id: "random_artists", view: "tiles", requests: [req("artist", "random")], random: true },
  { id: "forgotten", view: "tracks", requests: [req("track", "last_played")] },
  { id: "rarely", view: "tiles", requests: [req("album", "random_play_count")], random: true },
  {
    id: "favorite_radio",
    view: "tiles",
    requests: [req("radio", "play_count_desc", { favorite: true })],
    showAll: { mediaType: "radio", favorite: true },
    needs: "radio",
    quiet: true,
  },
] as const satisfies readonly ShelfDef[];

export type DiscoverRowId = (typeof DISCOVER_ROWS)[number]["id"];

/** Rows with random order ("Shuffle"). */
export const RANDOM_ROWS: readonly DiscoverRowId[] = DISCOVER_ROWS.filter((r) => "random" in r && r.random).map((r) => r.id);
