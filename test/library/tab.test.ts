// Library navigation, filtering, details and focus preservation.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { assertSame } from "../components/same.ts";
import { afterEach, describe, it } from "node:test";
import type { RawLibraryResponse, RawSearchResponse } from "../../src/api/types.ts";
import type { ItemEventDetail, PlayEventDetail } from "../../src/components/events.ts";
import type { MasshaMediaRow } from "../../src/components/media-row.ts";
import { MasshaLibrary } from "../../src/views/library.ts";
import { $ } from "../helpers/dom.ts";
import { CONFIG_ENTRY_ID, fixture, withState, type FakeHass, type ServiceCall } from "../helpers/fixtures.ts";
import {
  deferred,
  demoItems,
  idle,
  item,
  keydown,
  libraryCalls,
  libraryHass,
  libraryResponder,
  mountLibrary,
  rows,
} from "./helpers.ts";

const search = fixture<RawSearchResponse>("ma/search.json");
const album = item("ma/library-album.json", 0);
const playlist = item("ma/library-playlist.json", 0);
const artist = item("ma/library-artist.json", 0);

const cleanups: (() => void)[] = [];

afterEach(() => {
  document.body.innerHTML = "";
  for (const fn of cleanups.splice(0)) fn();
});

function chip(el: MasshaLibrary, label: string): HTMLButtonElement {
  const found = [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>(".chip")].find((c) => c.textContent?.trim() === label);
  if (!found) throw new Error(`chip ${label}`);
  return found;
}

function openParams(it: typeof album) {
  return { open: { uri: it.uri, mediaType: it.mediaType, name: it.name, item: it } };
}

/** Records the card-level events that leave the tab. */
function outside() {
  const events: [string, unknown][] = [];
  const listener = (e: Event) => events.push([e.type, (e as CustomEvent).detail]);
  for (const type of ["massha-play", "massha-open", "massha-menu"]) {
    document.body.addEventListener(type, listener);
    cleanups.push(() => document.body.removeEventListener(type, listener));
  }
  return events;
}

function rowMain(row: Element): HTMLButtonElement {
  return row.shadowRoot!.querySelector<HTMLButtonElement>(".main")!;
}

