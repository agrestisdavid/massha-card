// Shelf model shared by discover, radio and audiobooks: merging, ordering, loading states.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MaApi } from "../../src/api/ma.ts";
import { normalizeItem } from "../../src/api/normalize.ts";
import { DISCOVER_ROWS, RANDOM_ROWS } from "../../src/views/discover/model.ts";
import {
  ShelfStore,
  categoryOf,
  favoritesFirst,
  fetchShelf,
  interleave,
  shelfDisplay,
  type ShelfDef,
} from "../../src/views/shelves/shelf.ts";
import { CONFIG_ENTRY_ID, fakeHass, type ServiceCall } from "../helpers/fixtures.ts";
import { deferred, demoLibrary, libraryResponder, searchResponder, timeoutError } from "./helpers.ts";

const T = { timeout: 10_000 };

function apiWith(responses: Record<string, unknown>) {
  const hass = fakeHass({ responses });
  return { hass, api: new MaApi({ hass: () => hass, configEntryId: () => CONFIG_ENTRY_ID, notify() {} }) };
}

describe("shelf helpers", T, () => {
  it("interleave takes one of each list in turn", () => {
    assert.deepEqual(interleave([[1, 2, 3], [10], [20, 21]]), [1, 10, 20, 2, 21, 3]);
    assert.deepEqual(interleave([]), []);
  });

  it("favoritesFirst keeps the order inside both parts", () => {
    const items = demoLibrary().radio!.map(normalizeItem);
    assert.deepEqual(favoritesFirst(items).map((i) => i.name), ["Demo Jazz FM", "Zeta Radio Nord", "Alpha Demo FM", "Beta Talk Radio"]);
  });

  it("categoryOf maps media types onto search categories", () => {
    assert.equal(categoryOf("radio"), "radio");
    assert.equal(categoryOf("audiobook"), "audiobooks");
    assert.equal(categoryOf("album"), "albums");
  });

  it("discover rows: ids, random rows, one radio row that needs radio", () => {
    assert.deepEqual(
      DISCOVER_ROWS.map((r) => r.id),
      ["recent", "most_played", "added", "random_albums", "favorite_playlists", "random_artists", "forgotten", "rarely", "favorite_radio"],
    );
    assert.deepEqual(RANDOM_ROWS, ["random_albums", "favorite_playlists", "random_artists", "rarely"]);
    assert.deepEqual(DISCOVER_ROWS.filter((r) => "needs" in r).map((r) => r.id), ["favorite_radio"]);
  });
});

describe("fetchShelf", T, () => {
  const mixed: ShelfDef = {
    id: "mixed",
    view: "tiles",
    requests: [
      { mediaType: "playlist", orderBy: "name", limit: 2 },
      { mediaType: "album", orderBy: "name", limit: 2 },
    ],
    max: 3,
  };

  it("merges several requests in turn and caps them", async () => {
    const { api, hass } = apiWith({ "music_assistant.get_library": libraryResponder() });
    const page = await fetchShelf(api, mixed);
    assert.deepEqual(page.items.map((i) => i.name), ["Morning Mix", "Night Drive", "Focus Flow"]);
    assert.equal(page.hasMore, false);
    assert.equal(hass.calls.length, 2);
  });

  it("fails only when every request fails", async () => {
    const responder = libraryResponder();
    const partly = apiWith({
      "music_assistant.get_library": (call: ServiceCall) => {
        if (call.data?.media_type === "album") throw timeoutError();
        return responder(call);
      },
    });
    assert.deepEqual((await fetchShelf(partly.api, mixed)).items.map((i) => i.name), ["Morning Mix", "Focus Flow"]);
    const none = apiWith({
      "music_assistant.get_library": () => {
        throw timeoutError();
      },
    });
    await assert.rejects(fetchShelf(none.api, mixed), /timed out/);
  });

  it("a search shelf asks music_assistant.search for one media type", async () => {
    const { api, hass } = apiWith({ "music_assistant.search": searchResponder() });
    const def: ShelfDef = { id: "s", view: "grid", requests: [], search: { query: "radio", mediaType: "radio", limit: 3 } };
    const page = await fetchShelf(api, def);
    assert.deepEqual(page.items.map((i) => i.name), ["Beta Talk Radio", "Zeta Radio Nord", "Demo Radio Eins"]);
    assert.deepEqual(hass.calls[0]!.data, { config_entry_id: CONFIG_ENTRY_ID, name: "radio", media_type: ["radio"], limit: 3 });
  });

  it("pages with an offset", async () => {
    const { api, hass } = apiWith({ "music_assistant.get_library": libraryResponder() });
    const def: ShelfDef = { id: "p", view: "grid", requests: [{ mediaType: "audiobook", orderBy: "sort_name", limit: 30 }], paged: true };
    const first = await fetchShelf(api, def);
    assert.equal(first.items.length, 30);
    assert.equal(first.hasMore, true);
    const next = await fetchShelf(api, def, 30);
    assert.equal(next.items.length, 5);
    assert.equal(hass.calls[1]!.data!.offset, 30);
  });
});

