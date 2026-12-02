// Playback position from media_position + media_position_updated_at + state.

import type { HassEntity } from "../types.ts";

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** Track length in seconds, or undefined (e.g. radio streams). */
export function mediaDuration(stateObj: HassEntity | undefined): number | undefined {
  const duration = num(stateObj?.attributes.media_duration);
  return duration !== undefined && duration > 0 ? duration : undefined;
}

/**
 * Current position in seconds at time `now` (ms since epoch).
 * While `playing`, the time since `media_position_updated_at` is added. The result is
 * clamped to 0…duration. Returns undefined when the player reports no position.
 */
export function currentPosition(stateObj: HassEntity | undefined, now: number = Date.now()): number | undefined {
  if (!stateObj) return undefined;
  const base = num(stateObj.attributes.media_position);
  if (base === undefined) return undefined;
  let position = base;
  if (stateObj.state === "playing") {
    const updatedAt = stateObj.attributes.media_position_updated_at;
    const updated = typeof updatedAt === "string" ? Date.parse(updatedAt) : Number.NaN;
    if (Number.isFinite(updated)) position += Math.max(0, now - updated) / 1000;
  }
  const duration = mediaDuration(stateObj);
  if (duration !== undefined) position = Math.min(position, duration);
  return Math.max(0, position);
}

/** True when the position advances by itself (a timer is needed for display). */
export function isProgressRunning(stateObj: HassEntity | undefined): boolean {
  return stateObj?.state === "playing" && num(stateObj.attributes.media_position) !== undefined;
}

/** Formats seconds as m:ss or h:mm:ss. Invalid input gives "0:00". */
export function formatTime(seconds: number | undefined): string {
  const total = seconds !== undefined && Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