describe("<massha-library> overview", () => {
  it("starts with playlists, last played, 50 per page; rows tap-action auto", async () => {
    const { el, hass } = await mountLibrary();
    assert.deepEqual(libraryCalls(hass), [
      { config_entry_id: CONFIG_ENTRY_ID, media_type: "playlist", order_by: "last_played_desc", limit: 50, offset: 0 },
    ]);
    const chips = [...el.shadowRoot!.querySelectorAll(".chip")].map((c) => c.textContent?.trim());
    assert.deepEqual(chips, ["Playlists", "Alben", "Künstler", "Titel", "Radio", "Podcasts", "Hörbücher"]);
    assert.equal(chip(el, "Playlists").getAttribute("aria-pressed"), "true");
    assert.deepEqual(rows(el).map((i) => i.name), ["Morning Mix", "Focus Flow"]);
    const row = el.shadowRoot!.querySelector("massha-media-row") as MasshaMediaRow;
    assert.equal(row.tapAction, "auto");
    for (const button of el.shadowRoot!.querySelectorAll("button")) {
      assert.ok(button.getAttribute("aria-label") || button.textContent?.trim(), "every button is labelled");
    }
  });

  it("category switch loads once; switching back uses the cache; refresh reloads", async () => {
    const { el, hass } = await mountLibrary();
    chip(el, "Alben").click();
    await idle(el);
    assert.equal(libraryCalls(hass)[1]!.media_type, "album");
    assert.deepEqual(rows(el).map((i) => i.name), ["Night Drive", "Blue Hours", "Field Notes (Deluxe Edition)"]);
    chip(el, "Playlists").click();
    await idle(el);
    assert.equal(libraryCalls(hass).length, 2, "no new request for a cached category");
    assert.deepEqual(rows(el).map((i) => i.name), ["Morning Mix", "Focus Flow"]);
    $(el, ".refresh").click();
    await idle(el);
    assert.equal(libraryCalls(hass).length, 3);
    assert.equal(libraryCalls(hass)[2]!.media_type, "playlist");
  });

  it("favorites switch sends favorite: true and restarts at offset 0", async () => {
    const { el, hass } = await mountLibrary();
    chip(el, "Titel").click();
    await idle(el);
    const fav = $(el, ".fav");
    assert.equal(fav.getAttribute("aria-pressed"), "false");
    fav.click();
    await idle(el);
    const call = libraryCalls(hass).at(-1)!;
    assert.equal(call.favorite, true);
    assert.equal(call.offset, 0);
    assert.equal($(el, ".fav").getAttribute("aria-pressed"), "true");
    assert.deepEqual(rows(el).map((i) => i.name), ["Blue Hour"]);
    $(el, ".fav").click();
    await idle(el);
    assert.ok(!("favorite" in libraryCalls(hass).at(-1)!));
  });

  it("sort menu: compact menu, year only for albums, choice restarts the list", async () => {
    const { el, hass } = await mountLibrary();
    $(el, ".sort-btn").click();
    await idle(el);
    assert.equal($(el, ".sort-btn").getAttribute("aria-expanded"), "true");
    let orders = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".menu-item")].map((m) => m.dataset.order);
    assert.deepEqual(orders, ["sort_name", "last_played_desc", "timestamp_added_desc", "play_count_desc", "random"]);
    assert.equal(el.shadowRoot!.activeElement?.getAttribute("data-order"), "last_played_desc", "focus on the current order");
    keydown(el.shadowRoot!.activeElement!, "Escape");
    await idle(el);
    assertSame(el.shadowRoot!.querySelector(".menu"), null);

    chip(el, "Alben").click();
    await idle(el);
    $(el, ".sort-btn").click();
    await idle(el);
    orders = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".menu-item")].map((m) => m.dataset.order);
    assert.ok(orders.includes("year_desc"));
    el.shadowRoot!.querySelector<HTMLElement>(".menu-item[data-order=year_desc]")!.click();
    await idle(el);
    assertSame(el.shadowRoot!.querySelector(".menu"), null);
    const call = libraryCalls(hass).at(-1)!;
    assert.equal(call.media_type, "album");
    assert.equal(call.order_by, "year_desc");
    assert.match($(el, ".sort-btn").getAttribute("aria-label")!, /Jahr/);
  });

  it("filter is debounced (350 ms) and sends search", async (t) => {
    const { el, hass } = await mountLibrary();
    const clock = t.mock.timers;
    clock.enable({ apis: ["setTimeout"] });
    const input = $<HTMLInputElement>(el, ".filter input");
    input.value = "mor";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    clock.tick(150);
    input.value = "morn";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    clock.tick(349);
    assert.equal(libraryCalls(hass).length, 1, "nothing sent while typing");
    clock.tick(1);
    clock.reset();
    await idle(el);
    assert.equal(libraryCalls(hass).length, 2);
    assert.equal(libraryCalls(hass)[1]!.search, "morn");
    assert.deepEqual(rows(el).map((i) => i.name), ["Morning Mix"]);
    $(el, ".filter .icon-btn").click();
    await idle(el);
    assert.equal(libraryCalls(hass).length, 3);
    assert.ok(!("search" in libraryCalls(hass)[2]!));
  });

  it("load more: offset += 50, button disappears at the end", async () => {
    const hass = libraryHass({ responses: { "music_assistant.get_library": libraryResponder({ playlist: demoItems("playlist", 75) }) } });
    const { el } = await mountLibrary(hass);
    assert.equal(rows(el).length, 50);
    $(el, ".more").click();
    await idle(el);
    assert.deepEqual(libraryCalls(hass).map((d) => d.offset), [0, 50]);
    assert.equal(rows(el).length, 75);
    assertSame(el.shadowRoot!.querySelector(".more"), null);
  });

  it("discards stale answers when the sort changes during a load", async () => {
    const slow = deferred<RawLibraryResponse>();
    let n = 0;
    const responder = libraryResponder();
    const hass = libraryHass({
      responses: {
        "music_assistant.get_library": (call: ServiceCall) => {
          n += 1;
          return n === 1 ? slow.promise : responder(call);
        },
      },
    });
    const { el } = await mountLibrary(hass);
    assert.ok(el.shadowRoot!.querySelector(".skeleton"), "loading state");
    $(el, ".sort-btn").click();
    await idle(el);
    el.shadowRoot!.querySelector<HTMLElement>(".menu-item[data-order=sort_name]")!.click();
    await idle(el);
    slow.resolve({ items: demoItems("playlist", 2), limit: 50, offset: 0, order_by: "last_played_desc", media_type: "playlist" });
    await idle(el);
    assert.deepEqual(rows(el).map((i) => i.name), ["Morning Mix", "Focus Flow"]);
  });

  it("empty and error states", async () => {
    let fail = true;
    const responder = libraryResponder();
    const hass = libraryHass({
      responses: {
        "music_assistant.get_library": (call: ServiceCall) => {
          if (fail) throw new Error("Service unavailable");
          return responder(call);
        },
      },
    });
    const { el } = await mountLibrary(hass);
    const error = $(el, ".state.error");
    assert.equal(error.getAttribute("role"), "alert");
    assert.match(error.textContent!, /Mediathek konnte nicht geladen werden/);
    // Own German text; the raw English message only in the title.
    assert.match(error.textContent!, /Der Lautsprecher ist nicht verfügbar/);
    assert.doesNotMatch(error.textContent!, /Service unavailable/);
    assert.equal($(el, ".state.error .text").getAttribute("title"), "Service unavailable");
    fail = false;
    $(el, ".retry").click();
    await idle(el);
    assert.equal(rows(el).length, 2);
    chip(el, "Radio").click();
    await idle(el);
    assert.match($(el, ".state.empty").textContent!, /In „Radio“ ist noch nichts/);
    chip(el, "Titel").click();
    await idle(el);
    const input = $<HTMLInputElement>(el, ".filter input");
    input.value = "zzz";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await idle(el);
    assert.match($(el, ".state.empty").textContent!, /passt zu „zzz“/);
  });

  it("load more failure goes through ctx.notify(error)", async () => {
    let n = 0;
    const responder = libraryResponder({ playlist: demoItems("playlist", 60) });
    const hass = libraryHass({
      responses: {
        "music_assistant.get_library": (call: ServiceCall) => {
          n += 1;
          if (n > 1) throw new Error("timeout");
          return responder(call);
        },
      },
    });
    const { el, notes } = await mountLibrary(hass);
    $(el, ".more").click();
    await idle(el);
    assert.equal(rows(el).length, 50);
    assert.deepEqual(notes.at(-1), ["Weitere Einträge konnten nicht geladen werden: Music Assistant hat nicht rechtzeitig geantwortet.", "error"]);
  });
});

