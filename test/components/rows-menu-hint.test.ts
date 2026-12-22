// Media row, artwork, action menu and hint behavior.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { assertSame } from "./same.ts";
import { afterEach, describe, it } from "node:test";
import { MaApi } from "../../src/api/ma.ts";
import { normalizeItem } from "../../src/api/normalize.ts";
import type { MediaItem, RawSearchResponse } from "../../src/api/types.ts";
import type { PlayEventDetail } from "../../src/components/events.ts";
import { MasshaHint } from "../../src/components/hint.ts";
import { LONG_PRESS_MS, MasshaMediaRow, resolveTapAction } from "../../src/components/media-row.ts";
import "../../src/components/media-tile.ts";
import { MENU_ACTIONS, MasshaPlayMenu, menuActionsFor } from "../../src/components/play-menu.ts";
import "../../src/components/cover.ts";
import type { MasshaCover } from "../../src/components/cover.ts";
import type { CardContext } from "../../src/types.ts";
import { $, settle } from "../helpers/dom.ts";
import { CONFIG_ENTRY_ID, fakeHass, fixture } from "../helpers/fixtures.ts";

const search = fixture<RawSearchResponse>("ma/search.json");
const track = normalizeItem(search.tracks![1]!);
const album = normalizeItem(search.albums![0]!);
const artist = normalizeItem(search.artists![0]!);
const radio = normalizeItem(search.radio![0]!);

afterEach(() => {
  document.body.innerHTML = "";
});

describe("tap action", () => {
  it("auto: album/playlist/artist open, others play", () => {
    assert.equal(resolveTapAction("auto", album), "open");
    assert.equal(resolveTapAction("auto", artist), "open");
    assert.equal(resolveTapAction(undefined, { mediaType: "playlist" }), "open");
    assert.equal(resolveTapAction("auto", track), "play");
    assert.equal(resolveTapAction("auto", radio), "play");
  });

  it("explicit actions; open falls back to play for non-openable types", () => {
    assert.equal(resolveTapAction("play", album), "play");
    assert.equal(resolveTapAction("menu", track), "menu");
    assert.equal(resolveTapAction("open", track), "play");
  });
});

async function row(item: MediaItem, props: Partial<MasshaMediaRow> = {}) {
  const el = document.createElement("massha-media-row") as MasshaMediaRow;
  Object.assign(el, { item, hass: fakeHass({ language: "de" }) }, props);
  document.body.append(el);
  await settle(el);
  return el;
}

function record(el: EventTarget) {
  const events: [string, unknown][] = [];
  for (const type of ["massha-play", "massha-open", "massha-menu"]) {
    document.body.addEventListener(type, (e) => events.push([type, (e as CustomEvent).detail]));
  }
  void el;
  return events;
}

