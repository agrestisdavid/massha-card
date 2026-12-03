// Keyboard, pointer, focus and screen-reader behavior of the card and shared controls.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import { normalizeItem } from "../../src/api/normalize.ts";
import type { MediaItem, RawSearchResponse } from "../../src/api/types.ts";
import type { MasshaChipRow } from "../../src/components/chip-row.ts";
import { HINT_DURATION_MS, HINT_ERROR_DURATION_MS, type MasshaHint } from "../../src/components/hint.ts";
import { CLICK_GUARD_MS } from "../../src/components/gesture-click.ts";
import { LONG_PRESS_MS, MasshaMediaRow } from "../../src/components/media-row.ts";
import type { MasshaPlayMenu } from "../../src/components/play-menu.ts";
import { MasshaSlider } from "../../src/components/slider.ts";
import "../../src/components/chip-row.ts";
import "../../src/components/hint.ts";
import "../../src/components/play-menu.ts";
import { MasshaCard } from "../../src/massha-card.ts";
import type { MasshaCardConfig } from "../../src/types.ts";
import { $, settle } from "../helpers/dom.ts";
import { fakeHass, fixture, type FakeHass } from "../helpers/fixtures.ts";
import { contentView, deepSettle, installResizeObserver, mountCard, restoreResizeObserver } from "../panel-layout/helpers.ts";
import { assertSame } from "./same.ts";

const search = fixture<RawSearchResponse>("ma/search.json");
const track = normalizeItem(search.tracks![1]!);
const album = normalizeItem(search.albums![0]!);

afterEach(() => {
  document.body.innerHTML = "";
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function row(item: MediaItem, props: Partial<MasshaMediaRow> = {}) {
  const el = document.createElement("massha-media-row") as MasshaMediaRow;
  Object.assign(el, { item, hass: fakeHass({ language: "de" }) }, props);
  document.body.append(el);
  await settle(el);
  return el;
}

function menuEvents() {
  const events: Event[] = [];
  document.body.addEventListener("massha-menu", (e) => events.push(e));
  return events;
}

describe("media row", () => {
  it("the ⋮ fires massha-menu from itself, so the focus can return there", async () => {
    const events = menuEvents();
    const el = await row(track);
    const more = $(el, ".more");
    more.click();
    assert.equal(events.length, 1);
    assertSame(events[0]!.composedPath()[0], more);
    assert.equal(more.getAttribute("aria-expanded"), "false", "the card sets true while its menu is open");
    // Keyboard on the row: the main button is the origin.
    $(el, ".main").dispatchEvent(new KeyboardEvent("keydown", { key: "ContextMenu", bubbles: true }));
    assertSame(events[1]!.composedPath()[0], $(el, ".main"));
  });

  it("keyboard users can reopen the menu at once; only pointer gestures are deduplicated", async () => {
    const events = menuEvents();
    const el = await row(track);
    $(el, ".more").click();
    $(el, ".more").click();
    assert.equal(events.length, 2, "⋮ twice in a row");
    const main = $(el, ".main");
    main.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    main.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    assert.equal(events.length, 3, "two context menu gestures within 700 ms count once");
  });

  it("a standalone row waits for the matching release, swallows one click, then expires normally", async () => {
    const events = menuEvents();
    const el = await row(normalizeItem(search.playlists![0]!));
    const main = $(el, ".main");
    const pointer = (type: string, pointerId: number) => new PointerEvent(type, {
      button: 0, clientX: 10, clientY: 10, bubbles: true, composed: true, cancelable: true, detail: 1, pointerId,
    });
    main.dispatchEvent(pointer("pointerdown", 7));
    await wait(LONG_PRESS_MS + 60);
    assert.equal(events.length, 1, "the long press opened the menu");
    document.dispatchEvent(pointer("pointerup", 9));
    assert.equal(main.dispatchEvent(pointer("click", 9)), true, "another pointer is not swallowed");
    assert.equal(main.dispatchEvent(pointer("click", 7)), true, "not armed for a click before matching release");
    document.dispatchEvent(pointer("pointerup", 7));
    assert.equal(main.dispatchEvent(pointer("click", 7)), false, "swallows the matching ghost click");
    assert.equal(main.dispatchEvent(pointer("click", 7)), true, "only one click");

    main.dispatchEvent(pointer("pointerdown", 7));
    await wait(LONG_PRESS_MS + 60);
    document.dispatchEvent(pointer("pointerup", 7));
    await wait(CLICK_GUARD_MS + 60);
    assert.equal(main.dispatchEvent(pointer("click", 7)), true, "no click is lost after the guard time");
  });

  it("a right click does not swallow a keyboard activation or a new pointer press", async () => {
    const plays: Event[] = [];
    document.body.addEventListener("massha-play", (e) => plays.push(e));
    const el = await row(track);
    const main = $(el, ".main");
    main.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    main.click();
    assert.equal(plays.length, 1);
    main.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
    main.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, composed: true }));
    main.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, cancelable: true, detail: 1 }));
    assert.equal(plays.length, 2);
  });

  it("rows whose tap plays take ▶ out of the tab order; album rows keep it", async () => {
    const t = await row(track);
    assert.equal($(t, ".play").getAttribute("tabindex"), "-1");
    assert.equal($(t, ".play").getAttribute("aria-label"), "City Lights abspielen", "the ▶ keeps its name");
    const a = await row(album);
    assert.equal($(a, ".play").hasAttribute("tabindex"), false);
  });

  it("non-track items name their type, so equal titles differ", async () => {
    const a = await row(album);
    assert.equal($(a, ".play").getAttribute("aria-label"), "Album Night Drive abspielen");
    assert.equal($(a, ".more").getAttribute("aria-label"), "Weitere Optionen für Album Night Drive");
    const en = await row(album, { hass: fakeHass({ language: "en" }) });
    assert.equal($(en, ".play").getAttribute("aria-label"), "Play album Night Drive");
    const t = await row(track);
    assert.equal($(t, ".more").getAttribute("aria-label"), "Weitere Optionen für City Lights");
  });
});

