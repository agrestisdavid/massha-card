// Grouped favorites, tile gestures and library navigation.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";
import type { RawLibraryResponse, RawMediaItem } from "../../src/api/types.ts";
import type { ItemEventDetail, PlayEventDetail } from "../../src/components/events.ts";
import { MasshaFavorites } from "../../src/views/favorites.ts";
import { collectionHassRelevant } from "../../src/views/collection-updates.ts";
import { FAVORITE_GROUPS, TILE_LIMIT, TRACK_LIMIT, groupDisplay } from "../../src/views/favorites/model.ts";
import type { MasshaMediaTile } from "../../src/components/media-tile.ts";
import { assertSame } from "../components/same.ts";
import { $, settle } from "../helpers/dom.ts";
import { CONFIG_ENTRY_ID, fakeHass, withState, type ServiceCall } from "../helpers/fixtures.ts";
import { deferred, demoItems, libraryResponder } from "../library/helpers.ts";
import { flush, mount, recordingCtx, type Mounted } from "../helpers/panel-setup.ts";
import { MaApi } from "../../src/api/ma.ts";
import { validateConfig } from "../../src/config.ts";

const TAG = "massha-favorites";
type View = MasshaFavorites & { updateComplete: Promise<boolean> };

afterEach(() => {
  mock.timers.reset();
  document.body.innerHTML = "";
});

/** Favorites from invented items (every third one is a favorite in demoItems; here all are). */
function favs(type: string, count: number): RawMediaItem[] {
  return demoItems(type, count).map((i) => ({ ...i, favorite: true }));
}

async function view(options: Parameters<typeof mount>[1] = {}): Promise<Mounted<View>> {
  const m = await mount<View>(TAG, { responses: { "music_assistant.get_library": libraryResponder(), ...options.responses }, ...options });
  await idle(m.el);
  return m;
}

async function idle(el: View): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await flush(el);
    await settle(el);
  }
}

function groups(el: View): string[] {
  return [...el.shadowRoot!.querySelectorAll("section.group")].map((s) => s.querySelector("h3")!.textContent!.trim());
}

function section(el: View, mediaType: string): HTMLElement {
  return $(el, `section.group.${mediaType}`);
}

function tiles(el: View, mediaType: string): MasshaMediaTile[] {
  return [...section(el, mediaType).querySelectorAll<MasshaMediaTile>("massha-media-tile")];
}

function tileButton(tile: Element, cls = "main"): HTMLButtonElement {
  return tile.shadowRoot!.querySelector<HTMLButtonElement>(`.${cls}`)!;
}

function libraryCalls(m: Mounted<View>): Record<string, unknown>[] {
  return m.calls("music_assistant.get_library").map((c) => c.data!);
}

/** Records card-level events leaving the view. */
function outside() {
  const events: { type: string; detail: unknown; origin: EventTarget | undefined }[] = [];
  for (const type of ["massha-play", "massha-open", "massha-menu"]) {
    document.body.addEventListener(type, (ev) => events.push({ type, detail: (ev as CustomEvent).detail, origin: ev.composedPath()[0] }));
  }
  return events;
}

