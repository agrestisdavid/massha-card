// Theme-derived colors: one surface variable, rails from the text color, no text in
// --primary-color, and the contrast these rules give in every preview theme (dev/themes.js),
// including the flat test themes (secondary background = card color, weak divider,
// light accent with white text on it).
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import { cssOf, rules } from "./css.ts";
import { MasshaChipRow } from "../../src/components/chip-row.ts";
import { MasshaCover } from "../../src/components/cover.ts";
import { MasshaHint } from "../../src/components/hint.ts";
import { MasshaMediaRow } from "../../src/components/media-row.ts";
import { MasshaPlayMenu } from "../../src/components/play-menu.ts";
import { MasshaSlider } from "../../src/components/slider.ts";
import { CHIP_TINT_PCT, RAIL_TEXT_PCT, SURFACE_TEXT_PCT, TAB_TINT_PCT, chipStyles } from "../../src/components/styles.ts";
import { MasshaCard } from "../../src/massha-card.ts";
import { MasshaFavorites } from "../../src/views/favorites.ts";
import { MasshaMediaTile } from "../../src/components/media-tile.ts";
import { MasshaPanelLayout } from "../../src/panel/layout.ts";
import { MasshaNowPlayingFull } from "../../src/panel/now-playing-full.ts";
import { MasshaPlayerBar } from "../../src/panel/player-bar.ts";
import { MasshaQueue } from "../../src/panel/queue.ts";
import { MasshaLibrary } from "../../src/views/library.ts";
import { MasshaSearch } from "../../src/views/search.ts";
import { MasshaSpeakers } from "../../src/views/speakers.ts";
import { fromVars, themeContrast } from "./contrast.ts";

const ROOT = join(import.meta.dirname, "..", "..");
// dev/themes.js is plain JavaScript (preview only); typed here by hand.
const themesModule = "../../dev/themes.js";
const { THEMES } = (await import(themesModule)) as { THEMES: Record<string, { label: string; darkMode: boolean; vars: Record<string, string> }> };

const ELEMENTS = {
  card: MasshaCard,
  "now-playing-full": MasshaNowPlayingFull,
  search: MasshaSearch,
  library: MasshaLibrary,
  speakers: MasshaSpeakers,
  "media-row": MasshaMediaRow,
  "play-menu": MasshaPlayMenu,
  hint: MasshaHint,
  slider: MasshaSlider,
  cover: MasshaCover,
  "chip-row": MasshaChipRow,
  "panel-layout": MasshaPanelLayout,
  "player-bar": MasshaPlayerBar,
  favorites: MasshaFavorites,
  "fav-tile": MasshaMediaTile,
  queue: MasshaQueue,
};

/** Selectors of rules that set `color: var(--primary-color)` (not background, outline, …). */
function accentColorSelectors(css: string): string[] {
  const found: string[] = [];
  const rule = /([^{}]+)\{([^{}]*)\}/g;
  for (const match of css.matchAll(rule)) {
    const body = match[2]!;
    if (/(^|[;\s])color:\s*var\(--primary-color\)/.test(body)) {
      for (const sel of match[1]!.split(",")) found.push(sel.trim().replace(/\s+/g, " "));
    }
  }
  return found;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : path.endsWith(".ts") ? [path] : [];
  });
}

