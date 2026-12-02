// Library filters, browse targets and rendering dependencies.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeItem } from "../../src/api/normalize.ts";
import type { MediaItem } from "../../src/api/types.ts";
import { rowHassFor } from "../../src/views/collection-updates.ts";
import {
  DEFAULT_CATEGORY,
  DEFAULT_ORDER,
  LIBRARY_CATEGORIES,
  PAGE_SIZE,
  appendUnique,
  browsePlayer,
  defaultQuery,
  libraryHassRelevant,
  libraryRequest,
  parseOpen,
  sameQuery,
  sortOrdersFor,
  targetFromItem,
  typeFromUri,
  uniqueByUri,
} from "../../src/views/library/model.ts";
import { fakeHass, withState } from "../helpers/fixtures.ts";
import { item } from "./helpers.ts";

const mi = (uri: string, name = uri): MediaItem => normalizeItem({ media_type: "track", uri, name });

describe("library model: categories and sort orders", () => {
  it("chips in display order, playlists first", () => {
    assert.deepEqual([...LIBRARY_CATEGORIES], ["playlist", "album", "artist", "track", "radio", "podcast", "audiobook"]);
    assert.equal(DEFAULT_CATEGORY, "playlist");
    assert.equal(DEFAULT_ORDER, "last_played_desc");
  });

  it("year only for albums", () => {
    assert.deepEqual(sortOrdersFor("album"), ["sort_name", "last_played_desc", "timestamp_added_desc", "play_count_desc", "year_desc", "random"]);
    for (const c of LIBRARY_CATEGORIES.filter((x) => x !== "album")) assert.ok(!sortOrdersFor(c).includes("year_desc"), c);
  });
});

describe("library model: get_library parameters", () => {
  it("category and sort map onto flat parameters with page size 50", () => {
    assert.deepEqual(libraryRequest("album", { favorite: false, orderBy: "year_desc", search: "" }), {
      mediaType: "album",
      orderBy: "year_desc",
      limit: PAGE_SIZE,
      offset: 0,
    });
    assert.equal(PAGE_SIZE, 50);
    for (const c of LIBRARY_CATEGORIES) assert.equal(libraryRequest(c, defaultQuery()).mediaType, c);
  });

  it("favorite only when on; filter trimmed; offset passed", () => {
    const p = libraryRequest("track", { favorite: true, orderBy: "sort_name", search: "  night " }, 100);
    assert.deepEqual(p, { mediaType: "track", orderBy: "sort_name", limit: 50, offset: 100, favorite: true, search: "night" });
    const off = libraryRequest("track", { favorite: false, orderBy: "random", search: "   " });
    assert.ok(!("favorite" in off), "favorite:false would mean non-favorites in MA");
    assert.ok(!("search" in off));
  });

  it("sameQuery ignores surrounding blanks of the filter", () => {
    assert.ok(sameQuery({ favorite: false, orderBy: "random", search: "a " }, { favorite: false, orderBy: "random", search: "a" }));
    assert.ok(!sameQuery({ favorite: true, orderBy: "random", search: "" }, { favorite: false, orderBy: "random", search: "" }));
    assert.ok(!sameQuery(defaultQuery(), undefined));
  });
});

describe("library model: duplicates", () => {
  it("uniqueByUri keeps the first occurrence; appendUnique skips known URIs", () => {
    const a = mi("x://track/1", "A");
    const a2 = mi("x://track/1", "A again");
    const b = mi("x://track/2", "B");
    assert.deepEqual(uniqueByUri([a, a2, b]).map((i) => i.name), ["A", "B"]);
    assert.deepEqual(appendUnique([a], [a2, b, b]).map((i) => i.name), ["A", "B"]);
  });
});

