// <massha-panel-layout>: structure of the wide, tablet and phone layout, navigation,
// home link, ctx.openTab mapping, full-card player overlay and speaker panel (open, Esc, outside
// click, focus), player bar properties, play menu and hint.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import { normalizeItem } from "../../src/api/normalize.ts";
import type { RawSearchResponse } from "../../src/api/types.ts";
import { FULLSCREEN_EVENT, MENU_EVENT, SPEAKERS_EVENT, fire } from "../../src/components/events.ts";
import type { MasshaHint } from "../../src/components/hint.ts";
import type { MasshaCard } from "../../src/massha-card.ts";
import { MasshaPanelLayout } from "../../src/panel/layout.ts";
import { containsDeep } from "../../src/panel/layout/focus.ts";
import { navigateTo, type NavigationWindow } from "../../src/panel/layout/nav.ts";
import { assertSame } from "../components/same.ts";
import { $ } from "../helpers/dom.ts";
import { fakeHass, fixture } from "../helpers/fixtures.ts";
import {
  contentView,
  deepActive,
  deepSettle,
  inLayout,
  installResizeObserver,
  key,
  layoutOf,
  mountCard,
  overlay,
  resize,
  restoreResizeObserver,
} from "./helpers.ts";

before(installResizeObserver);
after(restoreResizeObserver);
afterEach(() => {
  document.body.innerHTML = "";
});

const WIDE = 1400;
const TABLET = 1000;
const PHONE = 390;
/** The narrowest tablet column (720–800 px card width): the home link gets about 100 px. */
const TABLET_NARROW = 800;

type Bar = HTMLElement & { speakersOpen?: boolean; variant?: string };
type Full = HTMLElement & { wide?: boolean; focusInitial?: () => void };

const bar = (el: MasshaCard) => inLayout<Bar>(el, "massha-player-bar")!;
const navButtons = (el: MasshaCard) => [...layoutOf(el).shadowRoot!.querySelectorAll<HTMLButtonElement>(".nav-item")];
const childNames = (parent: Element) =>
  [...parent.children].map((c) => c.localName + (c.className ? `.${String(c.className).trim().split(/\s+/)[0]}` : ""));

/** A control of the real player bar: speaker button, cover/title. */
function barControl(el: MasshaCard, selector: "button.speaker" | "button.open"): HTMLButtonElement {
  const button = bar(el).shadowRoot!.querySelector<HTMLButtonElement>(selector);
  if (!button) throw new Error(`player bar: no ${selector}`);
  return button;
}

