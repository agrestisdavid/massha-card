// params.filter of the library tab (panel favorites, "Show all"): category and favorites switch
// from outside, list restarted, detail view closed.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { assertSame } from "../components/same.ts";
import { afterEach, describe, it } from "node:test";
import { parseFilter } from "../../src/views/library.ts";
import { CONFIG_ENTRY_ID, type ServiceCall } from "../helpers/fixtures.ts";
import { deferred, idle, item, libraryCalls, libraryHass, libraryResponder, mountLibrary, rows } from "./helpers.ts";

const album = item("ma/library-album.json", 0);

afterEach(() => {
  document.body.innerHTML = "";
});

function pressed(el: HTMLElement): string | undefined {
  return el.shadowRoot!.querySelector(".chip[aria-pressed=true]")?.textContent?.trim();
}

function favoriteSwitch(el: HTMLElement): HTMLButtonElement {
  return el.shadowRoot!.querySelector<HTMLButtonElement>(".toolbar .fav")!;
}

describe("library params.filter", () => {
  it("parseFilter reads mediaType and favorite and ignores the rest", () => {
    assert.equal(parseFilter(undefined), undefined);
    assert.equal(parseFilter({}), undefined);
    assert.equal(parseFilter({ filter: "album" }), undefined);
    assert.equal(parseFilter({ filter: { mediaType: "folder" } }), undefined, "no library category");
    assert.deepEqual(parseFilter({ filter: { mediaType: "album", favorite: true } }), { mediaType: "album", favorite: true });
    assert.deepEqual(parseFilter({ filter: { favorite: false } }), { favorite: false });
    assert.deepEqual(parseFilter({ filter: { mediaType: "track", favorite: "yes" } }), { mediaType: "track" });
  });

  it("opens with the category and the favorites switch set", async () => {
    const { el, hass } = await mountLibrary(undefined, { params: { filter: { mediaType: "album", favorite: true } } });
    assert.equal(pressed(el), "Alben");
    assert.equal(favoriteSwitch(el).getAttribute("aria-pressed"), "true");
    assert.deepEqual(libraryCalls(hass), [
      { config_entry_id: CONFIG_ENTRY_ID, media_type: "album", favorite: true, order_by: "last_played_desc", limit: 50, offset: 0 },
    ]);
    assert.deepEqual(rows(el).map((i) => i.name), ["Blue Hours"], "only the favorite album");
  });

  it("a filter on an open tab restarts the list, clears the filter text and keeps the sort order", async () => {
    const { el, hass } = await mountLibrary();
    // The user had typed a filter and chosen another sort order in the albums.
    (el.shadowRoot!.querySelectorAll<HTMLButtonElement>(".chip")[1]!).click();
    await idle(el);
    await el.store.update("album", { search: "night", orderBy: "sort_name" });
    await idle(el);
    const before = libraryCalls(hass).length;
    el.params = { filter: { mediaType: "album", favorite: true } };
    await idle(el);
    const calls = libraryCalls(hass);
    assert.equal(calls.length, before + 1, "loaded anew");
    assert.deepEqual(calls.at(-1), {
      config_entry_id: CONFIG_ENTRY_ID,
      media_type: "album",
      favorite: true,
      order_by: "sort_name",
      limit: 50,
      offset: 0,
    });
    assert.equal(el.shadowRoot!.querySelector<HTMLInputElement>(".filter input")!.value, "");
    // The same filter again (new params object): restarts again, with fresh data.
    el.params = { filter: { mediaType: "album", favorite: true } };
    await idle(el);
    assert.equal(libraryCalls(hass).length, before + 2);
  });

  it("closes an open detail view and shows the overview", async () => {
    const { el } = await mountLibrary(undefined, { params: { open: { uri: album.uri, mediaType: "album", name: album.name, item: album } } });
    assert.ok(el.shadowRoot!.querySelector(".detail"), "detail open");
    el.params = { filter: { mediaType: "playlist", favorite: true } };
    await idle(el);
    assertSame(el.shadowRoot!.querySelector(".detail"), null);
    assert.equal(el.shadowRoot!.querySelector<HTMLElement>(".overview")!.hidden, false);
    assert.equal(pressed(el), "Playlists");
    assert.deepEqual(rows(el).map((i) => i.name), ["Morning Mix"]);
  });

  it("favorite: false turns the switch off; without mediaType the category stays", async () => {
    const { el, hass } = await mountLibrary(undefined, { params: { filter: { mediaType: "artist", favorite: true } } });
    assert.equal(favoriteSwitch(el).getAttribute("aria-pressed"), "true");
    el.params = { filter: { favorite: false } };
    await idle(el);
    assert.equal(pressed(el), "Künstler");
    assert.equal(favoriteSwitch(el).getAttribute("aria-pressed"), "false");
    assert.equal(libraryCalls(hass).at(-1)!.favorite, undefined, "MA reads favorite: false as 'non-favorites only'");
  });

  it("an older answer of the same category does not overwrite the filtered list", async () => {
    const slow = deferred<unknown>();
    let first = true;
    const responder = libraryResponder();
    const hass = libraryHass({
      responses: {
        "music_assistant.get_library": async (call: ServiceCall) => {
          if (first) {
            first = false;
            await slow.promise;
          }
          return responder(call);
        },
      },
    });
    const { el } = await mountLibrary(hass, { params: { filter: { mediaType: "playlist" } } });
    el.params = { filter: { mediaType: "playlist", favorite: true } };
    await idle(el);
    slow.resolve(undefined);
    await idle(el);
    assert.deepEqual(rows(el).map((i) => i.name), ["Morning Mix"]);
  });
});
