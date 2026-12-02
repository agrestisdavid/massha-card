// The template minifier of the release build: conservative and color-neutral.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { minifyCss, minifyHtml, minifyTemplates } from "../../tools/minify-templates.mjs";
import { scanText } from "../../tools/check-colors.mjs";

describe("minifyCss", () => {
  it("drops comments, indentation and spaces around punctuation", () => {
    const css = `
      /* comment */
      :host {
        display: block;
        background: color-mix(in srgb, var(--primary-text-color) 8%, transparent);
      }
      .a > .b,
      .c:hover .d {
        transition: opacity 160ms ease, visibility 0s linear 0s;
      }
    `;
    assert.equal(
      minifyCss(css),
      ":host{display:block;background:color-mix(in srgb,var(--primary-text-color) 8%,transparent)}.a>.b,.c:hover .d{transition:opacity 160ms ease,visibility 0s linear 0s}",
    );
  });

  it("keeps what carries meaning: calc operators, descendant pseudo selectors, strings", () => {
    assert.equal(minifyCss(".x { width: calc(100% - 28px); }"), ".x{width:calc(100% - 28px)}");
    assert.equal(minifyCss(".a :focus { outline: none; }"), ".a :focus{outline:none}");
    assert.equal(minifyCss('.q::before { content: "a,  b : c"; }'), '.q::before{content:"a,  b : c"}');
    assert.equal(minifyCss(".g { grid-template-areas: \"a b\" \"c d\"; }"), '.g{grid-template-areas:"a b" "c d"}');
    assert.equal(minifyCss("@media (prefers-reduced-motion: reduce) and (min-width: 560px) { .x { opacity: 0.5; margin: -0.5rem 10.5px; } }"),
      "@media (prefers-reduced-motion:reduce) and (min-width:560px){.x{opacity:.5;margin:-0.5rem 10.5px}}");
  });

  it("preserves comment delimiters inside a CSS string", () => {
    assert.equal(minifyCss('.q { content: "a /* b */ c"; /* comment */ }'), '.q{content:"a /* b */ c"}');
  });

  it("keeps one space next to an interpolation", () => {
    assert.equal(minifyCss("\n  .h {\n    transition: rows ", { last: false }), ".h{transition:rows ");
    assert.equal(minifyCss("ms ease;\n  }\n", { first: false }), "ms ease}");
  });

  it("never rewrites colors", () => {
    const css = ".a { color: transparent; border: 1px solid currentColor; background: inherit; }";
    assert.deepEqual(scanText(minifyCss(css)), []);
    assert.match(minifyCss(css), /transparent/);
  });
});

describe("minifyHtml", () => {
  it("collapses whitespace runs to one space, never to none", () => {
    assert.equal(minifyHtml("\n  <div class=\"a  b\">\n    <span>x</span>\n    "), " <div class=\"a b\"> <span>x</span> ");
  });
});

describe("minifyTemplates", () => {
  it("only touches css/html/svg tagged templates and keeps the interpolations", () => {
    const code = [
      "const s = css`",
      "  .a {",
      "    width: calc(${x}px + 2px);",
      "  }",
      "`;",
      "const t = html`<div>",
      "    ${label}:</span>",
      "    ${value}",
      "  </div>`;",
      "const plain = `keep   this`;",
      "const other = tag`keep   this`;",
    ].join("\n");
    const out = minifyTemplates(code);
    assert.equal(
      out,
      [
        "const s = css`.a{width:calc(${x}px + 2px)}`;",
        "const t = html`<div> ${label}:</span> ${value} </div>`;",
        "const plain = `keep   this`;",
        "const other = tag`keep   this`;",
      ].join("\n"),
    );
    assert.equal(minifyTemplates("const a = 1;"), null);
  });
});
