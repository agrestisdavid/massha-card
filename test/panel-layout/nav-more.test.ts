// Navigation: Discover, Search, Library, Favorites, Radio, Audiobooks. Radio and
// audiobooks only when Music Assistant has them (core/media-availability.ts, replaced here through
// mediaAvailabilitySource); the phone bar shows at most four entries and "More" for the rest.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import type { MediaAvailability } from "../../src/core/media-availability.ts";
import { mediaAvailabilitySource, type MasshaCard } from "../../src/massha-card.ts";
import { MasshaPanelLayout } from "../../src/panel/layout.ts";
import { containsDeep } from "../../src/panel/layout/focus.ts";
import { MORE_ICON, NAV_ICONS, PHONE_BAR_MAX, splitPhoneNav, visibleNavItems } from "../../src/panel/layout/nav.ts";
import { VIEW_TAGS } from "../../src/panel/layout/pool.ts";
import { DEFAULT_NAV_IDS, NAV_IDS } from "../../src/types.ts";
import { assertSame } from "../components/same.ts";
import { fakeHass } from "../helpers/fixtures.ts";
import { libraryHass, rows } from "../library/helpers.ts";
import type { MasshaLibrary } from "../../src/views/library.ts";
import {
  contentView,
  deepActive,
  deepSettle,
  inLayout,
  installResizeObserver,
  key,
  layoutOf,
  mountCard,
  resize,
  restoreResizeObserver,
} from "./helpers.ts";

const original = { ...mediaAvailabilitySource };
const BOTH: MediaAvailability = { radio: true, audiobooks: true };
const NONE: MediaAvailability = { radio: false, audiobooks: false };

before(installResizeObserver);
after(restoreResizeObserver);
afterEach(() => {
  document.body.innerHTML = "";
  Object.assign(mediaAvailabilitySource, original);
});