describe("<massha-panel-layout> structure", () => {
  it("wide: side column (home link, navigation) | content | queue, the player bar below; landmarks in de", async () => {
    const { el } = await mountCard({}, WIDE);
    const layout = layoutOf(el);
    assert.equal(layout.mode, "wide");
    assert.deepEqual(childNames(inLayout(el, ".shell")!), ["div.side", "section.content", "aside.queue", "massha-player-bar.bar"]);
    assert.deepEqual(childNames(inLayout(el, ".side")!), ["div.nav-head", "nav.nav", "div.home-row"]);
    assert.equal(inLayout(el, ".nav-head .brand")?.textContent, "Music Assistant");
    assert.equal(inLayout(el, "nav")!.getAttribute("aria-label"), "Bereiche");
    assert.equal(inLayout(el, "aside")!.getAttribute("aria-label"), "Warteschlange");
    assert.equal(inLayout(el, "aside massha-queue")!.shadowRoot!.querySelector("h2")!.textContent!.trim(), "Warteschlange");
    assert.equal(inLayout(el, "section.content")!.getAttribute("aria-label"), "Entdecken");
    // The content view is the scroll container's direct child (the search scrolls its parent).
    assert.equal(contentView(el)!.parentElement, inLayout(el, "section.content"));
    // Play menu and hint stay with the card, over everything.
    assert.deepEqual([...$(el, "ha-card").children].map((c) => c.localName), ["massha-panel-layout", "massha-play-menu", "massha-hint"]);
    assertSame(inLayout(el, ".queue .close"), null, "no queue drawer any more");
    assertSame(inLayout(el, ".tip"), null, "no icon navigation any more");
  });

  it("tablet: the same three columns, narrower (mode attribute, CSS variables)", async () => {
    const { el } = await mountCard({}, TABLET);
    assert.equal(layoutOf(el).getAttribute("mode"), "tablet");
    assert.deepEqual(childNames(inLayout(el, ".shell")!), ["div.side", "section.content", "aside.queue", "massha-player-bar.bar"]);
    assert.deepEqual(
      navButtons(el).map((b) => b.textContent!.replace(/\s+/g, " ").trim()),
      ["Entdecken", "Suche", "Mediathek", "Favoriten"],
      "labels stay",
    );
    const css = (MasshaPanelLayout.styles as { cssText: string }[]).map((s) => s.cssText).join("\n");
    assert.match(css, /:host\(\[mode="tablet"\]\) \{\s*--massha-nav-width: clamp\(152px, 17%, 184px\);\s*--massha-queue-width: clamp\(240px, 26%, 300px\);/);
    assert.match(css, /--massha-nav-width: clamp\(200px, 16%, 248px\);\s*--massha-queue-width: clamp\(300px, 25%, 360px\);/);
  });

  it("phone: home link, content, mini player, navigation bar (DOM order = visual order); no queue column", async () => {
    const { el } = await mountCard({}, PHONE);
    assert.deepEqual(childNames(inLayout(el, ".shell")!), ["div.top", "section.content", "massha-player-bar.bar", "nav.navbar"]);
    assertSame(inLayout(el, "aside.queue"), null);
    assert.equal(inLayout(el, ".navbar")!.getAttribute("aria-label"), "Bereiche");
    assert.deepEqual(
      navButtons(el).map((b) => b.textContent!.replace(/\s+/g, " ").trim()),
      ["Entdecken", "Suche", "Mediathek", "Favoriten"],
      "four entries fit: no More",
    );
    const css = (MasshaPanelLayout.styles as { cssText: string }[]).map((s) => s.cssText).join("\n");
    assert.match(css, /\.navbar \{[^}]*height: 56px;[^}]*border-top: 1px solid var\(--divider-color\);/);
    assert.match(css, /\.navbar \.nav-item \{[^}]*height: 100%;/, "the whole cell is the touch target (≥ 48 px)");
  });

  it("the player bar is the bar (wide, tablet) and the mini player on the phone", async () => {
    const { el } = await mountCard({}, WIDE);
    assert.equal(bar(el).variant, "bar");
    await resize(el, TABLET);
    assert.equal(bar(el).variant, "bar");
    await resize(el, PHONE);
    assert.equal(bar(el).variant, "mini");
  });

  it("folds the two columns independently without replacing the view or queue", async () => {
    const { el } = await mountCard({}, WIDE);
    const control = (col: string) => inLayout<HTMLButtonElement>(el, `.${col} .column-toggle`)!;
    const view = contentView(el);
    const q = inLayout<HTMLElement>(el, "massha-queue")!;
    const shell = inLayout(el, ".shell")!;
    const toggle = async (col: string) => { control(col).click(); await deepSettle(el); };
    assert.equal(control("side").getAttribute("aria-expanded"), "true");
    assert.equal(control("queue").getAttribute("aria-controls"), q.id);
    assert.equal(control("side").querySelector("ha-icon")?.getAttribute("icon"), "mdi:menu");
    assert.equal(control("queue").querySelector("ha-icon")?.getAttribute("icon"), "mdi:playlist-music");
    await toggle("side");
    assert.ok(shell.hasAttribute("nav-folded"));
    assert.equal(inLayout<HTMLElement>(el, "nav.nav")!.hidden, false, "folded navigation stays usable");
    assert.equal(inLayout(el, ".side .home ha-icon")?.getAttribute("icon"), "mdi:home");
    for (const b of navButtons(el)) {
      assert.equal(b.title, b.textContent!.trim());
      assert.equal(b.getAttribute("aria-label"), b.title);
    }
    assert.equal(q.hidden, false);
    await toggle("queue");
    assert.equal(control("queue").getAttribute("aria-expanded"), "false");
    assert.ok(q.hidden);
    assertSame(contentView(el), view);
    await resize(el, PHONE);
    assertSame(inLayout(el, ".column-toggle"), null);
    assert.ok(inLayout(el, "nav.navbar"));
    await resize(el, TABLET);
    assert.equal(control("side").getAttribute("aria-expanded"), "false");
    assertSame(inLayout(el, "massha-queue"), q);
    await toggle("side");
    assert.equal(inLayout<HTMLElement>(el, "nav.nav")!.hidden, false);
    assert.ok(q.hidden);
    await toggle("queue");
    assert.equal(q.hidden, false);
    assertSame(contentView(el), view);
  });

  it("English names", async () => {
    const { el } = await mountCard({}, WIDE, fakeHass({ language: "en" }));
    assert.deepEqual(
      navButtons(el).map((b) => b.textContent!.replace(/\s+/g, " ").trim()),
      ["Discover", "Search", "Library", "Favorites"],
    );
    assert.equal(inLayout(el, "aside")!.getAttribute("aria-label"), "Queue");
    assert.equal(inLayout(el, "nav")!.getAttribute("aria-label"), "Sections");
  });

  it("navigation: icons, aria-current on the active entry, views kept while hidden", async () => {
    const { el } = await mountCard({}, WIDE);
    assert.deepEqual(
      navButtons(el).map((b) => b.querySelector("ha-icon")!.getAttribute("icon")),
      ["mdi:compass-outline", "mdi:magnify", "mdi:bookshelf", "mdi:heart-outline"],
    );
    const current = () => navButtons(el).map((b) => b.getAttribute("aria-current"));
    assert.deepEqual(current(), ["page", null, null, null]);
    const discover = contentView(el);
    assert.equal(discover!.localName, "massha-discover");
    navButtons(el)[2]!.click();
    await deepSettle(el);
    assert.deepEqual(current(), [null, null, "page", null]);
    assert.equal(contentView(el)!.localName, "massha-library");
    assert.equal(inLayout(el, "section.content")!.getAttribute("aria-label"), "Mediathek");
    assert.equal(discover!.isConnected, false, "a hidden view is detached");
    navButtons(el)[1]!.click();
    await deepSettle(el);
    assert.equal(contentView(el)!.localName, "massha-search");
    navButtons(el)[3]!.click();
    await deepSettle(el);
    assert.equal(contentView(el)!.localName, "massha-favorites");
    navButtons(el)[0]!.click();
    await deepSettle(el);
    assertSame(contentView(el), discover, "the Discover element was kept");
  });

  it("phone navigation works the same way", async () => {
    const { el } = await mountCard({}, PHONE);
    navButtons(el)[3]!.click();
    await deepSettle(el);
    assert.equal(contentView(el)!.localName, "massha-favorites");
    assert.equal(navButtons(el)[3]!.getAttribute("aria-current"), "page");
  });

  it("views, the player bar and the queue get the shared properties", async () => {
    const { el, hass } = await mountCard({}, WIDE);
    for (const target of [contentView(el), bar(el), inLayout(el, "massha-queue")] as unknown as Record<string, unknown>[]) {
      assert.equal(target.hass, hass);
      assert.equal(target.playerId, "media_player.living_room");
      assert.equal(target.api, el.api);
      assert.equal(target.ctx, el.ctx);
      assert.equal((target.config as { layout: string }).layout, "auto");
    }
  });

  it("the start entry follows default_tab; tabs choose and order the entries", async () => {
    const lib = await mountCard({ default_tab: "library" }, WIDE);
    assert.equal(layoutOf(lib.el).nav, "library");
    const fav = await mountCard({ default_tab: "favorites" }, PHONE);
    assert.equal(contentView(fav.el)!.localName, "massha-favorites");
    const some = await mountCard({ tabs: ["favorites", "search"] }, WIDE);
    assert.deepEqual(navButtons(some.el).map((b) => b.id), ["nav-favorites", "nav-search"]);
    some.el.ctx.openTab("library");
    await deepSettle(some.el);
    assert.equal(layoutOf(some.el).nav, "favorites", "hidden entries are not opened");
  });
});