describe("<massha-media-row>", () => {
  it("renders title, subtitle, explicit badge and accessible buttons", async () => {
    const el = await row(track);
    assert.equal(el.getAttribute("role"), "listitem");
    assert.equal($(el, ".name").textContent, "City Lights");
    assert.equal($(el, ".sub-text").textContent, "Demo Artist, Nova Sample · Night Drive");
    assert.equal($(el, ".badge").getAttribute("aria-label"), "Explizit");
    assert.equal($(el, ".play").getAttribute("aria-label"), "City Lights abspielen");
    assert.equal($(el, ".more").getAttribute("aria-haspopup"), "menu");
  });

  it("gives provider titles and subtitles independent directions in rows and tiles", async () => {
    const item = { ...track, name: "Long title in English", subtitle: "اسم الفنان" };
    const mediaRow = await row(item, { hass: fakeHass({ language: "ar" }) });
    const tile = document.createElement("massha-media-tile");
    Object.assign(tile, { item, hass: mediaRow.hass });
    document.body.append(tile);
    await settle(tile);
    for (const [el, subtitleSelector] of [[mediaRow, ".sub-text"], [tile, ".sub"]] as const) {
      assert.equal($(el, ".name").getAttribute("dir"), "auto");
      assert.equal($(el, subtitleSelector).getAttribute("dir"), "auto");
      assert.equal($(el, ".name").textContent, item.name);
      assert.equal($(el, subtitleSelector).textContent, item.subtitle);
      assert.equal($(el, ".main").hasAttribute("dir"), false, "artwork and controls still follow the card");
    }
  });

  it("focus() lands on the main button; the shadow root delegates focus", async () => {
    const el = await row(track);
    assert.equal((MasshaMediaRow as unknown as { shadowRootOptions: ShadowRootInit }).shadowRootOptions.delegatesFocus, true);
    el.focus();
    assertSame(el.shadowRoot!.activeElement, $(el, ".main"));
  });

  it("shows the type when there is no subtitle; artists are round", async () => {
    const el = await row(artist);
    assert.equal($(el, ".sub-text").textContent, "Künstler");
    assert.equal(($(el, "massha-cover") as MasshaCover).round, true);
  });

  it("tap plays a track, opens an album; play button always plays", async () => {
    const events = record(document.body);
    const t = await row(track);
    $(t, ".main").click();
    const a = await row(album);
    $(a, ".main").click();
    $(a, ".play").click();
    assert.deepEqual(
      events.map(([type, d]) => [type, (d as PlayEventDetail).item.name, (d as PlayEventDetail).options]),
      [
        ["massha-play", "City Lights", { enqueue: "play" }],
        ["massha-open", "Night Drive", undefined],
        ["massha-play", "Night Drive", { enqueue: "play" }],
      ],
    );
  });

  it("right click, ContextMenu key, more button and long press open the menu (deduplicated)", async () => {
    const events = record(document.body);
    const el = await row(track);
    const main = $(el, ".main");
    main.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    assert.equal(events.filter(([t]) => t === "massha-menu").length, 1);
    // The pointer click following the context menu does not also play.
    main.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, cancelable: true, detail: 1 }));
    assert.equal(events.filter(([t]) => t === "massha-play").length, 0);

    const el2 = await row(album);
    $(el2, ".main").dispatchEvent(new KeyboardEvent("keydown", { key: "ContextMenu", bubbles: true }));
    assert.equal(events.filter(([t]) => t === "massha-menu").length, 2);

    const el3 = await row(radio);
    $(el3, ".more").click();
    assert.equal(events.filter(([t]) => t === "massha-menu").length, 3);

    const el4 = await row(normalizeItem(search.playlists![0]!));
    const main4 = $(el4, ".main");
    main4.dispatchEvent(new PointerEvent("pointerdown", { button: 0, clientX: 10, clientY: 10, bubbles: true }));
    await new Promise((r) => setTimeout(r, LONG_PRESS_MS + 60));
    main4.dispatchEvent(new PointerEvent("pointerup", { button: 0, bubbles: true, composed: true }));
    main4.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, cancelable: true, detail: 1 }));
    const menus = events.filter(([t]) => t === "massha-menu");
    assert.equal(menus.length, 4);
    assert.equal(events.filter(([t]) => t === "massha-open").length, 0, "the click after a long press is swallowed");
  });

  it("moving the pointer cancels the long press", async () => {
    const events = record(document.body);
    const el = await row(track);
    const main = $(el, ".main");
    main.dispatchEvent(new PointerEvent("pointerdown", { button: 0, clientX: 10, clientY: 10, bubbles: true }));
    main.dispatchEvent(new PointerEvent("pointermove", { clientX: 10, clientY: 40, bubbles: true }));
    await new Promise((r) => setTimeout(r, LONG_PRESS_MS + 60));
    assert.equal(events.length, 0);
  });

  it("a folder only opens: no buttons, and a long press or right click stays a tap", async () => {
    const events = record(document.body);
    const el = await row({ ...album, mediaType: "folder", uri: '["demo://","Demo"]', name: "Demo" });
    assert.equal(el.shadowRoot!.querySelectorAll("button").length, 1);
    const main = $(el, ".main");
    main.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    main.dispatchEvent(new KeyboardEvent("keydown", { key: "ContextMenu", bubbles: true }));
    main.dispatchEvent(new PointerEvent("pointerdown", { button: 0, clientX: 10, clientY: 10, bubbles: true }));
    await new Promise((r) => setTimeout(r, LONG_PRESS_MS + 60));
    main.dispatchEvent(new PointerEvent("pointerup", { button: 0, bubbles: true, composed: true }));
    main.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, cancelable: true, detail: 1 }));
    assert.deepEqual(events.map(([type]) => type), ["massha-open"]);
  });

  it("disabled rows fire nothing", async () => {
    const events = record(document.body);
    const el = await row(track, { disabled: true });
    el.tap();
    el.play();
    el.openMenu();
    assert.equal(events.length, 0);
  });
});