describe("hint live regions", () => {
  async function hint() {
    const el = document.createElement("massha-hint") as MasshaHint;
    document.body.append(el);
    await settle(el);
    return el;
  }

  it("both live regions exist before any hint and stay; the bubble is hidden from screen readers", async () => {
    const el = await hint();
    const status = $(el, "[role=status]");
    const alert = $(el, "[role=alert]");
    assert.equal(status.getAttribute("aria-live"), "polite");
    assert.equal(alert.getAttribute("aria-live"), "assertive");
    assert.ok(status.classList.contains("visually-hidden"));
    assert.equal($(el, ".hint").getAttribute("aria-hidden"), "true");
    el.show("Als Nächstes: City Lights");
    await settle(el);
    assertSame($(el, "[role=status]"), status, "the same region element");
    assert.equal(status.textContent!.trim(), "Als Nächstes: City Lights");
    assert.equal(alert.textContent!.trim(), "");
    el.hide();
    await settle(el);
    assert.ok(el.shadowRoot!.contains(status), "the region stays after hiding");
    assert.equal(status.textContent!.trim(), "", "no stale text for the virtual cursor");
  });

  it("errors go to the alert region and stay longer; the same text is announced again", async () => {
    const el = await hint();
    assert.ok(HINT_ERROR_DURATION_MS >= 6000 && HINT_DURATION_MS < HINT_ERROR_DURATION_MS);
    el.show("Fehlgeschlagen: x", "error");
    await settle(el);
    assert.equal($(el, "[role=alert]").textContent!.trim(), "Fehlgeschlagen: x");
    assert.equal($(el, "[role=status]").textContent!.trim(), "");
    el.show("Fehlgeschlagen: x", "error");
    assert.equal(el._alert, "", "emptied first");
    await settle(el);
    assert.equal($(el, "[role=alert]").textContent!.trim(), "Fehlgeschlagen: x");
  });

  it("hovering the bubble pauses the timer", async () => {
    const el = await hint();
    // Generous duration: under a loaded full test run, settle() alone can take longer than a
    // short timeout, which made this test flaky (hidden before the pointer arrived).
    el.show("x", "info", 400);
    await settle(el);
    $(el, ".hint").dispatchEvent(new Event("pointerenter"));
    await wait(700);
    assert.equal(el.visible, true, "paused while hovered");
    $(el, ".hint").dispatchEvent(new Event("pointerleave"));
    await wait(900);
    assert.equal(el.visible, false);
  });
});

