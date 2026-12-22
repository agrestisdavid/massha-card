// Checks conversion of search results, library pages, queues and browse trees into display items.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SUBTITLE_SEPARATOR,
  displayName,
  joinArtists,
  normalizeBrowse,
  normalizeItem,
  normalizeLibrary,
  normalizeQueue,
  normalizeSearch,
  subtitleFor,
  toMediaType,
} from "../../src/api/normalize.ts";
import type { RawBrowseItem, RawLibraryResponse, RawMediaItem, RawQueueResponse, RawSearchResponse } from "../../src/api/types.ts";
import { SEARCH_CATEGORIES } from "../../src/api/types.ts";
import { fixture } from "../helpers/fixtures.ts";

const search = fixture<RawSearchResponse>("ma/search.json");

describe("subtitle rules (central)", () => {
  it("track: artists · album", () => {
    const t = search.tracks![1]!;
    assert.equal(subtitleFor(t), `Demo Artist, Nova Sample${SUBTITLE_SEPARATOR}Night Drive`);
  });

  it("track without album or artists", () => {
    const base = search.tracks![0]!;
    assert.equal(subtitleFor({ ...base, album: null }), "Demo Artist");
    assert.equal(subtitleFor({ ...base, artists: [] }), "Night Drive");
    assert.equal(subtitleFor({ ...base, artists: [], album: null }), "");
  });

  it("album and audiobook: artists", () => {
    assert.equal(subtitleFor(search.albums![0]!), "Demo Artist");
    assert.equal(subtitleFor(search.audiobooks![0]!), "Jane Reader");
  });

  it("artist and radio: empty; playlist owner and podcast publisher when present", () => {
    assert.equal(subtitleFor(search.artists![0]!), "");
    assert.equal(subtitleFor(search.radio![0]!), "");
    assert.equal(subtitleFor(search.playlists![0]!), "");
    assert.equal(subtitleFor({ ...search.playlists![0]!, owner: "Demo User" }), "Demo User");
    assert.equal(subtitleFor({ ...search.podcasts![0]!, publisher: "Demo Media" }), "Demo Media");
  });

  it("joinArtists skips empty names", () => {
    assert.equal(joinArtists([{ name: "A" }, { name: "" }, { name: "B" }] as RawMediaItem[]), "A, B");
    assert.equal(joinArtists(undefined), "");
  });

  it("displayName appends the version", () => {
    assert.equal(displayName({ name: "Paper Planes", version: "Live" }), "Paper Planes (Live)");
    assert.equal(displayName({ name: "Night Drive", version: "" }), "Night Drive");
  });
});

describe("normalizeItem", () => {
  it("maps a track", () => {
    const raw = search.tracks![1]!;
    const item = normalizeItem(raw);
    assert.equal(item.uri, raw.uri);
    assert.equal(item.mediaType, "track");
    assert.equal(item.name, "City Lights");
    assert.equal(item.explicit, true);
    assert.equal(item.favorite, false);
    assert.equal(item.image, raw.image);
    assert.equal(item.raw, raw);
  });

  it("falls back to the album image and tolerates nulls", () => {
    const raw: RawMediaItem = { ...search.tracks![0]!, image: null, album: { ...search.tracks![0]!.album!, image: "album.png" } };
    assert.equal(normalizeItem(raw).image, "album.png");
    assert.equal(normalizeItem({ ...raw, album: null }).image, undefined);
    assert.equal(normalizeItem({ ...raw, explicit: null }).explicit, false);
  });

  it("unknown media types map to unknown", () => {
    assert.equal(toMediaType("folder"), "folder");
    assert.equal(toMediaType("music"), "unknown");
    assert.equal(toMediaType(undefined), "unknown");
  });
});

describe("normalizeSearch", () => {
  it("keeps every category, also empty or missing ones", () => {
    const result = normalizeSearch(search);
    for (const category of SEARCH_CATEGORIES) assert.ok(Array.isArray(result[category]), category);
    assert.equal(result.tracks.length, search.tracks!.length);
    assert.equal(result.artists[0]!.mediaType, "artist");
    const partial = normalizeSearch({ tracks: search.tracks });
    assert.deepEqual(partial.albums, []);
    assert.deepEqual(normalizeSearch(undefined).podcasts, []);
  });

  it("drops entries without uri", () => {
    const result = normalizeSearch({ tracks: [null, { name: "x" }, search.tracks![0]] as unknown as RawMediaItem[] });
    assert.equal(result.tracks.length, 1);
  });
});

