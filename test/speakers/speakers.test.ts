// Speaker selection, group control, mute and transfer interactions.
import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { MaApi } from "../../src/api/ma.ts";
import { validateConfig } from "../../src/config.ts";
import { MediaPlayerFeature as F } from "../../src/core/features.ts";
import { MasshaSpeakers, SPEAKER_ICONS } from "../../src/views/speakers.ts";
import type { CardContext, HassEntity, HomeAssistant, MasshaCardConfig, NotifyLevel } from "../../src/types.ts";
import { settle } from "../helpers/dom.ts";
import { CONFIG_ENTRY_ID, fakeHass, fixture, withState, type FakeHass, type FakeHassOptions } from "../helpers/fixtures.ts";
import { assertSame } from "../components/same.ts";

const LR = "media_player.living_room";
const KITCHEN = "media_player.kitchen";
const OFFICE = "media_player.office";
const PATIO = "media_player.patio";
const STUDIO = "media_player.studio";
const BEDROOM = "media_player.bedroom";
const GROUP = "media_player.everywhere";
const TV = "media_player.tv";
const MA_FEATURES = 8320575;

const baseStates = (): Record<string, HassEntity> => fixture("hass/states.json");

afterEach(() => {
  document.body.innerHTML = "";
});

interface MountOptions extends FakeHassOptions {
  playerId?: string;
  config?: Partial<MasshaCardConfig>;
}

async function mount(options: MountOptions = {}) {
  const { playerId = LR, config = {}, ...hassOptions } = options;
  const hass = fakeHass({ language: "de", ...hassOptions });
  const notes: { text: string; level?: NotifyLevel }[] = [];
  const selected: string[] = [];
  let current: HomeAssistant = hass;
  const api = new MaApi({
    hass: () => current,
    configEntryId: () => CONFIG_ENTRY_ID,
    notify: (text, level) => notes.push({ text, level }),
  });
  const el = document.createElement("massha-speakers") as MasshaSpeakers;
  const ctx: CardContext = {
    selectPlayer: (id) => {
      selected.push(id);
      el.playerId = id;
    },
    openTab: () => {},
    notify: (text, level) => notes.push({ text, level }),
  };
  Object.assign(el, {
    hass,
    config: validateConfig({ type: "custom:massha-card", ...config }),
    playerId,
    api,
    ctx,
  });
  document.body.append(el);
  await settle(el);
  return {
    el,
    hass,
    notes,
    selected,
    /** New hass for the API (trigger time) and, unless `apiOnly`, for the tab. */
    async setStates(states: Record<string, HassEntity>, apiOnly = false) {
      const next = { ...hass, states } as FakeHass;
      current = next;
      if (!apiOnly) {
        el.hass = next;
        await settle(el);
      }
      return next;
    },
  };
}

