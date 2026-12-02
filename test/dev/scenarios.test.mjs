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