describe("theme colors: surface, rails, text", () => {
  it("--massha-surface is defined once on the card from secondary background and text color", () => {
    const css = cssOf(MasshaCard.styles);
    assert.match(
      css,
      new RegExp(
        `--massha-surface: color-mix\\(in srgb, var\\(--secondary-background-color\\), var\\(--primary-text-color\\) ${SURFACE_TEXT_PCT}%\\);`,
      ),
    );
  });

  it("no surface uses --secondary-background-color directly any more", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(join(ROOT, "src"))) {
      const rel = relative(ROOT, file).replaceAll("\\", "/");
      if (rel === "src/components/styles.ts") continue; // the definition and its fallback
      const text = readFileSync(file, "utf8");
      if (text.includes("--secondary-background-color")) offenders.push(rel);
    }
    assert.deepEqual(offenders, []);
  });

  it("rails (slider, progress strips) use the text color at 16 %, never the weak divider color", () => {
    const rail = `color-mix(in srgb, var(--primary-text-color) ${RAIL_TEXT_PCT}%, transparent)`;
    assert.ok(cssOf(MasshaSlider.styles).includes(`.track {`) && cssOf(MasshaSlider.styles).includes(rail), "slider");
    assert.ok(cssOf(MasshaNowPlayingFull.styles).includes(rail), "full-card player");
    assert.ok(cssOf(MasshaPlayerBar.styles).includes(rail), "player bar");
    for (const [name, el] of Object.entries(ELEMENTS)) {
      assert.doesNotMatch(cssOf(el.styles), /\.(track|strip|bar) \{[^}]*background: var\(--divider-color\)/, name);
    }
  });

  it("text never takes --primary-color: only icons and markers do", () => {
    const allowed = [
      /ha-icon$/,
      /\.lead$/,
      /\.check$/,
      /^\.icon-btn/,
      /^\.fav\.done$/,
      /^\.row\.selected \.icon$/,
      /^\.trigger\.playing \.lead$/,
    ];
    const offenders: string[] = [];
    for (const [name, el] of Object.entries(ELEMENTS)) {
      for (const sel of accentColorSelectors(cssOf(el.styles))) {
        if (!allowed.some((re) => re.test(sel))) offenders.push(`${name}: ${sel}`);
      }
    }
    assert.deepEqual(offenders, []);
  });

  it("pressed chips are tinted and keep the text color; the active navigation label too", () => {
    const chips = cssOf(chipStyles);
    assert.match(
      chips,
      new RegExp(`\\.chip\\[aria-pressed="true"\\] \\.chip-pill \\{[^}]*${CHIP_TINT_PCT}%[^}]*color: var\\(--primary-text-color\\);`),
    );
    const layout = cssOf(MasshaPanelLayout.styles);
    assert.match(layout, /\.nav-item:hover,\s*\.nav-item\[aria-current="page"\] \{\s*color: var\(--primary-text-color\);/);
    assert.match(layout, new RegExp(`\\.nav-item\\[aria-current="page"\\] \\.ind::before \\{\\s*background: color-mix\\(in srgb, var\\(--primary-color\\) ${TAB_TINT_PCT}%, transparent\\);`));
    assert.match(layout, /\.nav-item\[aria-current="page"\] ha-icon \{\s*color: var\(--primary-color\);/);
  });
});

/** Rules (selector, body) of an element's styles. */
describe("theme colors: accent surfaces and focus", () => {
  it("labelled buttons never put --text-primary-color on --primary-color; only the round play button is filled", () => {
    const offenders: string[] = [];
    for (const [name, el] of Object.entries(ELEMENTS)) {
      for (const { selector, body } of rules(cssOf(el.styles))) {
        if (!/var\(--text-primary-color\)/.test(body)) continue;
        if (/^\.icon-btn\.accent$/.test(selector)) continue;
        offenders.push(`${name}: ${selector}`);
      }
    }
    assert.deepEqual(offenders, [], "only .icon-btn.accent (the play button without text) may use --text-primary-color");
    // The labelled ones are tinted like pressed chips: "Play" pill, slider bubble, switch knob.
    const library = cssOf(MasshaLibrary.styles);
    assert.match(library, new RegExp(`\\.pill\\.primary \\{[^}]*${CHIP_TINT_PCT}%[^}]*color: var\\(--primary-text-color\\);`));
    assert.match(library, /\.pill\.primary ha-icon \{\s*color: var\(--primary-color\);/);
    assert.match(cssOf(MasshaSlider.styles), new RegExp(`\\.bubble \\{[^}]*${CHIP_TINT_PCT}%[^}]*color: var\\(--primary-text-color\\);`));
    assert.doesNotMatch(cssOf(MasshaSearch.styles), /\.knob \{[^}]*--text-primary-color/);
    for (const [name, el] of Object.entries(ELEMENTS)) {
      for (const { selector, body } of rules(cssOf(el.styles))) {
        if (/^\.icon-btn\.accent/.test(selector)) continue;
        assert.doesNotMatch(body, /background: var\(--primary-color\)[^;]*;[\s\S]*color: var\(--text-primary-color\)/, `${name}: ${selector}`);
      }
    }
  });

  it("every keyboard focus ring adds a ring in --primary-text-color to the accent", () => {
    const offenders: string[] = [];
    let checked = 0;
    for (const [name, el] of Object.entries(ELEMENTS)) {
      for (const { selector, body } of rules(cssOf(el.styles))) {
        if (!/:focus-(visible|within)/.test(selector)) continue;
        if (!/outline: 2px solid var\(--primary-color\)/.test(body)) continue;
        checked += 1;
        if (!/box-shadow:[^;]*var\(--primary-text-color\)/.test(body)) offenders.push(`${name}: ${selector}`);
      }
    }
    assert.deepEqual(offenders, []);
    assert.ok(checked >= 20, `rings found: ${checked}`);
    // No accent-only bar or ring is left (the options of menus had a 3 px accent bar).
    for (const [name, el] of Object.entries(ELEMENTS)) {
      assert.doesNotMatch(cssOf(el.styles), /box-shadow: inset 3px 0 0 var\(--primary-color\)/, name);
    }
  });

  it("pressed chips and pressed text toggles carry a second cue besides the tint", () => {
    assert.match(cssOf(chipStyles), /\.chip\[aria-pressed="true"\] \.chip-pill \{[^}]*box-shadow: inset 0 0 0 1\.5px var\(--primary-text-color\);/);
    assert.match(cssOf(MasshaSpeakers.styles), /\.act\[aria-pressed="true"\] \{[^}]*box-shadow: inset 0 0 0 1\.5px var\(--primary-text-color\);/);
    // The switch: outlined track and small knob when off, larger knob in the text color when on.
    const search = cssOf(MasshaSearch.styles);
    assert.match(search, /\.switch \{[^}]*border: 2px solid var\(--secondary-text-color\);/);
    assert.match(search, /\.lib\[aria-checked="true"\] \.knob \{[^}]*width: 12px;[^}]*background: var\(--primary-text-color\);/);
  });

  it("secondary text sits on the card, not on the surface: menus, fields, badges", () => {
    const layout = cssOf(MasshaPanelLayout.styles);
    assert.match(layout, /\.menu-surface \{[^}]*background: var\(--ha-card-background, var\(--card-background-color\)\);/, "speaker panel");
    for (const el of [MasshaSearch, MasshaLibrary]) {
      assert.match(cssOf(el.styles), /\.field \{[^}]*background: var\(--ha-card-background, var\(--card-background-color\)\);/);
      assert.match(cssOf(el.styles), /\.field input \{[^}]*font-size: 1rem;/, "16 px: iOS does not zoom");
    }
    assert.doesNotMatch(cssOf(MasshaSpeakers.styles), /\.badge \{[^}]*background/);
    // Focused options show the rings instead of a tint below their secondary text.
    for (const el of [MasshaPanelLayout, MasshaPlayMenu, MasshaLibrary]) {
      for (const { selector, body } of rules(cssOf(el.styles))) {
        if (/:focus-visible/.test(selector) && /option|action|menu-item/.test(selector)) assert.doesNotMatch(body, /background:/, selector);
      }
    }
  });
});

