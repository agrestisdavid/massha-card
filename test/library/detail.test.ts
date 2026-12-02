// Browse and library fallbacks for album, playlist and artist details.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeItem } from "../../src/api/normalize.ts";
import type { RawSearchResponse } from "../../src/api/types.ts";
import type { RawBrowseItem } from "../../src/api/types.ts";
import { ARTIST_SEARCH_LIMIT, ARTIST_TOP_TRACKS, NoPlayerError, byArtist, loadArtist, loadContainer, uniqueByName } from "../../src/views/library/detail.ts";
import { parseOpen, type OpenTarget } from "../../src/views/library/model.ts";
import { CONFIG_ENTRY_ID, fakeHass, fixture } from "../helpers/fixtures.ts";
import { apiFor, browseResponder, item } from "./helpers.ts";

const search = fixture<RawSearchResponse>("ma/search.json");

function target(path: string, index: number, key = "items"): OpenTarget {
  const it = item(path, index, key);
  return parseOpen({ open: { uri: it.uri, mediaType: it.mediaType, name: it.name, item: it } })!;
}

describe("library detail: album and playlist", () => {
  it("tracks via browse on the given entity; Artist - Title split", async () => {
    const hass = fakeHass({ ws: browseResponder });
    const data = await loadContainer(apiFor(() => hass), "media_player.kitchen", target("ma/library-album.json", 0));
    assert.deepEqual(hass.wsCalls[0], {
      type: "media_player/browse_media",
      entity_id: "media_player.kitchen",
      media_content_id: "library://album/21",
      media_content_type: "album",
    });
    assert.equal(data.total, 4);
    assert.deepEqual(data.tracks.map((t) => [t.name, t.subtitle, t.mediaType]), [
      ["Night Drive", "Demo Artist", "track"],
      ["City Lights", "Demo Artist", "track"],
      ["Neon Rain", "Demo Artist", "track"],
      ["Last Exit", "Demo Artist", "track"],
    ]);
  });

  it("no entity: NoPlayerError without a request", async () => {
    const hass = fakeHass({ ws: browseResponder });
    await assert.rejects(loadContainer(apiFor(() => hass), undefined, target("ma/library-playlist.json", 0)), NoPlayerError);
    assert.equal(hass.wsCalls.length, 0);
  });
});

