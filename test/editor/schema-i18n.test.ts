// Checks editor selectors, field ordering and complete localized field labels.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_SEARCH_LIMIT, MAX_SEARCH_LIMIT } from "../../src/config.ts";
import {
  FIELD_NAMES,
  MA_PLAYER_FILTER,
  buildSchema,
  fieldHelper,
  fieldLabel,
  schemaKey,
  selectorFields,
  type ExpandableField,
  type SelectorField,
} from "../../src/editor/schema.ts";
import enStrings from "../../src/i18n/en.ts";
import deStrings from "../../src/i18n/locales/de.ts";
import { DEFAULT_NAV_IDS } from "../../src/types.ts";

const de = { locale: { language: "de" }, language: "de" };
const en = { locale: { language: "en" }, language: "en" };

function field(schema: ReturnType<typeof buildSchema>, name: string): SelectorField {
  const found = selectorFields(schema).find((f) => f.name === name);
  assert.ok(found, `field ${name}`);
  return found;
}

describe("editor schema", () => {
  it("lists the fields in form order, config_entry_id inside the flattened 'Advanced' section", () => {
    const schema = buildSchema(en);
    assert.deepEqual(
      schema.map((f) => f.name),
      ["entity", "players", "layout", "tabs", "default_tab", "home_title", "home_icon", "home_path", "search_limit", "advanced"],
    );
    const advanced = schema.find(f => f.name === "advanced") as ExpandableField;
    assert.equal(advanced.type, "expandable");
    assert.equal(advanced.flatten, true, "config_entry_id must stay a top-level key");
    assert.equal(advanced.expanded, false);
    assert.deepEqual(
      advanced.schema.map((f) => f.name),
      ["panel_height", "config_entry_id"],
    );
    assert.deepEqual(
      selectorFields(schema).map((f) => f.name),
      ["entity", "players", "layout", "tabs", "default_tab", "home_title", "home_icon", "home_path", "search_limit", "panel_height", "config_entry_id"],
    );
  });

  it("uses entity selectors filtered to Music Assistant media players", () => {
    const schema = buildSchema(en);
    assert.deepEqual(MA_PLAYER_FILTER, { domain: "media_player", integration: "music_assistant" });
    assert.deepEqual(field(schema, "entity").selector, { entity: { filter: MA_PLAYER_FILTER } });
    assert.deepEqual(field(schema, "players").selector, {
      entity: { multiple: true, reorder: true, filter: MA_PLAYER_FILTER },
    });
  });

  it("offers the default navigation entries and library shortcuts as a sortable multi-select with localized names", () => {
    const sel = field(buildSchema(de), "tabs").selector.select as Record<string, unknown>;
    assert.equal(sel.multiple, true);
    assert.equal(sel.reorder, true);
    assert.deepEqual(sel.options, [
      { value: "discover", label: "Entdecken" },
      { value: "search", label: "Suche" },
      { value: "library", label: "Mediathek" },
      { value: "favorites", label: "Favoriten" },
      { value: "radio", label: "Radio" },
      { value: "audiobooks", label: "Hörbücher" },
      { value: "playlists", label: "Wiedergabelisten" },
      { value: "podcasts", label: "Podcasts" },
      { value: "folders", label: "Ordner" },
    ]);
    const enOptions = (field(buildSchema(en), "tabs").selector.select as { options: { label: string }[] }).options;
    assert.deepEqual(
      enOptions.map((o) => o.label),
      ["Discover", "Search", "Library", "Favorites", "Radio", "Audiobooks", "Playlists", "Podcasts", "Folders"],
    );
  });

  it("the start view offers the visible entries in their order and now_playing, as a clearable dropdown", () => {
    const all = field(buildSchema(en), "default_tab").selector.select as { mode: string; options: { value: string; label: string }[] };
    assert.equal(all.mode, "dropdown");
    assert.deepEqual(
      all.options.map((o) => o.value),
      [...DEFAULT_NAV_IDS, "now_playing"],
    );
    assert.equal(all.options.at(-1)!.label, "Now playing (full screen)");
    const direct = field(buildSchema(de, { tabs: ["podcasts", "playlists"] }), "default_tab").selector.select as { options: { value: string }[] };
    assert.deepEqual(direct.options.map(o => o.value), ["podcasts", "playlists", "now_playing"]);
    const deOptions = field(buildSchema(de), "default_tab").selector.select as { options: { label: string }[] };
    assert.equal(deOptions.options.at(-1)!.label, "Läuft (Vollbild-Player)");
    const some = field(buildSchema(en, { tabs: ["library", "search"] }), "default_tab").selector.select as {
      options: { value: string }[];
    };
    assert.deepEqual(
      some.options.map((o) => o.value),
      ["library", "search", "now_playing"],
    );
  });

  it("search_limit is a number box 1…100 with the default as placeholder", () => {
    const f = field(buildSchema(en), "search_limit");
    assert.deepEqual(f.selector, { number: { min: 1, max: MAX_SEARCH_LIMIT, step: 1, mode: "box" } });
    assert.equal(f.default, DEFAULT_SEARCH_LIMIT);
  });

  it("config_entry_id uses the config_entry selector for music_assistant", () => {
    assert.deepEqual(field(buildSchema(en), "config_entry_id").selector, {
      config_entry: { integration: "music_assistant" },
    });
  });

  it("opens 'Advanced' on request and keys the cache by language, tabs and section state", () => {
    assert.equal((buildSchema(en, { advancedExpanded: true }).find(f => f.name === "advanced") as ExpandableField).expanded, true);
    const keys = new Set([
      schemaKey(en),
      schemaKey(de),
      schemaKey(en, { tabs: ["search"] }),
      schemaKey(en, { advancedExpanded: true }),
    ]);
    assert.equal(keys.size, 4);
    assert.equal(schemaKey(en), schemaKey({ locale: { language: "en-AU" }, language: "en-AU" }));
    const britishKey = schemaKey({ locale: { language: "en-GB" }, language: "en-GB" });
    assert.notEqual(schemaKey(en), britishKey);
    assert.equal(schemaKey({ language: "EN_gb" }), britishKey);
  });

  it("is JSON-serializable (ha-form only needs plain data)", () => {
    const schema = buildSchema(de);
    assert.deepEqual(JSON.parse(JSON.stringify(schema)), schema);
  });
});

