// Theme colors and layout rules of <massha-now-playing-full>: text never in
// --primary-color, only the round play button filled, every focus ring with the text-color ring,
// no fixed colors, reduced motion; the wide grid with the queue column and the touch targets.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { cssOf, rules } from "../components/css.ts";
import { MasshaNowPlayingFull, SHORT_MAX_PX } from "../../src/panel/now-playing-full.ts";

const ROOT = join(import.meta.dirname, "..", "..");

const css = cssOf(MasshaNowPlayingFull.styles);

describe("full player: theme colors", () => {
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

  it("the shown queue toggle is tinted with the ring as a second cue", () => {
    assert.match(css, /\.queue-toggle\[aria-pressed="true"\] \{[^}]*background: color-mix\(in srgb, var\(--primary-color\) 20%[^}]*box-shadow: inset 0 0 0 1\.5px var\(--primary-text-color\);/);
  });

  it("the overlay lies on the card surface; dividers in --divider-color", () => {
    assert.match(css, /:host \{[^}]*background: var\(--ha-card-background, var\(--card-background-color\)\);/);
    assert.match(css, /:host\(\[wide\]\) \.queue \{[^}]*border-inline-start: 1px solid var\(--divider-color\);/);
  });

  it("no fixed colors and no --secondary-background-color in the sources", () => {
    const dir = join(ROOT, "src", "panel", "now-playing-full");
    const files = [join(ROOT, "src", "panel", "now-playing-full.ts"), ...readdirSync(dir).map((f) => join(dir, f))];
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      assert.doesNotMatch(text, /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i, file);
      assert.doesNotMatch(text, /--secondary-background-color/, file);
    }
  });

  it("reduced motion: no snap-back transition, the chevron does not turn animated", () => {
    assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.full\.snap \{\s*transition: none;/);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.chevron \{\s*transition: none;/);
  });
});

describe("full player: layout rules", () => {
  it("one grid: only the split layout adds the queue column below the shared header", () => {
    assert.match(css, /\.full \{[^}]*display: grid;[^}]*grid-template-areas:\s*"head"\s*"art"\s*"info";/);
    assert.match(css, /\.full\.split \{[^}]*grid-template-columns: minmax\(0, 1fr\) var\(--np-queue-width\);[^}]*"head head"\s*"art queue"\s*"info queue";/);
    // About as wide as the panel's queue column (clamp(300px, 25%, 360px)) or a little wider.
    assert.match(css, /--np-queue-width: clamp\(320px, 28%, 440px\);/);
    // Phone: the queue takes the cover's place.
    assert.match(css, /\.queue \{[^}]*grid-area: art;/);
    assert.match(css, /:host\(\[wide\]\) \.queue \{[^}]*grid-area: queue;/);
  });

  it("a low wide player puts the info next to the cover (size container, SHORT_MAX_PX)", () => {
    assert.equal(SHORT_MAX_PX, 600);
    assert.match(css, /:host \{[^}]*container: np \/ size;/);
    const start = css.indexOf(`@container np (max-height: ${SHORT_MAX_PX}px)`);
    assert.ok(start >= 0, "short query");
    assert.match(css.slice(start + 1), /^[^@]*\.full\.split \{[^}]*"head head head"\s*"art info queue";/);
  });

  it("a short, queue-free player balances the cover with equal side tracks and symmetric padding", () => {
    assert.match(css, /:host\(\[wide\]\) \.full:not\(\.split\) \{[^}]*grid-template-columns:\s*minmax\(var\(--np-short-info-min\), 1fr\)[^;]+minmax\(var\(--np-short-info-min\), 1fr\);[^}]*"\. art info";/);
    assert.match(css, /\.full:not\(\.split\) \.art\.cover \{[^}]*padding: 8px 0 16px;/);
  });

  it("the cover is as large as its area allows (square, container units)", () => {
    assert.match(css, /\.art\.cover \{[^}]*container-type: size;/);
    assert.match(css, /\.art\.cover massha-cover \{[^}]*--massha-cover-size: min\(100cqw, 100cqh\);/);
  });

  it("touch targets: play 64 px, previous/next 48 px, every other button at least 40 px", () => {
    assert.match(css, /\.icon-btn\.main \{[^}]*width: 64px;[^}]*height: 64px;/);
    assert.match(css, /\.controls \.previous,\s*\.controls \.next \{[^}]*width: 48px;[^}]*height: 48px;/);
    assert.match(css, /\.icon-btn \{[^}]*width: 40px;[^}]*height: 40px;/);
    assert.match(css, /\.speaker \{[^}]*min-height: 40px;/);
  });
});
