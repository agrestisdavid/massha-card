// Checks fixed color detection and false positives across CSS, SVG and JavaScript.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { scanPaths, scanText } from "../../tools/check-colors.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

const FIXED_COLORS = {
  "-webkit-text-fill-color": ".a{-webkit-text-fill-color: red}",
  "-webkit-tap-highlight-color": ".a{-webkit-tap-highlight-color: black}",
  "text-emphasis-color": ".a{text-emphasis-color: red}",
  "-webkit-text-stroke": ".a{-webkit-text-stroke: 1px white}",
  "mask-image named": ".a{mask-image: linear-gradient(to right, black, transparent)}",
  "-webkit-mask": ".a{-webkit-mask: linear-gradient(black, transparent)}",
  "svg attr fill": 'html`<svg><path fill="white" d="M0"/></svg>`',
  "svg attr stroke": 'html`<svg><circle stroke="black"/></svg>`',
  "quoted key background": 'styleMap({"background": "white"})',
  "style.background =": 'el.style.background = "black";',
  setProperty: 'el.style.setProperty("--x", "red");',
  "const indirection": 'const ACCENT = "white"; css`.a{color: ${unsafeCSS(ACCENT)}}`',
  "data-uri %23 hex": ".a{background: url(\"data:image/svg+xml,%3Csvg fill='%23ff0000'/%3E\")}",
  "deprecated system color": ".a{color: windowtext; background: infobackground}",
  "contrast-color()": ".a{color: contrast-color(var(--primary-color))}",
  "unquoted attribute": "<svg><rect fill=white /></svg>",
  "single-quoted attribute in a data URI": `.a{background-image: url("data:image/svg+xml;utf8,<svg><path fill='black'/></svg>")}`,
  "encoded named color in a data URI": ".a{background: url('data:image/svg+xml,%3Csvg%20fill%3D%22white%22%3E%3C%2Fsvg%3E')}",
  "%23 short hex": "url(data:image/svg+xml,%3Csvg stroke='%23fff'/%3E)",
  "style[...] assignment": 'el.style["borderColor"] = "navy";',
  "camelCase styleMap key": "styleMap({ backgroundColor: 'red' })",
  "webkit key in JS": "{ WebkitTapHighlightColor: 'black' }",
  "border-image gradient": ".a{border-image: linear-gradient(red, blue) 1}",
  "drop-shadow filter": ".a{filter: drop-shadow(0 0 1px black)}",
  "light-dark() with names": ".a{color: light-dark(white, black)}",
  "moz prefix": ".a{-moz-text-decoration-color: red}",
  "flood-color attribute": '<feFlood flood-color="red"/>',
  "device-cmyk()": ".a{color: device-cmyk(0 0 0 1)}",
  "template literal constant": "const FALLBACK = `gray`;",
  "custom property": ":host{--massha-x: teal}",
  "system color": ".a{outline-color: CanvasText}",
};

/** Must stay clean: theme variables and words that only look like colors. */
const GOOD = [
  ".a{-webkit-tap-highlight-color: transparent}",
  ".a{-webkit-text-fill-color: currentColor}",
  ".a{mask-image: linear-gradient(to right, transparent, var(--primary-text-color))}",
  'html`<svg><path fill="currentColor" d="M0"/></svg>`',
  "html`<svg><path fill=${color}/></svg>`",
  'styleMap({"background": "var(--massha-surface)"})',
  'el.style.background = "var(--primary-color)";',
  'el.style.setProperty("--massha-cover-size", "48px");',
  'el.style.setProperty("--x", "var(--secondary-text-color)");',
  'const label = "Field"; const role = "menu"; const kind = "mark"; const f = "field";',
  ".a{transition: background 160ms ease, color 160ms}",
  ":host{--massha-transition: background 160ms}",
  'const href = "#top"; const url = "https://example.test/a%23b";',
  ".a{list-style: none}",
  "const text = 'White Album';",
  'el.style.display = "none";',
];

describe("check:colors", () => {
  for (const [name, text] of Object.entries(FIXED_COLORS)) {
    it(`detects ${name}`, () => {
      assert.ok(scanText(text).length > 0, text);
    });
  }

  it("theme variables and color-like words stay clean", () => {
    for (const text of GOOD) assert.deepEqual(scanText(text), [], text);
  });

  it("findings name rule and line", () => {
    const [finding] = scanText("a\nb\n.x{fill: white}");
    assert.equal(finding.line, 3);
    assert.equal(finding.rule, "named-color");
  });

  it("no false alarm on today's src/ and bundle", () => {
    const targets = [join(ROOT, "src")];
    const bundle = join(ROOT, "dist", "massha-card.js");
    if (existsSync(bundle)) targets.push(bundle);
    assert.deepEqual(scanPaths(targets), []);
  });
});
