// Checks the service calls, read errors and trigger-time guards of the Music Assistant API.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MaApi, MaApiError } from "../../src/api/ma.ts";
import type { MediaItem, RawBrowseItem } from "../../src/api/types.ts";
import { normalizeItem } from "../../src/api/normalize.ts";
import { getPlayers, resolveConfigEntryId } from "../../src/core/players.ts";
import type { HomeAssistant, NotifyLevel } from "../../src/types.ts";
import { CONFIG_ENTRY_ID, fakeHass, fixture, withState, type FakeHass } from "../helpers/fixtures.ts";

function setup(hass: FakeHass, configEntryId?: string) {
  const notes: { text: string; level?: NotifyLevel }[] = [];
  let current: HomeAssistant | undefined = hass;
  const api = new MaApi({
    hass: () => current,
    configEntryId: () => configEntryId ?? resolveConfigEntryId(current, getPlayers(current)),
    notify: (text, level) => notes.push({ text, level }),
  });
  return { api, notes, setHass: (h: HomeAssistant | undefined) => (current = h) };
}

const searchFixture = fixture("ma/search.json");

describe("reads", () => {
  it("search: flat data (limit, library_only), return_response, no HA toast", async () => {
    const hass = fakeHass({ responses: { "music_assistant.search": searchFixture } });
    const { api } = setup(hass);
    const result = await api.search({ query: "night", mediaTypes: ["track", "album"], limit: 7, libraryOnly: true });
    assert.equal(hass.calls.length, 1);
    const call = hass.calls[0]!;
    assert.equal(call.domain, "music_assistant");
    assert.equal(call.service, "search");
    assert.deepEqual(call.data, {
      config_entry_id: CONFIG_ENTRY_ID,
      name: "night",
      media_type: ["track", "album"],
      limit: 7,
      library_only: true,
    });
    assert.equal("search_options" in call.data!, false);
    assert.equal(call.target, undefined);
    assert.equal(call.notifyOnError, false);
    assert.equal(call.returnResponse, true);
    assert.equal(result.tracks[0]!.mediaType, "track");
    assert.equal(result.radio.length, 2);
  });

  it("search: optional fields are omitted", async () => {
    const hass = fakeHass({ responses: { "music_assistant.search": {} } });
    const { api } = setup(hass, "01X");
    await api.search({ query: "a" });
    assert.deepEqual(hass.calls[0]!.data, { config_entry_id: "01X", name: "a" });
    await api.search({ query: "b", artist: "Demo Artist", album: "Night Drive", libraryOnly: false });
    assert.deepEqual(hass.calls[1]!.data, { config_entry_id: "01X", name: "b", library_only: false, artist: "Demo Artist", album: "Night Drive" });
  });

  it("getLibrary: flat data incl. paging and sorting", async () => {
    const hass = fakeHass({ responses: { "music_assistant.get_library": fixture("ma/library-album.json") } });
    const { api } = setup(hass);
    const page = await api.getLibrary({ mediaType: "album", favorite: true, limit: 25, offset: 50, orderBy: "last_played_desc", albumType: ["album", "ep"], albumArtistsOnly: true, search: "blue" });
    assert.deepEqual(hass.calls[0]!.data, {
      config_entry_id: CONFIG_ENTRY_ID,
      media_type: "album",
      favorite: true,
      search: "blue",
      limit: 25,
      offset: 50,
      order_by: "last_played_desc",
      album_type: ["album", "ep"],
      album_artists_only: true,
    });
    assert.equal(page.mediaType, "album");
    assert.equal(page.items.length, 3);
  });

  it("getQueue: targets the entity and unwraps its entry", async () => {
    const hass = fakeHass({ responses: { "music_assistant.get_queue": fixture("ma/queue.json") } });
    const { api } = setup(hass);
    const q = await api.getQueue("media_player.living_room");
    assert.deepEqual(hass.calls[0]!.target, { entity_id: "media_player.living_room" });
    assert.deepEqual(hass.calls[0]!.data, {});
    assert.equal(q!.current!.media!.name, "Night Drive");
  });

  it("browse without a URI: the root, with neither id nor type (HA takes both or none)", async () => {
    const hass = fakeHass({ ws: () => fixture<{ root: RawBrowseItem }>("ma/browse-tree.json").root });
    const { api } = setup(hass);
    const root = await api.browse("media_player.kitchen");
    assert.deepEqual(hass.wsCalls, [{ type: "media_player/browse_media", entity_id: "media_player.kitchen" }]);
    assert.equal(root.title, "Music Assistant");
  });

  it("browse: WS media_player/browse_media", async () => {
    const hass = fakeHass({ ws: () => fixture<RawBrowseItem>("ma/browse-playlist.json") });
    const { api } = setup(hass);
    const result = await api.browse("media_player.kitchen", "library://playlist/41", "playlist");
    assert.deepEqual(hass.wsCalls[0], {
      type: "media_player/browse_media",
      entity_id: "media_player.kitchen",
      media_content_id: "library://playlist/41",
      media_content_type: "playlist",
    });
    assert.equal(result.children.length, 5);
  });

  it("errors: no config entry, no hass, service failure", async () => {
    const hass = fakeHass({ responses: { "music_assistant.search": () => Promise.reject({ code: "x", message: "boom" }) } });
    const noEntry = new MaApi({ hass: () => hass, configEntryId: () => undefined, notify: () => {} });
    await assert.rejects(noEntry.search({ query: "a" }), (err: unknown) => err instanceof MaApiError && err.code === "no_config_entry");
    const noHass = new MaApi({ hass: () => undefined, configEntryId: () => "01X", notify: () => {} });
    await assert.rejects(noHass.getLibrary({ mediaType: "track" }), (err: unknown) => err instanceof MaApiError && err.code === "no_hass");
    const { api } = setup(hass);
    await assert.rejects(api.search({ query: "a" }), (err: unknown) => err instanceof MaApiError && err.code === "service" && err.message === "boom");
  });
});