describe("<massha-favorites> loading", () => {
  it("asks every group at once with favorite: true, last played first", async () => {
    const pending = deferred<void>();
    const responder = libraryResponder();
    const m = await mount<View>(TAG, {
      responses: {
        "music_assistant.get_library": async (call: ServiceCall) => {
          await pending.promise;
          return responder(call);
        },
      },
    });
    await flush(m.el);
    // All requests are out before any answer came back.
    assert.deepEqual(
      libraryCalls(m),
      FAVORITE_GROUPS.map((g) => ({
        config_entry_id: CONFIG_ENTRY_ID,
        media_type: g.mediaType,
        favorite: true,
        order_by: "last_played_desc",
        limit: g.mediaType === "track" ? TRACK_LIMIT : TILE_LIMIT,
      })),
    );
    // Skeletons for the main groups while they load; podcasts and audiobooks stay out.
    assert.deepEqual(groups(m.el), ["Playlists", "Alben", "Künstler", "Titel", "Radio"]);
    assert.ok(section(m.el, "album").querySelector(".sk-tiles"));
    assert.ok(section(m.el, "track").querySelector(".sk-list"));
    assert.equal($(m.el, "[role=status]").textContent!.trim(), "Favoriten werden geladen");
    pending.resolve();
    await idle(m.el);
    assert.ok(el(m).shadowRoot!.querySelector(".sk-tiles") === null);
  });

  it("groups in the fixed order; empty groups drop out; tiles and track rows", async () => {
    const m = await view();
    // Fixtures: one favorite playlist, album, artist and track; no radio, podcast, audiobook.
    assert.deepEqual(groups(m.el), ["Playlists", "Alben", "Künstler", "Titel"]);
    assert.deepEqual(tiles(m.el, "playlist").map((t) => t.item!.name), ["Morning Mix"]);
    assert.deepEqual(tiles(m.el, "album").map((t) => t.item!.name), ["Blue Hours"]);
    assert.equal(tiles(m.el, "artist")[0]!.shadowRoot!.querySelector("massha-cover")!.hasAttribute("round"), true, "artists round");
    const rows = section(m.el, "track").querySelectorAll("massha-media-row");
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.getAttribute("tap-action"), "auto");
    assert.equal(section(m.el, "album").querySelector(".tiles")!.getAttribute("role"), "list");
    // Groups, not landmarks (one region per group would flood the landmark list).
    assert.equal(section(m.el, "album").getAttribute("role"), "group");
    const labelledBy = section(m.el, "album").getAttribute("aria-labelledby")!;
    assert.equal(m.el.shadowRoot!.getElementById(labelledBy)!.textContent!.trim(), "Alben");
    assert.equal(tiles(m.el, "album")[0]!.getAttribute("role"), "listitem");
    assert.equal($(m.el, "[role=status]").textContent!.trim(), "4 Favoriten");
  });

  it("podcasts and audiobooks appear when there are favorites", async () => {
    const m = await view({ responses: { "music_assistant.get_library": libraryResponder({ podcast: favs("podcast", 2), audiobook: favs("audiobook", 1), radio: favs("radio", 3) }) } });
    assert.deepEqual(groups(m.el), ["Playlists", "Alben", "Künstler", "Titel", "Radio", "Podcasts", "Hörbücher"]);
  });

  it("an error stays in its group; retry loads only that group", async () => {
    let failAlbums = true;
    const responder = libraryResponder();
    const m = await view({
      responses: {
        "music_assistant.get_library": (call: ServiceCall) => {
          if (call.data?.media_type === "album" && failAlbums) throw Object.assign(new Error("Music Assistant timed out"), { code: "timeout" });
          return responder(call);
        },
      },
    });
    assert.deepEqual(groups(m.el), ["Playlists", "Alben", "Künstler", "Titel"]);
    const albums = section(m.el, "album");
    assert.ok(albums.querySelector(".group-error"), "album group shows its error");
    assert.ok(albums.querySelector(".show-all") === null);
    assert.equal(tiles(m.el, "playlist").length, 1, "other groups unaffected");
    assert.equal($(m.el, "[role=status]").textContent!.trim(), "Einige Favoriten konnten nicht geladen werden");
    const before = libraryCalls(m).length;
    failAlbums = false;
    const retry = albums.querySelector<HTMLButtonElement>(".retry")!;
    assert.equal(retry.getAttribute("aria-label"), "Erneut versuchen: Alben");
    retry.click();
    await idle(m.el);
    assert.deepEqual(libraryCalls(m).slice(before).map((d) => d.media_type), ["album"]);
    assert.deepEqual(tiles(m.el, "album").map((t) => t.item!.name), ["Blue Hours"]);
  });

  it("every group failing: one calm error with retry instead of seven", async () => {
    let fail = true;
    const responder = libraryResponder();
    const m = await view({
      responses: {
        "music_assistant.get_library": (call: ServiceCall) => {
          if (fail) throw new Error("Config entry not loaded");
          return responder(call);
        },
      },
    });
    assert.deepEqual(groups(m.el), []);
    assert.equal($(m.el, ".placeholder.error").getAttribute("role"), "alert");
    fail = false;
    $(m.el, ".retry-all").click();
    await idle(m.el);
    assert.deepEqual(groups(m.el), ["Playlists", "Alben", "Künstler", "Titel"]);
  });

  it("no favorites at all: a calm hint how to add favorites", async () => {
    const m = await view({ responses: { "music_assistant.get_library": libraryResponder(Object.fromEntries(FAVORITE_GROUPS.map((g) => [g.mediaType, []]))) } });
    assert.deepEqual(groups(m.el), []);
    assert.equal($(m.el, ".placeholder.empty .title").textContent!.trim(), "Noch keine Favoriten");
    assert.match($(m.el, ".placeholder.empty .text").textContent!, /Herz/);
  });
});

