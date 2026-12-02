// Speakers: labels, outlined badge, light selection tint, h2.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MasshaSpeakers } from "../../src/views/speakers.ts";

const css = ([MasshaSpeakers.styles] as unknown[])
  .flat(10)
  .map((s) => (s as { cssText: string }).cssText)
  .join("\n");

describe("<massha-speakers> layout rules", () => {
  it("labels of “Play along” and “Transfer” show from 560 px", () => {
    assert.match(css, /@container speakers \(min-width: 560px\) \{[\s\S]*\.act\.labeled \.label \{\s*display: inline;/);
    assert.doesNotMatch(css, /min-width: 720px/);
  });

  it("the group badge is outlined on the card; the selected row is only lightly tinted", () => {
    assert.match(css, /\.badge \{[^}]*border: 1px solid currentColor;/);
    assert.doesNotMatch(css, /\.badge \{[^}]*background/);
    assert.match(css, /\.row\.selected \{\s*background: color-mix\(in srgb, var\(--primary-color\) 5%, transparent\);/);
  });

  it("pressed “Play along”: ring as the second cue; tinted only with its label, not behind the lone accent icon", () => {
    assert.match(css, /\.act\[aria-pressed="true"\] \{[^}]*box-shadow: inset 0 0 0 1\.5px var\(--primary-text-color\);/);
    assert.doesNotMatch(css, /\.act\[aria-pressed="true"\] \{[^}]*background/);
    assert.match(css, /@container speakers \(min-width: 560px\) \{[\s\S]*\.act\.labeled\[aria-pressed="true"\] \{\s*background: color-mix/);
  });

  it("icons line up with the header at the shared gutter", () => {
    assert.match(css, /\.select \{[^}]*padding: 4px 4px 4px calc\(var\(--massha-gutter, 12px\) - 4px\);/);
    assert.match(css, /\.list \{[^}]*padding: 8px 4px 12px;/);
  });
});
