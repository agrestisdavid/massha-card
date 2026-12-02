// Sideways rows without a visible scrollbar: one shared template and style
// (src/components/scroll-row.ts) for the favorites and the shelf views (discover, radio,
// audiobooks); arrows for the mouse, the ends follow the scroll position.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { CSSResult, CSSResultGroup } from "lit";
import { scrollRowStyles } from "../../src/components/scroll-row.ts";
import { MasshaAudiobooks } from "../../src/views/audiobooks.ts";
import { MasshaDiscover } from "../../src/views/discover.ts";
import { MasshaFavorites } from "../../src/views/favorites.ts";
import { MasshaRadio } from "../../src/views/radio.ts";
import { idle, mountView, shelf } from "../discover/helpers.ts";

afterEach(() => {
  document.body.innerHTML = "";
});

const flat = (styles: CSSResultGroup | undefined): CSSResult[] => ([styles] as unknown[]).flat(10).filter(Boolean) as CSSResult[];
const text = (styles: CSSResultGroup | undefined) =>
  flat(styles)
    .map((s) => s.cssText)
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "");
const SHARED = scrollRowStyles.cssText.replace(/\/\*[\s\S]*?\*\//g, "");

describe("scroll row: style", () => {
  it("scrolls sideways without a native scrollbar", () => {
    assert.match(SHARED, /\.scroll-x \{[^}]*overflow-x: auto;[^}]*overscroll-behavior-x: contain;[^}]*scrollbar-width: none;/);
    assert.match(SHARED, /\.scroll-x::-webkit-scrollbar \{\s*display: none;/);
    assert.match(SHARED, /\.scroll-x > \* \{\s*scroll-snap-align: start;/);
  });

  it("arrows: 40 px, hidden by default, only for a fine pointer that hovers, only towards more items", () => {
    assert.match(SHARED, /\.scroll-btn \{[^}]*display: none;[^}]*width: 40px;\s*height: 40px;/);
    assert.match(
      SHARED,
      /@media \(hover: hover\) and \(pointer: fine\) \{\s*\.scroll-row:hover \.scroll-btn \{\s*display: flex;\s*\}\s*\.scroll-row\[at-start\] \.scroll-btn\.prev,\s*\.scroll-row\[at-end\] \.scroll-btn\.next \{\s*display: none;/,
    );
    assert.match(SHARED, /\.scroll-row\.tile-row \.scroll-btn \{\s*top: calc\(var\(--massha-tile-size, 140px\) \/ 2 - 20px\);/, "centered on the covers");
  });

  it("favorites and the shelf views use the very same style, and none shows a scrollbar of its own", () => {
    for (const view of [MasshaFavorites, MasshaDiscover, MasshaRadio, MasshaAudiobooks]) {
      assert.ok(flat(view.styles).includes(scrollRowStyles), view.name);
      const own = text(view.styles).replace(SHARED, "");
      assert.doesNotMatch(own, /scrollbar-width: (thin|auto)|scrollbar-color/, `${view.name}: no visible scrollbar`);
      assert.doesNotMatch(own, /\.scroll-btn \{/, `${view.name}: no second copy of the arrows`);
    }
  });
});

describe("scroll row: discover shelves", () => {
  it("tile and track rows are scroll rows with two mouse-only arrows", async () => {
    const m = await mountView<MasshaDiscover & { updateComplete: Promise<boolean> }>("massha-discover");
    for (const [id, kind, list] of [
      ["recent", "tile-row", "tiles"],
      ["most_played", "track-row", "tracks"],
    ] as const) {
      const wrap = shelf(m.el, id).querySelector<HTMLElement>(".scroll-row")!;
      assert.ok(wrap, id);
      assert.ok(wrap.classList.contains(kind), `${id}: ${kind}`);
      const row = wrap.querySelector<HTMLElement>(".scroll-x")!;
      assert.ok(row.classList.contains(list), `${id}: the row itself scrolls`);
      assert.equal(row.getAttribute("role"), "list");
      const buttons = [...wrap.querySelectorAll<HTMLButtonElement>(":scope > .scroll-btn")];
      assert.deepEqual(
        buttons.map((b) => [b.classList.contains("prev") ? "prev" : "next", b.getAttribute("tabindex"), b.getAttribute("aria-hidden")]),
        [
          ["prev", "-1", "true"],
          ["next", "-1", "true"],
        ],
      );
      assert.ok(wrap.hasAttribute("at-start"));
    }
  });

  it("the arrows scroll by about one row width; the ends follow the scroll position", async (t) => {
    const m = await mountView<MasshaDiscover & { updateComplete: Promise<boolean> }>("massha-discover");
    const wrap = shelf(m.el, "added").querySelector<HTMLElement>(".scroll-row")!;
    const row = wrap.querySelector<HTMLElement>(".scroll-x")!;
    const [prev, next] = [...wrap.querySelectorAll<HTMLButtonElement>(".scroll-btn")];
    const scrolls: ScrollToOptions[] = [];
    t.mock.method(row, "scrollBy", (options: ScrollToOptions) => scrolls.push(options));
    Object.defineProperty(row, "clientWidth", { value: 500, configurable: true });
    next!.click();
    prev!.click();
    assert.deepEqual(
      scrolls.map((s) => s.left),
      [400, -400],
    );
    Object.defineProperty(row, "scrollWidth", { value: 1200, configurable: true });
    row.scrollLeft = 200;
    row.dispatchEvent(new Event("scroll"));
    assert.equal(wrap.hasAttribute("at-start"), false);
    assert.equal(wrap.hasAttribute("at-end"), false);
    row.scrollLeft = 700;
    row.dispatchEvent(new Event("scroll"));
    assert.ok(wrap.hasAttribute("at-end"));
    // A pointer entering the row updates the ends too (items may have arrived meanwhile).
    row.scrollLeft = 0;
    wrap.dispatchEvent(new Event("pointerenter"));
    assert.ok(wrap.hasAttribute("at-start"));
    assert.equal(wrap.hasAttribute("at-end"), false);
    await idle(m.el);
  });
});
