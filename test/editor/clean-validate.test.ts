// Checks form value cleanup and localized validation without mutating incoming configuration.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validateConfig } from "../../src/config.ts";
import { cleanConfig, formData, sameValue, visibleTabs } from "../../src/editor/clean.ts";
import { assertEditorConfig, localizeConfigError } from "../../src/editor/validate.ts";
import { DEFAULT_NAV_IDS, NAV_IDS } from "../../src/types.ts";

const TYPE = "custom:massha-card";
const de = { locale: { language: "de" }, language: "de" };
const en = { locale: { language: "en" }, language: "en" };

describe("cleanConfig: empty values", () => {
  it("removes undefined, null, empty and blank strings and empty lists", () => {
    const out = cleanConfig({
      type: TYPE,
      entity: "",
      players: [],
      tabs: [],
      default_tab: undefined,
      search_limit: null,
      config_entry_id: "   ",
    });
    assert.deepEqual(out, { type: TYPE });
  });

  it("trims strings and drops blank or duplicate list entries", () => {
    const out = cleanConfig({
      type: TYPE,
      entity: " media_player.kitchen ",
      players: ["media_player.kitchen", "", "media_player.office", "media_player.kitchen", null],
      config_entry_id: " entry_1 ",
    });
    assert.deepEqual(out, {
      type: TYPE,
      entity: "media_player.kitchen",
      players: ["media_player.kitchen", "media_player.office"],
      config_entry_id: "entry_1",
    });
  });

  it("removes tabs in the default order (all six) but keeps any other order; former lists in the new form", () => {
    assert.deepEqual(cleanConfig({ type: TYPE, tabs: [...DEFAULT_NAV_IDS] }), { type: TYPE });
    assert.deepEqual(cleanConfig({ type: TYPE, tabs: [...NAV_IDS] }).tabs, [...NAV_IDS], "explicit shortcuts are retained");
    assert.deepEqual(cleanConfig({ type: TYPE, tabs: ["favorites", "search", "library"] }), {
      type: TYPE,
      tabs: ["favorites", "search", "library"],
    });
    // Former format: now_playing/speakers go, library brings favorites.
    assert.deepEqual(cleanConfig({ type: TYPE, tabs: ["now_playing", "search", "speakers", "library"] }), { type: TYPE });
    assert.deepEqual(cleanConfig({ type: TYPE, tabs: ["library", "now_playing"] }), {
      type: TYPE,
      tabs: ["discover", "library", "favorites", "radio", "audiobooks"],
    });
  });

  it("removes default_tab when its entry is hidden or it is the former speakers; keeps visible ones and now_playing", () => {
    assert.deepEqual(cleanConfig({ type: TYPE, tabs: ["search", "library"], default_tab: "speakers" }), {
      type: TYPE,
      tabs: ["search", "library"],
    });
    assert.deepEqual(cleanConfig({ type: TYPE, tabs: ["search", "library"], default_tab: "favorites" }), {
      type: TYPE,
      tabs: ["search", "library"],
    });
    assert.deepEqual(cleanConfig({ type: TYPE, tabs: ["search"], default_tab: "now_playing" }), {
      type: TYPE,
      tabs: ["search"],
      default_tab: "now_playing",
    });
    assert.deepEqual(cleanConfig({ type: TYPE, tabs: ["search", "library"], default_tab: "library" }), {
      type: TYPE,
      tabs: ["search", "library"],
      default_tab: "library",
    });
    // Without tabs all are visible.
    assert.deepEqual(cleanConfig({ type: TYPE, tabs: [], default_tab: "favorites" }), {
      type: TYPE,
      default_tab: "favorites",
    });
  });

  it("rounds and clamps search_limit to 1…100, drops NaN", () => {
    assert.equal(cleanConfig({ search_limit: 150 }).search_limit, 100);
    assert.equal(cleanConfig({ search_limit: 0 }).search_limit, 1);
    assert.equal(cleanConfig({ search_limit: -5 }).search_limit, 1);
    assert.equal(cleanConfig({ search_limit: 12.6 }).search_limit, 13);
    assert.equal(cleanConfig({ search_limit: 20 }).search_limit, 20);
    assert.equal("search_limit" in cleanConfig({ search_limit: Number.NaN }), false);
    assert.equal("search_limit" in cleanConfig({ search_limit: "" }), false);
  });

  it("keeps values of a wrong type so validation can report them", () => {
    const out = cleanConfig({ type: TYPE, entity: 5, players: "media_player.a", search_limit: "30" });
    assert.deepEqual(out, { type: TYPE, entity: 5, players: "media_player.a", search_limit: "30" });
    assert.throws(() => validateConfig(out));
  });

  it("does not mutate (frozen input works)", () => {
    const input = Object.freeze({ type: TYPE, players: Object.freeze([]) as unknown as string[], entity: "" });
    assert.deepEqual(cleanConfig(input), { type: TYPE });
    assert.deepEqual(input, { type: TYPE, players: [], entity: "" });
  });
});