describe("home link", () => {
  it("wide: at the foot of the sidebar; phone: the top row; accessible label, icon and destination", async () => {
    for (const width of [WIDE, PHONE]) {
      const { el } = await mountCard({}, width);
      const link = inLayout<HTMLAnchorElement>(el, width === WIDE ? ".side .home-row a.home" : ".top a.home")!;
      assert.ok(link, `${width}`);
      assert.equal(link.getAttribute("href"), "/");
      assert.equal(link.textContent!.trim(), "Home Assistant");
      assert.equal(link.querySelector("ha-icon")!.getAttribute("icon"), "mdi:home");
      assert.equal(link.querySelector("ha-icon")!.getAttribute("aria-hidden"), "true");
      document.body.innerHTML = "";
    }
    const custom = await mountCard({ home_icon: "mdi:home-assistant" }, WIDE);
    const icon = () => inLayout(custom.el, ".side > .home-row:last-child .home ha-icon")?.getAttribute("icon");
    assert.equal(icon(), "mdi:home-assistant");
    inLayout<HTMLButtonElement>(custom.el, ".nav-head button")!.click();
    await deepSettle(custom.el);
    assert.equal(icon(), "mdi:home-assistant", "folding does not replace the configured icon");
  });

  it("one line with an ellipsis (narrow tablet column); the full text is the name and the tooltip", async () => {
    const css = (MasshaPanelLayout.styles as { cssText: string }[]).map((s) => s.cssText).join("\n");
    const title = /\.home \.home-title \{([^}]*)\}/.exec(css)?.[1] ?? "";
    assert.match(title, /white-space: nowrap;/);
    assert.match(title, /overflow: hidden;/);
    assert.match(title, /text-overflow: ellipsis;/);
    assert.match(title, /min-width: 0;/);
    assert.doesNotMatch(css, /line-clamp/, "no second line any more");
    assert.match(/\.home \{([^}]*)\}/.exec(css)?.[1] ?? "", /min-width: 0;\s*max-width: 100%;/, "the link shrinks with its column");
    for (const width of [TABLET_NARROW, WIDE, PHONE]) {
      const { el } = await mountCard({}, width);
      const link = inLayout<HTMLAnchorElement>(el, "a.home")!;
      assert.equal(link.getAttribute("title"), "Home Assistant", `${width}: tooltip`);
      assert.equal(link.querySelector(".home-title")!.textContent, "Home Assistant", `${width}: full text as the name`);
      document.body.innerHTML = "";
    }
    const custom = await mountCard({ home_title: "Zurück zur Übersicht im Wohnzimmer" }, TABLET_NARROW);
    assert.equal(inLayout(custom.el, "a.home")!.getAttribute("title"), "Zurück zur Übersicht im Wohnzimmer");
  });

  it("home_title and home_path; an empty path removes the link (and the phone's top row)", async () => {
    const custom = await mountCard({ home_title: "Start", home_path: "/lovelace/0" }, WIDE);
    const link = inLayout<HTMLAnchorElement>(custom.el, "a.home")!;
    assert.equal(link.getAttribute("href"), "/lovelace/0");
    assert.equal(link.textContent!.trim(), "Start");
    const none = await mountCard({ home_path: "" }, WIDE);
    assertSame(inLayout(none.el, "a.home"), null);
    assertSame(inLayout(none.el, ".home-row"), null);
    assert.equal(inLayout(none.el, ".nav-head .brand")?.textContent, "Music Assistant");
    const phone = await mountCard({ home_path: "" }, PHONE);
    assert.deepEqual(childNames(inLayout(phone.el, ".shell")!), ["section.content", "massha-player-bar.bar", "nav.navbar"]);
  });

  it("a click navigates like Home Assistant: pushState with `from`, then location-changed", async (t) => {
    const { el } = await mountCard({ home_path: "/lovelace/home" }, WIDE);
    const pushed: unknown[][] = [];
    t.mock.method(window.history, "pushState", (...args: unknown[]) => {
      pushed.push(args);
    });
    const events: CustomEvent[] = [];
    const onChange = (ev: Event) => events.push(ev as CustomEvent);
    window.addEventListener("location-changed", onChange);
    try {
      const click = new MouseEvent("click", { bubbles: true, composed: true, cancelable: true, button: 0 });
      inLayout(el, "a.home")!.dispatchEvent(click);
      assert.equal(click.defaultPrevented, true, "no full page load");
      assert.equal(pushed.length, 1);
      assert.deepEqual(pushed[0]!.slice(1), ["", "/lovelace/home"]);
      assert.deepEqual(pushed[0]![0], { from: window.location.pathname });
      assert.equal(events.length, 1);
      assert.deepEqual(events[0]!.detail, { replace: false });
      // Ctrl/⌘/Shift-click or the middle button: the browser's own handling (new tab, window).
      for (const init of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }]) {
        const other = new MouseEvent("click", { bubbles: true, composed: true, cancelable: true, button: 0, ...init });
        inLayout(el, "a.home")!.dispatchEvent(other);
        assert.equal(other.defaultPrevented, false, JSON.stringify(init));
      }
      assert.equal(pushed.length, 1);
    } finally {
      window.removeEventListener("location-changed", onChange);
    }
  });

  it("navigateTo: a path through the history, a full URL with location.assign", () => {
    const calls: string[] = [];
    const win: NavigationWindow = {
      location: { pathname: "/massha/musik", assign: (url) => calls.push(`assign ${url}`) },
      history: { pushState: (data, _unused, url) => calls.push(`push ${JSON.stringify(data)} ${url}`) },
      dispatchEvent: (ev) => {
        calls.push(`event ${ev.type} ${JSON.stringify((ev as CustomEvent).detail)}`);
        return true;
      },
    };
    navigateTo("/lovelace/0", win);
    navigateTo("https://example.org/start", win);
    assert.deepEqual(calls, [
      'push {"from":"/massha/musik"} /lovelace/0',
      'event location-changed {"replace":false}',
      "assign https://example.org/start",
    ]);
  });
});