describe("<massha-favorites> refresh and hass updates", () => {
  it("refresh loads every group again and keeps the items meanwhile", async () => {
    const m = await view();
    assert.equal(libraryCalls(m).length, FAVORITE_GROUPS.length);
    const hold = deferred<void>();
    const responder = libraryResponder();
    m.hass.callService = (async (domain: string, service: string, data?: Record<string, unknown>, target?: unknown, n?: boolean, r?: boolean) => {
      m.hass.calls.push({ domain, service, data, target: target as never, notifyOnError: n, returnResponse: r });
      await hold.promise;
      return { context: { id: "t" }, response: responder({ domain, service, data, target: undefined, notifyOnError: n, returnResponse: r }) };
    }) as never;
    const refresh = $(m.el, ".refresh");
    assert.equal(refresh.getAttribute("aria-label"), "Favoriten aktualisieren");
    refresh.click();
    await flush(m.el);
    assert.equal(libraryCalls(m).length, 2 * FAVORITE_GROUPS.length);
    assert.equal(tiles(m.el, "album").length, 1, "items stay while reloading (no skeleton)");
    assert.ok(m.el.shadowRoot!.querySelector(".sk-tiles") === null);
    assert.equal(refresh.getAttribute("aria-disabled"), "true");
    refresh.click();
    assert.equal(libraryCalls(m).length, 2 * FAVORITE_GROUPS.length, "no second refresh while one runs");
    hold.resolve();
    await idle(m.el);
    assert.equal(refresh.getAttribute("aria-disabled"), "false");
  });

  it("player updates neither reload nor redraw the view", async () => {
    const m = await view();
    const calls = libraryCalls(m).length;
    const target = m.el as unknown as { render: () => unknown };
    const original = target.render.bind(m.el);
    let renders = 0;
    target.render = () => {
      renders += 1;
      return original();
    };
    const base = m.hass;
    m.el.hass = { ...base, states: withState(base.states, "media_player.living_room", "paused") };
    await idle(m.el);
    assert.equal(renders, 0);
    assert.equal(libraryCalls(m).length, calls, "no reload");
    // The language does redraw (texts), but loads nothing.
    m.el.hass = fakeHass({ language: "en", responses: { "music_assistant.get_library": libraryResponder() } });
    await idle(m.el);
    assert.equal(renders, 1);
    assert.deepEqual(groups(m.el), ["Playlists", "Albums", "Artists", "Tracks"]);
    assert.equal($(m.el, ".refresh").getAttribute("aria-label"), "Refresh favorites");
  });

  it("retries failed groups once the registry arrives (config entry not resolvable before)", async () => {
    let entry: string | undefined;
    let hass = fakeHass({ language: "de", responses: { "music_assistant.get_library": libraryResponder() } });
    const el = document.createElement(TAG) as View;
    Object.assign(el, {
      hass,
      api: new MaApi({ hass: () => hass, configEntryId: () => entry, notify() {} }),
      ctx: recordingCtx(),
      config: validateConfig({ type: "custom:massha-card" }),
      playerId: "media_player.living_room",
    });
    document.body.append(el);
    await idle(el);
    assert.ok(el.shadowRoot!.querySelector(".placeholder.error"), "no config entry yet");
    assert.equal(hass.calls.length, 0);
    // The registry arrives (new hass.entities): the groups are asked again.
    entry = CONFIG_ENTRY_ID;
    hass = { ...hass, entities: { ...hass.entities } };
    el.hass = hass;
    await idle(el);
    assert.equal(hass.calls.filter((c) => c.service === "get_library").length, FAVORITE_GROUPS.length);
    assert.deepEqual(groups(el), ["Playlists", "Alben", "Künstler", "Titel"]);
  });

  it("collectionHassRelevant: language and registry only", () => {
    const hass = fakeHass();
    assert.equal(collectionHassRelevant(hass, hass), false);
    assert.equal(collectionHassRelevant(hass, { ...hass, states: withState(hass.states, "media_player.kitchen", "playing") }), false);
    assert.equal(collectionHassRelevant(hass, { ...hass, locale: { language: "de" } }), true);
    assert.equal(collectionHassRelevant(hass, { ...hass, devices: { ...hass.devices } }), true);
    assert.equal(collectionHassRelevant(undefined, hass), true);
  });
});