describe("play menu actions", () => {
  it("maps actions to play_media options", () => {
    const byId = Object.fromEntries(MENU_ACTIONS.map((a) => [a.id, a.options]));
    assert.deepEqual(byId, {
      play: { enqueue: "play" },
      next: { enqueue: "next" },
      add: { enqueue: "add" },
      replace: { enqueue: "replace" },
      radio: { enqueue: "replace", radioMode: true },
      open: undefined,
    });
  });

  it("offers Open only for album, playlist and artist", () => {
    assert.deepEqual(menuActionsFor(track).map((a) => a.id), ["play", "next", "add", "replace", "radio"]);
    assert.deepEqual(menuActionsFor(radio).map((a) => a.id), ["play", "next", "add", "replace", "radio"]);
    assert.deepEqual(menuActionsFor(album).map((a) => a.id), ["play", "next", "add", "replace", "radio", "open"]);
    assert.ok(menuActionsFor(artist).some((a) => a.id === "open"));
  });

  it("a massha-menu event can limit the actions; the order stays the menu's", () => {
    assert.deepEqual(menuActionsFor(album, ["radio", "next", "add", "replace"]).map((a) => a.id), ["next", "add", "replace", "radio"]);
    assert.deepEqual(menuActionsFor(track, ["open", "play"]).map((a) => a.id), ["play"], "open stays limited to containers");
    assert.deepEqual(menuActionsFor(album, []).map((a) => a.id), []);
  });
});

