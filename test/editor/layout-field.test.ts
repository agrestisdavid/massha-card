// Checks layout settings, legacy aliases, the home link and advanced panel height.

import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { mount } from "./mount.ts";

const { MasshaCard } = await import("../../src/massha-card.ts");
const { cleanConfig, formData } = await import("../../src/editor/clean.ts");
const { buildSchema, fieldHelper, fieldLabel, selectorFields } = await import("../../src/editor/schema.ts");
const { assertEditorConfig } = await import("../../src/editor/validate.ts");
const { validateConfig } = await import("../../src/config.ts");
const { settle } = await import("../helpers/dom.ts");

type Config = Record<string, unknown>;

const TYPE = "custom:massha-card";
const de = { locale: { language: "de" }, language: "de" };
const en = { locale: { language: "en" }, language: "en" };

afterEach(() => {
  document.body.innerHTML = "";
});

function field(name: string, hass = en) {
  const found = selectorFields(buildSchema(hass)).find((f) => f.name === name);
  assert.ok(found, name);
  return found;
}

describe("editor field layout", () => {
  it("is a dropdown after the speakers with auto, phone and wide in de and en", () => {
    const names = buildSchema(en).map((f) => f.name);
    assert.equal(names.indexOf("layout"), names.indexOf("players") + 1);
    assert.deepEqual(field("layout", de).selector, {
      select: {
        mode: "dropdown",
        options: [
          { value: "auto", label: "Automatisch (nach Breite)" },
          { value: "phone", label: "Handy" },
          { value: "wide", label: "Breit" },
        ],
      },
    });
    const enOptions = (field("layout").selector.select as { options: { label: string }[] }).options.map((o) => o.label);
    assert.deepEqual(enOptions, ["Automatic (by width)", "Phone", "Wide"]);
    assert.equal(fieldLabel(de, "layout"), "Darstellung");
    assert.equal(fieldLabel(en, "layout"), "Layout");
    assert.match(fieldHelper(de, "layout")!, /ab 720 px Kartenbreite Navigation, Inhalt und Warteschlange nebeneinander/);
    assert.match(fieldHelper(en, "layout")!, /from 720 px card width navigation, content and queue side by side/);
  });

  it("panel_height is a text field in 'Advanced'", () => {
    const schema = buildSchema(en);
    const advanced = schema.find((f) => f.name === "advanced") as { schema: { name: string }[] };
    assert.deepEqual(advanced.schema.map((f) => f.name), ["panel_height", "config_entry_id"]);
    assert.deepEqual(field("panel_height").selector, { text: {} });
    assert.equal(fieldLabel(de, "panel_height"), "Kartenhöhe");
    assert.match(fieldHelper(de, "panel_height")!, /Masonry-Ansicht, Abschnitte mit rows: auto/);
    assert.match(fieldHelper(en, "panel_height")!, /fixed number of rows set the height themselves/);
  });

  it("formData shows auto and maps the former values; cleanConfig drops auto and writes phone/wide", () => {
    assert.equal(formData({ type: TYPE }).layout, "auto");
    assert.equal(formData({ type: TYPE, layout: "panel" }).layout, "wide");
    assert.equal(formData({ type: TYPE, layout: "compact" }).layout, "phone");
    assert.deepEqual(cleanConfig({ type: TYPE, layout: "auto" }), { type: TYPE });
    assert.deepEqual(cleanConfig({ type: TYPE, layout: " wide " }), { type: TYPE, layout: "wide" });
    assert.deepEqual(cleanConfig({ type: TYPE, layout: "panel" }), { type: TYPE, layout: "wide" });
    const out = cleanConfig({
      config_entry_id: "entry_1",
      panel_height: " 800px ",
      home_path: "/lovelace/0",
      tabs: ["search", "library"],
      layout: "phone",
      home_title: "Start",
      players: ["media_player.kitchen"],
      type: TYPE,
    });
    assert.deepEqual(Object.keys(out), ["type", "players", "layout", "tabs", "home_title", "home_path", "panel_height", "config_entry_id"]);
    assert.equal(out.panel_height, "800px");
    assert.deepEqual(cleanConfig({ type: TYPE, panel_height: "  " }), { type: TYPE });
  });

  it("validation: layout, home link and panel_height with localized messages, same rules as the card", () => {
    const cases: [Config, RegExp, RegExp][] = [
      [{ type: TYPE, layout: "medium" }, /„Darstellung“ \(layout\) muss auto, phone oder wide sein\./, /“Layout” \(layout\) must be auto, phone or wide\./],
      [{ type: TYPE, home_path: "lovelace" }, /„Ziel des Home-Links“ \(home_path\) muss leer sein, ein Pfad mit \//, /“Home link target” \(home_path\) must be empty/],
      [{ type: TYPE, home_title: 5 }, /„Text des Home-Links“ \(home_title\)/, /“Home link text” \(home_title\)/],
      [{ type: TYPE, panel_height: "tall" }, /„Kartenhöhe“ \(panel_height\) muss eine CSS-Länge sein/, /must be a CSS length/],
      [{ type: TYPE, panel_height: "800px; color: red" }, /\(panel_height\)/, /\(panel_height\)/],
    ];
    for (const [config, deMessage, enMessage] of cases) {
      assert.throws(() => validateConfig(config));
      assert.throws(() => assertEditorConfig(de, config), deMessage);
      assert.throws(() => assertEditorConfig(en, config), enMessage);
    }
    assert.equal(assertEditorConfig(de, { type: TYPE, layout: "panel", panel_height: "80vh" }).panel_height, "80vh");
  });

  it("choosing a layout fires a clean config the card accepts; auto removes it again", async () => {
    const { el, form, events } = await mount({ type: TYPE });
    assert.equal(form().data.layout, "auto");
    form().change("layout", "wide");
    await settle(el);
    form().change("panel_height", "720px");
    await settle(el);
    form().change("layout", "auto");
    await settle(el);
    assert.deepEqual(events, [
      { type: TYPE, layout: "wide" },
      { type: TYPE, layout: "wide", panel_height: "720px" },
      { type: TYPE, panel_height: "720px" },
    ]);
    for (const config of events) new MasshaCard().setConfig(config as never);
  });

  it("opens 'Advanced' when panel_height is set", async () => {
    const { form } = await mount({ type: TYPE, panel_height: "800px" });
    const advanced = form().schema.find((f) => f.name === "advanced") as unknown as { expanded: boolean };
    assert.equal(advanced.expanded, true);
  });
});

describe("editor fields of the home link", () => {
  it("offers a native icon picker alongside the home link text and target", () => {
    const names = buildSchema(en).map((f) => f.name);
    assert.deepEqual(names.slice(names.indexOf("default_tab"), names.indexOf("default_tab") + 4), ["default_tab", "home_title", "home_icon", "home_path"]);
    assert.deepEqual(field("home_icon").selector, { icon: { placeholder: "mdi:home" } });
    assert.deepEqual(field("home_title").selector, { text: {} });
    assert.equal(field("home_title").default, "Home Assistant");
    assert.deepEqual(field("home_path").selector, { text: {} });
    assert.equal(field("home_path").default, undefined, "no placeholder: an empty field means no link");
    assert.match(fieldHelper(de, "home_title")!, /Leer: Home Assistant\./);
    assert.match(fieldHelper(de, "home_path")!, /Feld leeren blendet den Link aus/);
    assert.match(fieldHelper(en, "home_path")!, /Clear the field to hide the link/);
  });

  it("formData shows / as the target; cleanConfig keeps an emptied target and drops the defaults", () => {
    assert.equal(formData({ type: TYPE }).home_path, "/");
    assert.equal(formData({ type: TYPE, home_path: "" }).home_path, "");
    assert.deepEqual(cleanConfig({ type: TYPE, home_path: undefined }), { type: TYPE, home_path: "" });
    assert.deepEqual(cleanConfig({ type: TYPE, home_path: "  " }), { type: TYPE, home_path: "" });
    assert.deepEqual(cleanConfig({ type: TYPE, home_path: " / " }), { type: TYPE });
    assert.deepEqual(cleanConfig({ type: TYPE }), { type: TYPE }, "no key: nothing written");
    assert.deepEqual(cleanConfig({ type: TYPE, home_title: "Home Assistant" }), { type: TYPE });
    assert.deepEqual(cleanConfig({ type: TYPE, home_title: " Start " }), { type: TYPE, home_title: "Start" });
    assert.deepEqual(cleanConfig({ type: TYPE, home_icon: " mdi:home-assistant " }), { type: TYPE, home_icon: "mdi:home-assistant" });
    assert.deepEqual(cleanConfig({ type: TYPE, home_icon: "" }), { type: TYPE });
    assert.deepEqual(cleanConfig({ type: TYPE, home_icon: "mdi:home" }), { type: TYPE });
  });
});