describe("editor labels and helper texts", () => {
  it("every field has a label and a helper text in de and en", () => {
    for (const hass of [de, en]) {
      for (const name of FIELD_NAMES) {
        const label = fieldLabel(hass, name);
        const helper = fieldHelper(hass, name);
        assert.ok(label && label !== name && !label.startsWith("label."), `${hass.language} label ${name}`);
        assert.ok(helper && !helper.startsWith("helper."), `${hass.language} helper ${name}`);
        assert.doesNotMatch(helper!, /\{\w+\}/, `${hass.language} helper ${name} has no open placeholder`);
      }
    }
    assert.equal(fieldLabel(de, "default_tab"), "Startansicht");
    assert.equal(fieldLabel(en, "default_tab"), "Start view");
    assert.equal(fieldHelper(de, "search_limit"), `1 bis ${MAX_SEARCH_LIMIT}. Leer: ${DEFAULT_SEARCH_LIMIT}.`);
  });

  it("every schema entry is covered (no fallback to the raw name)", () => {
    const names = buildSchema(en).flatMap((f) => ("type" in f ? [f.name, ...f.schema.map((s) => s.name)] : [f.name]));
    for (const name of names) assert.ok((FIELD_NAMES as readonly string[]).includes(name), name);
  });

  it("unknown names fall back to the name and have no helper", () => {
    assert.equal(fieldLabel(de, "grid_options"), "grid_options");
    assert.equal(fieldLabel(de, undefined), "");
    assert.equal(fieldHelper(de, "grid_options"), undefined);
  });

  it("follows hass.locale.language, falls back to English", () => {
    assert.equal(fieldLabel({ locale: { language: "de-AT" } }, "players"), "Lautsprecher");
    assert.equal(fieldLabel({ locale: { language: "fr" } }, "default_tab"), "Start view");
    assert.equal(fieldLabel(undefined, "entity"), "Preferred speaker");
  });

  it("dictionaries are complete, non-empty and German differs from English", () => {
    const enKeys = (Object.keys(enStrings) as (keyof typeof enStrings)[]).filter(key => key.startsWith("editor.")).sort();
    assert.deepEqual(Object.keys(deStrings).filter(key => key.startsWith("editor.")).sort(), enKeys);
    let differs = 0;
    for (const key of enKeys) {
      const e = enStrings[key];
      const d = deStrings[key];
      assert.ok(e.trim() && d.trim(), key);
      if (e !== d) differs++;
    }
    assert.ok(differs >= enKeys.length - 2, "only a few identical texts (e.g. 'Navigation')");
  });
});
