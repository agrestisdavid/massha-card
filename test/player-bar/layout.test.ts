// Layout and color rules of <massha-player-bar>: drop order at narrow widths (container queries;
// happy-dom does not evaluate them, so the CSS is checked here and the real browser result in
// test/player-bar/fixtures/measurements.json, written by tools/check-browser.mjs with
// long speaker names), the mini variant and theme colors. The shared helpers are
// tested in test/now-playing-full/logic.test.ts.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { cssOf, rules } from "../components/css.ts";
import { MasshaPlayerBar } from "../../src/panel/player-bar.ts";
import { BAR_DROP, MINI_PLAYER_HEIGHT_PX, PLAYER_BAR_HEIGHT_PX } from "../../src/panel/player-bar/logic.ts";

const ROOT = join(import.meta.dirname, "..", "..");

/** Body of the container query "narrower than px" (rules inside it, braces balanced). */
function containerBlock(css: string, px: number): string {
  const head = `@container pbar (max-width: ${px - 0.02}px)`;
  const start = css.indexOf(head);
  assert.ok(start >= 0, `missing ${head}`);
  let depth = 0;
  for (let i = css.indexOf("{", start); i < css.length; i++) {
    if (css[i] === "{") depth += 1;
    else if (css[i] === "}" && --depth === 0) return css.slice(start, i + 1);
  }
  throw new Error("unbalanced");
}

const css = cssOf(MasshaPlayerBar.styles);

describe("player bar layout: drop order", () => {
  it("times go first, then shuffle/repeat, then the volume slider (within the wide layout widths)", () => {
    assert.ok(BAR_DROP.times > BAR_DROP.modes && BAR_DROP.modes > BAR_DROP.volume);
    assert.ok(BAR_DROP.volume >= 720 && BAR_DROP.times <= 1200, "steps lie inside the wide layout widths (from 720 px)");
  });

  it("container queries on the bar hide exactly these parts", () => {
    assert.match(css, /\.wrap \{[^}]*container: pbar \/ inline-size;/);
    assert.match(containerBlock(css, BAR_DROP.times), /\.time \{\s*display: none;/);
    assert.match(containerBlock(css, BAR_DROP.modes), /\.shuffle,\s*\.repeat \{\s*display: none;/);
    const volume = containerBlock(css, BAR_DROP.volume);
    assert.match(volume, /\.vol-inline \{\s*display: none;/);
    assert.match(volume, /\.vol-compact \{\s*display: flex;/);
    // Outside the queries the compact volume is hidden and the times shown.
    const outside = css.slice(0, css.indexOf("@container"));
    assert.match(outside, /\.vol-compact \{[^}]*display: none;/);
    assert.doesNotMatch(outside, /\.time \{[^}]*display: none/);
  });

  it("the speaker name shortens with an ellipsis; the bar has one fixed height of 72–88 px", () => {
    assert.match(css, /\.pname \{[^}]*min-width: 0;[^}]*text-overflow: ellipsis;[^}]*white-space: nowrap;/);
    assert.match(css, /\.speaker \{[^}]*flex: 0 1 auto;[^}]*min-width: 40px;/);
    assert.ok(PLAYER_BAR_HEIGHT_PX >= 72 && PLAYER_BAR_HEIGHT_PX <= 88);
    assert.match(css, new RegExp(`\\.bar \\{[^}]*height: ${PLAYER_BAR_HEIGHT_PX}px;`));
  });

  it("the speaker name comes before the volume slider: the slider narrows with the bar first", () => {
    assert.match(css, /--pbar-volume: clamp\(88px, 9cqi, 160px\);/);
    assert.match(css, /--pbar-center: clamp\(13\.5rem, 30cqi, 40rem\);/);
    assert.match(css, /--pbar-speaker-min: 8rem;/);
    // Tablet width (volume as an icon): the name gives way to the title at 10rem.
    assert.match(containerBlock(css, BAR_DROP.volume), /\.bar \.speaker \{\s*max-width: 10rem;/);
  });

  it("measured in Chrome at 720–1920 px: drop order kept, nothing spills", () => {
    const file = join(ROOT, "test", "player-bar", "fixtures", "measurements.json");
    type M = {
      barHeight: number;
      times: boolean;
      shuffle: boolean;
      repeat: boolean;
      volumeSlider: boolean;
      volumeIcon: boolean;
      overflow: string[];
      speakerNameCut: boolean | null;
      titleCut: boolean | null;
    };
    const measure = JSON.parse(readFileSync(file, "utf8")) as Record<string, { plain: M }>;
    const widths = Object.keys(measure).map(Number).sort((a, b) => a - b);
    assert.deepEqual(widths, [720, 800, 1024, 1366, 1920]);
    for (const width of widths) {
      const variants = measure[String(width)]!;
      assert.deepEqual(Object.keys(variants), ["plain"]);
      const m = variants.plain;
      const at = `${width}px`;
      assert.equal(m.barHeight, PLAYER_BAR_HEIGHT_PX, at);
      assert.deepEqual(m.overflow, [], `${at}: content spills`);
      assert.equal(m.times, width >= BAR_DROP.times, `${at}: times`);
      assert.equal(m.shuffle, width >= BAR_DROP.modes, `${at}: shuffle`);
      assert.equal(m.repeat, width >= BAR_DROP.modes, `${at}: repeat`);
      assert.equal(m.volumeSlider, width >= BAR_DROP.volume, `${at}: volume slider`);
      assert.equal(m.volumeIcon, width < BAR_DROP.volume, `${at}: volume icon`);
      assert.equal(m.titleCut, false, `${at}: title cut`);
      if (width >= 1024) assert.equal(m.speakerNameCut, false, `${at}: long speaker name cut`);
    }
  });
});

describe("player bar: mini variant", () => {
  it("one row of MINI_PLAYER_HEIGHT_PX (64 px) with a 44 px cover and a thin line on top", () => {
    assert.equal(MINI_PLAYER_HEIGHT_PX, 64);
    assert.match(css, new RegExp(`\\.mini \\{[^}]*height: ${MINI_PLAYER_HEIGHT_PX}px;`));
    assert.match(css, /\.mini \.open \{[^}]*--massha-cover-size: 44px;/);
    assert.match(css, /\.line \{[^}]*position: absolute;[^}]*top: 0;[^}]*height: 2px;[^}]*pointer-events: none;/);
    assert.match(css, /\.line-fill \{[^}]*background: var\(--primary-color\);/);
  });

  it("touch targets: play, next and the speaker icon are 44 px", () => {
    assert.match(css, /\.mini \.icon-btn\.main \{[^}]*width: 44px;[^}]*height: 44px;/);
    assert.match(css, /\.mini \.next \{[^}]*width: 44px;[^}]*height: 44px;/);
    assert.match(css, /\.mini \.speaker\.icon-only \{[^}]*width: 44px;[^}]*min-height: 44px;/);
  });
});

