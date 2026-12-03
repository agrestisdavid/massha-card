// <massha-card>: registration, Lovelace API, the shell around <massha-panel-layout>, shared state,
// events from rows and menus, hass updates, existing configurations.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { after, afterEach, before, describe, it } from "node:test";
import { normalizeItem } from "../../src/api/normalize.ts";
import type { RawSearchResponse } from "../../src/api/types.ts";
import { fire } from "../../src/components/events.ts";
import type { MasshaHint } from "../../src/components/hint.ts";
import type { MasshaPlayMenu } from "../../src/components/play-menu.ts";
import { MasshaCard, hassChangeIsRelevant } from "../../src/massha-card.ts";
import type { MasshaCardConfig } from "../../src/types.ts";
import { $ } from "../helpers/dom.ts";
import { fakeHass, fixture, withState, type FakeHass, type ServiceCall } from "../helpers/fixtures.ts";
import {
  contentView,
  deepSettle,
  inLayout,
  installResizeObserver,
  layoutOf,
  mountCard,
  restoreResizeObserver,
} from "../panel-layout/helpers.ts";
import { assertSame } from "./same.ts";

const search = fixture<RawSearchResponse>("ma/search.json");
const track = normalizeItem(search.tracks![0]!);
const album = normalizeItem(search.albums![0]!);

before(installResizeObserver);
after(restoreResizeObserver);
afterEach(() => {
  document.body.innerHTML = "";
});

/** A card at phone width (unmeasured) or with `width`. */
async function card(config: Partial<MasshaCardConfig> = {}, hass: FakeHass = fakeHass({ language: "de" }), width = 0) {
  return mountCard(config, width, hass);
}

function view(el: MasshaCard) {
  return contentView(el) as HTMLElement & Record<string, unknown>;
}

describe("<massha-card> registration and Lovelace API", () => {
  it("is defined and listed in window.customCards", () => {
    assert.equal(customElements.get("massha-card"), MasshaCard);
    const entry = window.customCards?.find((c) => c.type === "massha-card");
    assert.ok(entry);
    assert.equal(entry!.preview, false);
  });

  it("scopes HA language and script direction to the card, including a live language change", async () => {
    const documentDirection = document.dir;
    const { el } = await card({}, fakeHass({ language: "IW" }));
    assert.equal(el.getAttribute("lang"), "he");
    assert.equal(el.getAttribute("dir"), "rtl");
    assert.equal(document.dir, documentDirection);
    el.hass = fakeHass({ language: "PT_br" });
    await el.updateComplete;
    assert.equal(el.lang, "pt-BR");
    assert.equal(el.dir, "ltr");
  });

  it("setConfig throws on invalid config", () => {
    const el = document.createElement("massha-card") as MasshaCard;
    assert.throws(() => el.setConfig({ type: "custom:massha-card", tabs: [] as never[] }), /tabs/);
    assert.throws(() => el.setConfig({ type: "custom:massha-card", home_path: "javascript:x" }), /home_path/);
  });

  it("card size, grid options and stub config", () => {
    const el = document.createElement("massha-card") as MasshaCard;
    el.setConfig({ type: "custom:massha-card" });
    // Unmeasured: the phone layout of a 390 px phone (761 px), at most the window of happy-dom
    // (768 − 56 − 48 = 664 px): 14 rows of 50 px. Full width of a section, height of its own.
    assert.equal(el.getCardSize(), 14);
    assert.deepEqual(el.getGridOptions(), { columns: "full", min_columns: 12, rows: "auto", min_rows: 6 });
    // A playing player, not the alphabetically first one (Bedroom is unavailable).
    assert.deepEqual(MasshaCard.getStubConfig(fakeHass()), { entity: "media_player.living_room" });
    assert.deepEqual(MasshaCard.getStubConfig(undefined), {});
  });
});

