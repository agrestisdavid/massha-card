// Search input, filtering, paging, recent queries and keyboard behavior.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { assertSame } from "../components/same.ts";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { MaApi } from "../../src/api/ma.ts";
import type { RawSearchResponse } from "../../src/api/types.ts";
import type { MasshaCover } from "../../src/components/cover.ts";
import type { MasshaMediaRow } from "../../src/components/media-row.ts";
import "../../src/components/cover.ts";
import "../../src/components/media-row.ts";
import { validateConfig } from "../../src/config.ts";
import { smallImage } from "../../src/core/image.ts";
import { MasshaCard } from "../../src/massha-card.ts";
import { MasshaSearch } from "../../src/views/search.ts";
import { DEBOUNCE_MS, sessionRecent } from "../../src/views/search/model.ts";
import type { CardContext, MasshaCardConfig } from "../../src/types.ts";
import { $, settle } from "../helpers/dom.ts";
import { CONFIG_ENTRY_ID, fakeHass, type FakeHass, type ServiceCall } from "../helpers/fixtures.ts";
import { deepSettle, inLayout, installResizeObserver, mountCard, restoreResizeObserver } from "../panel-layout/helpers.ts";
import { LAN_IMAGE, respond } from "./fixtures/results.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type SearchHandler = (call: ServiceCall) => unknown;

function searchHass(handler: SearchHandler = (call) => respond(call.data), language = "de"): FakeHass {
  return fakeHass({ language, responses: { "music_assistant.search": handler } });
}

const ctx: CardContext = { selectPlayer() {}, openTab() {}, notify() {} };

interface MountOptions {
  hass?: FakeHass;
  config?: Partial<MasshaCardConfig>;
  /** config_entry_id the API resolves; `null` = none found. */
  entry?: string | null;
}

async function mount(options: MountOptions = {}) {
  const hass = options.hass ?? searchHass();
  const entry = options.entry === null ? undefined : (options.entry ?? CONFIG_ENTRY_ID);
  const notes: string[] = [];
  const api = new MaApi({ hass: () => hass, configEntryId: () => entry, notify: (text) => notes.push(text) });
  const el = document.createElement("massha-search") as MasshaSearch;
  Object.assign(el, { hass, api, ctx, playerId: undefined, config: validateConfig({ type: "custom:massha-card", ...options.config }) });
  document.body.append(el);
  await settle(el);
  return { el, hass, api, notes };
}

const input = (el: MasshaSearch) => $<HTMLInputElement>(el, "input");

function type(el: MasshaSearch, text: string): void {
  const field = input(el);
  field.value = text;
  field.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
}

function press(el: MasshaSearch, key: string): KeyboardEvent {
  const ev = new KeyboardEvent("keydown", { key, bubbles: true, composed: true, cancelable: true });
  input(el).dispatchEvent(ev);
  return ev;
}

const searches = (hass: FakeHass) => hass.calls.filter((c) => c.domain === "music_assistant" && c.service === "search");
const rows = (el: MasshaSearch) => [...el.shadowRoot!.querySelectorAll<MasshaMediaRow>("massha-media-row")];
const names = (el: MasshaSearch) => rows(el).map((r) => r.item!.name);
const headings = (el: MasshaSearch) => [...el.shadowRoot!.querySelectorAll("h3")].map((h) => h.textContent!.trim());
const chip = (el: MasshaSearch, label: string) =>
  [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>(".filters .chip")].find((b) => b.textContent!.trim() === label)!;

/** Search through Enter and wait for the answer. */
async function search(el: MasshaSearch, text: string) {
  type(el, text);
  press(el, "Enter");
  await settle(el);
}

