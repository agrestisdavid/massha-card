// Station search, provider suggestions and radio library behavior.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import type { RawMediaItem } from "../../src/api/types.ts";
import "../../src/views/radio.ts";
import type { MasshaRadio } from "../../src/views/radio.ts";
import { MINE_LIMIT, RADIO_DEBOUNCE_MS, SEARCH_LIMIT, SUGGESTION_LIMIT, isSearchable, stationSearch } from "../../src/views/radio/model.ts";
import { assertSame } from "../components/same.ts";
import { $ } from "../helpers/dom.ts";
import { CONFIG_ENTRY_ID, type ServiceCall } from "../helpers/fixtures.ts";
import {
  deferred,
  demoLibrary,
  emptySearch,
  headings,
  idle,
  libraryCalls,
  libraryResponder,
  microIdle,
  mountView,
  rowNames,
  searchCalls,
  searchResponder,
  shelf,
  status,
  tileNames,
  timeoutError,
} from "../discover/helpers.ts";

const TAG = "massha-radio";
type View = MasshaRadio & { updateComplete: Promise<boolean> };
const T = { timeout: 15_000 };

afterEach(() => {
  mock.timers.reset();
  document.body.innerHTML = "";
});

function view(options: Parameters<typeof mountView>[1] = {}) {
  return mountView<View>(TAG, options);
}

function input(el: View): HTMLInputElement {
  return $<HTMLInputElement>(el, "input");
}

function type(el: View, text: string): void {
  const field = input(el);
  field.value = text;
  field.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
}

/** Searches of the station field (not the probe and not the suggestions). */
function stationSearches(m: { calls(s?: string): ServiceCall[] }): Record<string, unknown>[] {
  return m.calls("music_assistant.search").map((c) => c.data!).filter((d) => d.limit === SEARCH_LIMIT);
}

