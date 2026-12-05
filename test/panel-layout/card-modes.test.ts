// <massha-card> layout modes: measurement with hysteresis, forced modes, size in every kind of
// view (full width, height that follows the width, fixed rows, panel view; no feedback loop),
// and that a mode switch keeps the state of the views (same elements, nothing loaded twice).
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import type { MasshaCard } from "../../src/massha-card.ts";
import type { MasshaLibrary } from "../../src/views/library.ts";
import type { MasshaSearch } from "../../src/views/search.ts";
import type { MasshaCardConfig } from "../../src/types.ts";
import { assertSame } from "../components/same.ts";
import { $ } from "../helpers/dom.ts";
import { fakeHass, fixture, type ServiceCall } from "../helpers/fixtures.ts";
import {
  FakeResizeObserver,
  contentView,
  deepActive,
  deepSettle,
  frame,
  inLayout,
  installResizeObserver,
  layoutOf,
  mountCard,
  resize,
  restoreResizeObserver,
} from "./helpers.ts";

before(installResizeObserver);
after(restoreResizeObserver);
afterEach(() => {
  document.body.innerHTML = "";
  setWindowHeight(768);
});

/** window.innerHeight of happy-dom (768 by default). */
function setWindowHeight(height: number): void {
  (window as { innerHeight: number }).innerHeight = height;
}

const haCard = (el: MasshaCard) => $(el, "ha-card");

function searchHass() {
  const search = fixture("ma/search.json");
  return fakeHass({
    language: "de",
    responses: {
      "music_assistant.search": () => search,
      "music_assistant.get_library": (call: ServiceCall) => ({
        items: [],
        limit: 25,
        offset: 0,
        order_by: "name",
        media_type: String(call.data?.media_type),
      }),
    },
    ws: () => fixture("ma/browse-album.json"),
  });
}

describe("<massha-card> layout modes", () => {
  it("auto without a measurement is the phone layout; the card observes its size", async () => {
    const { el } = await mountCard();
    assert.equal(el.mode, "phone");
    assert.equal(layoutOf(el).getAttribute("mode"), "phone");
    assert.ok(haCard(el).classList.contains("phone"));
    assert.ok(FakeResizeObserver.of(el), "the card observes its own size");
    assertSame(el.shadowRoot!.querySelector("massha-header"), null, "no compact header any more");
    assertSame(el.shadowRoot!.querySelector("[role=tablist]"), null, "no tab bar any more");
  });

  it("auto follows the width with 24 px hysteresis, applied in the next frame", async () => {
    const { el } = await mountCard();
    const steps: [number, string][] = [
      [1300, "wide"],
      [1190, "wide"],
      [1170, "tablet"],
      [710, "tablet"],
      [690, "phone"],
      [720, "tablet"],
      [1200, "wide"],
      [390, "phone"],
    ];
    for (const [width, expected] of steps) {
      await resize(el, width);
      assert.equal(el.mode, expected, `${width} px`);
      assert.equal(layoutOf(el).getAttribute("mode"), expected);
      assert.ok(haCard(el).classList.contains(expected));
    }
  });

  it("waits for the frame: no layout change inside the ResizeObserver callback", async () => {
    const { el } = await mountCard();
    FakeResizeObserver.of(el)!.fire(1400);
    assert.equal(el.mode, "phone", "not yet");
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
    assert.equal(el.mode, "wide");
  });

  it("several reports in one frame: only the last width counts", async () => {
    const { el } = await mountCard();
    const observer = FakeResizeObserver.of(el)!;
    observer.fire(1400);
    observer.fire(900);
    observer.fire(500);
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
    assert.equal(el.mode, "phone");
  });

  it("layout: phone stays phone at any width; layout: wide never shows the phone layout", async () => {
    const phone = await mountCard({ layout: "phone" }, 1600);
    assert.equal(phone.el.mode, "phone");
    const wide = await mountCard({ layout: "wide" });
    assert.equal(wide.el.mode, "wide", "unmeasured: wide");
    await resize(wide.el, 600);
    assert.equal(wide.el.mode, "tablet");
    await resize(wide.el, 1250);
    assert.equal(wide.el.mode, "wide");
  });

  it("the former values compact and panel still work", async () => {
    const compact = await mountCard({ layout: "compact" as never }, 1600);
    assert.equal(compact.el.mode, "phone");
    const panel = await mountCard({ layout: "panel" as never }, 600);
    assert.equal(panel.el.mode, "tablet");
  });

  it("a new config switches the mode at once", async () => {
    const { el } = await mountCard({}, 1300);
    assert.equal(el.mode, "wide");
    el.setConfig({ type: "custom:massha-card", layout: "phone" });
    await deepSettle(el);
    assert.equal(el.mode, "phone");
    el.setConfig({ type: "custom:massha-card" });
    await deepSettle(el);
    assert.equal(el.mode, "wide", "the last measured width");
  });

  it("stops observing when removed", async () => {
    const { el } = await mountCard({}, 1300);
    const observer = FakeResizeObserver.of(el)!;
    el.remove();
    assert.equal(observer.disconnected, true);
    document.body.append(el);
    assert.ok(FakeResizeObserver.of(el), "observes again when back");
  });
});