describe("ctx.openTab", () => {
  it("search/library/favorites switch the navigation and hand over params", async () => {
    const { el } = await mountCard({}, WIDE);
    const params = { open: { uri: "library://album/21", mediaType: "album", name: "Demo Album" } };
    el.ctx.openTab("library", params);
    await deepSettle(el);
    assert.equal(layoutOf(el).nav, "library");
    assert.equal((contentView(el) as unknown as { params: unknown }).params, params);
    el.ctx.openTab("favorites", { x: 1 });
    await deepSettle(el);
    assert.equal(contentView(el)!.localName, "massha-favorites");
    assert.deepEqual((contentView(el) as unknown as { params: unknown }).params, { x: 1 });
    el.ctx.openTab("library");
    await deepSettle(el);
    assert.equal((contentView(el) as unknown as { params: unknown }).params, params, "params stay without new ones");
  });

  it("now_playing opens the full-card player, speakers the speaker panel", async () => {
    for (const width of [WIDE, PHONE]) {
      const { el } = await mountCard({}, width);
      el.ctx.openTab("now_playing");
      await deepSettle(el);
      assert.ok(inLayout(el, ".full > massha-now-playing-full"), `${width}`);
      assert.equal(el.fullscreenOpen, true);
      el.ctx.openTab("speakers");
      await deepSettle(el);
      assert.ok(inLayout(el, "[role=dialog] massha-speakers"), `${width}`);
      document.body.innerHTML = "";
    }
  });

  it("the cover button of the player bar (massha-fullscreen) opens the full-card player; Esc gives the focus back", async () => {
    const { el } = await mountCard({}, WIDE);
    const cover = barControl(el, "button.open");
    cover.focus();
    cover.click();
    await deepSettle(el);
    assert.equal(el.fullscreenOpen, true);
    assert.ok(containsDeep(overlay(el)!, deepActive()), "the focus went into the player");
    key(deepActive()!, "Escape");
    await deepSettle(el);
    assert.equal(el.fullscreenOpen, false);
    assertSame(deepActive(), cover);
  });
});

