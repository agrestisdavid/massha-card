// Checks Home Assistant feature bits and trigger-time rejection of unavailable or unsupported controls.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MediaPlayerFeature as F, featuresOf, supports } from "../../src/core/features.ts";
import { canRun, isUnavailableState, run } from "../../src/core/guard.ts";
import type { HassEntity } from "../../src/types.ts";
import { fakeHass, withState } from "../helpers/fixtures.ts";

const MA_FEATURES = 8320575;

function entity(state: string, supported?: number): HassEntity {
  return {
    entity_id: "media_player.x",
    state,
    attributes: supported === undefined ? {} : { supported_features: supported },
    last_changed: "",
    last_updated: "",
  };
}

describe("features", () => {
  it("has the HA bit values", () => {
    assert.equal(F.PAUSE, 1);
    assert.equal(F.PLAY_MEDIA, 512);
    assert.equal(F.PLAY, 16384);
    assert.equal(F.GROUPING, 524288);
    assert.equal(F.BROWSE_MEDIA, 131072);
  });

  it("featuresOf tolerates missing/invalid values", () => {
    assert.equal(featuresOf(undefined), 0);
    assert.equal(featuresOf(entity("on")), 0);
    assert.equal(featuresOf(entity("on", Number.NaN)), 0);
    assert.equal(featuresOf(entity("on", 5)), 5);
  });

  it("number need: every bit required", () => {
    const e = entity("on", F.PLAY | F.PAUSE | F.SEEK);
    assert.equal(supports(e, F.PLAY | F.PAUSE), true);
    assert.equal(supports(e, F.PLAY | F.VOLUME_SET), false);
    assert.equal(supports(e, 0), true);
  });

  it("array need: any mask suffices", () => {
    const e = entity("on", F.PLAY);
    assert.equal(supports(e, [F.PAUSE, F.PLAY]), true);
    assert.equal(supports(e, [F.PAUSE, F.SEEK]), false);
    assert.equal(supports(e, []), true);
  });

  it("MA speaker mask: no turn_on/turn_off, but play_media/grouping", () => {
    const e = entity("idle", MA_FEATURES);
    assert.equal(supports(e, F.TURN_ON), false);
    assert.equal(supports(e, F.TURN_OFF), false);
    assert.equal(supports(e, F.PLAY_MEDIA | F.GROUPING | F.SHUFFLE_SET | F.REPEAT_SET), true);
  });
});

describe("guard.canRun", () => {
  const hass = fakeHass();

  it("passes for an available player with the feature", () => {
    const result = canRun(hass, "media_player.living_room", F.PLAY_MEDIA);
    assert.equal(result.ok, true);
  });

  it("rejects without hass, missing entity, unavailable, unknown, unsupported", () => {
    assert.deepEqual(canRun(undefined, "media_player.living_room"), { ok: false, reason: "no_hass" });
    assert.deepEqual(canRun(hass, undefined), { ok: false, reason: "missing" });
    assert.deepEqual(canRun(hass, "media_player.nope"), { ok: false, reason: "missing" });
    assert.deepEqual(canRun(hass, "media_player.bedroom", 0), { ok: false, reason: "unavailable" });
    const unknown = fakeHass({ states: withState(hass.states, "media_player.kitchen", "unknown") });
    assert.deepEqual(canRun(unknown, "media_player.kitchen"), { ok: false, reason: "unavailable" });
    assert.deepEqual(canRun(hass, "media_player.kitchen", F.TURN_ON), { ok: false, reason: "unsupported" });
  });

  it("allowUnknown accepts buttons that were never pressed", () => {
    assert.equal(canRun(hass, "button.living_room_favorite_current_song").ok, false);
    assert.equal(canRun(hass, "button.living_room_favorite_current_song", 0, { allowUnknown: true }).ok, true);
    assert.equal(canRun(hass, "button.bedroom_favorite_current_song", 0, { allowUnknown: true }).ok, false);
  });

  it("isUnavailableState", () => {
    assert.equal(isUnavailableState(undefined), true);
    assert.equal(isUnavailableState("unavailable"), true);
    assert.equal(isUnavailableState("unknown"), true);
    assert.equal(isUnavailableState("unknown", true), false);
    assert.equal(isUnavailableState("off"), false);
  });
});

describe("guard.run", () => {
  it("does not call the action when rejected and reports the reason", async () => {
    const hass = fakeHass();
    let called = false;
    const rejected: unknown[] = [];
    const result = await run(
      hass,
      "media_player.bedroom",
      F.PLAY_MEDIA,
      async () => {
        called = true;
      },
      (reason, id) => rejected.push([reason, id]),
    );
    assert.equal(called, false);
    assert.deepEqual(result, { ok: false, reason: "unavailable" });
    assert.deepEqual(rejected, [["unavailable", "media_player.bedroom"]]);
  });

  it("reads the state at call time (not an older snapshot)", async () => {
    const before = fakeHass();
    const after = fakeHass({ states: withState(before.states, "media_player.living_room", "unavailable") });
    assert.equal(canRun(before, "media_player.living_room").ok, true);
    const result = await run(after, "media_player.living_room", 0, async () => "ran");
    assert.equal(result.ok, false);
  });

  it("passes the action result through", async () => {
    const hass = fakeHass();
    const result = await run(hass, "media_player.living_room", F.PLAY, async (stateObj) => stateObj.state);
    assert.deepEqual(result, { ok: true, value: "playing" });
  });
});