describe("<massha-card> sections view and masonry: grid options and card size", () => {
  it("full width of the section, at least one section column, height of its own: in every mode", async () => {
    const expected = { columns: "full", min_columns: 12, rows: "auto", min_rows: 6 };
    const cases: [Partial<MasshaCardConfig>, number][] = [
      [{}, 0],
      [{}, 400],
      [{}, 1300],
      [{ layout: "wide" }, 0],
      [{ layout: "phone" }, 1600],
      [{ panel_height: "700px" }, 400],
    ];
    for (const [config, width] of cases) {
      const { el } = await mountCard(config, width);
      assert.deepEqual(el.getGridOptions(), expected, `${JSON.stringify(config)} at ${width} px`);
    }
  });

  it("card size for the masonry view and the layout editor follows the height (rows of 50 px)", async () => {
    setWindowHeight(1080);
    assert.equal((await mountCard({}, 400)).el.getCardSize(), 16, "780 px");
    assert.equal((await mountCard({}, 1300)).el.getCardSize(), 17, "813 px");
    assert.equal((await mountCard({ panel_height: 900 }, 400)).el.getCardSize(), 18);
    assert.equal((await mountCard({ panel_height: "100px" }, 400)).el.getCardSize(), 8, "at least 376 px");
    const rows = await mountCard({ grid_options: { rows: 6 } } as never, 1300);
    rows.el.layout = "grid";
    assert.equal(rows.el.getCardSize(), 8, "6 rows: 376 px");
    const loose = document.createElement("massha-card") as MasshaCard;
    loose.setConfig({ type: "custom:massha-card" });
    assert.equal(loose.getCardSize(), 16, "not placed yet: a phone of 390 px (761 px)");
  });
});