const sr = (el: Element) => el.shadowRoot!;
const row = (el: Element, id: string) => sr(el).querySelector<HTMLElement>(`[data-entity="${id}"]`)!;
const rowIds = (el: Element) => [...sr(el).querySelectorAll<HTMLElement>(".row")].map((r) => r.dataset.entity);
const text = (node: Element | null | undefined) => (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const button = (el: Element, id: string, cls: string) => row(el, id).querySelector<HTMLButtonElement>(`button.${cls}`);
const calls = (hass: FakeHass) => hass.calls.map((c) => [`${c.domain}.${c.service}`, c.data, c.target?.entity_id]);
const tick = () => new Promise((r) => setTimeout(r, 0));

function grouped(members: string[], states = baseStates()) {
  let next = states;
  for (const id of members) next = withState(next, id, next[id]!.state, { group_members: members });
  return next;
}

describe("list", () => {
  it("shows the MA speakers sorted by name; displays, hidden entities and non-MA players stay out", async () => {
    const { el } = await mount();
    assert.deepEqual(rowIds(el), [BEDROOM, GROUP, KITCHEN, LR, OFFICE, PATIO, STUDIO]);
    assert.equal(sr(el).querySelector("ul.list")!.getAttribute("aria-label"), "Music-Assistant-Lautsprecher");
  });

  it("keeps the configured order of `players`", async () => {
    const { el } = await mount({ config: { players: [OFFICE, LR, KITCHEN] } });
    assert.deepEqual(rowIds(el), [OFFICE, LR, KITCHEN]);
  });

  it("row: icon, name, status and the current title while playing/paused", async () => {
    const { el } = await mount();
    assert.equal(row(el, LR).querySelector(".icon ha-icon")!.getAttribute("icon"), "mdi:speaker");
    assert.equal(text(row(el, LR).querySelector(".name")), "Living Room");
    assert.equal(text(row(el, LR).querySelector(".status")), "Spielt · Night Drive · Demo Artist");
    assert.equal(text(row(el, OFFICE).querySelector(".status")), "Pausiert · Blue Hour · The Placeholders");
    assert.equal(text(row(el, KITCHEN).querySelector(".status")), "Bereit");
    assert.equal(text(row(el, BEDROOM).querySelector(".status")), "Nicht verfügbar");
    // Ready keeps the last medium (MA), like the header: "Bereit · Title · Artist".
    assert.equal(text(row(el, STUDIO).querySelector(".status")), "Bereit · Quiet Morning · The Placeholders");
    assert.equal(text(row(el, PATIO).querySelector(".status")), "Pausiert · Sunday Talk · Demo Host");
  });

  it("English texts", async () => {
    const { el } = await mount({ language: "en" });
    assert.equal(text(row(el, LR).querySelector(".status")), "Playing · Night Drive · Demo Artist");
    assert.equal(text(row(el, BEDROOM).querySelector(".status")), "Unavailable");
    assert.equal(button(el, KITCHEN, "join")!.getAttribute("aria-label"), "Play along: Kitchen");
    assert.equal(button(el, KITCHEN, "transfer")!.getAttribute("aria-label"), "Transfer to Kitchen");
  });

  it("the selected player is marked (accent row, aria-pressed) and stays in place", async () => {
    const { el } = await mount({ playerId: KITCHEN });
    assert.ok(row(el, KITCHEN).classList.contains("selected"));
    assert.equal(button(el, KITCHEN, "select")!.getAttribute("aria-pressed"), "true");
    assert.equal(button(el, LR, "select")!.getAttribute("aria-pressed"), "false");
    assert.deepEqual(rowIds(el), [BEDROOM, GROUP, KITCHEN, LR, OFFICE, PATIO, STUDIO]);
  });

  it("unavailable players are dimmed and have no controls", async () => {
    const { el } = await mount();
    const r = row(el, BEDROOM);
    assert.ok(r.classList.contains("unavailable"));
    assert.equal(button(el, BEDROOM, "select")!.disabled, true);
    assertSame(r.querySelector(".actions"), null);
    assertSame(r.querySelector(".volume"), null);
    assert.equal(r.querySelectorAll("button").length, 1, "only the (disabled) row button");
  });

  it("empty and loading states", async () => {
    const { el } = await mount();
    el.hass = { ...el.hass!, states: {}, entities: {} };
    await settle(el);
    assert.equal(text(sr(el).querySelector(".placeholder .title")), "Keine Music-Assistant-Lautsprecher gefunden");
    el.hass = undefined;
    await settle(el);
    assert.equal(sr(el).querySelector(".placeholder")!.getAttribute("role"), "status");
  });
});

describe("selection", () => {
  it("a tap on a row selects the player", async () => {
    const { el, selected, hass } = await mount();
    button(el, KITCHEN, "select")!.click();
    await settle(el);
    assert.deepEqual(selected, [KITCHEN]);
    assert.ok(row(el, KITCHEN).classList.contains("selected"));
    assert.ok(!row(el, LR).classList.contains("selected"));
    assert.equal(hass.calls.length, 0, "selecting calls no service");
  });

  it("tapping the selected or an unavailable player does nothing", async () => {
    const { el, selected } = await mount();
    button(el, LR, "select")!.click();
    el.selectPlayer(BEDROOM);
    assert.deepEqual(selected, []);
  });
});

describe("volume and mute", () => {
  it("slider shows the level and sets the volume on release", async () => {
    const { el, hass } = await mount();
    const slider = row(el, KITCHEN).querySelector("massha-slider")!;
    assert.equal(slider.value, 20);
    assert.equal(slider.label, "Lautstärke Kitchen");
    assert.equal(text(row(el, KITCHEN).querySelector(".volume .value")), "20 %");
    slider.dispatchEvent(new CustomEvent("value-input", { detail: { value: 30 }, bubbles: true, composed: true }));
    await tick();
    assert.equal(hass.calls.length, 0, "no call while dragging");
    slider.dispatchEvent(new CustomEvent("value-change", { detail: { value: 42 }, bubbles: true, composed: true }));
    await tick();
    assert.deepEqual(calls(hass), [["media_player.volume_set", { volume_level: 0.42 }, KITCHEN]]);
  });

  it("mute toggles from the current state", async () => {
    const { el, hass } = await mount();
    const officeMute = button(el, OFFICE, "mute")!;
    assert.equal(officeMute.getAttribute("aria-label"), "Office stummschalten");
    assert.equal(officeMute.getAttribute("aria-pressed"), "true");
    assert.equal(officeMute.querySelector("ha-icon")!.getAttribute("icon"), SPEAKER_ICONS.muted);
    officeMute.click();
    button(el, KITCHEN, "mute")!.click();
    await settle(el);
    assert.deepEqual(calls(hass), [
      ["media_player.volume_mute", { is_volume_muted: false }, OFFICE],
      ["media_player.volume_mute", { is_volume_muted: true }, KITCHEN],
    ]);
  });

  it("no volume controls without VOLUME_SET/VOLUME_MUTE; no call either", async () => {
    const states = withState(baseStates(), KITCHEN, "idle", { supported_features: MA_FEATURES & ~F.VOLUME_SET & ~F.VOLUME_MUTE });
    const { el, hass, notes } = await mount({ states });
    assertSame(row(el, KITCHEN).querySelector(".volume"), null);
    assert.equal(await el.setVolume(KITCHEN, 50), false);
    assert.equal(await el.toggleMute(KITCHEN), false);
    assert.equal(hass.calls.length, 0);
    assert.equal(notes.at(-1)!.text, "Kitchen unterstützt das nicht");
  });
});

describe("play along (sync group)", () => {
  it("join: the selected player becomes leader of the other one", async () => {
    const { el, hass } = await mount();
    const join = button(el, KITCHEN, "join")!;
    assert.equal(join.getAttribute("aria-pressed"), "false");
    // Label in name: the name starts with the visible label "Mitspielen".
    assert.equal(join.getAttribute("aria-label"), "Mitspielen: Kitchen");
    assert.equal(text(join.querySelector(".label")), "Mitspielen");
    assert.equal(join.hasAttribute("title"), false);
    join.click();
    await settle(el);
    assert.deepEqual(calls(hass), [["media_player.join", { group_members: [KITCHEN] }, LR]]);
  });

  it("members are shown as joined and summarized; a tap unjoins the member", async () => {
    const { el, hass } = await mount({ states: grouped([LR, KITCHEN]) });
    const join = button(el, KITCHEN, "join")!;
    assert.equal(join.getAttribute("aria-pressed"), "true");
    // Same name and label when joined; only aria-pressed changes.
    assert.equal(join.getAttribute("aria-label"), "Mitspielen: Kitchen");
    assert.equal(text(join.querySelector(".label")), "Mitspielen");
    assert.equal(join.querySelector("ha-icon")!.getAttribute("icon"), SPEAKER_ICONS.joined);
    assert.equal(button(el, OFFICE, "join")!.getAttribute("aria-pressed"), "false");
    assert.equal(text(row(el, LR).querySelector(".note.sync")), "Spielt zusammen mit: Kitchen");
    // The row button is described by its status and the group summary.
    const select = button(el, LR, "select")!;
    assert.equal(select.getAttribute("aria-label"), "Living Room auswählen");
    const described = select.getAttribute("aria-describedby")!.split(" ").map((id) => text(sr(el).getElementById(id)));
    assert.deepEqual(described, ["Spielt · Night Drive · Demo Artist", "Spielt zusammen mit: Kitchen"]);
    join.click();
    await settle(el);
    assert.deepEqual(calls(hass), [["media_player.unjoin", {}, KITCHEN]]);
  });

  it("summary follows state changes", async () => {
    const { el, setStates } = await mount();
    assertSame(row(el, LR).querySelector(".note.sync"), null);
    await setStates(grouped([LR, KITCHEN, OFFICE]));
    assert.equal(text(row(el, LR).querySelector(".note.sync")), "Spielt zusammen mit: Kitchen, Office");
    await setStates(baseStates());
    assertSame(row(el, LR).querySelector(".note.sync"), null);
  });

  it("selected member: joins go to the leader, leaving the leader means the member leaves", async () => {
    const { el, hass } = await mount({ playerId: KITCHEN, states: grouped([LR, KITCHEN]) });
    assert.equal(text(row(el, KITCHEN).querySelector(".note.sync")), "Spielt zusammen mit: Living Room");
    assert.equal(button(el, LR, "join")!.getAttribute("aria-pressed"), "true");
    button(el, LR, "join")!.click();
    await settle(el);
    button(el, OFFICE, "join")!.click();
    await settle(el);
    assert.deepEqual(calls(hass), [
      ["media_player.unjoin", {}, KITCHEN],
      ["media_player.join", { group_members: [OFFICE] }, LR],
    ]);
  });

  it("selected player without GROUPING: grouping hidden, short hint", async () => {
    const states = withState(baseStates(), LR, "playing", { supported_features: MA_FEATURES & ~F.GROUPING });
    const { el } = await mount({ states });
    assert.equal(sr(el).querySelectorAll("button.join").length, 0);
    assert.equal(text(row(el, LR).querySelector(".note.sync-unsupported")), "Living Room kann keine Lautsprecher gruppieren.");
  });

  it("MA group player selected (live mask 7796287): no grouping, hint, members shown", async () => {
    const states = withState(baseStates(), GROUP, "idle", { group_members: [LR, KITCHEN] });
    const { el } = await mount({ playerId: GROUP, states });
    assert.equal(sr(el).querySelectorAll("button.join").length, 0);
    assert.equal(text(row(el, GROUP).querySelector(".note.sync-unsupported")), "Everywhere kann keine Lautsprecher gruppieren.");
    assert.equal(text(row(el, GROUP).querySelector(".note.members")), "Mitglieder: Living Room, Kitchen");
  });

  it("other players without GROUPING (e.g. group players) get no join button", async () => {
    const { el } = await mount();
    assert.equal(button(el, GROUP, "join"), null);
    assert.ok(button(el, KITCHEN, "join"));
  });

  it("no service call when a feature is missing at trigger time", async () => {
    const { el, hass, notes, setStates } = await mount();
    const join = button(el, KITCHEN, "join")!;
    // Leader lost GROUPING after rendering: the API guard stops the call.
    await setStates(withState(baseStates(), LR, "playing", { supported_features: MA_FEATURES & ~F.GROUPING }), true);
    join.click();
    await settle(el);
    assert.equal(hass.calls.length, 0);
    assert.equal(notes.at(-1)!.text, "Living Room unterstützt das nicht");
    // The new member lost GROUPING: the tab stops the call.
    await setStates(withState(baseStates(), KITCHEN, "idle", { supported_features: MA_FEATURES & ~F.GROUPING }), true);
    join.click();
    await settle(el);
    assert.equal(hass.calls.length, 0);
    assert.equal(notes.at(-1)!.text, "Kitchen unterstützt das nicht");
    assert.equal(notes.at(-1)!.level, "warning");
  });

  it("a running join marks its button aria-disabled and keeps the focus there (no double call)", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { el, hass } = await mount({ responses: { "media_player.join": () => gate } });
    const join = button(el, KITCHEN, "join")!;
    join.focus();
    join.click();
    await settle(el);
    assert.equal(button(el, KITCHEN, "join")!.getAttribute("aria-disabled"), "true");
    assert.equal(button(el, KITCHEN, "join")!.disabled, false, "not disabled: the focus would drop to the body");
    assertSame(sr(el).activeElement, join);
    button(el, KITCHEN, "join")!.click();
    assert.equal(await el.toggleJoin(KITCHEN), false);
    release();
    await settle(el);
    assert.equal(button(el, KITCHEN, "join")!.hasAttribute("aria-disabled"), false);
    assertSame(sr(el).activeElement, join, "the same element keeps the focus");
    assert.equal(hass.calls.length, 1);
  });
});