describe("play menu close entry", () => {
  it("the last menu item closes the sheet and is reachable with the arrow keys", async () => {
    const el = document.createElement("massha-play-menu") as MasshaPlayMenu;
    Object.assign(el, { item: album, hass: fakeHass({ language: "de" }) });
    document.body.append(el);
    await settle(el);
    let closed = 0;
    el.addEventListener("massha-menu-close", () => closed++);
    const items = [...el.shadowRoot!.querySelectorAll<HTMLElement>("[role=menuitem]")];
    const close = items.at(-1)!;
    assert.equal(close.textContent!.trim(), "Schließen");
    $(el, "[role=menu]").dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    assertSame(el.shadowRoot!.activeElement, close);
    close.click();
    assert.equal(closed, 1);
  });
});

describe("chip row: roving tabindex", () => {
  async function chips(pressed = 1) {
    const el = document.createElement("massha-chip-row") as MasshaChipRow;
    for (let i = 0; i < 4; i++) {
      const b = document.createElement("button");
      b.className = "chip";
      b.textContent = `C${i}`;
      b.setAttribute("aria-pressed", i === pressed ? "true" : "false");
      el.append(b);
    }
    document.body.append(el);
    await settle(el);
    return { el, buttons: [...el.querySelectorAll("button")] };
  }

  it("one tab stop on the pressed chip; arrows, Home and End move the focus", async () => {
    const { buttons } = await chips(1);
    assert.deepEqual(buttons.map((b) => b.tabIndex), [-1, 0, -1, -1]);
    buttons[1]!.focus();
    buttons[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    assertSame(document.activeElement, buttons[2]);
    assert.deepEqual(buttons.map((b) => b.tabIndex), [-1, -1, 0, -1]);
    buttons[2]!.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    assertSame(document.activeElement, buttons[3]);
    buttons[3]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    assertSame(document.activeElement, buttons[0]);
    buttons[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    assertSame(document.activeElement, buttons[0], "no wrap at the start");
  });

  it("a chip pressed from outside becomes the tab stop", async () => {
    const { buttons } = await chips(0);
    buttons[0]!.setAttribute("aria-pressed", "false");
    buttons[3]!.setAttribute("aria-pressed", "true");
    await wait(0);
    assert.deepEqual(buttons.map((b) => b.tabIndex), [-1, -1, -1, 0]);
  });
});

describe("slider", () => {
  async function slider(props: Partial<MasshaSlider>) {
    const el = document.createElement("massha-slider") as MasshaSlider;
    Object.assign(el, { value: 75, min: 0, max: 214, step: 1, label: "Position" }, props);
    document.body.append(el);
    await settle(el);
    return el;
  }

  it("40 px touch height, the track stays 4 px", () => {
    const css = (MasshaSlider.styles as unknown as { cssText: string }).cssText;
    assert.match(css, /--massha-slider-height: 40px;/);
    assert.match(css, /--massha-slider-track: 4px;/);
  });

  it("steady: the accessible value stays while focused, follows the keys; value text with the duration", async () => {
    const el = await slider({ steady: true, keyStep: 5, formatValueText: (v: number) => `${v} von 214` });
    const s = $(el, "[role=slider]");
    assert.equal(s.getAttribute("aria-valuetext"), "75 von 214");
    s.dispatchEvent(new FocusEvent("focus"));
    await settle(el);
    el.value = 76;
    await settle(el);
    el.value = 77;
    await settle(el);
    assert.equal(s.getAttribute("aria-valuenow"), "75", "no announcement every second");
    assert.equal(s.getAttribute("aria-valuetext"), "75 von 214");
    s.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await settle(el);
    assert.equal(s.getAttribute("aria-valuenow"), "82", "arrow keys move 5 s");
    s.dispatchEvent(new KeyboardEvent("keyup", { key: "ArrowRight", bubbles: true }));
    await settle(el);
    assert.equal(s.getAttribute("aria-valuenow"), "82", "the committed value");
    s.dispatchEvent(new FocusEvent("blur"));
    el.value = 90;
    await settle(el);
    await wait(10);
    await settle(el);
    assert.equal(s.getAttribute("aria-valuenow"), "90", "unfocused it follows the value again");
  });
});

describe("card: focus around the play menu and view switches", () => {
  before(installResizeObserver);
  after(restoreResizeObserver);
  async function card(config: Partial<MasshaCardConfig> = {}, hass: FakeHass = fakeHass({ language: "de" })) {
    return (await mountCard(config, 0, hass)).el;
  }
  const panel = (el: MasshaCard) => contentView(el)!;
  const settle = deepSettle;

  it("⋮ → Esc: the focus is back on the ⋮, aria-expanded follows; the rest of the card is inert meanwhile", async () => {
    const el = await card({ default_tab: "search" });
    const r = document.createElement("massha-media-row") as MasshaMediaRow;
    Object.assign(r, { item: track, hass: el.hass });
    panel(el).shadowRoot!.append(r);
    await settle(r);
    const more = $(r, ".more");
    more.focus();
    more.click();
    await settle(el);
    const menu = $(el, "massha-play-menu") as unknown as MasshaPlayMenu;
    assert.equal(menu.item, track);
    assert.equal(more.getAttribute("aria-expanded"), "true");
    assert.ok($(el, "massha-panel-layout").hasAttribute("inert"), "the layout (views, player bar, navigation) is inert");
    $(menu, "[role=menu]").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle(el);
    assert.equal(menu.item, undefined);
    assert.equal(more.getAttribute("aria-expanded"), "false");
    assert.equal($(el, "massha-panel-layout").hasAttribute("inert"), false);
    assertSame(r.shadowRoot!.activeElement, more, "focus on the ⋮, not on the main button (Enter would play)");
  });

  it("“Open” from the search: the library shows the detail and Back has the focus", async () => {
    const el = await card({ default_tab: "search" });
    const r = document.createElement("massha-media-row") as MasshaMediaRow;
    Object.assign(r, { item: album, hass: el.hass });
    panel(el).shadowRoot!.append(r);
    await settle(r);
    $(r, ".more").focus();
    $(r, ".more").click();
    await settle(el);
    const menu = $(el, "massha-play-menu") as unknown as MasshaPlayMenu;
    const open = [...menu.shadowRoot!.querySelectorAll<HTMLElement>("[role=menuitem]")].find((b) => b.textContent!.trim() === "Öffnen")!;
    open.focus();
    open.click();
    await settle(el);
    await settle(panel(el));
    const library = panel(el);
    assert.equal(library.localName, "massha-library");
    assertSame(library.shadowRoot!.activeElement, $(library, ".detail .back"));
  });

  it("an open request without focus in the card moves no focus", async () => {
    const el = await card({ default_tab: "search" });
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();
    panel(el).dispatchEvent(new CustomEvent("massha-open", { detail: { item: album }, bubbles: true, composed: true }));
    await settle(el);
    await settle(panel(el));
    assertSame(document.activeElement, outside);
  });
});