describe("library detail: artist", () => {
  it("library albums via browse plus search; duplicates dropped", async () => {
    const hass = fakeHass({ ws: browseResponder, responses: { "music_assistant.search": search } });
    const data = await loadArtist(apiFor(() => hass), "media_player.kitchen", target("ma/library-artist.json", 0));
    assert.equal(hass.wsCalls[0]!.media_content_id, "library://artist/11");
    assert.deepEqual(hass.calls[0]!.data, {
      config_entry_id: CONFIG_ENTRY_ID,
      name: "Demo Artist",
      media_type: ["track", "album"],
      limit: ARTIST_SEARCH_LIMIT,
    });
    // `artist` only narrows a title/album search; with name === artist it would filter nothing.
    assert.equal("artist" in hass.calls[0]!.data!, false);
    // Library "Night Drive" (browse) and the provider copy from the search appear once.
    assert.deepEqual(data.albums.map((a) => a.uri), ["library://album/21"]);
    // Only tracks of the artist (search may return others).
    assert.deepEqual(data.tracks.map((t) => t.name), ["Night Drive", "City Lights"]);
    assert.equal(data.searchOnly, false);
  });

  it("live format: browse titles albums 'Artist - Album'; split and matched with the search", async () => {
    const browse = fixture<RawBrowseItem>("ma/browse-artist.json");
    assert.equal(browse.children![0]!.title, "Demo Artist - Night Drive", "fixture in the live format");
    const hass = fakeHass({ ws: () => browse, responses: { "music_assistant.search": search } });
    const data = await loadArtist(apiFor(() => hass), "media_player.kitchen", target("ma/library-artist.json", 0));
    assert.deepEqual(data.albums.map((a) => [a.uri, a.name, a.subtitle]), [["library://album/21", "Night Drive", "Demo Artist"]]);
  });

  it("browse fails: search alone fills the view (searchOnly)", async () => {
    const hass = fakeHass({
      ws: () => {
        throw new Error("browse failed");
      },
      responses: { "music_assistant.search": search },
    });
    const data = await loadArtist(apiFor(() => hass), "media_player.kitchen", target("ma/library-artist.json", 0));
    assert.equal(data.searchOnly, true);
    assert.deepEqual(data.albums.map((a) => a.uri), ["apple_music://album/200001"]);
    assert.equal(data.tracks.length, 2);
  });

  it("provider artist: catalog albums via browse (live: whole discography), then search albums", async () => {
    const hass = fakeHass({ ws: browseResponder, responses: { "music_assistant.search": search } });
    const data = await loadArtist(apiFor(() => hass), "media_player.kitchen", target("ma/search.json", 0, "artists"));
    assert.deepEqual(hass.wsCalls.map((c) => [c.entity_id, c.media_content_id, c.media_content_type]), [
      ["media_player.kitchen", "apple_music://artist/100001", "artist"],
    ]);
    assert.equal(data.searchOnly, false);
    // Browse first (incl. albums the search does not know); the search copy of "Night Drive" is dropped.
    assert.deepEqual(data.albums.map((a) => [a.uri, a.name]), [
      ["apple_music://album/200001", "Night Drive"],
      ["apple_music://album/200004", "Early Demos"],
      ["apple_music://album/200005", "Live at the Test Hall"],
    ]);
    assert.deepEqual(data.tracks.map((t) => t.name), ["Night Drive", "City Lights"]);
  });

  it("provider artist: browse fails, the search is the fallback (searchOnly)", async () => {
    const hass = fakeHass({
      ws: () => {
        throw new Error("Media not found");
      },
      responses: { "music_assistant.search": search },
    });
    const data = await loadArtist(apiFor(() => hass), "media_player.kitchen", target("ma/search.json", 0, "artists"));
    assert.equal(hass.wsCalls.length, 1);
    assert.equal(data.searchOnly, true);
    assert.deepEqual(data.albums.map((a) => a.uri), ["apple_music://album/200001"]);
  });

  it("without a player: search only, no browse", async () => {
    const hass = fakeHass({ ws: browseResponder, responses: { "music_assistant.search": search } });
    const data = await loadArtist(apiFor(() => hass), undefined, target("ma/search.json", 0, "artists"));
    assert.equal(hass.wsCalls.length, 0);
    assert.equal(data.searchOnly, true);
    assert.deepEqual(data.albums.map((a) => a.name), ["Night Drive"]);
  });

  it("hits of other artists are dropped, also tracks named like the artist", async () => {
    // Live: searching "<artist>" returns tracks *titled* like the artist by other artists.
    const foreign = structuredClone(search);
    const nova = foreign.artists![3]!;
    foreign.tracks!.push({ ...foreign.tracks![0]!, uri: "apple_music://track/399001", name: "Demo Artist", artists: [nova] });
    foreign.albums!.push({ ...foreign.albums![0]!, uri: "apple_music://album/299001", name: "Demo Artist", artists: [nova] });
    foreign.tracks!.push({ ...foreign.tracks![0]!, uri: "apple_music://track/399002", name: "No Artists", artists: [] });
    const hass = fakeHass({ ws: browseResponder, responses: { "music_assistant.search": foreign } });
    const data = await loadArtist(apiFor(() => hass), "media_player.kitchen", target("ma/search.json", 0, "artists"));
    assert.deepEqual(data.tracks.map((t) => t.uri), ["apple_music://track/300001", "apple_music://track/300002"]);
    assert.ok(!data.albums.some((a) => a.uri === "apple_music://album/299001"));
  });

  it("every list has unique URIs (row keys for repeat())", async () => {
    const dup = structuredClone(search);
    dup.tracks!.push(dup.tracks![0]!, dup.tracks![1]!);
    dup.albums!.push(dup.albums![0]!);
    const hass = fakeHass({ ws: browseResponder, responses: { "music_assistant.search": dup } });
    for (const t of [target("ma/library-artist.json", 0), target("ma/search.json", 0, "artists")]) {
      const data = await loadArtist(apiFor(() => hass), "media_player.kitchen", t);
      for (const list of [data.tracks, data.albums]) assert.equal(new Set(list.map((i) => i.uri)).size, list.length);
    }
    const container = await loadContainer(apiFor(() => hass), "media_player.kitchen", target("ma/library-playlist.json", 0));
    assert.equal(new Set(container.tracks.map((i) => i.uri)).size, container.tracks.length);
  });

  it("popular tracks are capped", async () => {
    const many = structuredClone(search);
    const demo = many.artists![0]!;
    many.tracks = Array.from({ length: ARTIST_SEARCH_LIMIT }, (_, i) => ({ ...search.tracks![0]!, uri: `apple_music://track/38${i}`, name: `Demo Song ${i}`, artists: [demo] }));
    const hass = fakeHass({ ws: browseResponder, responses: { "music_assistant.search": many } });
    const data = await loadArtist(apiFor(() => hass), "media_player.kitchen", target("ma/search.json", 0, "artists"));
    assert.equal(data.tracks.length, ARTIST_TOP_TRACKS);
  });

  it("browse and search fail: the search error is thrown", async () => {
    const hass = fakeHass({
      ws: () => {
        throw new Error("browse failed");
      },
      responses: {
        "music_assistant.search": () => {
          throw new Error("search failed");
        },
      },
    });
    await assert.rejects(loadArtist(apiFor(() => hass), "media_player.kitchen", target("ma/library-artist.json", 0)), /search failed/);
  });

  it("byArtist: by artist URI or exact name; items without artist data are dropped", () => {
    const tracks = (search.tracks ?? []).map(normalizeItem);
    assert.deepEqual(byArtist(tracks, "the placeholders").map((t) => t.name), ["Blue Hour", "Quiet Morning"]);
    // URI match also when the name differs (e.g. renamed library copy).
    assert.deepEqual(byArtist(tracks, "Lorem", "apple_music://artist/100003").map((t) => t.name), ["Paper Planes (Live)"]);
    // A name that is only part of an artist name does not match.
    assert.deepEqual(byArtist(tracks, "Demo"), []);
    const bare = normalizeItem({ media_type: "album", uri: "x://album/1", name: "Solo" });
    assert.equal(byArtist([bare], "Anyone").length, 0);
    const a = normalizeItem({ media_type: "album", uri: "x://album/2", name: "Same" });
    const b = normalizeItem({ media_type: "album", uri: "y://album/3", name: "same" });
    assert.equal(uniqueByName([a, b], false).length, 1);
  });
});