describe("transfer", () => {
  it("transfer_queue with source_player and auto_play, then the target is selected", async () => {
    const { el, hass, selected, notes } = await mount();
    const transfer = button(el, KITCHEN, "transfer")!;
    assert.equal(transfer.getAttribute("aria-label"), "Übertragen nach Kitchen");
    assert.equal(text(transfer.querySelector(".label")), "Übertragen");
    transfer.focus();
    transfer.click();
    await settle(el);
    // The target row becomes the selected one without a transfer button: its row button has the focus.
    assertSame(sr(el).activeElement, button(el, KITCHEN, "select"));
    assert.deepEqual(calls(hass), [["music_assistant.transfer_queue", { source_player: LR, auto_play: true }, KITCHEN]]);
    assert.deepEqual(selected, [KITCHEN]);
    assert.ok(row(el, KITCHEN).classList.contains("selected"));
    assert.equal(notes.at(-1)!.text, "Wiedergabe läuft jetzt auf Kitchen");
  });

  it("offered to every other available MA player, also to group players", async () => {
    const { el } = await mount();
    assert.ok(button(el, GROUP, "transfer"));
    assert.ok(button(el, OFFICE, "transfer"));
    assert.equal(button(el, LR, "transfer"), null, "not to itself");
    assert.equal(button(el, BEDROOM, "transfer"), null, "not to unavailable players");
  });

  it("only when the selected player has an active MA queue", async () => {
    const states = withState(baseStates(), LR, "playing", { active_queue: null });
    const { el, hass } = await mount({ states });
    assert.equal(sr(el).querySelectorAll("button.transfer").length, 0);
    assert.equal(await el.transferTo(KITCHEN), false);
    assert.equal(hass.calls.length, 0);
  });

  it("no selection change when the call fails", async () => {
    const { el, selected, notes } = await mount({
      responses: {
        "music_assistant.transfer_queue": () => {
          throw new Error("No active queue");
        },
      },
    });
    button(el, KITCHEN, "transfer")!.click();
    await settle(el);
    assert.deepEqual(selected, []);
    assert.equal(notes.at(-1)!.level, "error");
  });

  it("not to non-MA players", async () => {
    const { el } = await mount({ config: { players: [LR, TV] } });
    assert.equal(button(el, TV, "transfer"), null);
  });
});

