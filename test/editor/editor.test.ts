// Exercises configuration changes and rendering through the visual editor’s HA form.

import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { assertSame } from "../components/same.ts";
import { mount } from "./mount.ts";

const { MasshaCardEditor } = await import("../../src/editor/editor.ts");
const { MasshaCard } = await import("../../src/massha-card.ts");
const { cleanConfig, formData } = await import("../../src/editor/clean.ts");
const { settle } = await import("../helpers/dom.ts");
const { fakeHass } = await import("../helpers/fixtures.ts");

const TYPE = "custom:massha-card";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("<massha-card-editor> wiring", () => {
  it("is registered and is what the card's getConfigElement would return", () => {
    assert.equal(customElements.get("massha-card-editor"), MasshaCardEditor);
  });

  it("renders ha-form with hass, form data, schema, labels and helper texts", async () => {
    const { el, hass, form } = await mount({ type: TYPE, entity: "media_player.kitchen" });
    const f = form();
    assert.equal(f.hass, hass);
    assert.deepEqual(f.data, { type: TYPE, entity: "media_player.kitchen", tabs: ["discover", "search", "library", "favorites", "radio", "audiobooks"], layout: "auto", home_path: "/" });
    assert.deepEqual(
      f.schema.map((s) => s.name),
      ["entity", "players", "layout", "tabs", "default_tab", "home_title", "home_icon", "home_path", "search_limit", "advanced"],
    );
    assert.deepEqual(f.labels(), {
      entity: "Bevorzugter Lautsprecher",
      players: "Lautsprecher",
      layout: "Darstellung",
      tabs: "Navigation",
      default_tab: "Startansicht",
      home_title: "Text des Home-Links",
      home_icon: "Symbol des Home-Links",
      home_path: "Ziel des Home-Links",
      search_limit: "Suchtreffer je Kategorie",
      advanced: "Erweitert",
      panel_height: "Kartenhöhe",
      config_entry_id: "Music-Assistant-Instanz",
    });
    for (const [name, helper] of Object.entries(f.helpers())) assert.ok(helper, `helper ${name}`);
    assertSame(el.shadowRoot!.querySelector(".hint"), null);
  });

  it("follows the language of hass", async () => {
    const { el, form } = await mount({ type: TYPE }, "en");
    assert.equal(form().labels().default_tab, "Start view");
    el.hass = fakeHass({ language: "de" });
    await settle(el);
    assert.equal(form().labels().default_tab, "Startansicht");
    const tabs = form().schema.find((s) => s.name === "tabs")!.selector!.select as { options: { label: string }[] };
    assert.equal(tabs.options[0]!.label, "Entdecken");
  });

  it("keeps schema and data objects stable across hass updates", async () => {
    const { el, form } = await mount({ type: TYPE });
    const f = form();
    const schema = f.schema;
    const data = f.data;
    const hass = fakeHass({ language: "de" });
    el.hass = hass;
    await settle(el);
    assert.equal(f.hass, hass);
    assert.equal(f.schema, schema, "same language: same schema object");
    assert.equal(f.data, data, "same config: same data object");
  });

  it("opens 'Advanced' when config_entry_id is set", async () => {
    const closed = await mount({ type: TYPE });
    assert.equal(closed.form().schema.find(f => f.name === "advanced")?.expanded, false);
    const open = await mount({ type: TYPE, config_entry_id: "entry_demo" });
    assert.equal(open.form().schema.find(f => f.name === "advanced")?.expanded, true);
  });

  it("throws a localized message for invalid YAML so Home Assistant falls back to the code editor", () => {
    const el = document.createElement("massha-card-editor");
    el.hass = fakeHass({ language: "de" });
    assert.throws(
      () => el.setConfig({ type: TYPE, tabs: ["search"], default_tab: "library" }),
      /„Startansicht“ \(default_tab\) muss now_playing oder einer der sichtbaren Einträge sein: search\./,
    );
    assert.throws(() => el.setConfig({ type: TYPE, tabs: [] }), /„Navigation“ \(tabs\)/);
  });
});

