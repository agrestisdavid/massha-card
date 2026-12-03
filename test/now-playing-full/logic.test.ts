// Pure helpers of the playback views (src/panel/now-playing-full/logic.ts) and the player-info
// rules they build on, plus the texts of the full-card player and the player bar.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { QueueInfo } from "../../src/api/types.ts";
import { hasMaQueue, isGroupPlayer, mediaKey, nowPlaying, playerStatus } from "../../src/components/player-info.ts";
import en from "../../src/i18n/en.ts";
import de from "../../src/i18n/locales/de.ts";
import {
  SEEK_HOLD_MS,
  SWIPE_CLOSE_PX,
  SWIPE_FLICK_PX,
  heldPosition,
  isSwipeClose,
  nextRepeat,
  playerHassRelevant,
  playerView,
  repeatOf,
  showsProgress,
  shuffleOf,
  sourceInfo,
  volumeIcon,
  volumeOf,
} from "../../src/panel/now-playing-full/logic.ts";
import type { HassEntity, HomeAssistant } from "../../src/types.ts";
import { fakeHass, withState } from "../helpers/fixtures.ts";

function entity(state: string, attributes: Record<string, unknown> = {}): HassEntity {
  return { entity_id: "media_player.demo", state, attributes, last_changed: "", last_updated: "" };
}

describe("player info", () => {
  it("status per state", () => {
    assert.equal(playerStatus(entity("playing")), "playing");
    assert.equal(playerStatus(entity("paused")), "paused");
    assert.equal(playerStatus(entity("buffering")), "buffering");
    assert.equal(playerStatus(entity("idle")), "idle");
    assert.equal(playerStatus(entity("on")), "idle");
    assert.equal(playerStatus(entity("off")), "off");
    assert.equal(playerStatus(entity("unavailable")), "unavailable");
    assert.equal(playerStatus(entity("unknown")), "unavailable");
    assert.equal(playerStatus(undefined), "unavailable");
  });

  it("now playing needs a title and an available, switched-on player", () => {
    const a = { media_title: "Song", media_artist: "Artist", media_album_name: "Album", entity_picture: "/x.jpg" };
    assert.deepEqual(nowPlaying(entity("paused", a)), {
      title: "Song",
      artist: "Artist",
      album: "Album",
      image: "/x.jpg",
      subtitle: "Artist · Album",
    });
    assert.equal(nowPlaying(entity("idle", { media_content_id: "x" })), undefined);
    assert.equal(nowPlaying(entity("off", a)), undefined);
    assert.equal(nowPlaying(entity("unavailable", a)), undefined);
    assert.equal(nowPlaying(entity("playing", { media_title: "Only" }))!.subtitle, "");
    assert.equal(nowPlaying(entity("playing", { media_title: "T", media_album_artist: "AA" }))!.artist, "AA");
    assert.equal(nowPlaying(entity("playing", { media_title: "T", entity_picture_local: "/l" }))!.image, "/l");
  });

  it("MA queue only for MA sources", () => {
    assert.equal(hasMaQueue(entity("playing", { app_id: "music_assistant", active_queue: "q" })), true);
    assert.equal(hasMaQueue(entity("playing", {})), true);
    assert.equal(hasMaQueue(entity("playing", { app_id: "com.apple.tvairplayd", active_queue: null })), false);
    assert.equal(hasMaQueue(entity("playing", { app_id: "spotify" })), false);
    assert.equal(hasMaQueue(entity("playing", { app_id: "music_assistant", active_queue: null })), false);
    assert.equal(hasMaQueue(undefined), false);
  });

  it("group players and media keys", () => {
    assert.equal(isGroupPlayer(entity("idle", { mass_player_type: "group" })), true);
    assert.equal(isGroupPlayer(entity("idle", { mass_player_type: "player" })), false);
    const a = entity("playing", { media_content_id: "u://1", media_title: "T", volume_level: 0.2 });
    const b = entity("paused", { media_content_id: "u://1", media_title: "T", volume_level: 0.9 });
    assert.equal(mediaKey("p", a), mediaKey("p", b));
    assert.notEqual(mediaKey("p", a), mediaKey("q", a));
    assert.notEqual(mediaKey("p", a), mediaKey("p", entity("playing", { media_content_id: "u://2", media_title: "T" })));
  });
});

