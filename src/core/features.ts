// MediaPlayerEntityFeature bit values from Home Assistant core
// (homeassistant/components/media_player/const.py).

import type { HassEntity } from "../types.ts";

export const MediaPlayerFeature = {
  PAUSE: 1,
  SEEK: 2,
  VOLUME_SET: 4,
  VOLUME_MUTE: 8,
  PREVIOUS_TRACK: 16,
  NEXT_TRACK: 32,
  TURN_ON: 128,
  TURN_OFF: 256,
  PLAY_MEDIA: 512,
  CLEAR_PLAYLIST: 8192,
  PLAY: 16384,
  SHUFFLE_SET: 32768,
  BROWSE_MEDIA: 131072,
  REPEAT_SET: 262144,
  GROUPING: 524288,
} as const;

/**
 * Feature requirement, with the same meaning as `required_features` in HA services:
 * - a number: every bit of the mask must be supported,
 * - an array of masks: at least one mask must be fully supported,
 * - 0 / empty array: no feature needed.
 */
export type FeatureNeed = number | readonly number[];

/** Supported-features bitmask of a state object (0 when missing). */
export function featuresOf(stateObj: HassEntity | undefined): number {
  const value = stateObj?.attributes.supported_features;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/** True when the entity supports `need` (see {@link FeatureNeed}). */
export function supports(stateObj: HassEntity | undefined, need: FeatureNeed): boolean {
  const features = featuresOf(stateObj);
  if (typeof need === "number") return (features & need) === need;
  return need.length === 0 || need.some((mask) => (features & mask) === mask);
}