beforeEach(() => {
  sessionRecent.clear();
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("<massha-search> field", () => {
  it("renders field, chips and the library switch with German texts and labels", async () => {
    const { el } = await mount();
    const field = input(el);
    assert.equal(field.getAttribute("placeholder"), "Titel, Künstler, Alben …");
    assert.equal(field.getAttribute("aria-label"), "Music Assistant durchsuchen");
    assert.equal(field.getAttribute("enterkeyhint"), "search");
    assert.deepEqual(
      [...el.shadowRoot!.querySelectorAll(".filters .chip")].map((c) => c.textContent!.trim()),
      ["Alle", "Titel", "Künstler", "Alben", "Playlists", "Radio", "Podcasts", "Hörbücher"],
    );
    assert.equal(chip(el, "Alle").getAttribute("aria-pressed"), "true");
    const lib = $(el, ".lib");
    assert.equal(lib.getAttribute("role"), "switch");
    assert.equal(lib.getAttribute("aria-checked"), "false");
    assert.equal(lib.textContent!.trim(), "Nur Mediathek");
    assert.equal($(el, ".top").getAttribute("role"), "search");
    assertSame(el.shadowRoot!.querySelector(".clear"), null, "no clear button while empty");
    assert.equal($(el, ".state .title").textContent!.trim(), "Musik suchen");
  });

  it("debounces 350 ms and needs at least 2 characters", async (t) => {
    const { el, hass } = await mount();
    const clock = t.mock.timers;
    clock.enable({ apis: ["setTimeout"] });
    type(el, "t");
    clock.tick(DEBOUNCE_MS + 80);
    await el.updateComplete;
    assert.equal(searches(hass).length, 0, "one character never searches");
    assert.match($(el, ".state .text").textContent!, /Mindestens 2 Zeichen/);

    type(el, "te");
    clock.tick(120);
    type(el, "tes");
    clock.tick(120);
    type(el, "test");
    clock.tick(DEBOUNCE_MS - 1);
    await el.updateComplete;
    assert.equal(searches(hass).length, 0, "still typing");
    assert.ok(el.shadowRoot!.querySelector(".progress.active"), "calm indicator while waiting");
    clock.tick(1);
    clock.reset();
    await settle(el);
    assert.equal(searches(hass).length, 1, "one search for the last text");
    assert.equal(searches(hass)[0]!.data!.name, "test");
    assert.ok(rows(el).length > 0);
    assertSame(el.shadowRoot!.querySelector(".progress.active"), null);
  });

  it("Enter searches at once and remembers the query; Esc clears everything", async () => {
    const { el, hass } = await mount();
    type(el, "test");
    const enter = press(el, "Enter");
    assert.equal(enter.defaultPrevented, true);
    assert.equal(searches(hass).length, 1, "no debounce wait");
    await settle(el);
    assert.ok(rows(el).length > 0);
    assert.deepEqual(sessionRecent.list(), ["test"]);

    type(el, "tes");
    const esc = press(el, "Escape");
    assert.equal(esc.defaultPrevented, true);
    await settle(el);
    assert.equal(input(el).value, "");
    assert.equal(el.query, "");
    assert.equal(rows(el).length, 0);
    await sleep(DEBOUNCE_MS + 50);
    assert.equal(searches(hass).length, 1, "the pending search was dropped");
    // Esc on an empty field is left to others.
    assert.equal(press(el, "Escape").defaultPrevented, false);
    // Recent searches of the session appear as chips and search again.
    const recent = $(el, ".recent-chip");
    assert.equal(recent.textContent!.trim(), "test");
    assert.equal(recent.getAttribute("aria-label"), "Nach test suchen");
    recent.click();
    await settle(el);
    assert.equal(input(el).value, "test");
    assert.ok(rows(el).length > 0);
  });

  it("the clear button empties the field and keeps the focus there", async () => {
    const { el } = await mount();
    await search(el, "test");
    const clear = $(el, ".clear");
    assert.equal(clear.getAttribute("aria-label"), "Suche leeren");
    clear.click();
    await settle(el);
    assert.equal(input(el).value, "");
    assertSame(el.shadowRoot!.activeElement, input(el));
  });
});

describe("<massha-search> requests", () => {
  it("sends flat data to music_assistant.search (limit, library_only, media_type as list)", async () => {
    const { el, hass } = await mount();
    await search(el, "test");
    chip(el, "Alben").click();
    await settle(el);
    $(el, ".lib").click();
    await settle(el);
    const calls = searches(hass);
    assert.equal(calls.length, 3);
    for (const call of calls) {
      assert.equal(call.returnResponse, true);
      assert.equal(call.target, undefined, "search needs no player");
      assert.equal("search_options" in call.data!, false);
    }
    assert.deepEqual(calls[0]!.data, { config_entry_id: CONFIG_ENTRY_ID, name: "test", limit: 6, library_only: false });
    assert.deepEqual(calls[1]!.data, {
      config_entry_id: CONFIG_ENTRY_ID,
      name: "test",
      media_type: ["album"],
      limit: 20,
      library_only: false,
    });
    assert.deepEqual(calls[2]!.data, {
      config_entry_id: CONFIG_ENTRY_ID,
      name: "test",
      media_type: ["album"],
      limit: 20,
      library_only: true,
    });
  });

  it("drops a stale answer: only the newest query wins", async () => {
    const pending = new Map<string, (value: RawSearchResponse) => void>();
    const hass = searchHass((call) => new Promise((resolve) => pending.set(String(call.data!.name), resolve)));
    const { el } = await mount({ hass });
    type(el, "track");
    press(el, "Enter");
    type(el, "album");
    press(el, "Enter");
    assert.deepEqual([...pending.keys()], ["track", "album"]);
    pending.get("album")!(respond({ name: "album", limit: 6 }));
    await settle(el);
    assert.deepEqual(headings(el), ["Alben"]);
    pending.get("track")!(respond({ name: "track", limit: 6 }));
    await settle(el);
    assert.deepEqual(names(el), ["Test Album One", "Test Album Two"], "the older answer was dropped");
  });

  it("switching filters reuses cached answers instead of searching again", async () => {
    const { el, hass } = await mount();
    await search(el, "test");
    chip(el, "Titel").click();
    await settle(el);
    chip(el, "Alle").click();
    await settle(el);
    assert.equal(searches(hass).length, 2, "back to 'All' comes from the cache");
    assert.deepEqual(headings(el), ["Titel", "Künstler", "Alben", "Radio", "Hörbücher"]);
  });
});

describe("<massha-search> results", () => {
  it("'All' shows groups in fixed order with at most 5 rows and 'Show all'", async () => {
    const { el, hass } = await mount();
    await search(el, "test");
    assert.deepEqual(headings(el), ["Titel", "Künstler", "Alben", "Radio", "Hörbücher"], "empty groups are left out");
    // Groups are plain groups, not region landmarks.
    const groups = [...el.shadowRoot!.querySelectorAll(".group")];
    assertSame(el.shadowRoot!.querySelector("section"), null);
    assert.equal(groups[0]!.getAttribute("role"), "group");
    assert.equal(groups[0]!.querySelectorAll("massha-media-row").length, 5);
    assert.equal(groups[0]!.querySelector("[role=list]")!.children.length, 5);
    const showAll = groups[0]!.querySelector<HTMLButtonElement>(".show-all")!;
    assert.equal(showAll.textContent!.trim(), "Alle anzeigen");
    assert.equal(showAll.getAttribute("aria-label"), "Alle anzeigen: Titel");
    assertSame(groups[1]!.querySelector(".show-all"), null, "3 artists fit");
    for (const row of rows(el)) assert.equal(row.tapAction, "auto");

    showAll.click();
    await settle(el);
    assert.equal(el.filter, "tracks");
    assert.equal(chip(el, "Titel").getAttribute("aria-pressed"), "true");
    assert.deepEqual(searches(hass).at(-1)!.data!.media_type, ["track"]);
    assert.equal(headings(el).length, 0, "a single list without group headings");
    assert.equal(rows(el).length, 12);
    assertSame(el.shadowRoot!.querySelector(".more"), null, "12 of limit 20: nothing more");
  });

  for (const [query, groups, announcement] of [
    ["test track 01", 1, "1 result"],
    ["test track", 1, "5 results"],
    ["test tr", 2, "Results in 2 categories"],
  ] as const) {
    it(`'All' announces ${announcement} for '${query}'`, async () => {
      const { el } = await mount({ hass: searchHass(undefined, "en") });
      await search(el, query);
      assert.equal(el.filter, "all");
      assert.equal(headings(el).length, groups);
      assert.equal($(el, "[role=status][aria-live=polite]").textContent, announcement);
    });
  }

  it("shows the category's rows from 'All' while the full list loads", async () => {
    let release: (() => void) | undefined;
    const hass = searchHass((call) =>
      call.data!.media_type ? new Promise((resolve) => (release = () => resolve(respond(call.data)))) : respond(call.data),
    );
    const { el } = await mount({ hass });
    await search(el, "test");
    $(el, ".show-all").click();
    await settle(el);
    assert.equal(rows(el).length, 6, "interim rows, no empty flash");
    assertSame(el.shadowRoot!.querySelector(".more"), null);
    assert.equal($(el, ".content").getAttribute("aria-busy"), "true");
    release!();
    await settle(el);
    assert.equal(rows(el).length, 12);
    assert.equal($(el, ".content").getAttribute("aria-busy"), "false");
  });

  it("'Load more' raises the limit step by step (MA search has no offset)", async () => {
    let release: (() => void) | undefined;
    const hass = searchHass((call) =>
      call.data!.limit === 10 ? new Promise((resolve) => (release = () => resolve(respond(call.data)))) : respond(call.data),
    );
    const { el } = await mount({ hass, config: { search_limit: 5 } });
    chip(el, "Titel").click();
    await search(el, "test");
    assert.equal(rows(el).length, 5);
    const more = $(el, ".more");
    assert.equal(more.textContent!.trim(), "Mehr laden");
    more.focus();
    more.click();
    await settle(el);
    assert.equal($(el, ".more").getAttribute("aria-disabled"), "true");
    assert.equal($(el, ".more").textContent!.trim(), "Lädt …");
    assert.equal(rows(el).length, 5, "the list stays while loading");
    $(el, ".more").click();
    assert.equal(searches(hass).length, 2, "no second request while loading");
    release!();
    await settle(el);
    assert.equal(rows(el).length, 10);
    const firstNew = rows(el)[5]!;
    assertSame(firstNew.shadowRoot!.activeElement, $(firstNew, ".main"), "focus moves to the first new row");
    $(el, ".more").click();
    await settle(el);
    assert.equal(rows(el).length, 12);
    assertSame(el.shadowRoot!.querySelector(".more"), null, "fewer than asked: the end");
    assert.deepEqual(
      searches(hass).map((c) => c.data!.limit),
      [5, 10, 15],
    );
  });

  it("'Library only' searches the library and offers to search everywhere", async () => {
    const { el, hass } = await mount();
    $(el, ".lib").click();
    await search(el, "track");
    assert.equal(el.libraryOnly, true);
    assert.equal($(el, ".lib").getAttribute("aria-checked"), "true");
    assert.equal(searches(hass)[0]!.data!.library_only, true);
    assert.equal($(el, ".state .title").textContent!.trim(), "Keine Treffer für „track“");
    assert.equal($(el, ".state .text").textContent!.trim(), "Es wurde nur in der Mediathek gesucht.");
    const everywhere = $(el, ".everywhere");
    assert.equal(everywhere.textContent!.trim(), "Überall suchen");
    everywhere.click();
    await settle(el);
    assert.equal(el.libraryOnly, false);
    assert.equal(searches(hass).at(-1)!.data!.library_only, false);
    assert.equal(rows(el).length, 5);
  });

  it("no results: a calm hint; a single filter offers all categories", async () => {
    const { el } = await mount();
    chip(el, "Playlists").click();
    await search(el, "test");
    assert.equal($(el, ".state .title").textContent!.trim(), "Keine Treffer für „test“");
    assertSame(el.shadowRoot!.querySelector(".everywhere"), null);
    $(el, ".all-categories").click();
    await settle(el);
    assert.equal(el.filter, "all");
    assert.ok(rows(el).length > 0);
    assert.equal($(el, "[role=status]").textContent, "Treffer in 5 Kategorien");
  });

  it("searching works without a selected player", async () => {
    const { el, hass } = await mount();
    assert.equal(el.playerId, undefined);
    await search(el, "test");
    assert.equal(searches(hass).length, 1);
    assert.ok(rows(el).length > 0);
  });
});

describe("<massha-search> errors", () => {
  it("a service error keeps the previous results and offers a retry", async () => {
    let fail = false;
    const hass = searchHass((call) => {
      if (fail) throw new Error("Music Assistant is not responding");
      return respond(call.data);
    });
    const { el } = await mount({ hass });
    await search(el, "test");
    const before = names(el);
    fail = true;
    await search(el, "track");
    assert.deepEqual(names(el), before, "results stay visible");
    const banner = $(el, ".banner");
    assert.equal(banner.getAttribute("role"), "alert");
    // An unknown reason: the raw message is the best information; it is also the title.
    assert.match(banner.textContent!, /Suche fehlgeschlagen: Music Assistant is not responding/);
    assert.equal($(el, ".banner-text").getAttribute("title"), "Music Assistant is not responding");
    fail = false;
    $(el, ".banner .retry").click();
    await settle(el);
    assertSame(el.shadowRoot!.querySelector(".banner"), null);
    assert.deepEqual(names(el).slice(0, 2), ["Test Track 01", "Test Track 02"]);
  });

  it("a service error without earlier results shows an error state", async () => {
    const hass = searchHass(() => {
      throw new Error("boom");
    });
    const { el } = await mount({ hass });
    await search(el, "test");
    assert.equal($(el, ".state.error .title").textContent!.trim(), "Suche fehlgeschlagen");
    // Unknown reason: the raw message once, as text and title.
    assert.equal($(el, ".state.error .text").textContent!.trim(), "boom");
    assert.equal($(el, ".state.error .text").getAttribute("title"), "boom");
    assert.ok($(el, ".state.error .retry"));
  });

  it("known HA errors read in German; the raw message stays in the title", async () => {
    const hass = searchHass(() => {
      throw { code: "service_validation_error", message: "Config entry not found" };
    });
    const { el } = await mount({ hass });
    await search(el, "test");
    const text = $(el, ".state.error .text");
    assert.equal(text.textContent!.trim(), "Diese Music-Assistant-Instanz (config_entry_id) gibt es in Home Assistant nicht.");
    assert.equal(text.getAttribute("title"), "Config entry not found");
  });

  it("explains a missing config_entry_id and calls no service", async () => {
    const { el, hass } = await mount({ entry: null });
    await search(el, "test");
    assert.equal(searches(hass).length, 0);
    const state = $(el, ".state.setup");
    assert.equal(state.getAttribute("role"), "alert");
    assert.equal($(el, ".state.setup .title").textContent!.trim(), "Music Assistant nicht gefunden");
    assert.match($(el, ".state.setup .text").textContent!, /config_entry_id/);
  });
});

describe("<massha-search> rows and events", () => {
  it("tap on an album fires massha-open, tap on a track fires massha-play", async () => {
    const { el } = await mount();
    await search(el, "test");
    const events: [string, string][] = [];
    for (const name of ["massha-play", "massha-open", "massha-menu"]) {
      document.addEventListener(name, (e) => events.push([name, (e as CustomEvent).detail.item.mediaType]));
    }
    const album = rows(el).find((r) => r.item!.mediaType === "album")!;
    const track = rows(el).find((r) => r.item!.mediaType === "track")!;
    const radio = rows(el).find((r) => r.item!.mediaType === "radio")!;
    $(album, ".main").click();
    $(track, ".main").click();
    $(radio, ".main").click();
    $(track, ".more").click();
    assert.deepEqual(events, [
      ["massha-open", "album"],
      ["massha-play", "track"],
      ["massha-play", "radio"],
      ["massha-menu", "track"],
    ]);
  });

  it("a LAN-only cover (MA image proxy) falls back to the type icon", async () => {
    const { el } = await mount();
    await search(el, "radio");
    const row = rows(el)[0]!;
    assert.equal(row.item!.image, LAN_IMAGE);
    assert.equal(smallImage(LAN_IMAGE), LAN_IMAGE, "not an Apple URL: unchanged");
    const cover = $(row, "massha-cover") as MasshaCover;
    const img = cover.shadowRoot!.querySelector("img")!;
    assert.equal(img.getAttribute("src"), LAN_IMAGE);
    img.dispatchEvent(new Event("error"));
    await settle(cover);
    assertSame(cover.shadowRoot!.querySelector("img"), null);
    assert.equal(cover.shadowRoot!.querySelector("ha-icon")!.getAttribute("icon"), "mdi:radio");
  });
});

describe("<massha-search> state and updates", () => {
  it("keeps query, filter and results across disconnect/reconnect without loading again", async () => {
    const { el, hass } = await mount();
    chip(el, "Titel").click();
    await search(el, "test");
    const before = names(el);
    el.remove();
    await sleep(10);
    document.body.append(el);
    await settle(el);
    assert.equal(input(el).value, "test");
    assert.equal(el.filter, "tracks");
    assert.deepEqual(names(el), before);
    assert.equal(searches(hass).length, 1);
  });

  it("no timer while disconnected: a pending search runs after reconnect", async () => {
    const { el, hass } = await mount();
    type(el, "test");
    el.remove();
    await sleep(DEBOUNCE_MS + 80);
    assert.equal(searches(hass).length, 0);
    document.body.append(el);
    await settle(el);
    assert.equal(searches(hass).length, 1);
    assert.ok(rows(el).length > 0);
  });

  it("ignores hass updates that do not change the language", async () => {
    const { el } = await mount();
    await search(el, "test");
    const rowHass = rows(el)[0]!.hass;
    el.hass = searchHass();
    await settle(el);
    assert.equal(rows(el)[0]!.hass, rowHass, "rows are not touched");
    el.playerId = "media_player.kitchen";
    await settle(el);
    assert.equal(rows(el)[0]!.hass, rowHass);
    const english = searchHass(undefined, "en");
    el.hass = english;
    await settle(el);
    assert.equal(rows(el)[0]!.hass, english);
    assert.equal(chip(el, "All").getAttribute("aria-pressed"), "true");
    assert.equal(input(el).getAttribute("placeholder"), "Tracks, artists, albums …");
  });
});

describe("<massha-search> inside the card", () => {
  before(installResizeObserver);
  after(restoreResizeObserver);
  async function card(config: Partial<MasshaCardConfig>) {
    return (await mountCard(config, 0, searchHass())).el;
  }
  const settle = deepSettle;
  const tabOf = (el: MasshaCard) => inLayout(el, "massha-search") as MasshaSearch;

  it("focuses the field when the user opens the view, not on the first load", async () => {
    const first = await card({ default_tab: "search" });
    await sleep(40);
    const initial = tabOf(first);
    assert.ok(initial.shadowRoot!.activeElement !== input(initial), "no focus on first load");
    first.remove();

    const el = await card({ default_tab: "library" });
    el.openTab("search");
    await settle(el);
    await sleep(40);
    const tab = tabOf(el);
    assert.ok(tab instanceof MasshaSearch);
    assertSame(tab.shadowRoot!.activeElement, input(tab), "focused after opening the tab");
  });

  it("searches without a player; playing is the card's call and reports 'no player'", async () => {
    const hass = fakeHass({ language: "de", states: {}, responses: { "music_assistant.search": (call: ServiceCall) => respond(call.data) } });
    hass.entities = {};
    hass.devices = {};
    const el = document.createElement("massha-card") as MasshaCard;
    el.setConfig({ type: "custom:massha-card", default_tab: "search", config_entry_id: CONFIG_ENTRY_ID });
    el.hass = hass;
    document.body.append(el);
    await deepSettle(el);
    assert.equal(el.playerId, undefined);
    const tab = tabOf(el);
    await search(tab, "track");
    // The card also probes radio/audiobook availability with its own searches; count only this term.
    assert.equal(searches(hass).filter((c) => (c.data as { name?: string }).name === "track").length, 1);
    $(rows(tab)[0]!, ".main").click();
    await settle(el);
    assert.equal(hass.calls.filter((c) => c.service === "play_media").length, 0);
    assert.equal(($(el, "massha-hint") as unknown as { text: string }).text, "Kein Lautsprecher ausgewählt");
  });

  it("keeps its state when the user switches views and back", async () => {
    const el = await card({ default_tab: "search" });
    const tab = tabOf(el);
    await search(tab, "test");
    const calls = searches(el.hass as FakeHass).length;
    el.openTab("library");
    await settle(el);
    assert.equal(tabOf(el), null, "hidden views are detached");
    el.openTab("search");
    await settle(el);
    assertSame(tabOf(el), tab, "same element (cached)");
    assert.equal(input(tab).value, "test");
    assert.ok(rows(tab).length > 0);
    assert.equal(searches(el.hass as FakeHass).length, calls, "no new request");
  });
});