describe("cleanConfig: key order and other keys", () => {
  it("writes type, then the card keys in form order, then other keys in their original order", () => {
    const out = cleanConfig({
      grid_options: { columns: 12 },
      search_limit: 30,
      config_entry_id: "entry_1",
      visibility: [{ condition: "screen" }],
      tabs: ["library", "search"],
      type: TYPE,
      entity: "media_player.kitchen",
    });
    assert.deepEqual(Object.keys(out), [
      "type",
      "entity",
      "tabs",
      "search_limit",
      "config_entry_id",
      "grid_options",
      "visibility",
    ]);
    assert.deepEqual(out.grid_options, { columns: 12 });
    assert.deepEqual(out.visibility, [{ condition: "screen" }]);
  });

  it("is idempotent and stable: cleaning twice gives the same keys in the same order", () => {
    const once = cleanConfig({ players: ["media_player.b", "media_player.a"], type: TYPE, x: 1, default_tab: "search" });
    const twice = cleanConfig(once);
    assert.deepEqual(twice, once);
    assert.deepEqual(Object.keys(twice), Object.keys(once));
  });

  it("leaves other keys untouched, even empty ones (they belong to Home Assistant)", () => {
    assert.deepEqual(cleanConfig({ type: TYPE, visibility: [], view_layout: {} }), {
      type: TYPE,
      visibility: [],
      view_layout: {},
    });
  });

  it("keeps ma_users untouched (YAML-only, like the other non-form keys)", () => {
    const mapping = { "id-1": "ma-one" };
    const out = cleanConfig({ type: TYPE, ma_users: mapping, grid_options: { columns: 12 } });
    assert.deepEqual(out.ma_users, mapping);
    assert.deepEqual(cleanConfig(formData(out)).ma_users, mapping, "the editor round trip keeps it");
    // A wrong type survives cleaning so validation can report it.
    const bad = cleanConfig({ type: TYPE, ma_users: "id-1" });
    assert.equal(bad.ma_users, "id-1");
    assert.throws(() => validateConfig(bad));
  });

  it("cleaned editor output always passes validateConfig", () => {
    const samples = [
      { type: TYPE, tabs: [], default_tab: "library" },
      { type: TYPE, tabs: ["favorites"], default_tab: "search", players: [] },
      { type: TYPE, tabs: ["speakers"], default_tab: "speakers", home_path: undefined },
      { type: TYPE, search_limit: 1000, config_entry_id: "" },
      { type: TYPE, tabs: ["search", "search"], entity: "" },
      { type: TYPE, ma_users: { "id-1": "ma-one" } },
    ];
    for (const sample of samples) assert.doesNotThrow(() => validateConfig(cleanConfig(sample)), JSON.stringify(sample));
  });
});

