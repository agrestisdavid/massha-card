// Library cache, pagination and out-of-order responses.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RawLibraryResponse } from "../../src/api/types.ts";
import { LibraryListStore } from "../../src/views/library/list-store.ts";
import type { LibraryCategory } from "../../src/views/library/model.ts";
import { CONFIG_ENTRY_ID, fakeHass, type FakeHass, type ServiceCall } from "../helpers/fixtures.ts";
import { apiFor, deferred, demoItems, libraryCalls, libraryResponder } from "./helpers.ts";

function store(hass: FakeHass) {
  const changes: LibraryCategory[] = [];
  const errors: string[] = [];
  const api = apiFor(() => hass);
  const s = new LibraryListStore({
    api: () => api,
    changed: (c) => changes.push(c),
    notifyError: (m) => errors.push(m),
  });
  return { s, changes, errors };
}

describe("library list store", () => {
  it("first page: flat get_library data, items and hasMore", async () => {
    const hass = fakeHass({ responses: { "music_assistant.get_library": libraryResponder({ album: demoItems("album", 70) }) } });
    const { s } = store(hass);
    await s.ensure("album");
    assert.deepEqual(libraryCalls(hass), [
      { config_entry_id: CONFIG_ENTRY_ID, media_type: "album", order_by: "last_played_desc", limit: 50, offset: 0 },
    ]);
    assert.equal(hass.calls[0]!.returnResponse, true);
    const st = s.get("album");
    assert.equal(st.status, "ready");
    assert.equal(st.items.length, 50);
    assert.equal(st.hasMore, true);
    assert.equal(st.nextOffset, 50);
  });

  it("load more requests offset += 50 and appends without duplicates", async () => {
    const items = demoItems("track", 120);
    // Page 2 repeats one item of page 1 (e.g. random order): it is dropped.
    const responder = libraryResponder({ track: items });
    const hass = fakeHass({
      responses: {
        "music_assistant.get_library": (call: ServiceCall) => {
          const page = responder(call);
          if (call.data!.offset === 50) page.items[0] = items[0]!;
          return page;
        },
      },
    });
    const { s } = store(hass);
    await s.ensure("track");
    await s.loadMore("track");
    await s.loadMore("track");
    assert.deepEqual(libraryCalls(hass).map((d) => d.offset), [0, 50, 100]);
    const st = s.get("track");
    assert.equal(st.items.length, 119, "one duplicate dropped");
    assert.equal(new Set(st.items.map((i) => i.uri)).size, 119);
    assert.equal(st.hasMore, false);
    await s.loadMore("track");
    assert.equal(libraryCalls(hass).length, 3, "nothing more to load");
  });

  it("ensure uses the cache per category; restart reloads", async () => {
    const hass = fakeHass({ responses: { "music_assistant.get_library": libraryResponder() } });
    const { s } = store(hass);
    await s.ensure("playlist");
    await s.ensure("album");
    assert.equal(s.ensure("playlist"), undefined, "cached: no request");
    assert.deepEqual(s.cached(), ["playlist", "album"]);
    assert.equal(libraryCalls(hass).length, 2);
    await s.restart("playlist");
    assert.equal(libraryCalls(hass).length, 3);
  });

  it("favorite and sort restart the list; year falls back outside albums", async () => {
    const hass = fakeHass({ responses: { "music_assistant.get_library": libraryResponder() } });
    const { s } = store(hass);
    await s.ensure("track");
    await s.update("track", { favorite: true });
    await s.update("track", { orderBy: "year_desc" });
    const calls = libraryCalls(hass);
    assert.equal(calls[1]!.favorite, true);
    assert.equal(calls[2]!.order_by, "last_played_desc", "year is only offered for albums");
    assert.deepEqual(s.get("track").items.map((i) => i.name), ["Blue Hour"], "only favorites");
  });

  it("stale answers are discarded (LatestOnly per category)", async () => {
    const first = deferred<RawLibraryResponse>();
    let n = 0;
    const hass = fakeHass({
      responses: {
        "music_assistant.get_library": (call: ServiceCall) => {
          n += 1;
          return n === 1 ? first.promise : libraryResponder()(call);
        },
      },
    });
    const { s } = store(hass);
    const slow = s.restart("track");
    await s.update("track", { orderBy: "sort_name" });
    const fresh = s.get("track").items.map((i) => i.uri);
    first.resolve({ items: demoItems("track", 3), limit: 50, offset: 0, order_by: "last_played_desc", media_type: "track" });
    await slow;
    assert.deepEqual(s.get("track").items.map((i) => i.uri), fresh, "older answer did not overwrite");
    assert.equal(s.get("track").loadedQuery?.orderBy, "sort_name");
  });

  it("errors: first page shows the error, load more only notifies", async () => {
    let fail = true;
    const responder = libraryResponder({ track: demoItems("track", 60) });
    const hass = fakeHass({
      responses: {
        "music_assistant.get_library": (call: ServiceCall) => {
          if (fail) throw new Error("boom");
          return responder(call);
        },
      },
    });
    const { s, errors } = store(hass);
    await s.ensure("track");
    assert.equal(s.get("track").status, "error");
    assert.equal(s.get("track").error, "boom");
    assert.equal(s.get("track").errorCode, "service");
    fail = false;
    await s.restart("track");
    assert.equal(s.get("track").items.length, 50);
    fail = true;
    await s.loadMore("track");
    assert.deepEqual(errors, ["boom"]);
    assert.equal(s.get("track").items.length, 50, "list stays");
    assert.equal(s.get("track").loadingMore, false);
  });
});
