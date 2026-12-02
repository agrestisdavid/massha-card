// Pure helpers about a player's state and its current media. Shared by the player bar, the
// queue and the full-card player. No Lit, no DOM.

import { SUBTITLE_SEPARATOR } from "../api/normalize.ts";
import type { QueueSnapshot } from "../api/queue-cache.ts";
import { isUnavailableState } from "../core/guard.ts";
import type { HassEntity } from "../types.ts";

/** Coarse player status shown in the player menu. */
type PlayerStatus = "playing" | "paused" | "buffering" | "idle" | "off" | "unavailable";

export function playerStatus(stateObj: HassEntity | undefined): PlayerStatus {
  const state = stateObj?.state;
  if (isUnavailableState(state)) return "unavailable";
  switch (state) {
    case "playing":
    case "paused":
    case "buffering":
    case "off":
      return state;
    default:
      // idle, on, standby, …
      return "idle";
  }
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

export interface NowPlayingInfo {
  title: string;
  artist?: string;
  album?: string;
  /**
   * entity_picture: the full-size picture through HA's media player proxy (the proxy takes no
   * size parameter). Prefer coverSource(), which uses the small queue image when it can.
   */
  image?: string;
  /** "Artist · Album" (parts optional). */
  subtitle: string;
}

/**
 * Current media of a player, or undefined when nothing is loaded (no title, player off or
 * unavailable).
 */
export function nowPlaying(stateObj: HassEntity | undefined): NowPlayingInfo | undefined {
  if (!stateObj || isUnavailableState(stateObj.state) || stateObj.state === "off") return undefined;
  const a = stateObj.attributes;
  const title = str(a.media_title);
  if (!title) return undefined;
  const artist = str(a.media_artist) ?? str(a.media_album_artist);
  const album = str(a.media_album_name);
  const image = str(a.entity_picture) ?? str(a.entity_picture_local);
  return {
    title,
    artist,
    album,
    image,
    subtitle: [artist, album].filter(Boolean).join(SUBTITLE_SEPARATOR),
  };
}

/**
 * True for a ready (idle) player that still reports its last medium. Music Assistant keeps
 * title and position at `idle`; the card shows "Ready · <title>" and no progress then.
 */
export function isIdleWithMedia(stateObj: HassEntity | undefined): boolean {
  return playerStatus(stateObj) === "idle" && nowPlaying(stateObj) !== undefined;
}

/**
 * True when the current media can come from a Music Assistant queue. External sources on a
 * MA player (e.g. AirPlay from a phone) report another `app_id` and `active_queue: null`.
 */
export function hasMaQueue(stateObj: HassEntity | undefined): boolean {
  const a = stateObj?.attributes;
  if (!a || a.active_queue === null) return false;
  return a.app_id === undefined || a.app_id === "music_assistant";
}

/** True for a MA group player. */
export function isGroupPlayer(stateObj: HassEntity | undefined): boolean {
  return stateObj?.attributes.mass_player_type === "group";
}

/** Identifies the current media of a player (changes on player or track change). */
export function mediaKey(playerId: string | undefined, stateObj: HassEntity | undefined): string {
  const a = stateObj?.attributes;
  return [playerId ?? "", String(a?.media_content_id ?? ""), String(a?.media_title ?? "")].join("|");
}

/**
 * Key for the shared queue request (api.queue / api.peekQueue) of the current medium, or
 * undefined when the medium cannot come from a MA queue (nothing loaded, external source).
 */
export function queueKey(playerId: string | undefined, stateObj: HassEntity | undefined): string | undefined {
  return playerId && nowPlaying(stateObj) && hasMaQueue(stateObj) ? mediaKey(playerId, stateObj) : undefined;
}

/**
 * Cover URL of the current medium, the same for player bar, mini player and full-card player:
 * - With a MA queue and a queue request for this medium (`queue` = api.peekQueue(id, queueKey)):
 *   the image of the queue's current item when it is this medium (same uri as
 *   media_content_id). That is the provider URL (Apple artwork, shrunk by massha-cover), where
 *   entity_picture loads the full-size picture through HA's media player proxy. While that
 *   request still loads: undefined, so the picture does not swap.
 * - Otherwise (no MA queue, no request, item without image, error): entity_picture.
 */
export function coverSource(stateObj: HassEntity | undefined, queue: QueueSnapshot | undefined): string | undefined {
  const media = nowPlaying(stateObj);
  if (!media) return undefined;
  if (!queue || !hasMaQueue(stateObj)) return media.image;
  if (queue.status === "loading") return undefined;
  const item = queue.queue?.current?.media;
  const contentId = stateObj!.attributes.media_content_id;
  if (item?.image && typeof contentId === "string" && item.uri === contentId) return item.image;
  return media.image;
}