describe("<massha-library> detail views", () => {
  it("params.open album: browse on the selected player, header, tracks", async () => {
    const { el, hass } = await mountLibrary(undefined, { params: openParams(album) });
    assert.equal(libraryCalls(hass).length, 0, "overview not loaded while a detail is open");
    assert.deepEqual(hass.wsCalls[0], {
      type: "media_player/browse_media",
      entity_id: "media_player.living_room",
      media_content_id: "library://album/21",
      media_content_type: "album",
    });
    assert.equal($(el, ".detail .title").textContent, "Night Drive");
    assert.equal($(el, ".detail .sub").textContent, "Demo Artist");
    assert.equal($(el, ".detail .count").textContent, "4 Titel");
    assert.equal($(el, ".detail").getAttribute("aria-label"), "Album: Night Drive");
    assert.deepEqual(rows(el, ".detail").map((i) => i.name), ["Night Drive", "City Lights", "Neon Rain", "Last Exit"]);
    assert.ok($(el, ".overview").hasAttribute("hidden"));
  });

  it("browse uses the first available player when the selected one is unavailable; play is disabled then", async () => {
    const { el, hass } = await mountLibrary(undefined, { params: openParams(playlist), playerId: "media_player.bedroom" });
    assert.equal(hass.wsCalls[0]!.entity_id, "media_player.everywhere");
    assert.equal($<HTMLButtonElement>(el, ".detail .play").disabled, true, "selected player cannot play");
    el.playerId = "media_player.kitchen";
    await idle(el);
    assert.equal($<HTMLButtonElement>(el, ".detail .play").disabled, false);
  });

  it("tap on a track plays the container from that track (start_item)", async () => {
    const { el, hass } = await mountLibrary(undefined, { params: openParams(playlist) });
    const events = outside();
    const third = el.shadowRoot!.querySelectorAll(".detail massha-media-row")[2]!;
    rowMain(third).click();
    await idle(el);
    assert.equal(events.filter(([t]) => t === "massha-play").length, 0, "row event stopped in the tab");
    const play = hass.calls.find((c) => c.service === "play_media")!;
    assert.deepEqual(play.target, { entity_id: "media_player.living_room" });
    assert.deepEqual(play.data, {
      media_id: "library://playlist/41",
      media_type: "playlist",
      enqueue: "play",
      start_item: "library://track/33",
    });
    // The play button of a row does the same.
    third.shadowRoot!.querySelector<HTMLButtonElement>(".play")!.click();
    await idle(el);
    assert.equal(hass.calls.filter((c) => c.service === "play_media").length, 2);
  });

  it("header: play fires massha-play with the container, ⋮ opens the menu", async () => {
    const { el } = await mountLibrary(undefined, { params: openParams(album) });
    const events = outside();
    $(el, ".detail .play").click();
    $(el, ".detail .more-btn").click();
    assert.equal(events[0]![0], "massha-play");
    const detail = events[0]![1] as PlayEventDetail;
    assert.equal(detail.item.uri, album.uri);
    assert.deepEqual(detail.options, { enqueue: "play" });
    assert.equal(events[1]![0], "massha-menu");
    assert.equal((events[1]![1] as PlayEventDetail).item.uri, album.uri);
    assert.deepEqual((events[1]![1] as ItemEventDetail).actions, ["next", "add", "replace", "radio"], "no Play/Open in the head menu");
  });

  it("artist: browse albums + search tracks, endless mix, albums open on the stack", async () => {
    const hass = libraryHass({ responses: { "music_assistant.search": search } });
    const { el } = await mountLibrary(hass, { params: openParams(artist) });
    assert.equal(hass.wsCalls[0]!.media_content_id, "library://artist/11");
    const searchCall = hass.calls.find((c) => c.service === "search")!;
    assert.deepEqual(searchCall.data, { config_entry_id: CONFIG_ENTRY_ID, name: "Demo Artist", media_type: ["track", "album"], limit: 25 });
    assert.deepEqual(rows(el, ".detail .top-tracks").map((i) => i.name), ["Night Drive", "City Lights"]);
    assert.deepEqual(rows(el, ".detail .albums").map((i) => i.uri), ["library://album/21"], "duplicate album dropped");
    const events = outside();
    $(el, ".detail .radio").click();
    assert.deepEqual((events[0]![1] as PlayEventDetail).options, { enqueue: "replace", radioMode: true });
    // Album of the artist opens on top of the stack (event handled inside the tab).
    rowMain(el.shadowRoot!.querySelector(".detail .albums massha-media-row")!).click();
    await idle(el);
    assert.equal(events.filter(([t]) => t === "massha-open").length, 0);
    assert.equal(el._stack.length, 2);
    assert.equal($(el, ".detail .title").textContent, "Night Drive");
    assert.equal($(el, ".detail .back").getAttribute("aria-label"), "Zurück zu Demo Artist");
    assert.ok(el.shadowRoot!.activeElement === $(el, ".detail .back"), "focus moves to Back");
    keydown($(el, ".detail .back"), "Escape");
    await idle(el);
    assert.equal($(el, ".detail .title").textContent, "Demo Artist");
    $(el, ".detail .back").click();
    await idle(el);
    assertSame(el.shadowRoot!.querySelector(".detail"), null);
    assert.equal($(el, ".overview").hasAttribute("hidden"), false);
  });

  it("artist: browse failure falls back to the search with a quiet note", async () => {
    const hass = libraryHass({
      ws: () => {
        throw new Error("browse failed");
      },
      responses: { "music_assistant.search": search },
    });
    const { el } = await mountLibrary(hass, { params: openParams(artist) });
    assert.match($(el, ".detail .note").textContent!, /Suchergebnisse/);
    assert.deepEqual(rows(el, ".detail .albums").map((i) => i.uri), ["apple_music://album/200001"]);
    assert.equal(rows(el, ".detail .top-tracks").length, 2);
  });

  it("album browse failure: calm error in the detail view, Back still works", async () => {
    const hass = libraryHass({
      ws: () => {
        throw new Error("Media not found");
      },
    });
    const { el } = await mountLibrary(hass, { params: openParams(album) });
    const err = $(el, ".detail .state.error");
    assert.match(err.textContent!, /Night Drive konnte nicht geladen werden/);
    assert.match(err.textContent!, /Music Assistant hat das nicht gefunden/);
    assert.equal($(el, ".detail .state.error .text").getAttribute("title"), "Media not found");
    assert.equal($(el, ".detail .title").textContent, "Night Drive", "header stays");
    $(el, ".detail .back").click();
    await idle(el);
    assertSame(el.shadowRoot!.querySelector(".detail"), null);
    assert.equal(libraryCalls(hass).length, 1, "overview loads when shown");
  });

  it("no player at all: hint instead of a request", async () => {
    const hass = libraryHass({ states: {} });
    const { el } = await mountLibrary(hass, { params: openParams(album), playerId: undefined });
    assert.equal(hass.wsCalls.length, 0);
    assert.match($(el, ".detail .state.error").textContent!, /Kein Music-Assistant-Lautsprecher verfügbar/);
    // A player shows up: the view loads by itself.
    const withPlayers = libraryHass();
    el.hass = withPlayers;
    await idle(el);
    assert.equal(withPlayers.wsCalls.length, 1);
    assert.equal(rows(el, ".detail").length, 4);
  });

  it("overview → detail → back keeps category, items and scroll position without reloading", async () => {
    const { el, hass } = await mountLibrary();
    chip(el, "Alben").click();
    await idle(el);
    const scroller = $(el, ".overview .scroll");
    scroller.scrollTop = 120;
    scroller.dispatchEvent(new Event("scroll"));
    const events = outside();
    const row = el.shadowRoot!.querySelector(".overview massha-media-row")!;
    rowMain(row).click();
    await idle(el);
    assert.equal(events.length, 0, "massha-open handled inside the tab");
    assert.equal(el._stack.length, 1);
    keydown($(el, ".detail .back"), "Escape");
    await idle(el);
    assert.equal(el._stack.length, 0);
    assert.equal(chip(el, "Alben").getAttribute("aria-pressed"), "true");
    assert.equal($(el, ".overview .scroll").scrollTop, 120);
    assert.equal(libraryCalls(hass).length, 2, "no reload");
    assert.ok(el.shadowRoot!.activeElement === row && row.shadowRoot!.activeElement === rowMain(row), "focus back on the opening row");
  });

  it("params.open from outside replaces the detail levels; menu 'Open' of an own row pushes", async () => {
    const hass = libraryHass({ responses: { "music_assistant.search": search } });
    const { el } = await mountLibrary(hass, { params: openParams(artist) });
    // Inside: the play menu of an album row of this tab was opened, then "Open" chosen.
    const albumRow = el.shadowRoot!.querySelector(".detail .albums massha-media-row") as MasshaMediaRow;
    albumRow.openMenu();
    el.params = openParams(albumRow.item!);
    await idle(el);
    assert.deepEqual(el._stack.map((e) => e.target.uri), [artist.uri, "library://album/21"]);
    // Outside (e.g. from the search tab): replaces the levels.
    el.params = openParams(playlist);
    await idle(el);
    assert.deepEqual(el._stack.map((e) => e.target.uri), [playlist.uri]);
    assert.equal($(el, ".detail .back").getAttribute("aria-label"), "Zurück zur Mediathek");
    // The same target again changes nothing.
    el.params = openParams(playlist);
    await idle(el);
    assert.equal(el._stack.length, 1);
  });

  it("keeps the state across tab switches (detached and re-attached)", async () => {
    const { el, hass } = await mountLibrary(undefined, { params: openParams(album) });
    el.remove();
    document.body.append(el);
    await idle(el);
    assert.equal($(el, ".detail .title").textContent, "Night Drive");
    assert.equal(hass.wsCalls.length, 1, "no reload");
  });
});

