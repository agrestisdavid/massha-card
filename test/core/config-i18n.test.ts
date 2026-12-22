// Checks card configuration validation, language selection and localized messages.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_SEARCH_LIMIT, resolveMaUsername, validateConfig } from "../../src/config.ts";
import { t } from "../../src/i18n/common.ts";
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
    assert.equal(c.ma_users, undefined);
  });

  it("accepts a full config", () => {
    const c = validateConfig({
      type: "custom:massha-card",
      entity: "media_player.kitchen",
      players: ["media_player.kitchen", "media_player.office", "media_player.kitchen"],
      config_entry_id: " 01ABC ",
      ma_users: { " id-1 ": " ma-one ", "": "x", "id-2": "  " },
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
    assert.deepEqual(c.ma_users, { "id-1": "ma-one" }, "trimmed; blank keys and values dropped");
    assert.deepEqual(c.tabs, ["discover", "search", "radio", "audiobooks"], "former format: now_playing goes, the newer entries come");
    assert.equal(c.default_tab, "now_playing");
    assert.equal(c.search_limit, 50);
    assert.equal(c.home_title, "Start");
    assert.equal(c.home_path, "/lovelace/0");
    assert.deepEqual((c as unknown as Record<string, unknown>).grid_options, { columns: 12 });
  });

  it("default_tab defaults to the first visible entry", () => {
    assert.equal(validateConfig({ type: "x", tabs: ["library", "search"] }).default_tab, "library");
    const folders = validateConfig({ type: "x", tabs: ["search", "folders"], default_tab: "folders" });
    assert.deepEqual([folders.tabs, folders.default_tab], [["search", "folders"], "folders"], "opt-in, also as the start view");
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
    ["ma_users type", { type: "x", ma_users: "id-1" }],
    ["ma_users array", { type: "x", ma_users: ["id-1"] }],
    ["ma_users value", { type: "x", ma_users: { "id-1": 5 } }],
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

describe("ma_users mapping", () => {
  it("drops blank keys and values and trims the rest; nothing left means no mapping", () => {
    const c = validateConfig({ type: "x", ma_users: { " id-1 ": " ma-one ", "": "x", "id-2": "  ", "id-3": "ma-three" } });
    assert.deepEqual(c.ma_users, { "id-1": "ma-one", "id-3": "ma-three" });
    assert.equal(validateConfig({ type: "x", ma_users: {} }).ma_users, undefined);
    assert.equal(validateConfig({ type: "x", ma_users: { "id-1": " " } }).ma_users, undefined, "the raw value never leaks through");
  });

  it("resolveMaUsername: the id wins over the display name; no match means no username", () => {
    const mapping = { "id-1": "ma-one", "Display Name": "ma-display" };
    assert.equal(resolveMaUsername({ user: { id: "id-1", name: "Display Name", is_admin: false } }, mapping), "ma-one");
    assert.equal(resolveMaUsername({ user: { id: "id-2", name: "Display Name", is_admin: false } }, mapping), "ma-display");
    assert.equal(resolveMaUsername({ user: { id: "id-2", name: "Other", is_admin: false } }, mapping), undefined);
    assert.equal(resolveMaUsername({ user: { is_admin: false } }, mapping), undefined);
    assert.equal(resolveMaUsername(undefined, mapping), undefined);
    assert.equal(resolveMaUsername({ user: { id: "id-1", name: "x", is_admin: false } }, undefined), undefined);
    // A key like "constructor" never matches through the prototype.
    assert.equal(resolveMaUsername({ user: { id: "constructor", name: "x", is_admin: false } }, mapping), undefined);
  });
});

describe("i18n", () => {
  it("language from hass.locale with English fallback", () => {
    assert.equal(languageOf({ locale: { language: "de" } }), "de");
    assert.equal(languageOf({ locale: { language: "de-AT" } }), "de");
    assert.equal(languageOf({ language: "de" }), "de");
    assert.equal(languageOf({ locale: { language: "fr" } }), "fr");
    assert.equal(languageOf({ locale: { language: "XX" } }), "en");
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

});
