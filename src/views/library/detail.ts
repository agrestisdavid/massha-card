// Loads album, playlist, artist and folder contents through the selected browse-capable speaker.

import { MaApiError, type MaApi } from "../../api/ma.ts";
import type { BrowseResult, MediaItem, RawBrowseItem, RawMediaItem, SearchResults } from "../../api/types.ts";
import { uniqueByUri, type OpenTarget } from "./model.ts";

/** Search size for an artist: about half of the hits belong to other artists. */
export const ARTIST_SEARCH_LIMIT = 25;
/** Popular tracks shown on an artist page. */
export const ARTIST_TOP_TRACKS = 10;

export interface ContainerData {
  kind: "container";
  tracks: MediaItem[];
  /** Number of tracks (shown plus `not_shown`). */
  total: number;
  image?: string;
}

export interface ArtistData {
  kind: "artist";
  /** Popular tracks from the search. */
  tracks: MediaItem[];
  /** Library albums (browse) followed by further albums from the search. */
  albums: MediaItem[];
  image?: string;
  /** Browse was skipped (no player) or failed: only search results are shown. */
  searchOnly: boolean;
}

export interface FolderData {
  kind: "folder";
  items: MediaItem[];
  /** Music Assistant sent a full first page, so the folder may go on after these entries. */
  cut: boolean;
}

export type DetailData = ContainerData | ArtistData | FolderData;

/** Page of a folder in Music Assistant, including the way back up that HA leaves out. HA has no paging. */
export const FOLDER_PAGE = 500;

/** Content type of the library folders in the root of HA's media browser. */
const LIBRARY_FOLDER = "music_assistant";
const MEDIA_SOURCE = "media-source://";

/** The top of Music Assistant's browse tree (its sources), which has no id of its own. */
export const BROWSE_ROOT: OpenTarget = {
  uri: "",
  mediaType: "folder",
  name: "",
  item: { uri: "", mediaType: "folder", name: "", subtitle: "", favorite: false, explicit: false, raw: { media_type: "folder", uri: "", name: "" } },
};

/** Thrown when no player entity is available for browse. */
export class NoPlayerError extends Error {
  constructor() {
    super("no player");
    this.name = "NoPlayerError";
  }
}

export async function loadContainer(api: MaApi, entityId: string | undefined, target: OpenTarget): Promise<ContainerData> {
  if (!entityId) throw new NoPlayerError();
  const result = await api.browse(entityId, target.uri, target.mediaType);
  const tracks = uniqueByUri(result.children);
  return { kind: "container", tracks, total: tracks.length + result.notShown, image: result.image };
}

function sameName(a: string, b: string): boolean {
  return a.localeCompare(b, undefined, { sensitivity: "accent" }) === 0;
}

/**
 * Items of the search that belong to the artist: one of their artists has the artist's URI or
 * exactly its name (case-insensitive). Items without artist data are dropped.
 */
export function byArtist(items: readonly MediaItem[], artist: string, artistUri?: string): MediaItem[] {
  return items.filter((item) => {
    const artists = (item.raw as RawMediaItem).artists;
    if (!Array.isArray(artists) || artists.length === 0) return false;
    return artists.some(
      (a) => (artistUri !== undefined && a?.uri === artistUri) || (typeof a?.name === "string" && artist !== "" && sameName(a.name, artist)),
    );
  });
}

/** Drops items whose name (and subtitle) already appeared: library and provider copies. */
export function uniqueByName(items: readonly MediaItem[], withSubtitle: boolean, seen: Set<string> = new Set()): MediaItem[] {
  const out: MediaItem[] = [];
  for (const item of items) {
    const key = `${item.name.toLocaleLowerCase()}${withSubtitle ? `|${item.subtitle.toLocaleLowerCase()}` : ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown };

function settle<T>(promise: Promise<T>): Promise<Settled<T>> {
  return promise.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );
}

export async function loadArtist(api: MaApi, entityId: string | undefined, target: OpenTarget): Promise<ArtistData> {
  const name = target.name || target.item.name;
  const [browsed, searched] = await Promise.all([
    entityId ? settle<BrowseResult>(api.browse(entityId, target.uri, "artist")) : Promise.resolve(undefined),
    name
      ? settle<SearchResults>(api.search({ query: name, mediaTypes: ["track", "album"], limit: ARTIST_SEARCH_LIMIT }))
      : Promise.resolve(undefined),
  ]);
  const browseOk = browsed?.ok === true;
  const searchOk = searched?.ok === true;
  if (!browseOk && !searchOk) {
    const failure = (searched && !searched.ok ? searched.error : undefined) ?? (browsed && !browsed.ok ? browsed.error : undefined);
    throw failure ?? new MaApiError("service", "artist");
  }
  // normalizeBrowseChild already split the live titles "Artist - Album".
  const browsedAlbums = browseOk ? uniqueByUri(browsed.value.children.filter((c) => c.mediaType === "album" || c.mediaType === "unknown")) : [];
  const found = searchOk ? searched.value : undefined;
  const uris = new Set(browsedAlbums.map((a) => a.uri));
  const names = new Set<string>();
  const albums = [
    ...uniqueByName(browsedAlbums, false, names),
    ...uniqueByName(uniqueByUri(byArtist(found?.albums ?? [], name, target.uri), uris), false, names),
  ];
  const tracks = uniqueByName(uniqueByUri(byArtist(found?.tracks ?? [], name, target.uri)), true).slice(0, ARTIST_TOP_TRACKS);
  return {
    kind: "artist",
    tracks,
    albums,
    image: target.item.image ?? (browseOk ? browsed.value.image : undefined),
    searchOnly: !browseOk,
  };
}

/**
 * HA's root lists the library folders (the Library view has them), then Music Assistant's browse
 * tree, then Home Assistant's own media sources, which Music Assistant cannot play.
 */
function inBrowseTree(item: MediaItem): boolean {
  return (item.raw as RawBrowseItem).media_content_type !== LIBRARY_FOLDER && !item.uri.startsWith(MEDIA_SOURCE);
}

export async function loadFolder(api: MaApi, entityId: string | undefined, target: OpenTarget): Promise<FolderData> {
  if (!entityId) throw new NoPlayerError();
  if (!target.uri) {
    const root = await api.browse(entityId);
    return { kind: "folder", items: uniqueByUri(root.children.filter(inBrowseTree)), cut: false };
  }
  const { children } = await api.browse(entityId, target.uri, "folder");
  return { kind: "folder", items: uniqueByUri(children), cut: children.length >= FOLDER_PAGE - 1 };
}

export function loadDetail(api: MaApi, entityId: string | undefined, target: OpenTarget): Promise<DetailData> {
  if (target.mediaType === "folder") return loadFolder(api, entityId, target);
  return target.mediaType === "artist" ? loadArtist(api, entityId, target) : loadContainer(api, entityId, target);
}