describe("<massha-card> shell", () => {
  it("renders the layout, the play menu and the hint; only the shown view is in the DOM", async () => {
    const { el } = await card();
    assert.deepEqual([...$(el, "ha-card").children].map((c) => c.localName), ["massha-panel-layout", "massha-play-menu", "massha-hint"]);
    assert.equal(view(el).localName, "massha-discover", "Discover first");
    assertSame(inLayout(el, "massha-search"), null);
    assert.equal(el.pool.size, 1);
  });

  it("passes the frozen properties to the views and the layout", async () => {
    const { el, hass } = await card();
    for (const target of [layoutOf(el) as unknown as Record<string, unknown>, view(el)]) {
      assert.equal(target.hass, hass);
      assert.equal(target.playerId, "media_player.living_room");
      assert.equal(target.api, el.api);
      assert.equal(target.ctx, el.ctx);
      assert.equal((target.config as { search_limit: number }).search_limit, 20);
    }
  });

  it("an existing configuration loads with the full-card player open", async () => {
    const { el } = await card({
      entity: "media_player.office",
      players: ["media_player.office", "media_player.kitchen"],
      tabs: ["now_playing", "search", "speakers", "library"] as never,
      default_tab: "now_playing",
      config_entry_id: "01DEMO",
      grid_options: { columns: 12, rows: 12 },
    } as never);
    assert.equal(el.playerId, "media_player.office");
    assert.deepEqual(layoutOf(el).navItems, ["discover", "search", "library", "favorites"], "radio and audiobooks only when available");
    assert.equal(el.fullscreenOpen, true);
    assert.equal(el.panelNav, "discover");
    assert.ok(inLayout(el, ".full massha-now-playing-full"));
  });

  it("a new start view from the editor starts there; other config changes keep the place", async () => {
    const { el } = await card({ default_tab: "library" });
    assert.equal(el.panelNav, "library");
    el.ctx.openTab("favorites");
    await deepSettle(el);
    el.setConfig({ type: "custom:massha-card", default_tab: "library", search_limit: 30 });
    await deepSettle(el);
    assert.equal(el.panelNav, "favorites", "same start view: the place stays");
    el.setConfig({ type: "custom:massha-card", default_tab: "now_playing" });
    await deepSettle(el);
    assert.equal(el.fullscreenOpen, true);
  });
});

describe("<massha-card> shared queue", () => {
  it("player bar and queue column ask get_queue once per medium", async () => {
    const queues = fixture<Record<string, unknown>>("ma/queue.json");
    const hass = fakeHass({
      language: "de",
      responses: { "music_assistant.get_queue": (call: ServiceCall) => ({ [String(call.target?.entity_id)]: queues[String(call.target?.entity_id)] }) },
    });
    const { el } = await card({ entity: "media_player.studio" }, hass, 1400);
    for (let i = 0; i < 3; i++) await deepSettle(el);
    assert.ok(inLayout(el, "aside.queue massha-queue"));
    assert.equal(hass.calls.filter((c) => c.service === "get_queue").length, 1, "one request for bar and column");
  });
});

describe("<massha-card> shared state", () => {
  it("default player: configured entity, else first playing", async () => {
    assert.equal((await card()).el.playerId, "media_player.living_room");
    assert.equal((await card({ entity: "media_player.office" })).el.playerId, "media_player.office");
  });

  it("ctx.selectPlayer and ctx.openTab(params)", async () => {
    const { el } = await card();
    el.ctx.selectPlayer("media_player.kitchen");
    el.ctx.openTab("library", { open: { uri: "library://album/21" } });
    await deepSettle(el);
    assert.equal(view(el).localName, "massha-library");
    assert.equal(view(el).playerId, "media_player.kitchen");
    assert.deepEqual(view(el).params, { open: { uri: "library://album/21" } });
    el.ctx.openTab("search");
    await deepSettle(el);
    el.ctx.openTab("library");
    await deepSettle(el);
    assert.deepEqual(view(el).params, { open: { uri: "library://album/21" } }, "params stay without new ones");
    el.ctx.selectPlayer("light.kitchen");
    assert.equal(el.playerId, "media_player.kitchen", "only media players");
  });

  it("openTab ignores hidden entries", async () => {
    const { el } = await card({ tabs: ["search"] });
    el.ctx.openTab("library", { x: 1 });
    el.ctx.openTab("favorites");
    await deepSettle(el);
    assert.equal(el.panelNav, "search");
  });

  it("ctx.notify shows the hint", async () => {
    const { el } = await card();
    el.ctx.notify("Hallo", "warning");
    await deepSettle(el);
    const hint = $(el, "massha-hint") as unknown as MasshaHint;
    assert.equal(hint.visible, true);
    assert.equal(hint.text, "Hallo");
    assert.equal(hint.level, "warning");
  });
});