describe("transport helpers", () => {
  it("repeat cycle", () => {
    assert.equal(nextRepeat("off"), "all");
    assert.equal(nextRepeat("all"), "one");
    assert.equal(nextRepeat("one"), "off");
    assert.equal(repeatOf(entity("playing", { repeat: "one" })), "one");
    assert.equal(repeatOf(entity("playing", {})), undefined);
    assert.equal(repeatOf(entity("playing", { repeat: "weird" })), undefined);
  });

  it("shuffle and volume readers", () => {
    assert.equal(shuffleOf(entity("playing", { shuffle: true })), true);
    assert.equal(shuffleOf(entity("playing", {})), undefined);
    assert.equal(volumeOf(entity("playing", { volume_level: 0.35 })), 0.35);
    assert.equal(volumeOf(entity("playing", { volume_level: 3 })), 1);
    assert.equal(volumeOf(entity("playing", {})), undefined);
  });

  it("volume icon", () => {
    assert.equal(volumeIcon(0.5, true), "mdi:volume-off");
    assert.equal(volumeIcon(0, false), "mdi:volume-off");
    assert.equal(volumeIcon(0.2, false), "mdi:volume-low");
    assert.equal(volumeIcon(0.5, false), "mdi:volume-medium");
    assert.equal(volumeIcon(0.9, false), "mdi:volume-high");
    assert.equal(volumeIcon(undefined, false), "mdi:volume-high");
  });

  it("held seek position", () => {
    const playing = entity("playing", { media_position_updated_at: "t1" });
    const hold = { playerId: "p", value: 100, at: 1_000, updatedAt: "t1" };
    assert.equal(heldPosition(hold, "p", playing, 214, 3_000), 102);
    assert.equal(heldPosition(hold, "p", entity("paused", { media_position_updated_at: "t1" }), 214, 3_000), 100);
    assert.equal(heldPosition(hold, "p", playing, 101, 3_000), 101, "clamped to the duration");
    assert.equal(heldPosition(hold, "p", entity("playing", { media_position_updated_at: "t2" }), 214, 2_000), undefined);
    assert.equal(heldPosition(hold, "q", playing, 214, 2_000), undefined);
    assert.equal(heldPosition(hold, "p", playing, 214, 1_000 + SEEK_HOLD_MS), undefined);
    assert.equal(heldPosition(undefined, "p", playing, 214, 2_000), undefined);
  });
});

describe("what a playback view shows", () => {
  const hass = fakeHass();
  const s = hass.states;

  it("playerView", () => {
    assert.equal(playerView(undefined, undefined), "none");
    assert.equal(playerView("media_player.bedroom", s["media_player.bedroom"]), "unavailable");
    assert.equal(playerView("media_player.tv", s["media_player.tv"]), "off");
    assert.equal(playerView("media_player.kitchen", s["media_player.kitchen"]), "empty");
    assert.equal(playerView("media_player.living_room", s["media_player.living_room"]), "media");
    assert.equal(playerView("media_player.studio", s["media_player.studio"]), "media", "idle with the last medium");
    assert.equal(playerView("media_player.patio", s["media_player.patio"]), "media", "AirPlay");
  });

  it("showsProgress: a medium with duration that is not idle", () => {
    assert.equal(showsProgress(s["media_player.living_room"], 214), true);
    assert.equal(showsProgress(s["media_player.living_room"], undefined), false);
    assert.equal(showsProgress(s["media_player.studio"], 245), false);
  });

  it("playerHassRelevant: own player, its favorite button, registry and language only", () => {
    const id = "media_player.living_room";
    const same = (patch: Partial<HomeAssistant>): HomeAssistant => ({ ...hass, ...patch });
    assert.equal(playerHassRelevant(hass, hass, id), false);
    assert.equal(playerHassRelevant(hass, same({ states: withState(s, "media_player.kitchen", "playing") }), id), false);
    assert.equal(playerHassRelevant(hass, same({ states: withState(s, id, "paused") }), id), true);
    assert.equal(playerHassRelevant(hass, same({ states: withState(s, "button.living_room_favorite_current_song", "2026-12-01T00:00:00Z") }), id), true);
    assert.equal(playerHassRelevant(hass, same({ states: withState(s, "button.kitchen_favorite_current_song", "2026-12-01T00:00:00Z") }), id), false);
    assert.equal(playerHassRelevant(hass, same({ entities: { ...hass.entities } }), id), true);
    assert.equal(playerHassRelevant(hass, same({ locale: { language: "de" } }), id), true);
    assert.equal(playerHassRelevant(hass, same({ states: withState(s, id, "paused") }), undefined), false);
    assert.equal(playerHassRelevant(undefined, hass, id), true);
  });
});

