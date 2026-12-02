// Speaker availability, grouping and transfer rules.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  GROUP_ICON,
  activeQueueOf,
  groupMembersOf,
  groupPlayerMembers,
  isGroupPlayer,
  isMaPlayer,
  nowPlayingText,
  shownEntityIds,
  speakerView,
  speakersChanged,
  statusOf,
  syncGroupOf,
} from "../../src/views/speakers/model.ts";
import type { HassEntity } from "../../src/types.ts";
import { fakeHass, withState } from "../helpers/fixtures.ts";

const LR = "media_player.living_room";
const KITCHEN = "media_player.kitchen";
const OFFICE = "media_player.office";
const GROUP = "media_player.everywhere";

describe("statusOf", () => {
  it("maps HA states to the shown status", () => {
    assert.equal(statusOf("playing"), "playing");
    assert.equal(statusOf("paused"), "paused");
    assert.equal(statusOf("buffering"), "buffering");
    assert.equal(statusOf("off"), "off");
    for (const s of ["idle", "on", "standby"]) assert.equal(statusOf(s), "idle");
    for (const s of ["unavailable", "unknown", undefined]) assert.equal(statusOf(s), "unavailable");
  });
});

describe("groups", () => {
  const hass = fakeHass();

  it("group_members: strings only, without duplicates", () => {
    const s = { attributes: { group_members: [LR, KITCHEN, LR, 3, ""] } } as unknown as HassEntity;
    assert.deepEqual(groupMembersOf(s), [LR, KITCHEN]);
    assert.deepEqual(groupMembersOf(undefined), []);
  });

  it("group players: MA type group or HA group (entity_id list)", () => {
    assert.equal(isGroupPlayer(hass.states[GROUP]), true);
    assert.equal(isGroupPlayer(hass.states["media_player.downstairs"]), true);
    assert.equal(isGroupPlayer(hass.states[LR]), false);
    assert.equal(isGroupPlayer(undefined), false);
    assert.deepEqual(groupPlayerMembers(hass.states["media_player.downstairs"]), [LR, KITCHEN]);
    const states = withState(hass.states, GROUP, "idle", { group_members: [GROUP, LR, OFFICE] });
    assert.deepEqual(groupPlayerMembers(states[GROUP]), [LR, OFFICE]);
  });

  it("sync group: leader first, partners without the player itself", () => {
    assert.deepEqual(syncGroupOf(hass, LR), { leader: LR, partners: [] });
    let states = withState(hass.states, LR, "playing", { group_members: [LR, KITCHEN, OFFICE] });
    states = withState(states, KITCHEN, "playing", { group_members: [LR, KITCHEN, OFFICE] });
    const grouped = fakeHass({ states });
    assert.deepEqual(syncGroupOf(grouped, LR), { leader: LR, partners: [KITCHEN, OFFICE] });
    assert.deepEqual(syncGroupOf(grouped, KITCHEN), { leader: LR, partners: [LR, OFFICE] });
    // Only itself in the list: not grouped.
    const alone = fakeHass({ states: withState(hass.states, LR, "idle", { group_members: [LR] }) });
    assert.deepEqual(syncGroupOf(alone, LR), { leader: LR, partners: [] });
    // A group player has members, not sync partners.
    const group = fakeHass({ states: withState(hass.states, GROUP, "idle", { group_members: [LR, KITCHEN] }) });
    assert.deepEqual(syncGroupOf(group, GROUP), { leader: GROUP, partners: [] });
    assert.equal(syncGroupOf(undefined, LR), undefined);
    assert.equal(syncGroupOf(hass, undefined), undefined);
  });
});