describe("<massha-card-editor> config-changed", () => {
  it("fires only cleaned configs: no empty lists, no empty strings", async () => {
    const { form, events } = await mount({ type: TYPE, entity: "media_player.kitchen" });
    form().change("players", ["media_player.kitchen", "media_player.office"]);
    await settle(form());
    form().change("players", []);
    form().change("entity", undefined);
    form().change("config_entry_id", "");
    assert.deepEqual(events, [
      { type: TYPE, entity: "media_player.kitchen", players: ["media_player.kitchen", "media_player.office"] },
      { type: TYPE, entity: "media_player.kitchen" },
      { type: TYPE },
    ]);
    for (const config of events) {
      for (const value of Object.values(config)) {
        assert.notEqual(value, "");
        assert.ok(!(Array.isArray(value) && value.length === 0));
      }
    }
  });

  it("removes default_tab when its entry is hidden and offers only visible entries and now_playing as start view", async () => {
    const { el, form, events } = await mount({ type: TYPE, default_tab: "library" });
    form().change("tabs", ["search", "library"]);
    await settle(el);
    assert.deepEqual(events.at(-1), { type: TYPE, tabs: ["search", "library"], default_tab: "library" });
    const startOptions = () =>
      (form().schema.find((s) => s.name === "default_tab")!.selector!.select as { options: { value: string }[] }).options.map(
        (o) => o.value,
      );
    assert.deepEqual(startOptions(), ["search", "library", "now_playing"]);
    form().change("tabs", ["search"]);
    await settle(el);
    assert.deepEqual(events.at(-1), { type: TYPE, tabs: ["search"] });
    assert.deepEqual(startOptions(), ["search", "now_playing"]);
  });

  it("removing every entry means all again (no tabs key, form shows all six)", async () => {
    const { el, form, events } = await mount({ type: TYPE, tabs: ["favorites"] });
    form().change("tabs", []);
    await settle(el);
    assert.deepEqual(events, [{ type: TYPE }]);
    assert.deepEqual(form().data.tabs, ["discover", "search", "library", "favorites", "radio", "audiobooks"]);
  });

  it("an existing configuration shows its entries in the new form and is written that way on the next change", async () => {
    const { el, form, events } = await mount({
      type: TYPE,
      tabs: ["now_playing", "search", "speakers", "library"],
      default_tab: "now_playing",
      layout: "compact",
    });
    assert.deepEqual(form().data.tabs, ["discover", "search", "library", "favorites", "radio", "audiobooks"]);
    assert.equal(form().data.layout, "phone");
    assert.equal(form().data.default_tab, "now_playing");
    form().change("search_limit", 30);
    await settle(el);
    assert.deepEqual(events, [{ type: TYPE, layout: "phone", default_tab: "now_playing", search_limit: 30 }]);
  });

  it("home link: the form shows /, emptying the field hides the link, / again is the default", async () => {
    const { el, form, events } = await mount({ type: TYPE });
    assert.equal(form().data.home_path, "/");
    form().change("home_path", undefined);
    await settle(el);
    assert.deepEqual(events.at(-1), { type: TYPE, home_path: "" });
    assert.equal(form().data.home_path, "");
    form().change("home_title", "Start");
    await settle(el);
    assert.deepEqual(events.at(-1), { type: TYPE, home_title: "Start", home_path: "" }, "an empty path stays empty");
    form().change("home_path", "/lovelace/0");
    await settle(el);
    form().change("home_path", "/");
    await settle(el);
    form().change("home_title", "Home Assistant");
    await settle(el);
    assert.deepEqual(events.slice(-3), [
      { type: TYPE, home_title: "Start", home_path: "/lovelace/0" },
      { type: TYPE, home_title: "Start" },
      { type: TYPE },
    ]);
    for (const config of events) new MasshaCard().setConfig(config as never);
  });

  it("writes a selected home icon and clears only that setting on reset", async () => {
    const { el, form, events } = await mount({ type: TYPE, home_title: "Start", home_path: "/dashboard/home" });
    form().change("home_icon", "mdi:home-assistant");
    await settle(el);
    assert.deepEqual(events.at(-1), { type: TYPE, home_title: "Start", home_icon: "mdi:home-assistant", home_path: "/dashboard/home" });
    form().change("home_icon", undefined);
    await settle(el);
    assert.deepEqual(events.at(-1), { type: TYPE, home_title: "Start", home_path: "/dashboard/home" });
  });

  it("keeps a stable key order and leaves other keys untouched", async () => {
    const { el, form, events } = await mount({
      type: TYPE,
      grid_options: { columns: 12 },
      search_limit: 30,
      entity: "media_player.kitchen",
    });
    form().change("config_entry_id", "entry_demo");
    await settle(el);
    form().change("players", ["media_player.office"]);
    await settle(el);
    assert.deepEqual(Object.keys(events[0]!), ["type", "entity", "search_limit", "config_entry_id", "grid_options"]);
    assert.deepEqual(Object.keys(events[1]!), ["type", "entity", "players", "search_limit", "config_entry_id", "grid_options"]);
    assert.deepEqual(events[1]!.grid_options, { columns: 12 });
  });

  it("clamps search_limit and shows the clamped value without firing twice", async () => {
    const { el, form, events } = await mount({ type: TYPE, search_limit: 100 });
    form().change("search_limit", 150);
    await settle(el);
    assert.deepEqual(events, [], "100 stays 100: nothing changed for the card");
    assert.equal(form().data.search_limit, 100, "the form gets the clean value back");
    form().change("search_limit", 0);
    await settle(el);
    assert.deepEqual(events, [{ type: TYPE, search_limit: 1 }]);
  });

  it("does not fire on hass updates or unchanged values", async () => {
    const { el, form, events } = await mount({ type: TYPE, entity: "media_player.kitchen" });
    el.hass = fakeHass({ language: "de" });
    await settle(el);
    form().change("entity", "media_player.kitchen");
    form().change("tabs", ["discover", "search", "library", "favorites", "radio", "audiobooks"]);
    assert.deepEqual(events, []);
  });

  it("stops the inner value-changed event", async () => {
    const { el, form } = await mount({ type: TYPE });
    let leaked = 0;
    document.body.addEventListener("value-changed", () => leaked++);
    form().change("entity", "media_player.office");
    await settle(el);
    assert.equal(leaked, 0);
  });
});