describe("full-card player overlay", () => {
  async function open(width = WIDE) {
    const { el } = await mountCard({}, width);
    const opener = barControl(el, "button.open");
    opener.focus();
    fire(opener, FULLSCREEN_EVENT, {});
    await deepSettle(el);
    return { el, opener };
  }

  it("massha-fullscreen lays <massha-now-playing-full> over the whole layout; wide sets `wide`", async () => {
    const { el } = await open();
    const full = overlay(el)!;
    assert.ok(full);
    const player = full.firstElementChild as Full;
    assert.equal(player.localName, "massha-now-playing-full");
    assert.equal(player.wide, true);
    const props = player as unknown as Record<string, unknown>;
    assert.equal(props.playerId, "media_player.living_room");
    assert.equal(props.ctx, el.ctx);
    assert.equal(props.api, el.api);
    for (const sel of [".side", "section.content", "aside.queue", "massha-player-bar"]) {
      assert.ok(inLayout(el, sel)!.hasAttribute("inert"), `${sel} inert`);
    }
    assert.equal(full.hasAttribute("inert"), false);
  });

  it("phone: not wide; home row, content, mini player and navigation are inert", async () => {
    const { el } = await open(PHONE);
    assert.equal((overlay(el)!.firstElementChild as Full).wide, false);
    for (const sel of [".top", "section.content", "massha-player-bar", ".navbar"]) {
      assert.ok(inLayout(el, sel)!.hasAttribute("inert"), `${sel} inert`);
    }
  });

  it("the focus goes in (focusInitial() of the player when it has one) and back to the opener on Esc", async () => {
    const { el, opener } = await open();
    assert.ok(containsDeep(overlay(el)!, deepActive()), "focus inside the overlay");
    const ev = key(deepActive()!, "Escape");
    assert.equal(ev.defaultPrevented, true);
    await deepSettle(el);
    assert.equal(overlay(el), null);
    assertSame(deepActive(), opener);
    assert.equal(inLayout(el, "section.content")!.hasAttribute("inert"), false);

    // The layout calls focusInitial() of the player (Play, else Close) once it has rendered.
    const player = el.pool.peek("now_playing") as unknown as Full;
    const original = player.focusInitial!.bind(player);
    let calls = 0;
    player.focusInitial = () => {
      calls++;
      original();
    };
    opener.focus();
    fire(opener, FULLSCREEN_EVENT, { open: true });
    await deepSettle(el);
    assert.equal(calls, 1);
    const active = deepActive()!;
    assert.ok(containsDeep(player, active), `focus in the player, got ${active?.localName}`);
    assert.equal(active.localName, "button");
    assert.match(active.className, /\b(play|close)\b/);
  });

  it("detail.open false (the overlay's close button) closes; undefined toggles; the event stays in the layout", async () => {
    const { el, opener } = await open();
    let leaked = 0;
    document.body.addEventListener(FULLSCREEN_EVENT, () => leaked++);
    const player = overlay(el)!.firstElementChild as HTMLElement;
    fire(player, FULLSCREEN_EVENT, { open: false });
    await deepSettle(el);
    assert.equal(el.fullscreenOpen, false);
    assertSame(deepActive(), opener);
    fire(opener, FULLSCREEN_EVENT, {});
    await deepSettle(el);
    assert.equal(el.fullscreenOpen, true);
    fire(opener, FULLSCREEN_EVENT, { open: true });
    await deepSettle(el);
    assert.equal(el.fullscreenOpen, true, "open: true keeps it open");
    assert.equal(leaked, 0);
  });

  it("the queue column is detached below the player (no double queue requests) and comes back as the same element", async () => {
    const { el } = await mountCard({}, WIDE);
    const column = inLayout(el, "aside.queue massha-queue");
    assert.ok(column);
    el.ctx.openTab("now_playing");
    await deepSettle(el);
    assertSame(inLayout(el, "aside.queue massha-queue"), null);
    assert.equal(column!.isConnected, false);
    key(overlay(el)!, "Escape");
    await deepSettle(el);
    assertSame(inLayout(el, "aside.queue massha-queue"), column);
  });

  it("the player knows whether the speaker panel is open (aria-expanded of its speaker button)", async () => {
    const { el } = await open();
    const player = overlay(el)!.firstElementChild as Full & { speakersOpen?: boolean };
    assert.equal(player.speakersOpen, false);
    fire(player, SPEAKERS_EVENT, {});
    await deepSettle(el);
    assert.equal(player.speakersOpen, true);
  });

  it("the same player element each time (state kept between openings)", async () => {
    const { el, opener } = await open();
    const first = overlay(el)!.firstElementChild;
    key(deepActive()!, "Escape");
    await deepSettle(el);
    fire(opener, FULLSCREEN_EVENT, {});
    await deepSettle(el);
    assertSame(overlay(el)!.firstElementChild, first);
  });

  it("Tab stays inside the overlay", async () => {
    const { el } = await open();
    const full = overlay(el)!;
    const stop = document.createElement("button");
    full.firstElementChild!.append(stop);
    stop.focus();
    const ev = key(stop, "Tab");
    assert.equal(ev.defaultPrevented, true, "wraps to the first stop");
  });

  it("default_tab: now_playing starts with the player open, without taking the focus", async () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();
    const { el } = await mountCard({ tabs: ["now_playing", "search", "speakers", "library"], default_tab: "now_playing" }, WIDE);
    assert.equal(el.fullscreenOpen, true);
    assert.equal(layoutOf(el).nav, "discover", "the first entry below it");
    assertSame(document.activeElement, outside);
  });

  it("navigating (e.g. 'Open' or 'To the search' inside the player) closes it and shows the view", async () => {
    const { el } = await open();
    const album = normalizeItem(fixture<RawSearchResponse>("ma/search.json").albums![0]!);
    fire(overlay(el)!.firstElementChild!, "massha-open", { item: album });
    await deepSettle(el);
    assert.equal(el.fullscreenOpen, false);
    assert.equal(layoutOf(el).nav, "library");
    assert.ok(containsDeep(contentView(el)!, deepActive()), "the focus follows into the library");
  });

  it("speaker panel and play menu work above it", async () => {
    const { el } = await open();
    const player = overlay(el)!.firstElementChild!;
    fire(player, SPEAKERS_EVENT, {});
    await deepSettle(el);
    assert.ok(inLayout(el, "[role=dialog] massha-speakers"));
    assert.ok(overlay(el)!.hasAttribute("inert"), "the overlay is inert below the speaker panel");
    key(deepActive()!, "Escape");
    await deepSettle(el);
    assertSame(inLayout(el, "[role=dialog]"), null, "Esc closes the speakers first");
    assert.equal(el.fullscreenOpen, true);

    const item = normalizeItem(fixture<RawSearchResponse>("ma/search.json").tracks![0]!);
    fire(player, MENU_EVENT, { item });
    await deepSettle(el);
    const menu = $(el, "massha-play-menu") as HTMLElement & { item?: unknown; close(): void };
    assert.equal(menu.item, item);
    assert.ok(layoutOf(el).hasAttribute("inert"));
    menu.close();
    await deepSettle(el);
    assert.equal(el.fullscreenOpen, true);
  });

  it("styles: over everything of the layout, slides up, at once with reduced motion, below the speakers", () => {
    const css = (MasshaPanelLayout.styles as { cssText: string }[]).map((s) => s.cssText).join("\n");
    assert.match(css, /\.full \{[^}]*position: absolute;\s*inset: 0;\s*z-index: 3;[^}]*animation: full-in 240ms/);
    assert.match(css, /@keyframes full-in \{\s*from \{\s*transform: translateY\(100%\);/);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.full \{\s*animation: none;/);
    assert.match(css, /\.speakers \{[^}]*z-index: 5;/);
    assert.match(css, /\.full > \* \{[^}]*height: 100%;/);
  });
});