describe("<massha-favorites> tiles", () => {
  async function many(): Promise<Mounted<View>> {
    return view({ responses: { "music_assistant.get_library": libraryResponder({ album: favs("album", 5), radio: favs("radio", 2) }) } });
  }

  it("a tap opens albums, playlists and artists and plays the rest", async () => {
    const m = await many();
    const events = outside();
    tileButton(tiles(m.el, "album")[1]!).click();
    tileButton(tiles(m.el, "radio")[0]!).click();
    assert.deepEqual(
      events.map((e) => e.type),
      ["massha-open", "massha-play"],
    );
    assert.equal((events[0]!.detail as ItemEventDetail).item.uri, "library://album/1001");
    assert.deepEqual((events[1]!.detail as PlayEventDetail).options, { enqueue: "play" });
    assert.equal((events[1]!.detail as PlayEventDetail).item.mediaType, "radio");
  });

  it("⋮, right click, Shift+F10 and a long press open the play menu from the tile", async () => {
    const m = await many();
    const events = outside();
    const tile = tiles(m.el, "album")[0]!;
    const more = tileButton(tile, "more");
    assert.equal(more.getAttribute("aria-haspopup"), "menu");
    assert.equal(more.getAttribute("aria-label"), "Weitere Optionen für Album Demo album 1");
    more.click();
    assert.equal(events.at(-1)!.type, "massha-menu");
    assertSame(events.at(-1)!.origin, more, "the focus returns to the ⋮");
    const main = tileButton(tile);
    main.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, composed: true, cancelable: true }));
    assert.equal(events.length, 2);
    assertSame(events.at(-1)!.origin, main);
    main.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, composed: true, cancelable: true }));
    assert.equal(events.length, 3);
    assert.equal((events.at(-1)!.detail as ItemEventDetail).item.uri, "library://album/1000");
    // The context-menu click from the same gesture is suppressed on the tile.
    assert.equal(main.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, cancelable: true, detail: 1 })), false);

    mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
    const other = tileButton(tiles(m.el, "album")[2]!);
    other.dispatchEvent(new PointerEvent("pointerdown", { button: 0, clientX: 10, clientY: 10, pointerId: 7, bubbles: true, composed: true }));
    mock.timers.tick(500);
    assert.equal(events.length, 4, "long press");
    assert.equal((events.at(-1)!.detail as ItemEventDetail).item.uri, "library://album/1002");
    // The release click is swallowed (it would land in the sheet).
    other.dispatchEvent(new PointerEvent("pointerup", { pointerId: 7, bubbles: true, composed: true }));
    assert.equal(other.dispatchEvent(new PointerEvent("click", { pointerId: 7, bubbles: true, composed: true, cancelable: true, detail: 1 })), false);
    assert.equal(events.length, 4, "no open after the long press");
    other.click();
    assert.equal(events.at(-1)!.type, "massha-open", "the next click works again");
  });

  it("one tab stop per row; arrow keys, Home and End move it", async () => {
    const m = await many();
    const row = tiles(m.el, "album");
    const tabindex = () => row.map((t) => tileButton(t).getAttribute("tabindex"));
    assert.deepEqual(tabindex(), ["0", "-1", "-1", "-1", "-1"]);
    assert.equal(tileButton(row[0]!, "more").getAttribute("tabindex"), "0", "its ⋮ follows in the tab order");
    assert.equal(tileButton(row[1]!, "more").getAttribute("tabindex"), "-1");
    const press = (key: string) =>
      (m.el.shadowRoot!.activeElement as HTMLElement).shadowRoot!.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, composed: true, cancelable: true }),
      );
    row[0]!.focus();
    press("ArrowRight");
    await idle(m.el);
    assertSame(m.el.shadowRoot!.activeElement, row[1]!);
    assert.deepEqual(tabindex(), ["-1", "0", "-1", "-1", "-1"]);
    press("End");
    await idle(m.el);
    assertSame(m.el.shadowRoot!.activeElement, row[4]!);
    press("ArrowRight");
    await idle(m.el);
    assertSame(m.el.shadowRoot!.activeElement, row[4]!, "stays at the end");
    press("Home");
    await idle(m.el);
    assertSame(m.el.shadowRoot!.activeElement, row[0]!);
    press("ArrowLeft");
    await idle(m.el);
    assertSame(m.el.shadowRoot!.activeElement, row[0]!);
    // A redraw (e.g. after a refresh) keeps the remembered tab stop.
    row[3]!.focus();
    await idle(m.el);
    m.el.requestUpdate();
    await idle(m.el);
    assert.deepEqual(tabindex(), ["-1", "-1", "-1", "0", "-1"]);
  });

  it("arrow buttons for the mouse scroll the row; out of the tab order and hidden from screen readers", async (t) => {
    const m = await many();
    const wrap = section(m.el, "album").querySelector<HTMLElement>(".tile-row")!;
    const row = wrap.querySelector<HTMLElement>(".tiles")!;
    const [prev, next] = [...wrap.querySelectorAll<HTMLButtonElement>(".scroll-btn")];
    for (const button of [prev!, next!]) {
      assert.equal(button.getAttribute("tabindex"), "-1");
      assert.equal(button.getAttribute("aria-hidden"), "true");
    }
    assert.ok(wrap.hasAttribute("at-start"), "at first only the right arrow");
    const scrolls: ScrollToOptions[] = [];
    t.mock.method(row, "scrollBy", (options: ScrollToOptions) => scrolls.push(options));
    Object.defineProperty(row, "clientWidth", { value: 600, configurable: true });
    next!.click();
    prev!.click();
    assert.deepEqual(
      scrolls.map((s) => s.left),
      [480, -480],
      "about one row width",
    );
    // The ends follow the scroll position.
    Object.defineProperty(row, "scrollWidth", { value: 1400, configurable: true });
    row.scrollLeft = 300;
    row.dispatchEvent(new Event("scroll"));
    assert.equal(wrap.hasAttribute("at-start"), false);
    assert.equal(wrap.hasAttribute("at-end"), false);
    row.scrollLeft = 800;
    row.dispatchEvent(new Event("scroll"));
    assert.ok(wrap.hasAttribute("at-end"));
  });
});