describe("library model: open targets", () => {
  const album = item("ma/library-album.json", 0);

  it("parseOpen takes the frozen params.open shape", () => {
    const target = parseOpen({ open: { uri: album.uri, mediaType: "album", name: album.name, item: album } });
    assert.deepEqual(target, { uri: album.uri, mediaType: "album", name: "Night Drive", item: album });
  });

  it("parseOpen tolerates missing item and media type (type from the URI)", () => {
    const target = parseOpen({ open: { uri: "library://playlist/41" } })!;
    assert.equal(target.mediaType, "playlist");
    assert.equal(target.item.uri, "library://playlist/41");
    assert.equal(target.item.mediaType, "playlist");
    assert.equal(parseOpen({ open: { uri: "library://track/31" } }), undefined, "tracks are not openable");
    assert.equal(parseOpen({ x: 1 }), undefined);
    assert.equal(parseOpen(undefined), undefined);
  });

  it("typeFromUri and targetFromItem", () => {
    assert.equal(typeFromUri("apple_music://artist/100001"), "artist");
    assert.equal(typeFromUri("apple_music--demo1234://playlist/pl.demo0001"), "playlist");
    assert.equal(typeFromUri("nonsense"), "unknown");
    assert.equal(targetFromItem(album)?.mediaType, "album");
    assert.equal(targetFromItem(mi("library://track/1")), undefined);
  });

  it("browsePlayer: selected when available, else the first available offered, else any MA speaker", () => {
    const hass = fakeHass();
    const players = ["media_player.bedroom", "media_player.kitchen"];
    assert.equal(browsePlayer(hass, "media_player.office", players), "media_player.office");
    assert.equal(browsePlayer(hass, "media_player.bedroom", players), "media_player.kitchen");
    const allDown = fakeHass({ states: withState(withState(hass.states, "media_player.kitchen", "unavailable"), "media_player.office", "unavailable") });
    // Offered players down: another available MA speaker reads the view.
    assert.equal(browsePlayer(allDown, "media_player.office", players), "media_player.everywhere");
    assert.equal(browsePlayer(undefined, "media_player.office", players), undefined);
  });

  it("browsePlayer: only music_assistant players with BROWSE_MEDIA", () => {
    const hass = fakeHass();
    // Not MA (another integration would get MA URIs): skipped, also when selected.
    assert.equal(browsePlayer(hass, "media_player.tv", ["media_player.tv", "media_player.downstairs", "media_player.office"]), "media_player.office");
    // Without BROWSE_MEDIA: skipped.
    const noBrowse = fakeHass({
      states: withState(hass.states, "media_player.office", "idle", { supported_features: 8320575 & ~131072 }),
    });
    assert.equal(browsePlayer(noBrowse, "media_player.office", ["media_player.office", "media_player.kitchen"]), "media_player.kitchen");
    // Nothing qualifies at all: undefined (NoPlayerError, retried later).
    const none: typeof hass.states = {};
    for (const [id, s] of Object.entries(hass.states)) none[id] = { ...s, state: id.startsWith("media_player.") ? "unavailable" : s.state };
    assert.equal(browsePlayer(fakeHass({ states: none }), "media_player.office", ["media_player.office"]), undefined);
  });
});

describe("library model: re-rendering", () => {
  const LIVING = "media_player.living_room";
  const players = ["media_player.living_room", "media_player.kitchen"];

  it("player updates (position, volume, other players) are not relevant", () => {
    const hass = fakeHass();
    const volume = { ...hass, states: withState(hass.states, LIVING, "playing", { volume_level: 0.9, media_position: 120 }) };
    assert.equal(libraryHassRelevant(hass, volume, LIVING, players), false);
    const other = { ...hass, states: withState(hass.states, "media_player.office", "paused") };
    assert.equal(libraryHassRelevant(hass, other, LIVING, players), false);
    assert.equal(libraryHassRelevant(hass, hass, LIVING, players), false);
  });

  it("language, registry, playability of the selected player and the browse player are relevant", () => {
    const hass = fakeHass();
    assert.equal(libraryHassRelevant(hass, { ...hass, locale: { language: "de" } }, LIVING, players), true);
    assert.equal(libraryHassRelevant(hass, { ...hass, entities: { ...hass.entities } }, LIVING, players), true);
    assert.equal(libraryHassRelevant(hass, { ...hass, devices: { ...hass.devices } }, LIVING, players), true);
    const down = { ...hass, states: withState(hass.states, LIVING, "unavailable") };
    assert.equal(libraryHassRelevant(hass, down, LIVING, players), true, "Play button and browse player change");
    // Another offered player comes back while the selected one is down: browse may retry.
    const bothDown = { ...hass, states: withState(down.states, "media_player.kitchen", "unavailable") };
    assert.equal(libraryHassRelevant(bothDown, down, LIVING, players), true);
    assert.equal(libraryHassRelevant(undefined, hass, LIVING, players), true);
  });

  it("rowHassFor keeps the rows' hass until the language changes", () => {
    const hass = fakeHass();
    const next = { ...hass, states: withState(hass.states, LIVING, "paused") };
    assert.equal(rowHassFor(hass, next), hass);
    const german = { ...hass, locale: { language: "de" } };
    assert.equal(rowHassFor(hass, german), german);
    assert.equal(rowHassFor(undefined, hass), hass);
    assert.equal(rowHassFor(hass, undefined), undefined);
  });
});