describe("normalizeLibrary", () => {
  it("maps items, paging and hasMore", () => {
    const raw = fixture<RawLibraryResponse>("ma/library-track.json");
    const page = normalizeLibrary(raw);
    assert.equal(page.mediaType, "track");
    assert.equal(page.limit, 25);
    assert.equal(page.offset, 0);
    assert.equal(page.orderBy, "name");
    assert.equal(page.items.length, raw.items.length);
    assert.equal(page.hasMore, false);
    assert.ok(page.items[0]!.uri.startsWith("library://track/"));
    const full = normalizeLibrary({ ...raw, limit: 2, items: raw.items.slice(0, 2) });
    assert.equal(full.hasMore, true);
  });

  it("empty and missing answers", () => {
    const empty = normalizeLibrary(fixture<RawLibraryResponse>("ma/library-radio.json"));
    assert.deepEqual(empty.items, []);
    assert.equal(empty.hasMore, false);
    const missing = normalizeLibrary(undefined, { limit: 10, offset: 20 });
    assert.equal(missing.limit, 10);
    assert.equal(missing.offset, 20);
  });
});

describe("normalizeQueue", () => {
  const raw = fixture<RawQueueResponse>("ma/queue.json");

  it("maps current and next item; items is a count", () => {
    const q = normalizeQueue(raw["media_player.living_room"], "media_player.living_room")!;
    assert.equal(q.entityId, "media_player.living_room");
    assert.equal(q.itemCount, 12);
    assert.equal(q.repeat, "all");
    assert.equal(q.shuffle, false);
    assert.equal(q.currentIndex, 3);
    assert.equal(q.elapsed, 74);
    assert.equal(q.current!.duration, 214);
    assert.equal(q.current!.media!.name, "Night Drive");
    assert.equal(q.next!.media!.subtitle, `Demo Artist, Nova Sample${SUBTITLE_SEPARATOR}Night Drive`);
  });

  it("empty queue", () => {
    const q = normalizeQueue(raw["media_player.kitchen"], "media_player.kitchen")!;
    assert.equal(q.current, undefined);
    assert.equal(q.next, undefined);
    assert.equal(q.currentIndex, undefined);
    assert.equal(normalizeQueue(undefined, "media_player.x"), undefined);
  });
});

describe("normalizeBrowse", () => {
  it("album: tracks with 'Artist - Title' split into name/subtitle", () => {
    const b = normalizeBrowse(fixture<RawBrowseItem>("ma/browse-album.json"));
    assert.equal(b.mediaType, "album");
    assert.equal(b.title, "Night Drive");
    assert.equal(b.canPlay, true);
    assert.equal(b.children[0]!.mediaType, "track");
    assert.equal(b.children[0]!.name, "Night Drive");
    assert.equal(b.children[0]!.subtitle, "Demo Artist");
    assert.ok(b.children[0]!.uri.startsWith("library://track/"));
  });

  it("artist: album titles 'Artist - Album' are split like tracks", () => {
    const b = normalizeBrowse(fixture<RawBrowseItem>("ma/browse-artist.json"));
    assert.equal(b.children[0]!.mediaType, "album");
    assert.equal(b.children[0]!.name, "Night Drive");
    assert.equal(b.children[0]!.subtitle, "Demo Artist");
  });

  it("other children (folders, playlists) keep their title whole", () => {
    const base = fixture<RawBrowseItem>("ma/browse-artist.json");
    const child = base.children![0]!;
    const b = normalizeBrowse({ ...base, children: [{ ...child, media_class: "playlist", title: "Demo - Mix" }] });
    assert.equal(b.children[0]!.name, "Demo - Mix");
    assert.equal(b.children[0]!.subtitle, "");
  });

  it("browse tree: folders by their content type, other items by class or URI, no brand logos", () => {
    const { folders, root } = fixture<{ root: RawBrowseItem; folders: Record<string, RawBrowseItem> }>("ma/browse-tree.json");
    const files = normalizeBrowse(folders['["filesystem_local--demo5678://","Music files"]']!);
    assert.equal(files.mediaType, "folder");
    assert.deepEqual(files.children.map((c) => c.mediaType), ["folder", "folder", "track", "audiobook", "podcast_episode"]);
    const rain = normalizeBrowse(folders['["soundscapes://browse/rain","Rain"]']!);
    assert.deepEqual([rain.children[0]!.name, rain.children[0]!.mediaType], ["Rain on a Tent", "radio"]);
    assert.ok(rain.children[0]!.image, "artwork of the provider stays");
    const live = normalizeBrowse(folders['["live_sources://","Live sources"]']!);
    assert.equal(live.children[0]!.mediaType, "unknown");
    assert.ok(root.children!.some((c) => c.thumbnail?.startsWith("/api/brands/")));
    assert.ok(normalizeBrowse(root).children.every((c) => c.image === undefined));
  });

  it("track title without separator stays whole; later separators stay in the title", () => {
    const base = fixture<RawBrowseItem>("ma/browse-album.json");
    const child = base.children![0]!;
    const b = normalizeBrowse({
      ...base,
      children: [
        { ...child, title: "Untitled" },
        { ...child, title: "Demo Artist - Song - Remastered" },
      ],
    });
    assert.equal(b.children[0]!.name, "Untitled");
    assert.equal(b.children[1]!.name, "Song - Remastered");
    assert.equal(b.children[1]!.subtitle, "Demo Artist");
  });
});