describe("group players", () => {
  it("recognizable as group with members", async () => {
    const states = withState(baseStates(), GROUP, "idle", { group_members: [LR, KITCHEN, OFFICE] });
    const { el } = await mount({ states });
    const r = row(el, GROUP);
    assert.ok(r.classList.contains("group"));
    assert.equal(text(r.querySelector(".badge")), "Gruppe");
    const described = button(el, GROUP, "select")!.getAttribute("aria-describedby")!.split(" ");
    assert.deepEqual(described.map((id) => text(sr(el).getElementById(id))), [
      "Gruppe",
      "Bereit",
      "Mitglieder: Living Room, Kitchen, Office",
    ]);
    assert.equal(r.querySelector(".icon ha-icon")!.getAttribute("icon"), "mdi:speaker-multiple");
    assert.equal(text(r.querySelector(".note.members")), "Mitglieder: Living Room, Kitchen, Office");
  });

  it("HA groups (entity_id) show their members, too", async () => {
    const { el } = await mount({ config: { players: [LR, "media_player.downstairs"] } });
    assert.equal(text(row(el, "media_player.downstairs").querySelector(".note.members")), "Mitglieder: Living Room, Kitchen");
  });
});

describe("power", () => {
  it("only with TURN_ON/TURN_OFF", async () => {
    const { el, hass, setStates } = await mount({ config: { players: [LR, TV] } });
    assert.equal(button(el, LR, "power"), null, "MA speakers have no TURN_ON/TURN_OFF");
    const power = button(el, TV, "power")!;
    assert.equal(power.getAttribute("aria-label"), "TV einschalten");
    power.click();
    await settle(el);
    await setStates(withState(baseStates(), TV, "on"));
    assert.equal(button(el, TV, "power")!.getAttribute("aria-label"), "TV ausschalten");
    button(el, TV, "power")!.click();
    await settle(el);
    assert.deepEqual(calls(hass), [
      ["media_player.turn_on", {}, TV],
      ["media_player.turn_off", {}, TV],
    ]);
  });

  it("no call without the feature", async () => {
    const { el, hass } = await mount();
    assert.equal(await el.togglePower(KITCHEN), false);
    assert.equal(hass.calls.length, 0);
  });
});

describe("updates", () => {
  it("redraws only for changes of the shown players", async () => {
    const { el } = await mount();
    let renders = 0;
    const host = el as unknown as { render: () => unknown };
    const original = host.render.bind(el);
    host.render = () => {
      renders++;
      return original();
    };
    const hass = el.hass!;
    el.hass = { ...hass, states: withState(hass.states, "sensor.outdoor_temperature", "9") };
    await settle(el);
    el.hass = { ...el.hass, states: withState(el.hass.states, "button.living_room_favorite_current_song", "2026-11-30T13:00:00Z") };
    await settle(el);
    el.hass = { ...el.hass, themes: { darkMode: true } };
    await settle(el);
    assert.equal(renders, 0);
    el.hass = { ...el.hass, states: withState(el.hass.states, KITCHEN, "playing", { media_title: "Song" }) };
    await settle(el);
    assert.equal(renders, 1);
    assert.equal(text(row(el, KITCHEN).querySelector(".status")), "Spielt · Song");
    el.playerId = KITCHEN;
    await settle(el);
    assert.equal(renders, 2);
  });
});