describe("<massha-radio> shelves", T, () => {
  it("my stations: radio of the library by name, favorites first, as a tile grid", async () => {
    const m = await view();
    assert.deepEqual(
      libraryCalls(m).filter((d) => d.media_type === "radio"),
      [{ config_entry_id: CONFIG_ENTRY_ID, media_type: "radio", order_by: "sort_name", limit: MINE_LIMIT }],
    );
    assert.deepEqual(headings(m.el), ["Meine Sender", "Vorschläge"]);
    assert.deepEqual(tileNames(m.el, "mine"), ["Demo Jazz FM", "Zeta Radio Nord", "Alpha Demo FM", "Beta Talk Radio"]);
    const grid = shelf(m.el, "mine").querySelector(".grid")!;
    assert.equal(grid.getAttribute("role"), "list");
    assert.equal(grid.getAttribute("aria-label"), "Meine Sender");
    assert.equal(status(m.el), "4 Sender");
  });

  it("suggestions come from a radio search with the probe term, without own stations", async () => {
    const m = await view();
    const suggestion = searchCalls(m).filter((d) => d.limit === SUGGESTION_LIMIT);
    assert.deepEqual(suggestion, [{ config_entry_id: CONFIG_ENTRY_ID, name: "radio", media_type: ["radio"], limit: SUGGESTION_LIMIT }]);
    // "Beta Talk Radio" of a provider has the name of an own station: left out as well.
    assert.deepEqual(tileNames(m.el, "suggestions"), ["Demo Radio Eins", "Demo Radio Zwei", "Sample Radio Wien"]);
  });

  it("no own stations (live: Radio only through a provider): a note and the suggestions", async () => {
    const library = { ...demoLibrary(), radio: [] };
    const m = await view({
      responses: { "music_assistant.get_library": libraryResponder(library), "music_assistant.search": searchResponder(library) },
    });
    assert.deepEqual(headings(m.el), ["Meine Sender", "Vorschläge"]);
    assert.equal(shelf(m.el, "mine").querySelector(".note")!.textContent!.trim(), "Sender, die du in Music Assistant zur Mediathek hinzufügst, erscheinen hier.");
    assert.deepEqual(tileNames(m.el, "suggestions"), ["Demo Radio Eins", "Demo Radio Zwei", "Beta Talk Radio", "Sample Radio Wien"]);
  });

  it("no radio anywhere: a calm hint", async () => {
    const m = await view({
      responses: { "music_assistant.get_library": libraryResponder({ ...demoLibrary(), radio: [] }), "music_assistant.search": () => emptySearch() },
    });
    assert.deepEqual(headings(m.el), []);
    assert.equal($(m.el, ".placeholder.empty .title").textContent!.trim(), "Noch keine Radiosender");
  });

  it("my stations failing and no suggestions: one error with retry", async () => {
    let fail = true;
    const responder = libraryResponder();
    const m = await view({
      responses: {
        "music_assistant.get_library": (call: ServiceCall) => {
          if (fail && call.data?.order_by) throw timeoutError();
          return responder(call);
        },
        "music_assistant.search": () => emptySearch(),
      },
    });
    const box = $(m.el, ".placeholder.error");
    assert.equal(box.querySelector(".title")!.textContent!.trim(), "Radiosender konnten nicht geladen werden");
    fail = false;
    box.querySelector<HTMLButtonElement>(".retry-all")!.click();
    await idle(m.el);
    assert.equal(tileNames(m.el, "mine").length, 4);
  });

  it("load more fetches the next page of my stations", async () => {
    const many: RawMediaItem[] = Array.from({ length: MINE_LIMIT + 5 }, (_, i) => ({
      media_type: "radio",
      uri: `library://radio/${900 + i}`,
      name: `Demo Station ${String(i + 1).padStart(2, "0")}`,
      version: "",
      image: null,
      favorite: false,
      explicit: null,
    }));
    const m = await view({ responses: { "music_assistant.get_library": libraryResponder({ ...demoLibrary(), radio: many }) } });
    assert.equal(tileNames(m.el, "mine").length, MINE_LIMIT);
    const more = shelf(m.el, "mine").querySelector<HTMLButtonElement>(".more")!;
    assert.equal(more.getAttribute("aria-label"), "Mehr laden: Meine Sender");
    more.focus();
    more.click();
    await idle(m.el);
    assert.equal(libraryCalls(m).filter((d) => d.media_type === "radio").at(-1)!.offset, MINE_LIMIT);
    assert.equal(tileNames(m.el, "mine").length, MINE_LIMIT + 5);
    assert.ok(shelf(m.el, "mine").querySelector(".more") === null, "the end");
    const focused = m.el.shadowRoot!.activeElement as unknown as { item?: { name: string } };
    assert.equal(focused?.item?.name, "Demo Station 61", "focus on the first new tile");
  });
});