describe("<massha-play-menu>", () => {
  async function menu(item: MediaItem | undefined) {
    const hass = fakeHass({ language: "de" });
    const notes: string[] = [];
    const api = new MaApi({ hass: () => hass, configEntryId: () => CONFIG_ENTRY_ID, notify: (t) => notes.push(t) });
    const ctx: CardContext = { selectPlayer() {}, openTab() {}, notify: (t) => notes.push(t) };
    const el = document.createElement("massha-play-menu") as MasshaPlayMenu;
    Object.assign(el, { item, hass, api, ctx, playerId: "media_player.kitchen" });
    document.body.append(el);
    await settle(el);
    return { el, hass, notes };
  }

  it("closed without item", async () => {
    const { el } = await menu(undefined);
    assert.equal(el.hasAttribute("open"), false);
    assertSame(el.shadowRoot!.querySelector("[role=menu]"), null);
  });

  it("renders a labelled menu with menuitems and focuses the first", async () => {
    const { el } = await menu(album);
    assert.equal(el.hasAttribute("open"), true);
    assert.equal($(el, "[role=menu]").getAttribute("aria-label"), "Optionen für Night Drive");
    const items = [...el.shadowRoot!.querySelectorAll("[role=menuitem]")].map((b) => b.textContent!.trim());
    // The last entry closes the sheet.
    assert.deepEqual(items, ["Jetzt abspielen", "Als Nächstes abspielen", "Anhängen", "Warteschlange ersetzen", "Endless Mix", "Öffnen", "Schließen"]);
    assertSame(el.shadowRoot!.activeElement, el.shadowRoot!.querySelector("[role=menuitem]"));
  });

  it("renders only the actions it was given", async () => {
    const { el } = await menu(album);
    el.actions = ["next", "add", "replace", "radio"];
    await settle(el);
    const items = [...el.shadowRoot!.querySelectorAll("[role=menuitem]")].map((b) => b.textContent!.trim());
    assert.deepEqual(items, ["Als Nächstes abspielen", "Anhängen", "Warteschlange ersetzen", "Endless Mix", "Schließen"]);
  });

  it("choosing 'next' calls play_media with enqueue next, closes and notifies", async () => {
    const { el, hass, notes } = await menu(track);
    let closed = 0;
    el.addEventListener("massha-menu-close", () => closed++);
    const next = MENU_ACTIONS.find((a) => a.id === "next")!;
    assert.equal(await el.choose(next), true);
    assert.equal(closed, 1);
    assert.deepEqual(hass.calls[0]!.data, { media_id: track.uri, media_type: "track", enqueue: "next" });
    assert.deepEqual(hass.calls[0]!.target, { entity_id: "media_player.kitchen" });
    assert.deepEqual(notes, ["Als Nächstes: City Lights"]);
  });

  it("endless mix sets radio_mode; open fires massha-open without a service call", async () => {
    const { el, hass } = await menu(album);
    const opened: MediaItem[] = [];
    document.body.addEventListener("massha-open", (e) => opened.push((e as CustomEvent).detail.item));
    await el.choose(MENU_ACTIONS.find((a) => a.id === "radio")!);
    assert.deepEqual(hass.calls[0]!.data, { media_id: album.uri, media_type: "album", enqueue: "replace", radio_mode: true });
    await el.choose(MENU_ACTIONS.find((a) => a.id === "open")!);
    assert.equal(hass.calls.length, 1);
    assert.equal(opened[0]!.uri, album.uri);
  });

  it("Escape closes; arrow keys move focus", async () => {
    const { el } = await menu(track);
    let closed = 0;
    el.addEventListener("massha-menu-close", () => closed++);
    const sheet = $(el, "[role=menu]");
    sheet.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    const items = [...el.shadowRoot!.querySelectorAll("[role=menuitem]")];
    assertSame(el.shadowRoot!.activeElement, items[1]);
    sheet.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    assertSame(el.shadowRoot!.activeElement, items[items.length - 1]);
    sheet.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    assert.equal(closed, 1);
  });
});

describe("<massha-hint>", () => {
  it("is a polite live region and hides after the duration", async (t) => {
    const el = document.createElement("massha-hint") as MasshaHint;
    document.body.append(el);
    await el.updateComplete;
    const region = $(el, "[role=status]");
    assert.equal(region.getAttribute("aria-live"), "polite");

    const clock = t.mock.timers;
    clock.enable({ apis: ["setTimeout"] });
    el.show("Kitchen is unavailable", "warning", 50);
    await el.updateComplete;
    await el.updateComplete; // The live-region announcement schedules a second render.
    clock.tick(49);
    assert.equal(el.visible, true);
    assert.equal(el.hasAttribute("visible"), true);
    assert.equal(el.getAttribute("level"), "warning");
    assert.match(region.textContent ?? "", /Kitchen is unavailable/);

    clock.tick(1);
    await el.updateComplete;
    assert.equal(el.visible, false);
    assert.equal(el.hasAttribute("visible"), false);
    assert.equal(region.textContent, "");
  });
});