describe("<massha-favorites> show all", () => {
  it("opens the library with params.filter for the group", async () => {
    const m = await view();
    const button = section(m.el, "album").querySelector<HTMLButtonElement>(".show-all")!;
    assert.equal(button.getAttribute("aria-label"), "Alle anzeigen: Alben");
    button.click();
    section(m.el, "track").querySelector<HTMLButtonElement>(".show-all")!.click();
    assert.deepEqual(m.ctx.opened, [
      { tab: "library", params: { filter: { mediaType: "album", favorite: true } } },
      { tab: "library", params: { filter: { mediaType: "track", favorite: true } } },
    ]);
    const en = await view({ language: "en" });
    assert.equal(section(en.el, "album").querySelector(".show-all")!.getAttribute("aria-label"), "Show all: albums");
  });
});

describe("favorites model", () => {
  it("groupDisplay: items, skeleton (not for optional groups), error, hidden", () => {
    const base = { items: [], hasMore: false, failure: undefined, error: undefined, errorCode: undefined, loaded: false, seq: undefined as never };
    const album = FAVORITE_GROUPS.find((g) => g.mediaType === "album")!;
    const podcast = FAVORITE_GROUPS.find((g) => g.mediaType === "podcast")!;
    assert.equal(groupDisplay({ ...base, group: album, status: "loading" }), "skeleton");
    assert.equal(groupDisplay({ ...base, group: podcast, status: "loading" }), "hidden");
    assert.equal(groupDisplay({ ...base, group: album, status: "ready", loaded: true }), "hidden");
    assert.equal(groupDisplay({ ...base, group: album, status: "loading", loaded: true }), "hidden", "refresh of an empty group: no skeleton");
    assert.equal(groupDisplay({ ...base, group: album, status: "loading", loaded: true, failure: new Error("x") }), "skeleton", "retry after an error");
    assert.equal(groupDisplay({ ...base, group: album, status: "error" }), "error");
    const item = { uri: "x", mediaType: "album" as const, name: "x", subtitle: "", favorite: true, explicit: false, raw: {} as RawLibraryResponse["items"][0] };
    assert.equal(groupDisplay({ ...base, group: album, status: "loading", items: [item] }), "items", "refresh keeps items");
  });
});

/** The mounted element (helper for readability in the first test). */
function el(m: Mounted<View>): View {
  return m.el;
}
