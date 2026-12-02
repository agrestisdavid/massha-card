// Pure helpers of the playback views: the full-card player (<massha-now-playing-full>) and the
// player bar with its mini variant (<massha-player-bar>). No Lit, no DOM.

import type { QueueInfo, RepeatMode } from "../../api/types.ts";
import { hasMaQueue, isIdleWithMedia, nowPlaying, playerStatus } from "../../components/player-info.ts";
import { findFavoriteButton } from "../../core/players.ts";
import { languageOf } from "../../i18n/index.ts";
import type { HassEntity, HomeAssistant } from "../../types.ts";

/* ------------------------------------------------------------------ */
/* Shuffle, repeat, volume                                             */
/* ------------------------------------------------------------------ */

/** Repeat cycle: off → all → one → off. */
export function nextRepeat(mode: RepeatMode): RepeatMode {
  return mode === "off" ? "all" : mode === "all" ? "one" : "off";
}

export const REPEAT_ICONS: Record<RepeatMode, string> = {
  off: "mdi:repeat-off",
  all: "mdi:repeat",
  one: "mdi:repeat-once",
};

/** Repeat mode of the player, or undefined when the source does not report one. */
export function repeatOf(stateObj: HassEntity | undefined): RepeatMode | undefined {
  const value = stateObj?.attributes.repeat;
  return value === "off" || value === "all" || value === "one" ? value : undefined;
}

/** Shuffle state of the player, or undefined when the source does not report one. */
export function shuffleOf(stateObj: HassEntity | undefined): boolean | undefined {
  const value = stateObj?.attributes.shuffle;
  return typeof value === "boolean" ? value : undefined;
}

/** Volume 0…1, or undefined when unknown. */
export function volumeOf(stateObj: HassEntity | undefined): number | undefined {
  const value = stateObj?.attributes.volume_level;
  return typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : undefined;
}

export function isMuted(stateObj: HassEntity | undefined): boolean {
  return stateObj?.attributes.is_volume_muted === true;
}

export function volumeIcon(level: number | undefined, muted: boolean): string {
  if (muted || level === 0) return "mdi:volume-off";
  if (level === undefined || level >= 0.67) return "mdi:volume-high";
  return level >= 0.34 ? "mdi:volume-medium" : "mdi:volume-low";
}

/* ------------------------------------------------------------------ */
/* Seeking                                                             */
/* ------------------------------------------------------------------ */

/** How long a committed seek position is shown before the player confirms it. */
export const SEEK_HOLD_MS = 3000;

/** Arrow keys on a seek bar move by this many seconds. */
export const SEEK_KEY_STEP_S = 5;

export interface SeekHold {
  playerId: string | undefined;
  value: number;
  at: number;
  /** media_position_updated_at at the time of the seek. */
  updatedAt: unknown;
}

/**
 * Position to show while a seek is pending: the committed value (advancing while playing)
 * until the player reports a new position or SEEK_HOLD_MS pass. Undefined when no hold applies.
 */
export function heldPosition(
  hold: SeekHold | undefined,
  playerId: string | undefined,
  stateObj: HassEntity | undefined,
  duration: number,
  now: number,
): number | undefined {
  if (!hold || !stateObj || hold.playerId !== playerId) return undefined;
  if (stateObj.attributes.media_position_updated_at !== hold.updatedAt) return undefined;
  if (now - hold.at >= SEEK_HOLD_MS || now < hold.at) return undefined;
  const elapsed = stateObj.state === "playing" ? (now - hold.at) / 1000 : 0;
  return Math.min(duration, hold.value + elapsed);
}

/* ------------------------------------------------------------------ */
/* What a playback view shows                                          */
/* ------------------------------------------------------------------ */

/**
 * What a playback view shows for the selected player:
 * - `none`: no speaker selected,
 * - `unavailable` / `off`: the player cannot play right now,
 * - `empty`: available but nothing loaded,
 * - `media`: a medium is loaded (playing, paused, buffering or ready with the last medium).
 */
export type PlayerView = "none" | "unavailable" | "off" | "empty" | "media";

export function playerView(playerId: string | undefined, stateObj: HassEntity | undefined): PlayerView {
  if (!playerId) return "none";
  const status = playerStatus(stateObj);
  if (status === "unavailable") return "unavailable";
  if (status === "off") return "off";
  return nowPlaying(stateObj) ? "media" : "empty";
}

/** True when a view shows the seek bar: a medium with a duration that is not idle. */
export function showsProgress(stateObj: HassEntity | undefined, duration: number | undefined): boolean {
  return duration !== undefined && nowPlaying(stateObj) !== undefined && !isIdleWithMedia(stateObj);
}

/**
 * True when a hass update concerns a playback view: the selected player's state, the favorite
 * button of its device (registry and state), the registry (names, group icon) or the language.
 * Other players' updates are skipped (no work for irrelevant hass updates).
 */
export function playerHassRelevant(
  previous: HomeAssistant | undefined,
  next: HomeAssistant | undefined,
  playerId: string | undefined,
): boolean {
  if (!previous || !next) return previous !== next;
  if (previous === next) return false;
  if (languageOf(previous) !== languageOf(next)) return true;
  if (previous.entities !== next.entities || previous.devices !== next.devices) return true;
  if (!playerId) return false;
  if (previous.states[playerId] !== next.states[playerId]) return true;
  const button = findFavoriteButton(next, playerId);
  return button !== undefined && previous.states[button] !== next.states[button];
}

/* ------------------------------------------------------------------ */
/* Full-card player                                                    */
/* ------------------------------------------------------------------ */

/** Where the current medium comes from, for the subline of the full player's head. */
type SourceInfo =
  | { kind: "position"; index: number; count: number }
  | { kind: "source"; name: string }
  | undefined;

/**
 * Context of the current medium: "Track 4 of 12" from the MA queue (Music Assistant does not
 * report the playlist or album a queue came from), or the source of an external stream such as
 * AirPlay (`source`, unless it only repeats the player's name).
 */
export function sourceInfo(stateObj: HassEntity | undefined, queue: QueueInfo | undefined, playerName = ""): SourceInfo {
  if (!nowPlaying(stateObj)) return undefined;
  if (hasMaQueue(stateObj)) {
    const index = queue?.currentIndex;
    const count = queue?.itemCount ?? 0;
    if (typeof index === "number" && index >= 0 && count > 0 && index < count) return { kind: "position", index: index + 1, count };
    return undefined;
  }
  const source = stateObj?.attributes.source;
  if (typeof source !== "string" || !source.trim() || source === playerName) return undefined;
  return { kind: "source", name: source.trim() };
}

/** Downward swipe on the cover that closes the full player (touch only). */
export const SWIPE_CLOSE_PX = 96;
/** A quicker flick closes from this distance on (px) … */
export const SWIPE_FLICK_PX = 32;
/** … when it moves at least this fast (px per ms). */
const SWIPE_FLICK_SPEED = 0.5;

/**
 * True when a touch drag from the cover closes the full player: mostly downward, and either
 * long enough or a quick flick.
 */
export function isSwipeClose(dx: number, dy: number, ms: number): boolean {
  if (dy <= 0 || Math.abs(dx) > dy) return false;
  if (dy >= SWIPE_CLOSE_PX) return true;
  return dy >= SWIPE_FLICK_PX && ms > 0 && dy / ms >= SWIPE_FLICK_SPEED;
}