describe("<massha-cover>", () => {
  const APPLE = "https://is1-ssl.mzstatic.com/image/thumb/Music/v4/a/b.jpg/1000x1000bb.jpg";
  const LAN = "http://music-assistant.invalid:8095/imageproxy?path=demo&provider=demo";

  async function cover(src: string | undefined, props: Partial<MasshaCover> = {}): Promise<MasshaCover> {
    const el = document.createElement("massha-cover") as MasshaCover;
    el.src = src;
    Object.assign(el, props);
    document.body.append(el);
    await settle(el);
    return el;
  }

  const placeholder = (el: MasshaCover) => $(el, ".placeholder");
  const img = (el: MasshaCover) => el.shadowRoot!.querySelector("img");

  function setPage(url: string): void {
    (globalThis as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL(url);
  }

  afterEach(() => setPage("http://localhost/"));

  it("shrinks Apple artwork, falls back to the placeholder icon", async () => {
    const el = await cover(APPLE);
    const image = img(el)!;
    assert.equal(image.getAttribute("src"), "https://is1-ssl.mzstatic.com/image/thumb/Music/v4/a/b.jpg/300x300bb.jpg");
    assert.equal(image.getAttribute("loading"), "lazy");
    image.dispatchEvent(new Event("error"));
    await settle(el);
    assert.equal(el.coverState, "icon");
    assert.equal(img(el), null);
    assert.ok(el.shadowRoot!.querySelector(".placeholder ha-icon"));
    el.src = undefined;
    el.icon = "mdi:album";
    await settle(el);
    assert.equal($(el, "ha-icon").getAttribute("icon"), "mdi:album");
  });

  it("keeps the icon under the image until it has loaded, then fades it out", async () => {
    const el = await cover(APPLE, { icon: "mdi:album" });
    assert.equal(el.coverState, "loading");
    assert.equal(placeholder(el).classList.contains("hidden"), false, "icon visible while loading");
    assert.equal($(el, "ha-icon").getAttribute("icon"), "mdi:album");
    assert.equal(img(el)!.classList.contains("loaded"), false, "image transparent while loading");
    img(el)!.dispatchEvent(new Event("load"));
    await settle(el);
    assert.equal(el.coverState, "loaded");
    assert.ok(img(el)!.classList.contains("loaded"));
    assert.ok(placeholder(el).classList.contains("hidden"));
  });

  it("a new image starts with the icon again; a late event of the old image is ignored", async () => {
    const el = await cover(APPLE);
    const first = img(el)!;
    first.dispatchEvent(new Event("load"));
    await settle(el);
    assert.equal(el.coverState, "loaded");
    el.src = "https://is1-ssl.mzstatic.com/image/thumb/Music/v4/c/d.jpg/1000x1000bb.jpg";
    await settle(el);
    assert.equal(el.coverState, "loading");
    assert.ok(img(el) !== first, "a fresh <img> per URL");
    first.dispatchEvent(new Event("error"));
    await settle(el);
    assert.equal(el.coverState, "loading", "the replaced image does not count");
    assert.ok(img(el));
  });

  it("does not load http: images on an https: page (mixed content)", async () => {
    setPage("https://ha.example.invalid/dashboard");
    const el = await cover(LAN, { icon: "mdi:radio" });
    assert.equal(el.coverState, "icon");
    assert.equal(img(el), null, "no request at all");
    assert.equal($(el, "ha-icon").getAttribute("icon"), "mdi:radio");
    el.src = APPLE;
    await settle(el);
    assert.equal(el.coverState, "loading", "https images still load");
    assert.ok(img(el));
  });

  it("loads http: images on an http: page", async () => {
    const el = await cover(LAN);
    assert.equal(img(el)!.getAttribute("src"), LAN);
  });

  it("alt text: the image carries it; without an image the icon is the labelled image", async () => {
    const el = await cover(APPLE, { alt: "Cover" });
    assert.equal(img(el)!.getAttribute("alt"), "Cover");
    assert.equal(placeholder(el).getAttribute("aria-hidden"), "true");
    el.src = undefined;
    await settle(el);
    assert.equal(placeholder(el).getAttribute("role"), "img");
    assert.equal(placeholder(el).getAttribute("aria-label"), "Cover");
    assert.equal(placeholder(el).hasAttribute("aria-hidden"), false);
  });
});