describe("ShelfStore", T, () => {
  const defs: ShelfDef[] = [
    { id: "a", view: "tiles", requests: [{ mediaType: "album", orderBy: "name", limit: 4 }] },
    { id: "b", view: "grid", requests: [{ mediaType: "audiobook", orderBy: "sort_name", limit: 30 }], paged: true },
    { id: "r", view: "tiles", requests: [{ mediaType: "radio", orderBy: "name", limit: 4 }], needs: "radio", quiet: true },
  ];

  it("loads shelves in use; inactive ones stay idle", async () => {
    const { api, hass } = apiWith({ "music_assistant.get_library": libraryResponder() });
    let radio = false;
    let changes = 0;
    const store = new ShelfStore({ api: () => api, changed: () => changes++, active: (d) => !d.needs || radio }, defs);
    await store.loadAll();
    assert.deepEqual(store.all().map((s) => s.def.id), ["a", "b"]);
    assert.equal(store.get("r").status, "idle");
    assert.equal(hass.calls.length, 2);
    assert.ok(store.settled && !store.loading && changes >= 4);
    radio = true;
    assert.equal(store.settled, false, "a new shelf in use is not settled yet");
  });

  it("an older answer never overwrites a newer one", async () => {
    const gates = [deferred<void>(), deferred<void>()];
    let call = 0;
    const responder = libraryResponder();
    const { api } = apiWith({
      "music_assistant.get_library": async (c: ServiceCall) => {
        const mine = call++;
        await gates[mine]!.promise;
        return { ...responder(c), items: mine === 0 ? [] : responder(c).items };
      },
    });
    const store = new ShelfStore({ api: () => api, changed() {} }, defs);
    const old = store.load("a");
    const fresh = store.load("a");
    gates[1]!.resolve();
    await fresh;
    gates[0]!.resolve();
    await old;
    assert.equal(store.get("a").items.length, 4, "the newer (full) answer stays");
  });

  it("load more appends, stops at the end and keeps items on an error", async () => {
    let fail = false;
    const responder = libraryResponder();
    const { api } = apiWith({
      "music_assistant.get_library": (c: ServiceCall) => {
        if (fail) throw timeoutError();
        return responder(c);
      },
    });
    const store = new ShelfStore({ api: () => api, changed() {} }, defs);
    await store.load("b");
    const state = store.get("b");
    assert.equal(state.items.length, 30);
    assert.equal(state.hasMore, true);
    fail = true;
    await store.loadMore("b");
    assert.equal(state.items.length, 30, "items stay");
    assert.ok(state.moreFailure !== undefined);
    fail = false;
    await store.loadMore("b");
    assert.equal(state.items.length, 35);
    assert.equal(state.hasMore, false);
    assert.equal(state.moreFailure, undefined);
    await store.loadMore("b");
    assert.equal(state.items.length, 35, "nothing more to load");
  });

  it("shelfDisplay: items, skeleton (not quiet ones), error, hidden", async () => {
    const { api } = apiWith({ "music_assistant.get_library": libraryResponder({}) });
    const store = new ShelfStore({ api: () => api, changed() {} }, defs);
    assert.equal(shelfDisplay(store.get("a")), "skeleton", "first load");
    assert.equal(shelfDisplay(store.get("r")), "hidden", "quiet");
    await store.load("a");
    assert.equal(shelfDisplay(store.get("a")), "hidden", "empty");
    store.get("a").status = "loading";
    assert.equal(shelfDisplay(store.get("a")), "hidden", "a refresh of an empty shelf shows nothing");
    store.get("a").status = "error";
    assert.equal(shelfDisplay(store.get("a")), "error");
  });
});

describe("verticalNeighbour", T, () => {
  const at = (left: number, top: number) => ({ getBoundingClientRect: () => ({ left, top, width: 100, height: 100 }) }) as unknown as Element;

  it("moves to the nearest tile of the next or previous line", async () => {
    const { verticalNeighbour } = await import("../../src/components/tile-focus.ts");
    // Two lines of three, then one tile.
    const grid = [at(0, 0), at(110, 0), at(220, 0), at(0, 110), at(110, 110), at(220, 110), at(0, 220)];
    assert.equal(verticalNeighbour(grid, 1, 1), 4);
    assert.equal(verticalNeighbour(grid, 4, -1), 1);
    assert.equal(verticalNeighbour(grid, 5, 1), 6, "the last line is shorter: nearest tile");
    assert.equal(verticalNeighbour(grid, 0, -1), 0, "first line: stays");
    assert.equal(verticalNeighbour(grid, 6, 1), 6, "last line: stays");
  });

  it("without layout it moves by one", async () => {
    const { verticalNeighbour } = await import("../../src/components/tile-focus.ts");
    const flat = [0, 1, 2].map(() => ({ getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }) }) as unknown as Element);
    assert.equal(verticalNeighbour(flat, 1, 1), 2);
    assert.equal(verticalNeighbour(flat, 1, -1), 0);
  });
});