describe("<massha-library> re-rendering", () => {
  it("player updates redraw neither the tab nor its rows; the language does", async () => {
    const { el, hass } = await mountLibrary();
    const rowEls = [...el.shadowRoot!.querySelectorAll(".overview massha-media-row")] as (MasshaMediaRow & { hass: unknown })[];
    assert.ok(rowEls.length > 0);
    let renders = 0;
    const target = el as unknown as { render: () => unknown };
    const render = target.render.bind(el);
    target.render = () => {
      renders += 1;
      return render();
    };
    let current: FakeHass = hass;
    for (let i = 0; i < 5; i++) {
      current = { ...current, states: withState(current.states, "media_player.kitchen", "idle", { volume_level: i / 10 }) };
      el.hass = current;
      await idle(el);
    }
    current = { ...current, states: withState(current.states, "media_player.living_room", "playing", { media_position: 99 }) };
    el.hass = current;
    await idle(el);
    assert.equal(renders, 0);
    assert.ok(rowEls.every((r) => r.hass === hass), "rows keep their hass");
    el.hass = { ...current, locale: { language: "en" }, language: "en" };
    await idle(el);
    assert.equal(renders, 1);
    assert.ok(rowEls.every((r) => r.hass === el.hass), "rows get the new language");
  });

  it("rows are keyed: a reordered list moves the row elements", async () => {
    const { el } = await mountLibrary();
    const before = new Map([...el.shadowRoot!.querySelectorAll<MasshaMediaRow>(".overview massha-media-row")].map((row) => [row.item!.uri, row]));
    const state = el.store.get(el.store.cached()[0]!);
    state.items = [...state.items].reverse();
    el.requestUpdate();
    await idle(el);
    for (const row of el.shadowRoot!.querySelectorAll<MasshaMediaRow>(".overview massha-media-row")) {
      assertSame(before.get(row.item!.uri), row);
    }
  });
});