describe("formData and helpers", () => {
  it("shows all entries when tabs is not set, the home target /, otherwise the config in the new form", () => {
    assert.deepEqual(formData({ type: TYPE }), { type: TYPE, tabs: [...DEFAULT_NAV_IDS], layout: "auto", home_path: "/" });
    assert.deepEqual(formData({ type: TYPE, tabs: ["search"] }), { type: TYPE, tabs: ["search"], layout: "auto", home_path: "/" });
    assert.deepEqual(formData({ type: TYPE, layout: "panel", default_tab: "speakers" }), { type: TYPE, tabs: [...DEFAULT_NAV_IDS], layout: "wide", home_path: "/" });
    // Round trip: unchanged form values give back the config.
    const config = { type: TYPE, entity: "media_player.kitchen" };
    assert.deepEqual(cleanConfig(formData(config)), config);
  });

  it("visibleTabs falls back to all entries for missing or invalid lists and resolves former ones", () => {
    assert.deepEqual(visibleTabs({}), [...DEFAULT_NAV_IDS]);
    assert.deepEqual(visibleTabs({ tabs: ["queue"] }), [...DEFAULT_NAV_IDS]);
    assert.deepEqual(visibleTabs({ tabs: ["library"] }), ["library"]);
    assert.deepEqual(visibleTabs({ tabs: ["speakers", "library"] }), ["discover", "library", "favorites", "radio", "audiobooks"]);
  });

  it("sameValue compares deeply and ignores key order and undefined keys", () => {
    assert.ok(sameValue({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1, d: undefined }));
    assert.ok(!sameValue({ a: [1, 2] }, { a: [2, 1] }));
    assert.ok(!sameValue({ a: 1 }, { a: "1" }));
    assert.ok(!sameValue([], {}));
    assert.ok(sameValue(Number.NaN, Number.NaN));
  });
});

describe("editor validation (same rules as setConfig)", () => {
  const invalid: [string, unknown, RegExp, RegExp][] = [
    ["not an object", null, /Objekt/, /object/],
    ["array", [], /Objekt/, /object/],
    ["entity domain", { type: TYPE, entity: "light.kitchen" }, /„Bevorzugter Lautsprecher“ \(entity\)/, /“Preferred speaker” \(entity\)/],
    ["players type", { type: TYPE, players: "media_player.a" }, /„Lautsprecher“ \(players\).*Liste/, /list of media_player/],
    ["players entry", { type: TYPE, players: ["media_player.a", 3] }, /\(players\)/, /\(players\)/],
    ["config_entry_id empty", { type: TYPE, config_entry_id: "  " }, /darf nicht leer/, /must not be empty/],
    ["tabs empty", { type: TYPE, tabs: [] }, /mindestens einen Eintrag.*discover, search, library, favorites, radio, audiobooks/, /at least one entry/],
    ["tabs unknown", { type: TYPE, tabs: ["queue"] }, /„Navigation“ \(tabs\)/, /“Navigation” \(tabs\)/],
    ["tabs duplicate", { type: TYPE, tabs: ["search", "search"] }, /jeden nur einmal/, /each only once/],
    [
      "default_tab hidden",
      { type: TYPE, tabs: ["search"], default_tab: "library" },
      /„Startansicht“ \(default_tab\) muss now_playing oder einer der sichtbaren Einträge sein: search\./,
      /“Start view” \(default_tab\) must be now_playing or one of the visible entries: search\./,
    ],
    ["search_limit 0", { type: TYPE, search_limit: 0 }, /ganze Zahl von 1 bis 100/, /whole number from 1 to 100/],
    ["search_limit float", { type: TYPE, search_limit: 2.5 }, /\(search_limit\)/, /\(search_limit\)/],
    ["search_limit too big", { type: TYPE, search_limit: 101 }, /\(search_limit\)/, /\(search_limit\)/],
  ];

  for (const [name, config, deMessage, enMessage] of invalid) {
    it(`rejects ${name} with a clear message in de and en`, () => {
      assert.throws(() => validateConfig(config), `card rejects ${name} as well`);
      assert.throws(() => assertEditorConfig(de, config), (err: Error) => {
        assert.match(err.message, deMessage);
        assert.doesNotMatch(err.message, /\{\w+\}/);
        return true;
      });
      assert.throws(() => assertEditorConfig(en, config), (err: Error) => {
        assert.match(err.message, enMessage);
        return true;
      });
    });
  }

  it("accepts what setConfig accepts and returns the resolved config", () => {
    const config = { type: TYPE, entity: "media_player.kitchen", players: [], tabs: ["search"], search_limit: 5 };
    assert.deepEqual(assertEditorConfig(de, config), validateConfig(config));
  });

  it("passes unknown messages through unchanged", () => {
    assert.equal(localizeConfigError(de, { type: TYPE }, new Error("something else")), "something else");
  });
});