describe("<massha-card-editor> round trip", () => {
  it("stub config → form values → config is stable", async () => {
    const hass = fakeHass({ language: "de" });
    const stub = { type: TYPE, ...MasshaCard.getStubConfig(hass) };
    assert.ok(typeof stub.entity === "string", "stub picks a player");
    // The stub is valid for the card and for the editor.
    new MasshaCard().setConfig(stub as never);
    const { el, form, events } = await mount(stub);
    assert.deepEqual(cleanConfig(form().data), stub, "form values give back the stub");
    assert.deepEqual(cleanConfig(formData(stub)), stub);

    // Edit and undo every field: the result is the stub again, in the same key order.
    const steps: [string, unknown][] = [
      ["players", ["media_player.office", "media_player.kitchen"]],
      ["tabs", ["favorites", "search"]],
      ["default_tab", "favorites"],
      ["search_limit", 50],
      ["config_entry_id", "entry_demo"],
      ["config_entry_id", undefined],
      ["search_limit", undefined],
      ["default_tab", undefined],
      ["tabs", ["discover", "search", "library", "favorites", "radio", "audiobooks"]],
      ["players", []],
    ];
    for (const [name, value] of steps) {
      form().change(name, value);
      await settle(el);
    }
    assert.equal(events.length, steps.length);
    assert.deepEqual(events[4], {
      type: TYPE,
      entity: stub.entity,
      players: ["media_player.office", "media_player.kitchen"],
      tabs: ["favorites", "search"],
      default_tab: "favorites",
      search_limit: 50,
      config_entry_id: "entry_demo",
    });
    assert.deepEqual(events.at(-1), stub);
    assert.deepEqual(Object.keys(events.at(-1)!), Object.keys(stub));

    // Every emitted config is accepted by the card itself.
    for (const config of events) new MasshaCard().setConfig(config as never);
  });

  it("an empty stub (no Music Assistant players) also starts cleanly", async () => {
    const stub = { type: TYPE, ...MasshaCard.getStubConfig(undefined) };
    const { form, events } = await mount(stub);
    assert.deepEqual(form().data, { type: TYPE, tabs: ["discover", "search", "library", "favorites", "radio", "audiobooks"], layout: "auto", home_path: "/" });
    assert.deepEqual(events, []);
  });
});
