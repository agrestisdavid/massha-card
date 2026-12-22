// The preview's mock hass behaves like HA for the calls the card makes.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { createMockHass, freshStates } from "../../dev/mock-hass.js";

const read = (p) => JSON.parse(readFileSync(new URL(`../fixtures/${p}`, import.meta.url), "utf8"));
const fx = {
  states: read("hass/states.json"),
  entities: read("hass/entities.json"),
  devices: read("hass/devices.json"),
  meta: read("meta.json"),
  search: read("ma/search.json"),
  queue: read("ma/queue.json"),
  browseAlbum: read("ma/browse-album.json"),
  browsePlaylist: read("ma/browse-playlist.json"),
  browseArtist: read("ma/browse-artist.json"),
  browseTree: read("ma/browse-tree.json"),
  queueFull: read("ma/queue-full.json"),
  library: Object.fromEntries(
    ["track", "album", "artist", "playlist", "radio", "podcast", "audiobook"].map((t) => [t, read(`ma/library-${t}.json`)]),
  ),
};

function make() {
  const log = [];
  const changes = [];
  const mock = createMockHass(fx, { latency: 0, language: "en", onLog: (e) => log.push(e), onChange: (h) => changes.push(h) });
  return { mock, log, changes };
}

describe("dev mock hass", () => {
  it("search with flat limit and media_type; rejects search_options and wrong entry", async () => {
    const { mock, log } = make();
    const entry = fx.meta.config_entry_id;
    const res = await mock.hass.callService("music_assistant", "search", { config_entry_id: entry, name: "night", limit: 1, media_type: ["track"] }, undefined, false, true);
    assert.equal(res.response.tracks.length, 1);
    assert.deepEqual(res.response.albums, []);
    await assert.rejects(mock.hass.callService("music_assistant", "search", { config_entry_id: entry, name: "x", search_options: { limit: 1 } }, undefined, false, true));
    await assert.rejects(mock.hass.callService("music_assistant", "search", { config_entry_id: "nope", name: "x" }, undefined, false, true));
    assert.equal(log.length, 3);
  });

  it("library paging and favorites", async () => {
    const { mock } = make();
    const entry = fx.meta.config_entry_id;
    const page = await mock.hass.callService("music_assistant", "get_library", { config_entry_id: entry, media_type: "track", limit: 2, offset: 1 }, undefined, false, true);
    assert.equal(page.response.items.length, 2);
    assert.equal(page.response.offset, 1);
    const fav = await mock.hass.callService("music_assistant", "get_library", { config_entry_id: entry, media_type: "album", favorite: true }, undefined, false, true);
    assert.ok(fav.response.items.every((i) => i.favorite));
  });

  it("play_media starts playback and publishes a new hass", async () => {
    const { mock, changes } = make();
    const uri = fx.search.tracks[2].uri;
    await mock.hass.callService("music_assistant", "play_media", { media_id: uri, enqueue: "play" }, { entity_id: "media_player.kitchen" });
    const kitchen = changes.at(-1).states["media_player.kitchen"];
    assert.equal(kitchen.state, "playing");
    assert.equal(kitchen.attributes.media_title, fx.search.tracks[2].name);
    assert.notEqual(changes.at(-1).states, fx.states);
  });

  it("media_player controls change state; unavailable players fail", async () => {
    const { mock } = make();
    await mock.hass.callService("media_player", "media_play_pause", {}, { entity_id: "media_player.living_room" });
    assert.equal(mock.hass.states["media_player.living_room"].state, "paused");
    await mock.hass.callService("media_player", "volume_set", { volume_level: 0.8 }, { entity_id: "media_player.living_room" });
    assert.equal(mock.hass.states["media_player.living_room"].attributes.volume_level, 0.8);
    await assert.rejects(mock.hass.callService("media_player", "volume_set", { volume_level: 0.1 }, { entity_id: "media_player.bedroom" }));
  });

  it("queue and browse", async () => {
    const { mock } = make();
    const q = await mock.hass.callService("music_assistant", "get_queue", {}, { entity_id: "media_player.living_room" }, false, true);
    assert.ok(q.response["media_player.living_room"].current_item);
    await assert.rejects(mock.hass.callService("music_assistant", "get_queue", {}, { entity_id: "media_player.office" }, false, true));
    const album = await mock.hass.callWS({ type: "media_player/browse_media", entity_id: "media_player.kitchen", media_content_id: "library://album/21", media_content_type: "album" });
    assert.equal(album.media_class, "album");
  });

  it("browses the folders of Music Assistant only as HA 2027.1", async () => {
    const at = (queue) => createMockHass(fx, { latency: 0, queue }).hass;
    const browse = (hass, id) => hass.callWS({ type: "media_player/browse_media", entity_id: "media_player.kitchen", ...(id ? { media_content_id: id, media_content_type: "folder" } : {}) });
    const id = '["soundscapes://","Soundscapes"]';
    const next = at("jump");
    assert.equal(next.config.version, "2027.1.0");
    assert.ok((await browse(next)).children.some((c) => c.media_content_id === id));
    assert.deepEqual((await browse(next, id)).children.map((c) => c.title), ["Fire", "Rain", "Water"]);
    const current = at("full");
    assert.equal(current.config.version, "2026.12.0");
    assert.ok((await browse(current)).children.every((c) => c.media_content_type !== "folder"));
    await assert.rejects(browse(current, id), /Media not found/);
  });

  it("anchors the positions at load time, so a playing track runs (not ended long ago)", () => {
    const before = Date.now();
    const { mock } = make();
    const living = mock.hass.states["media_player.living_room"];
    assert.equal(living.state, "playing");
    assert.ok(Date.parse(living.attributes.media_position_updated_at) >= before - 5);
    assert.equal(living.attributes.media_position, fx.states["media_player.living_room"].attributes.media_position);
    assert.notEqual(fx.states["media_player.living_room"].attributes.media_position_updated_at, living.attributes.media_position_updated_at, "fixtures stay untouched");
    const fixed = freshStates(fx.states, "2030-01-01T00:00:00.000Z");
    for (const s of Object.values(fixed)) {
      if (typeof s.attributes.media_position === "number") assert.equal(s.attributes.media_position_updated_at, "2030-01-01T00:00:00.000Z");
    }
  });

  it("counts pending calls for the preview", async () => {
    const { mock } = make();
    assert.equal(mock.pending, 0);
    const call = mock.hass.callService("music_assistant", "search", { config_entry_id: fx.meta.config_entry_id, name: "night" }, undefined, false, true);
    assert.equal(mock.pending, 1);
    await call;
    assert.equal(mock.pending, 0);
    await assert.rejects(mock.hass.callWS({ type: "nope" }));
    assert.equal(mock.pending, 0, "also after errors");
  });

  it("join/unjoin keep group_members on every member, like Music Assistant", async () => {
    const { mock } = make();
    const members = (id) => mock.hass.states[id].attributes.group_members;
    const L = "media_player.living_room";
    const K = "media_player.kitchen";
    const O = "media_player.office";
    await mock.hass.callService("media_player", "join", { group_members: [K] }, { entity_id: L });
    assert.deepEqual(members(L), [L, K]);
    assert.deepEqual(members(K), [L, K]);
    await mock.hass.callService("media_player", "join", { group_members: [O] }, { entity_id: L });
    for (const id of [L, K, O]) assert.deepEqual(members(id), [L, K, O], id);
    await mock.hass.callService("media_player", "unjoin", {}, { entity_id: K });
    assert.deepEqual(members(K), []);
    assert.deepEqual(members(L), [L, O]);
    assert.deepEqual(members(O), [L, O]);
    await mock.hass.callService("media_player", "unjoin", {}, { entity_id: O });
    assert.deepEqual(members(L), [], "a group of one is no group");
  });
});