describe("controls go through the guard", () => {
  const track: MediaItem = normalizeItem(fixture<{ tracks: never[] }>("ma/search.json").tracks[0]!);

  it("play_media with enqueue/radio/start_item", async () => {
    const hass = fakeHass();
    const { api, notes } = setup(hass);
    assert.equal(await api.playMedia("media_player.kitchen", track, { enqueue: "next" }), true);
    assert.deepEqual(hass.calls[0], {
      domain: "music_assistant",
      service: "play_media",
      data: { media_id: track.uri, media_type: "track", enqueue: "next" },
      target: { entity_id: "media_player.kitchen" },
      notifyOnError: false,
      returnResponse: undefined,
    });
    await api.playMedia("media_player.kitchen", "library://album/21", { enqueue: "replace", radioMode: true, startItem: "library://track/32" });
    assert.deepEqual(hass.calls[1]!.data, { media_id: "library://album/21", enqueue: "replace", radio_mode: true, start_item: "library://track/32" });
    await api.playMedia("media_player.kitchen", ["a://1", "a://2"], { mediaType: "track" });
    assert.deepEqual(hass.calls[2]!.data, { media_id: ["a://1", "a://2"], media_type: "track" });
    assert.deepEqual(notes, []);
  });

  it("rejects unavailable players without calling a service", async () => {
    const hass = fakeHass();
    const { api, notes } = setup(hass);
    assert.equal(await api.playMedia("media_player.bedroom", track), false);
    assert.equal(await api.volumeSet("media_player.bedroom", 0.5), false);
    assert.equal(hass.calls.length, 0);
    assert.equal(notes.length, 2);
    assert.equal(notes[0]!.text, "Bedroom is unavailable");
    assert.equal(notes[0]!.level, "warning");
  });

  it("rejects missing feature bits (MA speakers have no turn_on)", async () => {
    const hass = fakeHass();
    const { api, notes } = setup(hass);
    assert.equal(await api.turnOn("media_player.kitchen"), false);
    assert.equal(await api.join("media_player.everywhere", ["media_player.kitchen"]), false);
    assert.equal(hass.calls.length, 0);
    assert.equal(notes[0]!.text, "Kitchen does not support this");
  });

  it("reads the current state at call time", async () => {
    const hass = fakeHass();
    const { api, setHass } = setup(hass);
    const later = fakeHass({ states: withState(hass.states, "media_player.kitchen", "unavailable") });
    setHass(later);
    assert.equal(await api.playPause("media_player.kitchen"), false);
    assert.equal(later.calls.length, 0);
  });

  it("no player selected", async () => {
    const hass = fakeHass();
    const { api, notes } = setup(hass);
    assert.equal(await api.next(undefined), false);
    assert.equal(notes[0]!.text, "No speaker selected");
  });

  it("media_player services and data", async () => {
    const hass = fakeHass();
    const { api } = setup(hass);
    const id = "media_player.living_room";
    await api.playPause(id);
    await api.next(id);
    await api.previous(id);
    await api.seek(id, 93.6);
    await api.shuffleSet(id, true);
    await api.repeatSet(id, "one");
    await api.volumeSet(id, 1.7);
    await api.volumeSet(id, 0.333);
    await api.volumeMute(id, true);
    await api.join(id, ["media_player.kitchen", "media_player.office"]);
    await api.unjoin("media_player.kitchen");
    await api.clearPlaylist(id);
    await api.transferQueue("media_player.kitchen", id, true);
    const summary = hass.calls.map((c) => [`${c.domain}.${c.service}`, c.data, (c.target as { entity_id: string }).entity_id]);
    assert.deepEqual(summary, [
      ["media_player.media_play_pause", {}, id],
      ["media_player.media_next_track", {}, id],
      ["media_player.media_previous_track", {}, id],
      ["media_player.media_seek", { seek_position: 94 }, id],
      ["media_player.shuffle_set", { shuffle: true }, id],
      ["media_player.repeat_set", { repeat: "one" }, id],
      ["media_player.volume_set", { volume_level: 1 }, id],
      ["media_player.volume_set", { volume_level: 0.33 }, id],
      ["media_player.volume_mute", { is_volume_muted: true }, id],
      ["media_player.join", { group_members: ["media_player.kitchen", "media_player.office"] }, id],
      ["media_player.unjoin", {}, "media_player.kitchen"],
      ["media_player.clear_playlist", {}, id],
      ["music_assistant.transfer_queue", { source_player: id, auto_play: true }, "media_player.kitchen"],
    ]);
  });

  it("service errors become an error hint and false", async () => {
    const hass = fakeHass({ responses: { "media_player.media_next_track": () => Promise.reject({ code: "x", message: "Player busy" }) } });
    const { api, notes } = setup(hass);
    assert.equal(await api.next("media_player.living_room"), false);
    assert.deepEqual(notes, [{ text: "Failed: Player busy", level: "error" }]);
  });

});

describe("favorite button", () => {
  it("presses the MA button of the player's device (state unknown is fine)", async () => {
    const hass = fakeHass();
    const { api, notes } = setup(hass);
    assert.equal(await api.pressFavorite("media_player.living_room"), true);
    assert.deepEqual(hass.calls[0], {
      domain: "button",
      service: "press",
      data: {},
      target: { entity_id: "button.living_room_favorite_current_song" },
      notifyOnError: false,
      returnResponse: undefined,
    });
    assert.deepEqual(notes, []);
  });

  it("no button or unavailable player: hint, no call", async () => {
    const hass = fakeHass();
    const { api, notes } = setup(hass);
    assert.equal(await api.pressFavorite("media_player.everywhere"), false);
    assert.equal(await api.pressFavorite("media_player.bedroom"), false);
    assert.equal(hass.calls.length, 0);
    assert.deepEqual(notes.map((n) => n.text), ["Everywhere has no favorite button", "Bedroom is unavailable"]);
  });

  it("German hint texts", async () => {
    const hass = fakeHass({ language: "de" });
    const { api, notes } = setup(hass);
    await api.pressFavorite("media_player.bedroom");
    assert.equal(notes[0]!.text, "Bedroom ist nicht verfügbar");
  });
});