describe("theme colors: contrast in the preview themes", () => {
  const shares = { surfaceText: SURFACE_TEXT_PCT, railText: RAIL_TEXT_PCT, chipTint: CHIP_TINT_PCT, tabTint: TAB_TINT_PCT };
  const themes = Object.entries(THEMES);

  it("covers the flat test themes", () => {
    const keys = themes.map(([key]) => key);
    assert.ok(keys.includes("flat-light") && keys.includes("flat-dark"));
    for (const key of ["flat-light", "flat-dark"]) {
      const vars = THEMES[key]!.vars;
      assert.equal(vars["--secondary-background-color"], vars["--card-background-color"], `${key}: surface = card`);
    }
  });

  for (const [key, theme] of themes) {
    it(`${key}: text on surfaces, chips and the tab ≥ 4.5:1; surfaces and rails visible`, () => {
      const c = themeContrast(fromVars(theme.vars), shares);
      assert.ok(c.primaryTextOnSurface >= 4.5, `text on surface ${c.primaryTextOnSurface}`);
      assert.ok(c.chipTextOnTint >= 4.5, `pressed chip text ${c.chipTextOnTint}`);
      assert.ok(c.tabLabelOnPill >= 4.5, `tab label ${c.tabLabelOnPill}`);
      assert.ok(c.surfaceToCard >= 1.1, `surface vs card ${c.surfaceToCard}`);
      assert.ok(c.surfaceToCard > c.oldSurfaceToCard, "the surface stands out more than the plain secondary background");
      assert.ok(c.railToCard >= 1.25, `rail vs card ${c.railToCard}`);
      // The text-color ring of the focus indicator stands out in every theme.
      assert.ok(c.focusTextRingToCard >= 3, `focus ring ${c.focusTextRingToCard}`);
      // The ring of a pressed chip against its tint.
      assert.ok(c.pressedRingOnTint >= 3, `pressed ring ${c.pressedRingOnTint}`);
    });
  }

  // Unchanged secondary text on what it now sits on, ≥ 4.5:1 in the HA default themes. The
  // other themes are accepted as they are.
  for (const key of ["light", "dark"]) {
    it(`${key}: secondary text on the card and on the selected speaker row ≥ 4.5:1`, () => {
      const c = themeContrast(fromVars(THEMES[key]!.vars), shares);
      assert.ok(c.secondaryTextOnCard >= 4.5, `on card ${c.secondaryTextOnCard}`);
      assert.ok(c.secondaryTextOnSelectedRow >= 4.5, `on selected row ${c.secondaryTextOnSelectedRow}`);
      if (key === "light") assert.ok(c.secondaryTextOnSurface < 4.5, "the surface would not do (why fields and menus left it)");
    });
  }
});
