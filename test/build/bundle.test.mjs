// Smoke test of the build and color rule for src/ and the bundle.
// Builds with the real rollup config into a temp folder (dist/ stays untouched).

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { rollup } from "rollup";
import config from "../../rollup.config.mjs";
import { scanPaths, scanText } from "../../tools/check-colors.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const packages = new Map();
const normalize = (text) => text.trim().replace(/\s+/g, " ");
let dir;
let bundle;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), "massha-build-"));
  bundle = join(dir, "massha-card.mjs");
  const build = await rollup(config);
  try {
    await build.write({ ...config.output, file: bundle });
    // Audit the resolved graph, including re-export facades omitted from the rendered chunk.
    // Key by installed directory so two installed versions are each checked.
    for (const { id } of build.cache.modules) {
      const match = /^(.*\/node_modules\/)((?:@[^/]+\/)?[^/]+)\//.exec(id.replaceAll("\\", "/"));
      if (match) packages.set(match[1] + match[2], match[2]);
    }
  } finally { await build.close(); }
});

after(() => {
  if (GlobalRegistrator.isRegistered) GlobalRegistrator.unregister();
  rmSync(dir, { recursive: true, force: true });
});

describe("build smoke test", () => {
  it("produces a single minified ES module", () => {
    const size = statSync(bundle).size;
    // Keep all 65 languages in one asset. Allow headroom for translation edits while
    // capping the size clients may need to download and parse without compression.
    assert.ok(size > 10_000 && size < 1_900_000, `unexpected raw size: ${size} bytes`);
    const code = readFileSync(bundle, "utf8");
    assert.doesNotMatch(code, /^\s*import\s/m, "no imports left in the bundle");
    assert.doesNotMatch(code, /sourceMappingURL/);
    assert.doesNotMatch(code, /Card name in the Home Assistant card picker/, "no translator notes");
  });

  it("fits the gzip transfer budget", () => {
    // Use Node's default compression to catch transfer-size regressions even below the raw cap.
    const size = gzipSync(readFileSync(bundle)).length;
    assert.ok(size < 360_000, `unexpected gzip size: ${size} bytes`);
  });

  it("ships the full card license and third-party notices in one preserved comment", () => {
    const code = readFileSync(bundle, "utf8");
    const header = /^\/\*!([\s\S]*?)\*\//.exec(code);
    assert.ok(header, "expected a leading license block");
    assert.doesNotMatch(code.slice(header[0].length), /\/\*!|@license\b/);
    const notice = normalize(header[1]);
    for (const file of ["LICENSE", "THIRD_PARTY_NOTICES.md"]) {
      assert.ok(notice.includes(normalize(readFileSync(join(ROOT, file), "utf8"))), file);
    }
    for (const phrase of ["Copyright (c) 2026 agrestisdavid", "Permission is hereby granted",
      "Copyright (c) 2017 Google LLC. All rights reserved.", "Redistribution and use in source and binary forms",
      "THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS"]) assert.ok(notice.includes(phrase), phrase);
  });

  it("has an audited notice matching every resolved package's installed LICENSE", () => {
    const notices = new Map();
    const source = readFileSync(join(ROOT, "THIRD_PARTY_NOTICES.md"), "utf8");
    // Each second-level heading lists the packages that share the following license verbatim.
    for (const section of source.split(/^## /m).slice(1)) {
      const [heading, ...license] = section.trim().split(/\r?\n/);
      for (const [, name] of heading.matchAll(/`([^`]+)`/g)) notices.set(name, normalize(license.join("\n")));
    }
    assert.ok(packages.size, "expected resolved dependencies");
    for (const [dir, name] of packages) {
      assert.ok(notices.has(name), `missing notice for ${name}`);
      assert.equal(notices.get(name), normalize(readFileSync(join(dir, "LICENSE"), "utf8")), name);
    }
  });

  it("defines <massha-card> and registers it in window.customCards", async () => {
    GlobalRegistrator.register({ url: "http://localhost/" });
    const mod = await import(pathToFileURL(bundle).href);
    const ctor = customElements.get("massha-card");
    assert.ok(ctor, "massha-card is defined");
    assert.equal(mod.CARD_TAG, "massha-card");
    for (const tag of [
      "massha-panel-layout",
      "massha-player-bar",
      "massha-queue",
      "massha-favorites",
      "massha-now-playing-full",
      "massha-chip-row",
      "massha-cover",
      "massha-media-row",
      "massha-play-menu",
      "massha-slider",
      "massha-hint",
    ]) {
      assert.ok(customElements.get(tag), tag);
    }
    for (const tab of ["search", "library", "speakers"]) assert.ok(customElements.get(`massha-${tab}`), tab);
    // The panel bundle does not register compact-only elements.
    assert.equal(customElements.get("massha-header"), undefined);
    assert.equal(customElements.get("massha-tab-now-playing"), undefined);
    assert.ok(window.customCards.some((c) => c.type === "massha-card"));
    const el = new ctor();
    assert.throws(() => el.setConfig({ type: "custom:massha-card", entity: "light.x" }), /entity/);
    el.setConfig({ type: "custom:massha-card" });
    // A 390 px phone (761 px), at most the window (768 − 56 − 48 = 664 px): 14 rows of 50 px.
    assert.equal(el.getCardSize(), 14);
    assert.deepEqual(el.getGridOptions(), { columns: "full", min_columns: 12, rows: "auto", min_rows: 6 });
  });

  it("offers the release asset, not the unbuilt default branch, through HACS", () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, "hacs.json"), "utf8"));
    assert.equal(manifest.filename, "massha-card.js");
    assert.equal(config.output.file, `dist/${manifest.filename}`);
    assert.equal(manifest.hide_default_branch, true);
  });

  it("CARD_VERSION matches package.json", async () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    const mod = await import(pathToFileURL(bundle).href);
    assert.equal(mod.CARD_VERSION, pkg.version);
  });
});

describe("color rule: no fixed color values", () => {
  it("the scanner finds fixed colors (self-test)", () => {
    const bad = [
      "color: #fff;",
      "background:#12345678",
      "border: 1px solid #abc",
      "color: rgb(0, 0, 0);",
      "background: rgba(0,0,0,.5)",
      "fill: hsl(10 20% 30%)",
      "color: oklch(70% 0.1 200)",
      "color: white;",
      "background: black",
      "border-color: Gray",
      "--x: red;",
      "box-shadow: 0 0 2px black",
      "background: color-mix(in srgb, white 10%, transparent)",
      'el.style.color = "red"',
      "{ color: 'navy' }",
    ];
    for (const text of bad) assert.ok(scanText(text).length > 0, text);
  });

  it("allows theme variables, transparent, currentColor and inherit", () => {
    const good = [
      "color: var(--primary-text-color);",
      "background: var(--ha-card-background, var(--card-background-color));",
      "background: color-mix(in srgb, var(--primary-text-color) 8%, transparent);",
      "border: 1px solid currentColor;",
      "color: inherit; background: transparent;",
      "outline: 2px solid var(--primary-color);",
      "const id = `#tab-${x}`; this.#add = 1; a.href = '#'",
      "border-radius: 50%; --massha-cover-size: 48px;",
      "background: var(--light-blue-color);",
      "white-space: nowrap; text-align: start;",
    ];
    for (const text of good) assert.deepEqual(scanText(text), [], text);
  });

  it("src/ has no fixed color values", () => {
    const findings = scanPaths([join(ROOT, "src")]);
    assert.deepEqual(findings, []);
  });

  it("the bundle has no fixed color values", () => {
    assert.deepEqual(scanPaths([bundle]), []);
  });
});
