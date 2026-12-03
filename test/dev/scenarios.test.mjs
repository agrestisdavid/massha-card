import assert from "node:assert/strict";
import { test } from "node:test";
import { scenarioParams } from "../../dev/scenarios.js";
import { prepareCatalog } from "../../dev/demo-catalog.js";
import { createMockHass } from "../../dev/mock-hass.js";

function fixtures() {
  const types = ["track", "album", "artist", "playlist", "radio", "podcast", "audiobook"];
  return { states: {}, entities: {}, devices: {}, meta: {}, queue: {}, search: {}, library: Object.fromEntries(types.map(type => [type, {items: []}])) };
}

test("explicit preview parameters override only the requested scenario fields", () => {
  const params = scenarioParams("scenario=search-filter&filter=albums");
  assert.equal(params.get("search"), "demo");
  assert.equal(params.get("filter"), "albums");
  assert.equal(params.get("more"), "1");
  assert.throws(() => scenarioParams("scenario=missing"), /Unknown scenario/);
});

test("the paged queue scenario starts far enough into the queue to page in both directions", async () => {
  const params = scenarioParams("scenario=player-queue-paged");
  assert.equal(params.get("panel"), "fullscreen-queue");
  assert.equal(params.get("queuePaging"), "1");
  const id = "media_player.demo";
  const item = { queue_item_id: "one", media_item: { uri: "library://track/1" } };
  const q = { current_index: 0, current_item: item };
  const fx = { ...fixtures(), queue: { [id]: q }, queueFull: { [id]: { ...q, queue_items: [item] } } };
  const mock = createMockHass(fx, { queue: params.get("queue"), queuePaging: true, latency: 0 });
  const response = await mock.hass.callService("music_assistant", "get_queue", { limit: 50, offset: 125 }, { entity_id: id }, false, true);
  const page = response.response[id];
  assert.equal(page.current_index, 125);
  assert.equal(page.items, 250);
  assert.equal(page.current_item.media_item.uri, item.media_item.uri);
  assert.equal(page.queue_items.length, 50);
  assert.equal(new Set(page.queue_items.map(i => i.queue_item_id)).size, 50);
});

test("the rich, empty and partial failure catalog all use the same mock service", async () => {
  for (const mode of ["demo", "empty", "error", "failall", "noradio"]) {
    const fx = fixtures();
    const catalog = await prepareCatalog(fx, mode, new URLSearchParams("mine=1"), "discover");
    const { hass } = createMockHass(fx, { catalog, latency: 0 });
    const read = type => hass.callService("music_assistant", "get_library", { media_type: type }, undefined, false, true);
    if (mode === "error" || mode === "failall") await assert.rejects(read("album"), { code: "timeout" });
    else assert.equal((await read("album")).response.items.length > 0, mode !== "empty");
    if (mode !== "failall") assert.equal((await read("radio")).response.items.length > 0, mode !== "noradio" && mode !== "empty");
  }
});