describe("full player: source line and swipe", () => {
  const queue = (currentIndex: number | undefined, itemCount: number) => ({ currentIndex, itemCount }) as QueueInfo;
  const ma = entity("playing", { media_title: "T", app_id: "music_assistant", active_queue: "q", source: "Living Room" });

  it("MA queue: 'Track n of count' (1-based) when the queue says where we are", () => {
    assert.deepEqual(sourceInfo(ma, queue(3, 12)), { kind: "position", index: 4, count: 12 });
    assert.equal(sourceInfo(ma, queue(undefined, 12)), undefined);
    assert.equal(sourceInfo(ma, queue(12, 12)), undefined, "index outside the queue");
    assert.equal(sourceInfo(ma, queue(0, 0)), undefined);
    assert.equal(sourceInfo(ma, undefined), undefined);
    assert.equal(sourceInfo(entity("idle", { app_id: "music_assistant" }), queue(0, 3)), undefined, "nothing loaded");
  });

  it("external stream: its source (not one that only repeats the player name)", () => {
    const airplay = entity("paused", { media_title: "T", app_id: "com.apple.tvairplayd", active_queue: null, source: "AirPlay" });
    assert.deepEqual(sourceInfo(airplay, undefined, "Patio"), { kind: "source", name: "AirPlay" });
    assert.equal(sourceInfo(entity("paused", { media_title: "T", active_queue: null, source: "Patio" }), undefined, "Patio"), undefined);
    assert.equal(sourceInfo(entity("paused", { media_title: "T", active_queue: null, source: " " }), undefined), undefined);
  });

  it("isSwipeClose: mostly downward and long enough, or a quick flick", () => {
    assert.equal(isSwipeClose(0, SWIPE_CLOSE_PX, 1000), true);
    assert.equal(isSwipeClose(10, SWIPE_CLOSE_PX - 1, 1000), false, "slow and short");
    assert.equal(isSwipeClose(0, SWIPE_FLICK_PX, 40), true, "flick");
    assert.equal(isSwipeClose(0, SWIPE_FLICK_PX - 1, 10), false);
    assert.equal(isSwipeClose(150, 120, 100), false, "sideways");
    assert.equal(isSwipeClose(0, -200, 100), false, "upward");
    assert.equal(isSwipeClose(0, 0, 0), false);
  });
});

describe("texts of the full player and the player bar", () => {
  it("German and English have the same keys and no empty texts", () => {
    for (const area of ["now-playing-full.", "player-bar."]) {
      const entries = (dict: typeof en | typeof de) => Object.entries(dict).filter(([key]) => key.startsWith(area));
      assert.deepEqual(entries(de).map(([key]) => key).sort(), entries(en).map(([key]) => key).sort());
      for (const dict of [en, de]) for (const [k, v] of entries(dict)) assert.ok(v.trim(), k);
    }
  });

  it("terms: speaker = Lautsprecher, queue = Warteschlange (no 'Player' in German texts except the product term)", () => {
    for (const [k, v] of Object.entries(de)) {
      if (/^(now-playing-full|player-bar)\./.test(k)) assert.doesNotMatch(v.replace("Vollbild-Player", ""), /Player/, `de.${k}`);
    }
    assert.equal(de["now-playing-full.queue"], "Warteschlange");
    assert.equal(de["now-playing-full.close"], "Vollbild-Player schließen");
    assert.equal(en["now-playing-full.close"], "Close full-screen player");
  });
});
