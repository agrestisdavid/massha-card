// Layout and color rules of <massha-favorites> and <massha-media-tile>.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { cssOf, rules } from "../components/css.ts";
import { MasshaFavorites } from "../../src/views/favorites.ts";
import { MasshaMediaTile } from "../../src/components/media-tile.ts";

const ROOT = join(import.meta.dirname, "..", "..");

const ELEMENTS = { favorites: cssOf(MasshaFavorites.styles), tile: cssOf(MasshaMediaTile.styles) };

describe("favorites: layout", () => {
  it("tiles grow with the column between 120 and 160 px; the cover fills the tile", () => {
    assert.match(ELEMENTS.favorites, /--massha-tile-size: clamp\(120px, 15cqi, 160px\);/);
    assert.match(ELEMENTS.tile, /width: var\(--massha-tile-size, 140px\);/);
    assert.match(ELEMENTS.tile, /--massha-cover-size: calc\(var\(--massha-tile-size, 140px\) - 12px\);/);
  });

  it("a tile row scrolls sideways; the track list takes two columns on wide views", () => {
    // No visible scrollbar; arrow buttons only for a fine pointer that can hover.
    // The rules are shared with the shelf views (components/scroll-row.ts, test/components/scroll-row.test.ts).
    assert.match(ELEMENTS.favorites, /\.scroll-x \{[^}]*overflow-x: auto;[^}]*scrollbar-width: none;/);
    assert.match(ELEMENTS.favorites, /\.scroll-x::-webkit-scrollbar \{\s*display: none;/);
    assert.match(ELEMENTS.favorites, /\.tiles \{\s*display: flex;/);
    assert.match(ELEMENTS.favorites, /\.scroll-btn \{[^}]*display: none;[^}]*width: 40px;\s*height: 40px;/);
    assert.match(
      ELEMENTS.favorites,
      /@media \(hover: hover\) and \(pointer: fine\) \{\s*\.scroll-row:hover \.scroll-btn \{\s*display: flex;\s*\}\s*\.scroll-row\[at-start\] \.scroll-btn\.prev,\s*\.scroll-row\[at-end\] \.scroll-btn\.next \{\s*display: none;/,
    );
    assert.match(ELEMENTS.favorites, /@container fav \(min-width: 860px\) \{\s*\.list \{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
  });

  it("names and subtitles of tiles end with an ellipsis; touch targets are 40 px", () => {
    assert.match(ELEMENTS.tile, /\.name,\s*\.sub \{[^}]*text-overflow: ellipsis;/);
    assert.match(ELEMENTS.favorites, /\.show-all \{[^}]*height: 40px;/);
  });

  it("skeletons pulse only without prefers-reduced-motion", () => {
    assert.match(ELEMENTS.favorites, /@media \(prefers-reduced-motion: no-preference\) \{\s*\.sk-tile \{\s*animation:/);
    assert.doesNotMatch(ELEMENTS.favorites.replace(/@media \(prefers-reduced-motion: no-preference\) \{[^@]*?\}\s*\}/g, ""), /\.sk-tile \{[^}]*animation:/);
  });
});

describe("favorites: theme colors", () => {
  it("text never takes --primary-color", () => {
    const allowed = [/ha-icon$/, /^\.icon-btn/, /^\.text-btn/];
    for (const [name, css] of Object.entries(ELEMENTS)) {
      const offenders = rules(css)
        .filter((r) => /(^|[;\s])color:\s*var\(--primary-color\)/.test(r.body))
        .flatMap((r) => r.selector.split(",").map((s) => s.trim()))
        .filter((sel) => !allowed.some((re) => re.test(sel)));
      assert.deepEqual(offenders, [], name);
    }
  });

  it("no filled accent with --text-primary-color besides the round play button", () => {
    for (const [name, css] of Object.entries(ELEMENTS)) {
      const offenders = rules(css).filter((r) => /var\(--text-primary-color\)/.test(r.body) && !/^\.icon-btn\.accent/.test(r.selector));
      assert.deepEqual(offenders.map((r) => r.selector), [], name);
    }
  });

  it("every focus ring carries the text-color ring; tiles show it inside", () => {
    for (const [name, css] of Object.entries(ELEMENTS)) {
      for (const { selector, body } of rules(css)) {
        if (!/:focus-visible/.test(selector) || !/outline: 2px solid var\(--primary-color\)/.test(body)) continue;
        assert.match(body, /box-shadow:[^;]*var\(--primary-text-color\)/, `${name}: ${selector}`);
      }
    }
    assert.match(ELEMENTS.tile, /\.main:focus-visible \{[^}]*outline-offset: -2px;[^}]*box-shadow: inset/);
  });

  it("no fixed colors and no --secondary-background-color in the sources", () => {
    for (const file of ["src/views/favorites.ts", "src/views/favorites/styles.ts", "src/components/media-tile.ts", "src/views/favorites/model.ts"]) {
      const text = readFileSync(join(ROOT, file), "utf8");
      assert.doesNotMatch(text, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i, file);
      assert.doesNotMatch(text, /--secondary-background-color/, file);
    }
  });
});
