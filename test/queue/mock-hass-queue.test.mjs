// The preview's mock hass plays three Home Assistant versions for the queue (queue=basic|full|jump):
// hass.services, get_queue with limit/offset/queue_items, play_queue_item, and a list that follows
// next/previous, play_media and clearing.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { QUEUE_MODES, createMockHass } from "../../dev/mock-hass.js";
import { playQueueItem, queueItems } from "../../src/core/capabilities.ts";

const read = (p) => JSON.parse(readFileSync(new URL(`../fixtures/${p}`, import.meta.url), "utf8"));
const fx = {
  states: read("hass/states.json"),
  entities: read("hass/entities.json"),
  devices: read("hass/devices.json"),
  meta: read("meta.json"),
  search: read("ma/search.json"),
  queue: read("ma/queue.json"),
  queueFull: read("ma/queue-full.json"),
  services: read("hass/services-frontend.json"),
  browseAlbum: read("ma/browse-album.json"),
  browsePlaylist: read("ma/browse-playlist.json"),
  browseArtist: read("ma/browse-artist.json"),
  library: Object.fromEntries(["track", "album", "artist", "playlist", "radio", "podcast", "audiobook"].map((t) => [t, read(`ma/library-${t}.json`)])),
};
const LIVING = "media_player.living_room";

function make(queue) {
  return createMockHass(fx, { latency: 0, language: "en", queue });
}
const getQueue = (mock, data = {}, id = LIVING) => mock.hass.callService("music_assistant", "get_queue", data, { entity_id: id }, false, true).then((r) => r.response[id]);

describe("mock hass queue modes", () => {
  it("hass.services per mode: basic = 2026.11, full = 2026.12, jump = 2027.1", () => {
    assert.deepEqual(QUEUE_MODES, { basic: "2026.11", full: "2026.12", jump: "2027.1" });
    const caps = (mode) => [queueItems(make(mode).hass), playQueueItem(make(mode).hass)];
    assert.deepEqual(caps("basic"), [false, false]);
    assert.deepEqual(caps("full"), [true, false]);
    assert.deepEqual(caps("jump"), [true, true]);
    assert.deepEqual(caps(undefined), [false, false], "default: basic");
    assert.equal(make("nonsense").queueMode, "basic");
  });

  it("basic: the old answer, and fields are rejected like HA 2026.11 does", async () => {
    const mock = make("basic");
    const q = await getQueue(mock);
    assert.equal(q.items, 12);
    assert.equal("queue_items" in q, false);
    await assert.rejects(getQueue(mock, { limit: 50 }), /extra keys not allowed/);
    await assert.rejects(mock.hass.callService("music_assistant", "play_queue_item", { queue_item_id: "qi-0004" }, { entity_id: LIVING }), /not found/);
  });

  it("full: 64 items, pages by offset/limit, offset only with a limit", async () => {
    const mock = make("full");
    const details = await getQueue(mock);
    assert.equal(details.items, 64);
    assert.equal(details.current_index, 3);
    assert.equal(details.current_item.queue_item_id, "qi-0003");
    assert.equal(details.next_item.queue_item_id, "qi-0004");
    assert.equal("queue_items" in details, false);
    const page = await getQueue(mock, { limit: 50, offset: 50 });
    assert.equal(page.queue_items.length, 14);
    assert.equal(page.queue_items[0].queue_item_id, "qi-0050");
    await assert.rejects(getQueue(mock, { offset: 5 }), /offset requires a limit/);
    await assert.rejects(getQueue(mock, {}, "media_player.patio"), /No active queue/);
  });

  it("jump: play_queue_item moves the current index and starts the item", async () => {
    const mock = make("jump");
    await mock.hass.callService("music_assistant", "play_queue_item", { queue_item_id: "qi-0010" }, { entity_id: LIVING });
    const q = await getQueue(mock);
    assert.equal(q.current_index, 10);
    assert.equal(mock.hass.states[LIVING].attributes.media_title, fx.queueFull[LIVING].queue_items[10].media_item.name);
    await assert.rejects(mock.hass.callService("music_assistant", "play_queue_item", { queue_item_id: "nope" }, { entity_id: LIVING }), /not found/);
  });

  it("full: next/previous walk the list; play_media enqueues; clearing empties it", async () => {
    const mock = make("full");
    await mock.hass.callService("media_player", "media_next_track", {}, { entity_id: LIVING });
    assert.equal((await getQueue(mock)).current_index, 4);
    await mock.hass.callService("media_player", "media_previous_track", {}, { entity_id: LIVING });
    assert.equal((await getQueue(mock)).current_index, 3);
    const uri = fx.search.tracks[2].uri;
    await mock.hass.callService("music_assistant", "play_media", { media_id: uri, enqueue: "next" }, { entity_id: LIVING });
    let q = await getQueue(mock, { limit: 2, offset: 4 });
    assert.equal(q.items, 65);
    assert.equal(q.queue_items[0].media_item.uri, uri);
    await mock.hass.callService("music_assistant", "play_media", { media_id: uri, enqueue: "add" }, { entity_id: LIVING });
    q = await getQueue(mock, { limit: 1, offset: 65 });
    assert.equal(q.items, 66);
    await mock.hass.callService("media_player", "clear_playlist", {}, { entity_id: LIVING });
    q = await getQueue(mock);
    assert.deepEqual([q.items, q.current_item, q.next_item], [0, null, null]);
    mock.reset();
    assert.equal((await getQueue(mock)).items, 64);
  });
});