describe("speaker panel", () => {
  async function openSpeakers(width = WIDE) {
    const { el } = await mountCard({}, width);
    const button = barControl(el, "button.speaker");
    assert.equal(button.getAttribute("aria-haspopup"), "dialog");
    button.focus();
    button.click();
    await deepSettle(el);
    assert.equal(button.getAttribute("aria-expanded"), "true");
    return { el, button };
  }

  it("a modal dialog with title, close button and the unchanged speakers view", async () => {
    const { el } = await openSpeakers();
    const dialog = inLayout(el, "[role=dialog]")!;
    assert.equal(dialog.getAttribute("aria-modal"), "true");
    assert.equal(dialog.getAttribute("aria-labelledby"), "speakers-title");
    assert.equal(inLayout(el, "#speakers-title")!.textContent!.trim(), "Lautsprecher");
    assert.equal(inLayout(el, "[role=dialog] .close")!.getAttribute("aria-label"), "Lautsprecher schließen");
    const speakers = inLayout(el, ".sheet-body > massha-speakers") as HTMLElement & Record<string, unknown>;
    assert.ok(speakers);
    assert.equal(speakers.playerId, "media_player.living_room");
    for (const sel of [".side", "section.content", "aside.queue", "massha-player-bar"]) {
      assert.ok(inLayout(el, sel)!.hasAttribute("inert"), `${sel} inert`);
    }
    assert.equal(bar(el).speakersOpen, true);
  });

  it("the focus goes to the first control of the list", async () => {
    const { el } = await openSpeakers();
    const speakers = inLayout(el, "massha-speakers")!;
    const active = deepActive();
    assert.ok(active && speakers.shadowRoot!.contains(active), `focus in the speakers list, got ${active?.localName}`);
  });

  it("Tab and Shift+Tab stay inside (focus trap)", async () => {
    const { el } = await openSpeakers();
    const close = inLayout<HTMLButtonElement>(el, "[role=dialog] .close")!;
    close.focus();
    const back = key(close, "Tab", { shiftKey: true });
    assert.equal(back.defaultPrevented, true, "Shift+Tab on the first stop wraps");
    const last = deepActive()!;
    const speakers = inLayout(el, "massha-speakers")!;
    assert.ok(containsDeep(speakers, last), `to the last control of the list, got ${last.localName}`);
    const forward = key(last, "Tab");
    assert.equal(forward.defaultPrevented, true, "Tab on the last stop wraps");
    assertSame(deepActive(), close);
    const middle = key(close, "Tab");
    assert.equal(middle.defaultPrevented, false, "in between the browser moves on");
  });

  it("Esc, the close button, a click outside and the event close it; the focus returns to the opener", async () => {
    for (const how of ["esc", "close", "outside", "event"] as const) {
      const { el, button } = await openSpeakers(how === "outside" ? PHONE : WIDE);
      if (how === "esc") assert.equal(key(deepActive()!, "Escape").defaultPrevented, true);
      else if (how === "close") inLayout<HTMLButtonElement>(el, "[role=dialog] .close")!.click();
      else if (how === "outside") inLayout<HTMLElement>(el, ".speakers-scrim")!.click();
      else fire(button, SPEAKERS_EVENT, {});
      await deepSettle(el);
      assertSame(inLayout(el, "[role=dialog]"), null, how);
      assert.equal(bar(el).speakersOpen, false, how);
      assertSame(deepActive(), button, `${how}: focus back`);
      assert.equal(button.getAttribute("aria-expanded"), "false", how);
      assert.equal(inLayout(el, "section.content")!.hasAttribute("inert"), false);
      document.body.innerHTML = "";
    }
  });

  it("phone: a bottom sheet over the full width with a dimmed backdrop; wide: bottom right (styles)", () => {
    const css = (MasshaPanelLayout.styles as { cssText: string }[]).map((s) => s.cssText).join("\n");
    assert.match(css, /:host\(\[mode="phone"\]\) \.speakers-scrim \{\s*background: color-mix\(in srgb, var\(--primary-background-color\) 70%, transparent\);/);
    assert.match(css, /:host\(\[mode="phone"\]\) \.speakers \{\s*grid-row: 1 \/ -1;\s*justify-self: stretch;/);
    assert.match(css, /\.speakers \{[^}]*align-self: end;\s*justify-self: end;/);
  });

  it("the speaker event stays in the layout", async () => {
    const { el } = await mountCard({}, WIDE);
    let leaked = 0;
    document.body.addEventListener(SPEAKERS_EVENT, () => leaked++);
    fire(bar(el), SPEAKERS_EVENT, { open: false });
    assert.equal(leaked, 0);
  });

  it("the speakers view is the same element in every mode", async () => {
    const { el } = await mountCard({}, PHONE);
    el.ctx.openTab("speakers");
    await deepSettle(el);
    const view = inLayout(el, ".sheet-body > massha-speakers");
    fire(bar(el), SPEAKERS_EVENT, { open: false });
    await resize(el, WIDE);
    el.ctx.openTab("speakers");
    await deepSettle(el);
    assertSame(inLayout(el, ".sheet-body > massha-speakers"), view);
  });
});

describe("play menu and hint", () => {
  it("massha-menu from the content opens the card's play menu over everything; the layout is inert", async () => {
    const { el } = await mountCard({}, WIDE);
    const item = normalizeItem(fixture<RawSearchResponse>("ma/search.json").tracks![0]!);
    fire(contentView(el)!, MENU_EVENT, { item });
    await deepSettle(el);
    const menu = $(el, "massha-play-menu") as HTMLElement & { item?: unknown };
    assert.equal(menu.item, item);
    assert.ok(layoutOf(el).hasAttribute("inert"));
    (menu as unknown as { close(): void }).close();
    await deepSettle(el);
    assert.equal(layoutOf(el).hasAttribute("inert"), false);
  });

  it("massha-open from the favorites moves to the library with the item", async () => {
    const { el } = await mountCard({}, WIDE);
    el.ctx.openTab("favorites");
    await deepSettle(el);
    const album = normalizeItem(fixture<RawSearchResponse>("ma/search.json").albums![0]!);
    fire(contentView(el)!, "massha-open", { item: album });
    await deepSettle(el);
    assert.equal(layoutOf(el).nav, "library");
    assert.equal((contentView(el) as unknown as { params: { open: { uri: string } } }).params.open.uri, album.uri);
  });

  it("ctx.notify shows the hint", async () => {
    const { el } = await mountCard({}, PHONE);
    el.ctx.notify("Hallo");
    const hint = $(el, "massha-hint") as MasshaHint;
    assert.equal(hint.visible, true);
    assert.equal(hint.text, "Hallo");
  });
});