describe("<massha-card> height", () => {
  const own = (el: MasshaCard) => haCard(el).style.getPropertyValue("--massha-card-height");

  it("no height from the dashboard (masonry, no grid_options): the height follows the width", async () => {
    setWindowHeight(1080);
    const { el } = await mountCard({}, 400);
    assert.equal(haCard(el).classList.contains("fill"), false);
    assert.equal(el.height.source, "auto");
    assert.equal(own(el), "780px", "phone: 1.95 × 400");
    await resize(el, 1300);
    assert.equal(own(el), "813px", "columns: 1300 / 1.6");
    await resize(el, 1500);
    assert.equal(own(el), "938px");
    await resize(el, 1000);
    assert.equal(own(el), "625px", "tablet 16:10");
    await resize(el, 760);
    assert.equal(own(el), "504px", "at least 504 px with three columns");
    el.setConfig({ type: "custom:massha-card", panel_height: "720px" });
    await deepSettle(el);
    assert.equal(own(el), "720px", "panel_height wins");
  });

  it("never higher than the window below the toolbar; re-read on resize and visualViewport", async () => {
    const viewport = new EventTarget();
    Object.defineProperty(window, "visualViewport", { value: viewport, configurable: true });
    try {
      setWindowHeight(800);
      const { el } = await mountCard({}, 1500);
      assert.equal(own(el), "696px", "800 − 56 − 48");
      setWindowHeight(1080);
      window.dispatchEvent(new Event("resize"));
      assert.equal(own(el), "696px", "not inside the event, in the next frame");
      await frame();
      await deepSettle(el);
      assert.equal(own(el), "938px");
      setWindowHeight(700);
      viewport.dispatchEvent(new Event("resize"));
      await frame();
      await deepSettle(el);
      assert.equal(own(el), "596px", "visualViewport");
      setWindowHeight(400);
      window.dispatchEvent(new Event("resize"));
      await frame();
      await deepSettle(el);
      assert.equal(own(el), "504px", "the minimum (columns) wins over a very low window");
      el.remove();
      setWindowHeight(1080);
      viewport.dispatchEvent(new Event("resize"));
      window.dispatchEvent(new Event("resize"));
      await frame();
      assert.equal(own(el), "504px", "no listeners once removed");
    } finally {
      delete (window as { visualViewport?: unknown }).visualViewport;
    }
  });

  it("the toolbar is measured with a probe (--header-height plus the safe area)", async () => {
    setWindowHeight(1080);
    const original = HTMLElement.prototype.getBoundingClientRect;
    const rect = (width: number, height: number) =>
      ({ width, height, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0, toJSON() {} }) as DOMRect;
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      if (this.localName === "massha-card") return rect(1500, 900);
      if (this.classList.contains("header-probe")) return rect(0, 101);
      return original.call(this);
    };
    try {
      const { el } = await mountCard({});
      const probe = el.shadowRoot!.querySelector(".header-probe");
      assert.ok(probe, "probe in the shadow root");
      assert.equal(probe.getAttribute("aria-hidden"), "true");
      assert.match(probe.getAttribute("style") ?? "", /height:calc\(var\(--header-height, 56px\) \+ var\(--safe-area-inset-top, 0px\) \+ 1px\)/);
      assert.match(probe.getAttribute("style") ?? "", /visibility:hidden/);
      assert.equal(own(el), "932px", "1080 − 100 − 48: the measured toolbar counts");
      setWindowHeight(900);
      window.dispatchEvent(new Event("resize"));
      await frame();
      await deepSettle(el);
      assert.equal(own(el), "752px", "900 − 100 − 48");
    } finally {
      HTMLElement.prototype.getBoundingClientRect = original;
    }
  });

  it("the first frame already has the height of the measured width (no jump)", async () => {
    setWindowHeight(1080);
    const el = document.createElement("massha-card") as MasshaCard;
    el.getBoundingClientRect = () => ({ width: 1300, height: 0, top: 0, left: 0, right: 1300, bottom: 0, x: 0, y: 0, toJSON() {} }) as DOMRect;
    el.setConfig({ type: "custom:massha-card" });
    el.hass = fakeHass({ language: "de" });
    document.body.append(el);
    await el.updateComplete;
    assert.equal(el.mode, "wide");
    assert.equal(own(el), "813px", "first render");
    FakeResizeObserver.of(el)!.fire(1300, 813);
    await frame();
    await deepSettle(el);
    assert.equal(own(el), "813px");
  });

  it("no loop: a report of the card's own new height changes nothing and computes nothing", async () => {
    setWindowHeight(1080);
    const { el } = await mountCard({}, 1300);
    assert.equal(own(el), "813px");
    let requests = 0;
    const request = el.requestUpdate.bind(el);
    el.requestUpdate = ((...args: Parameters<MasshaCard["requestUpdate"]>) => {
      requests += 1;
      return request(...args);
    }) as MasshaCard["requestUpdate"];
    let frames = 0;
    const raf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      frames += 1;
      return raf(cb);
    }) as typeof requestAnimationFrame;
    try {
      const observer = FakeResizeObserver.of(el)!;
      for (const height of [813, 500, 1200]) observer.fire(1300, height);
      assert.equal(frames, 0, "no frame scheduled");
      await new Promise<void>((r) => raf(() => r()));
      await deepSettle(el);
      assert.equal(requests, 0, "no update");
      assert.equal(own(el), "813px");
    } finally {
      globalThis.requestAnimationFrame = raf;
    }
  });

  it("a page scrollbar (< 24 px narrower) keeps the height; a real width change does not", async () => {
    setWindowHeight(1080);
    const { el } = await mountCard({}, 1300);
    await resize(el, 1285);
    assert.equal(own(el), "813px", "scrollbar: same height");
    await resize(el, 1300);
    assert.equal(own(el), "813px");
    await resize(el, 1270);
    assert.equal(own(el), "794px");
    await resize(el, 690);
    assert.equal(el.mode, "phone");
    await resize(el, 700);
    assert.equal(el.mode, "phone");
    assert.equal(own(el), "976px", "phone 1365 px, capped by the window");
  });

  it("panel view (hui-card sets layout = 'panel', older releases isPanel): fills the height", async () => {
    const { el } = await mountCard({ panel_height: "720px" }, 1300);
    el.layout = "panel";
    await deepSettle(el);
    assert.ok(haCard(el).classList.contains("fill"));
    assert.equal(el.height.source, "panel-view");
    assert.ok(haCard(el).hasAttribute("panel-view"));
    assert.equal(own(el), "");
    el.layout = undefined;
    el.isPanel = true;
    await deepSettle(el);
    assert.ok(haCard(el).hasAttribute("panel-view"));
    el.isPanel = false;
    await deepSettle(el);
    assert.equal(haCard(el).hasAttribute("panel-view"), false);
    assert.equal(own(el), "720px");
  });

  it("section (layout = 'grid'): fills fixed rows exactly; rows auto or no grid_options follow the width", async () => {
    setWindowHeight(1080);
    const byDefault = await mountCard({}, 400);
    byDefault.el.layout = "grid";
    await deepSettle(byDefault.el);
    assert.equal(byDefault.el.fillsContainer, false, "no rows by default: the height follows the width");
    assert.equal(byDefault.el.gridRows, "auto");
    assert.equal(own(byDefault.el), "780px");

    // Fixed grid row counts are respected.
    for (const rows of [6, 12]) {
      const { el } = await mountCard({ grid_options: { rows } } as never, 1300);
      el.layout = "grid";
      await deepSettle(el);
      assert.ok(haCard(el).classList.contains("fill"), `rows ${rows}`);
      assert.equal(haCard(el).hasAttribute("panel-view"), false, "fixed rows do not extend into the safe area");
      assert.equal(el.height.px, rows * 64 - 8);
      assert.equal(own(el), "");
    }

    const clamped = await mountCard({ grid_options: { rows: 4 } } as never, 1300);
    clamped.el.layout = "grid";
    assert.equal(clamped.el.gridRows, 6, "min_rows 6 like computeCardGridSize");

    const auto = await mountCard({ grid_options: { rows: "auto", columns: 6 } } as never, 400);
    auto.el.layout = "grid";
    await deepSettle(auto.el);
    assert.equal(haCard(auto.el).classList.contains("fill"), false);
    assert.equal(own(auto.el), "780px");

    const legacy = await mountCard({ layout_options: { grid_rows: 8 } } as never, 400);
    legacy.el.layout = "grid";
    await deepSettle(legacy.el);
    assert.ok(haCard(legacy.el).classList.contains("fill"), "layout_options.grid_rows (older dashboards)");

    const tall = await mountCard({ panel_height: "900px" }, 400);
    tall.el.layout = "grid";
    await deepSettle(tall.el);
    assert.equal(haCard(tall.el).classList.contains("fill"), false);
    assert.equal(own(tall.el), "900px");

    const rowsWin = await mountCard({ panel_height: "900px", grid_options: { rows: 12 } } as never, 400);
    rowsWin.el.layout = "grid";
    await deepSettle(rowsWin.el);
    assert.ok(haCard(rowsWin.el).classList.contains("fill"), "fixed rows before panel_height");
  });

  it("styles: own height with a minimum, fill without one, hints above player bar or mini player", async () => {
    const { MasshaCard: Card } = await import("../../src/massha-card.ts");
    const css = (Card.styles as { cssText: string }).cssText;
    assert.match(css, /ha-card \{[^}]*height: var\(--massha-card-height\);\s*min-height: 376px;/);
    assert.match(css, /ha-card\.fill \{\s*height: 100%;\s*min-height: 0;/);
    assert.match(css, /massha-hint \{\s*bottom: 100px;/);
    assert.match(css, /ha-card\.phone massha-hint \{\s*bottom: 132px;/);
    assert.match(css, /:host \{\s*display: block;[^}]*position: relative;\s*height: 100%;/);
  });
});

describe("<massha-card> state across a mode switch", () => {
  it("search: the same element with its term and results; no second search", async () => {
    const hass = searchHass();
    const { el } = await mountCard({ default_tab: "search" }, 400, hass);
    const search = contentView(el) as MasshaSearch;
    assert.equal(search.localName, "massha-search");
    search.setQuery("demo", true);
    await deepSettle(el);
    // Only the tab's own searches; the availability probe (core/media-availability.ts) searches too.
    const searches = () => hass.calls.filter((c) => c.service === "search" && (c.data as { name?: string }).name === "demo").length;
    assert.equal(searches(), 1);

    await resize(el, 1300);
    assert.equal(el.mode, "wide");
    assertSame(contentView(el), search, "the wide layout shows the same search element");
    assert.equal(search.query, "demo");
    assert.ok(search.shadowRoot!.querySelectorAll("massha-media-row").length > 0, "results kept");

    await resize(el, 400);
    assertSame(contentView(el), search, "and back on the phone");
    assert.equal(search.query, "demo");
    assert.equal(searches(), 1, "nothing was searched again");
  });

  it("library: the open detail level survives both ways", async () => {
    const hass = searchHass();
    const { el } = await mountCard({}, 1300, hass);
    el.ctx.openTab("library", { open: { uri: "library://album/21", mediaType: "album", name: "Demo Album" } });
    await deepSettle(el);
    const library = contentView(el) as MasshaLibrary;
    assert.equal(library.localName, "massha-library");
    assert.equal(library.detail?.target.uri, "library://album/21");
    const browses = hass.wsCalls.length;

    await resize(el, 400);
    assertSame(contentView(el), library);
    assert.equal(el.panelNav, "library");
    assert.equal(library.detail?.target.uri, "library://album/21", "detail level kept");
    assert.equal(hass.wsCalls.length, browses, "no second browse");
  });

  it("the selected player, the entry and an open full-card player stay", async () => {
    const { el } = await mountCard({}, 1300);
    el.ctx.selectPlayer("media_player.kitchen");
    el.ctx.openTab("favorites");
    await deepSettle(el);
    el.ctx.openTab("now_playing");
    await deepSettle(el);
    const layout = layoutOf(el);
    await resize(el, 400);
    assertSame(layoutOf(el), layout, "one layout element for every mode");
    assert.equal(el.playerId, "media_player.kitchen");
    assert.equal(el.panelNav, "favorites");
    assert.equal(el.fullscreenOpen, true);
    assert.ok(inLayout(el, ".full massha-now-playing-full"));
  });

  it("the focus stays in the card: phone ↔ columns hands it to the view", async () => {
    const hass = searchHass();
    const { el } = await mountCard({ default_tab: "search" }, 400, hass);
    const search = contentView(el) as MasshaSearch;
    search.focus();
    assert.equal(deepActive()?.localName, "input");
    await resize(el, 1300);
    await deepSettle(el);
    assert.equal(deepActive()?.localName, "input", "the search field again");
    assertSame(contentView(el), search);
  });
});