describe("<massha-radio> find stations", T, () => {
  it("searches radio only, debounced, and shows the stations as rows", async () => {
    const m = await view();
    mock.timers.enable({ apis: ["setTimeout"] });
    type(m.el, "j");
    type(m.el, "ja");
    type(m.el, "jaz");
    await microIdle(m.el);
    mock.timers.tick(RADIO_DEBOUNCE_MS - 1);
    await microIdle(m.el);
    assert.deepEqual(stationSearches(m), [], "nothing before the debounce ends");
    mock.timers.tick(1);
    await microIdle(m.el);
    assert.deepEqual(stationSearches(m), [{ config_entry_id: CONFIG_ENTRY_ID, name: "jaz", media_type: ["radio"], limit: SEARCH_LIMIT }]);
    assert.ok(m.el.shadowRoot!.querySelector("section.shelf") === null, "results replace the shelves");
    assert.equal($(m.el, ".search-results h3").textContent!.trim(), "Sender für „jaz“");
    assert.deepEqual(rowNames(m.el, ".results"), ["Demo Jazz FM", "Placeholder Jazz"]);
    const row = m.el.shadowRoot!.querySelector(".results massha-media-row")!;
    assert.equal(row.getAttribute("tap-action"), "play");
    assert.equal(status(m.el), "2 Sender gefunden");
  });

  it("Enter searches at once, Esc clears and the shelves come back", async () => {
    const m = await view();
    mock.timers.enable({ apis: ["setTimeout"] });
    type(m.el, "demo");
    input(m.el).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await microIdle(m.el);
    assert.deepEqual(stationSearches(m).map((d) => d.name), ["demo"]);
    mock.timers.tick(RADIO_DEBOUNCE_MS);
    await microIdle(m.el);
    assert.equal(stationSearches(m).length, 1, "the debounced search was dropped");
    const esc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    input(m.el).dispatchEvent(esc);
    await microIdle(m.el);
    assert.equal(esc.defaultPrevented, true);
    assert.equal(input(m.el).value, "");
    assert.deepEqual(headings(m.el), ["Meine Sender", "Vorschläge"]);
  });

  it("the clear button empties the field and keeps the focus there", async () => {
    const m = await view();
    m.el.setQuery("demo", true);
    await idle(m.el);
    const clear = $<HTMLButtonElement>(m.el, ".clear");
    assert.equal(clear.getAttribute("aria-label"), "Suche leeren");
    clear.click();
    await idle(m.el);
    assert.equal(input(m.el).value, "");
    assertSame(m.el.shadowRoot!.activeElement, input(m.el));
    assert.ok(m.el.shadowRoot!.querySelector(".clear") === null);
  });

  it("only the newest answer wins", async () => {
    const gates = new Map<string, ReturnType<typeof deferred<void>>>();
    const responder = searchResponder();
    const m = await view({
      responses: {
        "music_assistant.search": async (call: ServiceCall) => {
          const gate = gates.get(String(call.data?.name));
          if (gate) await gate.promise;
          return responder(call);
        },
      },
    });
    gates.set("demo", deferred<void>());
    gates.set("jazz", deferred<void>());
    m.el.setQuery("demo", true);
    m.el.setQuery("jazz", true);
    gates.get("jazz")!.resolve();
    await idle(m.el);
    assert.deepEqual(rowNames(m.el, ".results"), ["Demo Jazz FM", "Placeholder Jazz"]);
    gates.get("demo")!.resolve();
    await idle(m.el);
    assert.deepEqual(rowNames(m.el, ".results"), ["Demo Jazz FM", "Placeholder Jazz"], "the late older answer is dropped");
  });

  it("no results and errors are shown in the view", async () => {
    let fail = false;
    const responder = searchResponder();
    const m = await view({
      responses: {
        "music_assistant.search": (call: ServiceCall) => {
          if (fail && call.data?.limit === SEARCH_LIMIT) throw timeoutError();
          return responder(call);
        },
      },
    });
    m.el.setQuery("xyzzy", true);
    await idle(m.el);
    assert.equal($(m.el, ".search-results .placeholder.empty .text").textContent!.trim(), "Keine Sender für „xyzzy“ gefunden.");
    fail = true;
    m.el.setQuery("demo", true);
    await idle(m.el);
    const box = $(m.el, ".search-results .placeholder.error");
    assert.equal(box.getAttribute("role"), "alert");
    assert.equal(box.querySelector(".title")!.textContent!.trim(), "Die Suche ist fehlgeschlagen.");
    assert.equal(status(m.el), "Die Suche ist fehlgeschlagen.");
    fail = false;
    box.querySelector<HTMLButtonElement>(".retry-search")!.click();
    await idle(m.el);
    assert.deepEqual(rowNames(m.el, ".results").slice(0, 2), ["Alpha Demo FM", "Demo Jazz FM"]);
  });

  it("a scheduled search waits while the view is hidden and runs when it comes back", async () => {
    const m = await view();
    mock.timers.enable({ apis: ["setTimeout"] });
    type(m.el, "jazz");
    const parent = m.el.parentElement!;
    m.el.remove();
    mock.timers.tick(RADIO_DEBOUNCE_MS * 2);
    await microIdle(m.el);
    assert.deepEqual(stationSearches(m), [], "no timer while hidden");
    parent.append(m.el);
    await microIdle(m.el);
    assert.deepEqual(stationSearches(m).map((d) => d.name), ["jazz"]);
    assert.equal(input(m.el).value, "jazz", "the field keeps its text");
  });

  it("model: query rules and request data", () => {
    assert.equal(isSearchable(" a "), false);
    assert.equal(isSearchable("fm"), true);
    assert.deepEqual(stationSearch("  hit   radio "), { query: "hit radio", mediaTypes: ["radio"], limit: SEARCH_LIMIT });
  });
});