describe("player bar: theme colors", () => {
  it("text never takes --primary-color (only icons and markers)", () => {
    const allowed = [/ha-icon$/, /\.lead$/, /^\.icon-btn/, /^\.fav\.done$/];
    const offenders = rules(css)
      .filter((r) => /(^|[;\s])color:\s*var\(--primary-color\)/.test(r.body))
      .flatMap((r) => r.selector.split(",").map((s) => s.trim()))
      .filter((sel) => !allowed.some((re) => re.test(sel)));
    assert.deepEqual(offenders, []);
  });

  it("only the round play button is filled with the accent", () => {
    const offenders = rules(css)
      .filter((r) => /var\(--text-primary-color\)/.test(r.body) && !/^\.icon-btn\.accent/.test(r.selector))
      .map((r) => r.selector);
    assert.deepEqual(offenders, []);
  });

  it("every focus ring carries the text-color ring", () => {
    let checked = 0;
    for (const { selector, body } of rules(css)) {
      if (!/:focus-visible/.test(selector) || !/outline: 2px solid var\(--primary-color\)/.test(body)) continue;
      checked += 1;
      assert.match(body, /box-shadow:[^;]*var\(--primary-text-color\)/, selector);
    }
    assert.ok(checked >= 3, `rings: ${checked}`);
  });

  it("no fixed colors and no --secondary-background-color in the bar sources", () => {
    for (const file of ["src/panel/player-bar.ts", "src/panel/player-bar/styles.ts", "src/panel/player-bar/logic.ts"]) {
      const text = readFileSync(join(ROOT, file), "utf8");
      assert.doesNotMatch(text, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i, file);
      assert.doesNotMatch(text, /--secondary-background-color/, file);
    }
  });

  it("reduced motion: the chevron does not turn animated", () => {
    assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.chevron \{\s*transition: none;/);
  });
});