describe("<massha-card> events from rows", () => {
  it("massha-play from inside a view plays on the selected player", async () => {
    const { el, hass } = await card();
    fire(view(el), "massha-play", { item: track });
    await new Promise((r) => setTimeout(r, 0));
    const plays = hass.calls.filter((c) => c.service === "play_media");
    assert.equal(plays.length, 1);
    assert.deepEqual(plays[0]!.target, { entity_id: "media_player.living_room" });
    assert.deepEqual(plays[0]!.data, { media_id: track.uri, media_type: "track", enqueue: "play" });
  });

  it("massha-open switches to the library with params.open", async () => {
    const { el } = await card();
    fire(view(el), "massha-open", { item: album });
    await deepSettle(el);
    assert.equal(view(el).localName, "massha-library");
    const open = (view(el).params as { open: { uri: string; mediaType: string; name: string } }).open;
    assert.equal(open.uri, album.uri);
    assert.equal(open.mediaType, "album");
    assert.equal(open.name, "Night Drive");
  });

  it("massha-menu opens the play menu; closing restores focus to the opener", async () => {
    const { el } = await card();
    const opener = document.createElement("button");
    view(el).shadowRoot!.append(opener);
    opener.focus();
    fire(opener, "massha-menu", { item: track });
    await deepSettle(el);
    const menu = $(el, "massha-play-menu") as unknown as MasshaPlayMenu;
    assert.equal(menu.item, track);
    assert.equal(menu.playerId, "media_player.living_room");
    menu.close();
    await deepSettle(el);
    assert.equal(menu.item, undefined);
    assertSame(view(el).shadowRoot!.activeElement, opener);
  });

  it("massha-menu with actions limits the menu until it closes", async () => {
    const { el } = await card();
    fire(view(el), "massha-menu", { item: album, actions: ["next", "add"] });
    await deepSettle(el);
    const menu = $(el, "massha-play-menu") as unknown as MasshaPlayMenu;
    assert.deepEqual(menu.actions, ["next", "add"]);
    menu.close();
    await deepSettle(el);
    assert.equal(menu.actions, undefined);
    fire(view(el), "massha-menu", { item: album });
    await deepSettle(el);
    assert.equal(menu.actions, undefined, "the next menu offers everything again");
  });
});

describe("<massha-card> hass updates", () => {
  it("hassChangeIsRelevant", () => {
    const a = fakeHass();
    const sensorOnly = { ...a, states: withState(a.states, "sensor.outdoor_temperature", "8.0") };
    const player = { ...a, states: withState(a.states, "media_player.kitchen", "playing") };
    const ids = ["media_player.kitchen"];
    assert.equal(hassChangeIsRelevant(a, sensorOnly, ids), false);
    assert.equal(hassChangeIsRelevant(a, player, ids), true);
    assert.equal(hassChangeIsRelevant(a, { ...a, locale: { language: "fr" } }, ids), true);
    assert.equal(hassChangeIsRelevant(a, { ...a, entities: { ...a.entities } }, ids), true);
    assert.equal(hassChangeIsRelevant(a, { ...a, services: { music_assistant: {} } }, ids), true, "service descriptions (queue modes)");
    assert.equal(hassChangeIsRelevant(undefined, a, ids), true);
  });

  it("skips rendering for unrelated entities, re-renders for players and buttons", async () => {
    const { el, hass } = await card();
    const target = view(el);
    const sensorOnly = { ...hass, states: withState(hass.states, "sensor.outdoor_temperature", "8.0") } as FakeHass;
    el.hass = sensorOnly;
    await deepSettle(el);
    assert.equal(target.hass, hass, "the view keeps the old hass object");
    const buttonPressed = { ...sensorOnly, states: withState(sensorOnly.states, "button.office_favorite_current_song", "2026-11-30T13:00:00+00:00") } as FakeHass;
    el.hass = buttonPressed;
    await deepSettle(el);
    assert.equal(target.hass, buttonPressed);
    const playerChanged = { ...buttonPressed, states: withState(buttonPressed.states, "media_player.kitchen", "playing") } as FakeHass;
    el.hass = playerChanged;
    await deepSettle(el);
    assert.equal(target.hass, playerChanged);
  });

  it("the API always reads the newest hass (also after a skipped render)", async () => {
    const { el, hass } = await card();
    const newer = fakeHass({ states: withState(withState(hass.states, "sensor.outdoor_temperature", "9"), "media_player.living_room", "playing") });
    // Same player state object -> render skipped, but the API must use `newer`.
    newer.states["media_player.living_room"] = hass.states["media_player.living_room"]!;
    el.hass = newer;
    await deepSettle(el);
    await el.api.playPause("media_player.living_room");
    const controls = (h: FakeHass) => h.calls.filter((c) => c.domain === "media_player");
    assert.equal(controls(hass).length, 0);
    assert.equal(controls(newer).length, 1);
  });

  it("falls back to another player when the selected one leaves the configured list", async () => {
    const { el } = await card({ players: ["media_player.office", "media_player.kitchen"] });
    assert.equal(el.playerId, "media_player.office");
    el.setConfig({ type: "custom:massha-card", players: ["media_player.kitchen"] });
    await deepSettle(el);
    assert.equal(el.playerId, "media_player.kitchen");
  });
});
