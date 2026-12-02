// Checks card configuration validation, language selection and localized messages.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_SEARCH_LIMIT, validateConfig } from "../../src/config.ts";
import { commonStrings, t } from "../../src/i18n/common.ts";
import { format, languageOf } from "../../src/i18n/index.ts";

describe("config validation", () => {
  it("applies defaults", () => {
    const c = validateConfig({ type: "custom:massha-card" });
    assert.deepEqual(c.tabs, ["discover", "search", "library", "favorites", "radio", "audiobooks"]);
    assert.equal(c.default_tab, "discover");
    assert.equal(c.layout, "auto");
    assert.equal(c.home_title, "Home Assistant");
    assert.equal(c.home_path, "/");
    assert.equal(c.search_limit, DEFAULT_SEARCH_LIMIT);
    assert.equal(c.entity, undefined);
    assert.equal(c.players, undefined);
  });

  it("accepts a full config", () => {
    const c = validateConfig({
      type: "custom:massha-card",
      entity: "media_player.kitchen",
      players: ["media_player.kitchen", "media_player.office", "media_player.kitchen"],
      config_entry_id: " 01ABC ",
      tabs: ["search", "now_playing"],
      default_tab: "now_playing",
      search_limit: 50,
      home_title: "Start",
      home_path: "/lovelace/0",
      grid_options: { columns: 12 },
    });
    assert.equal(c.entity, "media_player.kitchen");
    assert.deepEqual(c.players, ["media_player.kitchen", "media_player.office"]);
    assert.equal(c.config_entry_id, "01ABC");
    assert.deepEqual(c.tabs, ["discover", "search", "radio", "audiobooks"], "former format: now_playing goes, the newer entries come");
    assert.equal(c.default_tab, "now_playing");
    assert.equal(c.search_limit, 50);
    assert.equal(c.home_title, "Start");
    assert.equal(c.home_path, "/lovelace/0");
    assert.deepEqual((c as unknown as Record<string, unknown>).grid_options, { columns: 12 });
  });

  it("default_tab defaults to the first visible entry", () => {
    assert.equal(validateConfig({ type: "x", tabs: ["library", "search"] }).default_tab, "library");
  });

  it("empty players list means all MA players", () => {
    assert.equal(validateConfig({ type: "x", players: [] }).players, undefined);
  });

  const invalid: [string, unknown][] = [
    ["not an object", null],
    ["array", []],
    ["entity domain", { type: "x", entity: "light.kitchen" }],
    ["players type", { type: "x", players: "media_player.a" }],
    ["players entry", { type: "x", players: ["media_player.a", 3] }],
    ["config_entry_id empty", { type: "x", config_entry_id: "  " }],
    ["tabs empty", { type: "x", tabs: [] }],
    ["tabs unknown", { type: "x", tabs: ["queue"] }],
    ["tabs duplicate", { type: "x", tabs: ["search", "search"] }],
    ["default_tab hidden", { type: "x", tabs: ["search"], default_tab: "library" }],
    ["default_tab unknown", { type: "x", default_tab: "queue" }],
    ["layout unknown", { type: "x", layout: "medium" }],
    ["layout is not a legacy setting", { type: "x", layout: "toString" }],
    ["home_path relative", { type: "x", home_path: "lovelace/0" }],
    ["home_path script", { type: "x", home_path: "javascript:alert(1)" }],
    ["home_title type", { type: "x", home_title: ["a"] }],
    ["search_limit 0", { type: "x", search_limit: 0 }],
    ["search_limit float", { type: "x", search_limit: 2.5 }],
    ["search_limit too big", { type: "x", search_limit: 101 }],
  ];
  for (const [name, config] of invalid) {
    it(`rejects: ${name}`, () => {
      assert.throws(() => validateConfig(config), /massha-card/);
    });
  }
});

describe("i18n", () => {
  it("language from hass.locale with English fallback", () => {
    assert.equal(languageOf({ locale: { language: "de" } }), "de");
    assert.equal(languageOf({ locale: { language: "de-AT" } }), "de");
    assert.equal(languageOf({ language: "de" }), "de");
    assert.equal(languageOf({ locale: { language: "fr" } }), "en");
    assert.equal(languageOf(undefined), "en");
  });

  it("localizes a visible tab, falls back to English and replaces placeholders", () => {
    assert.equal(t({ locale: { language: "de" } }, "tab.library"), "Mediathek");
    assert.equal(t({ locale: { language: "fr" } }, "tab.library"), "Library");
    assert.equal(t({ locale: { language: "en" } }, "guard.unavailable", { name: "Kitchen" }), "Kitchen is unavailable");
    assert.equal(t(undefined, "tab.speakers"), "Speakers");
  });

  it("format keeps unknown placeholders", () => {
    assert.equal(format("{a} and {b}", { a: 1 }), "1 and {b}");
  });

  it("German has every English key and no empty text", () => {
    assert.deepEqual(Object.keys(commonStrings.de).sort(), Object.keys(commonStrings.en).sort());
    for (const [key, value] of Object.entries(commonStrings.de)) assert.ok(value.length > 0, key);
  });
});