/** Replaces the availability source: `get` answers `value`, `peek` returns `peek`; emit() calls listeners. */
function availability(value: MediaAvailability, peek?: MediaAvailability) {
  const listeners = new Set<(v: MediaAvailability) => void>();
  let gets = 0;
  mediaAvailabilitySource.get = async () => {
    gets++;
    return value;
  };
  mediaAvailabilitySource.peek = () => peek;
  mediaAvailabilitySource.on = (_api, listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  return {
    listeners,
    gets: () => gets,
    emit(next: MediaAvailability) {
      for (const listener of listeners) listener(next);
    },
  };
}

const WIDE = 1400;
const PHONE = 390;
const navIds = (el: MasshaCard) => [...layoutOf(el).shadowRoot!.querySelectorAll<HTMLButtonElement>(".nav-item")].map((b) => b.id);

describe("navigation entries (pure)", () => {
  it("order Discover, Search, Library, Favorites, Radio, Audiobooks; icons", () => {
    assert.deepEqual([...NAV_IDS], [...DEFAULT_NAV_IDS, "playlists", "podcasts", "folders"]);
    assert.deepEqual(
      NAV_IDS.map((id) => NAV_ICONS[id]),
      ["mdi:compass-outline", "mdi:magnify", "mdi:bookshelf", "mdi:heart-outline", "mdi:radio", "mdi:book-open-variant", "mdi:playlist-play", "mdi:podcast", "mdi:folder-music-outline"],
    );
    assert.equal(MORE_ICON, "mdi:dots-horizontal");
    assert.deepEqual(
      ["discover", "radio", "audiobooks"].map((id) => VIEW_TAGS[id as "discover"]),
      ["massha-discover", "massha-radio", "massha-audiobooks"],
    );
  });

  it("visibleNavItems: radio and audiobooks only when available (unknown = hidden)", () => {
    assert.deepEqual(visibleNavItems(NAV_IDS, undefined), ["discover", "search", "library", "favorites", "playlists", "podcasts", "folders"]);
    assert.deepEqual(visibleNavItems(NAV_IDS, { radio: true, audiobooks: false }), ["discover", "search", "library", "favorites", "radio", "playlists", "podcasts", "folders"]);
    assert.deepEqual(visibleNavItems(["audiobooks", "search"], BOTH), ["audiobooks", "search"]);
  });

  it("splitPhoneNav: at most four in the bar, the rest behind More", () => {
    assert.equal(PHONE_BAR_MAX, 4);
    assert.deepEqual(splitPhoneNav(["discover", "search", "library", "favorites"]), { bar: ["discover", "search", "library", "favorites"], more: [] });
    assert.deepEqual(splitPhoneNav([...NAV_IDS]), { bar: ["discover", "search", "library", "favorites"], more: ["radio", "audiobooks", "playlists", "podcasts", "folders"] });
    assert.deepEqual(splitPhoneNav(["search", "radio"]), { bar: ["search", "radio"], more: [] });
  });
});

describe("opt-in playlist and podcast entries", () => {
  it("loads only the requested category, preserves the separate views and browses a playlist without a Library tab", async () => {
    availability(NONE);
    const { el, hass } = await mountCard({ tabs: ["playlists", "podcasts"], default_tab: "podcasts" }, WIDE, libraryHass());
    const current = () => contentView(el) as MasshaLibrary;
    const requested = () => hass.calls.filter(c => c.service === "get_library").map(c => c.data!.media_type);
    const shows = current();
    assert.deepEqual(navIds(el), ["nav-playlists", "nav-podcasts"]);
    assert.equal(shows.list.category, "podcast");
    assert.equal(shows.shadowRoot!.querySelector("h2")!.textContent, "Podcasts");
    assert.deepEqual(requested(), ["podcast"]);
    assert.equal(shows.shadowRoot!.querySelectorAll(".chip").length, 0);
    inLayout<HTMLElement>(el, "#nav-playlists")!.click();
    await deepSettle(el);
    const lists = current();
    assert.ok(lists !== shows);
    assert.deepEqual(requested(), ["podcast", "playlist"]);
    assert.equal(lists.shadowRoot!.querySelector("h2")!.textContent, "Wiedergabelisten");
    const playlist = rows(lists)[0]!;
    lists.shadowRoot!.querySelector("massha-media-row")!.shadowRoot!.querySelector<HTMLButtonElement>("button.main")!.click();
    await deepSettle(el);
    assert.equal(el.panelNav, "playlists");
    assert.equal(lists.detail?.target.uri, playlist.uri);
    const back = lists.shadowRoot!.querySelector<HTMLButtonElement>(".back")!;
    assert.ok(back.getAttribute("aria-label")!.includes("Wiedergabelisten"));
    back.click();
    await deepSettle(el);
    assert.equal(lists.detail, undefined);
    el.ctx.openTab("podcasts");
    await deepSettle(el);
    assertSame(current(), shows);
    assert.ok(!hass.calls.some(c => c.service === "play_media"), "navigation never starts playback");
  });

  it("reaches the optional entries through More without changing the saved category in Library", async () => {
    availability(NONE);
    const { el } = await mountCard({ tabs: [...DEFAULT_NAV_IDS, "playlists", "podcasts"], default_tab: "library" }, PHONE, libraryHass());
    const library = contentView(el) as MasshaLibrary;
    library.selectCategory("album");
    await deepSettle(el);
    inLayout<HTMLButtonElement>(el, "#nav-more")!.click();
    await deepSettle(el);
    inLayout<HTMLButtonElement>(el, "#more-podcasts")!.click();
    await deepSettle(el);
    assert.equal(el.panelNav, "podcasts");
    assert.equal((contentView(el) as MasshaLibrary).list.category, "podcast");
    assert.equal(layoutOf(el).shadowRoot!.querySelector("#nav-more")?.getAttribute("aria-label"), "Mehr, aktuell: Podcasts");
    el.ctx.openTab("library");
    await deepSettle(el);
    assertSame(contentView(el), library);
    assert.equal(library.list.category, "album");
  });
});

describe("<massha-card> media availability", () => {
  it("asks once when hass and config are there; radio and audiobooks appear when available", async () => {
    const source = availability(BOTH);
    const { el } = await mountCard({}, WIDE);
    await deepSettle(el);
    assert.equal(source.gets(), 1);
    assert.deepEqual(navIds(el), ["nav-discover", "nav-search", "nav-library", "nav-favorites", "nav-radio", "nav-audiobooks"]);
    el.hass = fakeHass({ language: "de" });
    await deepSettle(el);
    assert.equal(source.gets(), 1, "not again on hass updates");
  });

  it("nothing available: four entries; the last known value counts for the first frame", async () => {
    availability(NONE);
    const none = await mountCard({}, WIDE);
    assert.deepEqual(navIds(none.el), ["nav-discover", "nav-search", "nav-library", "nav-favorites"]);
    document.body.innerHTML = "";
    availability(NONE, { radio: true, audiobooks: false });
    mediaAvailabilitySource.get = () => new Promise<MediaAvailability>(() => {});
    const el = document.createElement("massha-card") as MasshaCard;
    el.setConfig({ type: "custom:massha-card" });
    el.hass = fakeHass({ language: "de" });
    document.body.append(el);
    await el.updateComplete;
    await layoutOf(el).updateComplete;
    assert.ok(layoutOf(el).navItems.includes("radio"), "peek: radio in the very first render");
    assert.ok(navIds(el).includes("nav-more"), "phone (unmeasured): five entries, radio behind More");
  });

  it("follows changes; an open view that goes away falls back to Discover", async () => {
    const source = availability(BOTH);
    const { el } = await mountCard({}, WIDE);
    el.ctx.openTab("radio");
    await deepSettle(el);
    assert.equal(contentView(el)!.localName, "massha-radio");
    source.emit({ radio: false, audiobooks: true });
    await deepSettle(el);
    assert.deepEqual(navIds(el), ["nav-discover", "nav-search", "nav-library", "nav-favorites", "nav-audiobooks"]);
    assert.equal(el.panelNav, "discover");
    assert.equal(contentView(el)!.localName, "massha-discover");
    el.ctx.openTab("radio");
    await deepSettle(el);
    assert.equal(el.panelNav, "discover", "an unavailable entry is not opened");
    source.emit(BOTH);
    await deepSettle(el);
    assert.equal(el.panelNav, "discover", "and it does not come back by itself");
  });

  it("default_tab radio: Discover until radio is known, then radio", async () => {
    const source = availability(NONE);
    const { el } = await mountCard({ default_tab: "radio" }, WIDE);
    assert.equal(el.panelNav, "discover");
    source.emit(BOTH);
    await deepSettle(el);
    assert.equal(el.panelNav, "radio");
    assert.equal(contentView(el)!.localName, "massha-radio");
  });

  it("stops listening when removed", async () => {
    const source = availability(BOTH);
    const { el } = await mountCard({}, WIDE);
    assert.equal(source.listeners.size, 1);
    el.remove();
    assert.equal(source.listeners.size, 0);
  });

  it("discover, radio and audiobooks views get the shared properties", async () => {
    availability(BOTH);
    const { el, hass } = await mountCard({}, WIDE);
    for (const id of ["discover", "radio", "audiobooks"] as const) {
      el.ctx.openTab(id, { x: id });
      await deepSettle(el);
      const view = contentView(el) as unknown as Record<string, unknown>;
      assert.equal((view as unknown as HTMLElement).localName, VIEW_TAGS[id]);
      assert.equal(view.hass, hass);
      assert.equal(view.ctx, el.ctx);
      assert.deepEqual(view.params, { x: id });
    }
  });
});

describe("phone navigation: four entries and More", () => {
  async function phone() {
    availability(BOTH);
    const { el } = await mountCard({}, PHONE);
    await deepSettle(el);
    return el;
  }
  const moreButton = (el: MasshaCard) => inLayout<HTMLButtonElement>(el, ".navbar #nav-more")!;

  it("the bar: Discover first, four entries, then More (a dialog button)", async () => {
    const el = await phone();
    assert.deepEqual(navIds(el), ["nav-discover", "nav-search", "nav-library", "nav-favorites", "nav-more"]);
    const more = moreButton(el);
    assert.equal(more.textContent!.trim(), "Mehr");
    assert.equal(more.querySelector("ha-icon")!.getAttribute("icon"), MORE_ICON);
    assert.equal(more.getAttribute("aria-haspopup"), "dialog");
    assert.equal(more.getAttribute("aria-expanded"), "false");
    assert.equal(more.hasAttribute("aria-label"), false);
  });

  it("wide shows every entry in the column, no More", async () => {
    availability(BOTH);
    const { el } = await mountCard({}, WIDE);
    assert.deepEqual(navIds(el), ["nav-discover", "nav-search", "nav-library", "nav-favorites", "nav-radio", "nav-audiobooks"]);
  });

  it("More opens a modal sheet with the rest; the focus goes to its first entry; the rest is inert", async () => {
    const el = await phone();
    const more = moreButton(el);
    more.focus();
    more.click();
    await deepSettle(el);
    const sheet = inLayout(el, ".more[role=dialog]")!;
    assert.equal(sheet.getAttribute("aria-modal"), "true");
    assert.equal(inLayout(el, "#more-title")!.textContent!.trim(), "Mehr");
    assert.deepEqual(
      [...sheet.querySelectorAll(".more-item")].map((b) => b.textContent!.trim()),
      ["Radio", "Hörbücher"],
    );
    assertSame(deepActive(), inLayout(el, "#more-radio"));
    assert.equal(more.getAttribute("aria-expanded"), "true");
    for (const sel of [".top", "section.content", "massha-player-bar", ".navbar"]) {
      assert.ok(inLayout(el, sel)!.hasAttribute("inert"), `${sel} inert`);
    }
  });

  it("choosing an entry shows its view, closes the sheet and moves the focus to the content", async () => {
    const el = await phone();
    moreButton(el).click();
    await deepSettle(el);
    inLayout<HTMLButtonElement>(el, "#more-audiobooks")!.click();
    await deepSettle(el);
    assertSame(inLayout(el, ".more"), null);
    assert.equal(contentView(el)!.localName, "massha-audiobooks");
    assert.ok(containsDeep(inLayout(el, "section.content")!, deepActive()), "focus in the content area");
    const more = moreButton(el);
    assert.ok(more.hasAttribute("current"), "More shows that the view is behind it");
    assert.equal(more.getAttribute("aria-label"), "Mehr, aktuell: Hörbücher");
    more.click();
    await deepSettle(el);
    assert.equal(inLayout(el, "#more-audiobooks")!.getAttribute("aria-current"), "page");
  });

  it("Esc, the close button and a click outside close it; the focus returns to More", async () => {
    for (const how of ["esc", "close", "outside"] as const) {
      const el = await phone();
      const more = moreButton(el);
      more.focus();
      more.click();
      await deepSettle(el);
      if (how === "esc") assert.equal(key(deepActive()!, "Escape").defaultPrevented, true);
      else if (how === "close") inLayout<HTMLButtonElement>(el, ".more .close")!.click();
      else inLayout<HTMLElement>(el, ".more-scrim")!.click();
      await deepSettle(el);
      assertSame(inLayout(el, ".more"), null, how);
      assertSame(deepActive(), moreButton(el), `${how}: focus back`);
      assert.equal(moreButton(el).getAttribute("aria-expanded"), "false");
      document.body.innerHTML = "";
    }
  });

  it("Tab stays inside the sheet", async () => {
    const el = await phone();
    moreButton(el).click();
    await deepSettle(el);
    const close = inLayout<HTMLButtonElement>(el, ".more .close")!;
    close.focus();
    assert.equal(key(close, "Tab", { shiftKey: true }).defaultPrevented, true);
    assertSame(deepActive(), inLayout(el, "#more-audiobooks"));
    assert.equal(key(deepActive()!, "Tab").defaultPrevented, true);
    assertSame(deepActive(), close);
  });

  it("the sheet closes when the card leaves the phone layout", async () => {
    const el = await phone();
    moreButton(el).click();
    await deepSettle(el);
    await resize(el, WIDE);
    assertSame(inLayout(el, ".more"), null);
    assert.equal(layoutOf(el).hasAttribute("inert"), false);
  });

  it("styles: bottom sheet with a dimmed backdrop; More tinted while its view is shown", () => {
    const css = (MasshaPanelLayout.styles as { cssText: string }[]).map((s) => s.cssText).join("\n");
    assert.match(css, /\.more-scrim \{[^}]*background: color-mix\(in srgb, var\(--primary-background-color\) 70%, transparent\);/);
    assert.match(css, /\.more \{[^}]*grid-row: 1 \/ -1;[^}]*align-self: end;/);
    assert.match(css, /\.nav-item\.more-btn\[current\] ha-icon \{\s*color: var\(--primary-color\);/);
    assert.match(css, /\.more-item \{[^}]*min-height: 52px;/);
  });
});