describe("row view", () => {
  const hass = fakeHass();

  it("title line while playing or paused", () => {
    assert.equal(nowPlayingText(hass.states[LR]), "Night Drive · Demo Artist");
    assert.equal(nowPlayingText(hass.states[OFFICE]), "Blue Hour · The Placeholders");
    assert.equal(nowPlayingText(hass.states[KITCHEN]), undefined);
    const titleOnly = withState(hass.states, LR, "playing", { media_artist: undefined });
    assert.equal(nowPlayingText(titleOnly[LR]), "Night Drive");
  });

  it("features of a normal MA speaker", () => {
    const v = speakerView(hass, KITCHEN);
    assert.equal(v.name, "Kitchen");
    assert.equal(v.icon, "mdi:speaker");
    assert.equal(v.status, "idle");
    assert.equal(v.volume, 0.2);
    assert.equal(v.canMute, true);
    assert.equal(v.canGroup, true);
    assert.equal(v.canTurnOn, false, "live MA speakers have no TURN_ON");
    assert.equal(v.canTurnOff, false);
    assert.equal(v.ma, true);
    assert.equal(v.activeQueue, "demo_queue_kitchen");
  });

  it("group player: group icon, members, no grouping", () => {
    const states = withState(hass.states, GROUP, "idle", { group_members: [LR, KITCHEN] });
    const v = speakerView(fakeHass({ states }), GROUP);
    assert.equal(v.group, true);
    assert.equal(v.icon, GROUP_ICON);
    assert.deepEqual(v.memberNames, ["Living Room", "Kitchen"]);
    assert.equal(v.canGroup, false);
    assert.equal(v.volume, undefined);
  });

  it("unavailable: no controls at all", () => {
    const v = speakerView(hass, "media_player.bedroom");
    assert.equal(v.available, false);
    assert.equal(v.status, "unavailable");
    assert.equal(v.volume, undefined);
    assert.equal(v.canMute || v.canGroup || v.canTurnOn || v.canTurnOff, false);
    assert.equal(v.activeQueue, undefined);
  });

  it("power and MA detection for a non-MA player", () => {
    const v = speakerView(hass, "media_player.tv");
    assert.equal(v.status, "off");
    assert.equal(v.canTurnOn, true);
    assert.equal(v.canTurnOff, false);
    assert.equal(v.volume, undefined, "no volume while off");
    assert.equal(v.ma, false);
    const on = speakerView(fakeHass({ states: withState(hass.states, "media_player.tv", "on", { volume_level: 0.5 }) }), "media_player.tv");
    assert.equal(on.canTurnOn, false);
    assert.equal(on.canTurnOff, true);
    assert.equal(on.volume, 0.5);
    assert.equal(isMaPlayer(hass, KITCHEN), true);
  });

  it("active queue: only a non-empty string", () => {
    assert.equal(activeQueueOf(hass.states[LR]), "demo_queue_living_room");
    assert.equal(activeQueueOf(withState(hass.states, LR, "paused", { active_queue: null })[LR]), undefined);
    assert.equal(activeQueueOf(undefined), undefined);
  });
});

describe("relevance", () => {
  it("shown ids include group and sync members", () => {
    let states = withState(fakeHass().states, GROUP, "idle", { group_members: ["media_player.garage"] });
    states = withState(states, LR, "playing", { group_members: [LR, "media_player.hall_display"] });
    const ids = shownEntityIds(fakeHass({ states }), [LR, GROUP]);
    assert.deepEqual(ids.sort(), [GROUP, "media_player.garage", "media_player.hall_display", LR].sort());
  });

  it("only changes of shown entities, registries or language count", () => {
    const a = fakeHass();
    const ids = [LR, KITCHEN];
    assert.equal(speakersChanged(a, a, ids), false);
    const sensor = { ...a, states: withState(a.states, "sensor.outdoor_temperature", "8") };
    assert.equal(speakersChanged(a, sensor, ids), false);
    const button = { ...a, states: withState(a.states, "button.living_room_favorite_current_song", "2026-11-30T13:00:00Z") };
    assert.equal(speakersChanged(a, button, ids), false);
    const dark = { ...a, themes: { darkMode: true } };
    assert.equal(speakersChanged(a, dark, ids), false, "colors follow CSS variables");
    assert.equal(speakersChanged(a, { ...a, states: withState(a.states, KITCHEN, "playing") }, ids), true);
    assert.equal(speakersChanged(a, { ...a, entities: { ...a.entities } }, ids), true);
    assert.equal(speakersChanged(a, { ...a, locale: { language: "de" } }, ids), true);
    assert.equal(speakersChanged(undefined, a, ids), true);
  });
});
