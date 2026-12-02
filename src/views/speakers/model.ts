// Speaker state, group membership and available actions derived from Home Assistant.

import { MediaPlayerFeature as F, supports } from "../../core/features.ts";
import { isUnavailableState } from "../../core/guard.ts";
import { MA_PLATFORM, playerName } from "../../core/players.ts";
import type { HassEntity, HomeAssistant } from "../../types.ts";

const DEFAULT_ICON = "mdi:speaker";
export const GROUP_ICON = "mdi:speaker-multiple";

type SpeakerStatus = "playing" | "paused" | "buffering" | "idle" | "off" | "unavailable";

/** Display status of a media_player state. */
export function statusOf(state: string | undefined): SpeakerStatus {
  if (isUnavailableState(state)) return "unavailable";
  switch (state) {
    case "playing":
    case "paused":
    case "buffering":
    case "off":
      return state;
    default:
      // idle, on, standby and anything unexpected count as ready.
      return "idle";
  }
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.length > 0) : [];
}

/** `group_members` of a player (leader first), without duplicates. */
export function groupMembersOf(stateObj: HassEntity | undefined): string[] {
  return [...new Set(stringList(stateObj?.attributes.group_members))];
}

/** True for a Music Assistant group player (or a Home Assistant group with `entity_id`). */
export function isGroupPlayer(stateObj: HassEntity | undefined): boolean {
  if (!stateObj) return false;
  if (stateObj.attributes.mass_player_type === "group") return true;
  return stateObj.attributes.mass_player_type === undefined && stringList(stateObj.attributes.entity_id).length > 0;
}

/** Members of a group player: `group_members`, else `entity_id` (HA groups), without itself. */
export function groupPlayerMembers(stateObj: HassEntity | undefined): string[] {
  if (!stateObj) return [];
  const members = groupMembersOf(stateObj);
  const list = members.length > 0 ? members : stringList(stateObj.attributes.entity_id);
  return [...new Set(list)].filter((id) => id !== stateObj.entity_id);
}

/** True when the entity belongs to Music Assistant (needed as target of transfer_queue). */
export function isMaPlayer(hass: HomeAssistant, entityId: string): boolean {
  return hass.entities?.[entityId]?.platform === MA_PLATFORM || hass.states[entityId]?.attributes.mass_player_type !== undefined;
}

/** Active MA queue of a player, if any (`active_queue` may be null for foreign sources). */
export function activeQueueOf(stateObj: HassEntity | undefined): string | undefined {
  const queue = stateObj?.attributes.active_queue;
  return typeof queue === "string" && queue.length > 0 ? queue : undefined;
}

/** The temporary sync group of `playerId`: leader and the other players in it. */
export interface SyncGroup {
  /** Leader of the group (`group_members[0]`), or the player itself when not grouped. */
  leader: string;
  /** Other players of the group (without `playerId`), leader included when it is another one. */
  partners: string[];
}

export function syncGroupOf(hass: HomeAssistant | undefined, playerId: string | undefined): SyncGroup | undefined {
  if (!hass || !playerId) return undefined;
  const stateObj = hass.states[playerId];
  if (isGroupPlayer(stateObj)) return { leader: playerId, partners: [] };
  const members = groupMembersOf(stateObj);
  if (!members.includes(playerId) || members.length < 2) return { leader: playerId, partners: [] };
  return { leader: members[0]!, partners: members.filter((id) => id !== playerId) };
}

/** Medium line of a player that reports one (playing, paused, loading or ready): "Title · Artist". */
export function nowPlayingText(stateObj: HassEntity | undefined): string | undefined {
  // Every state that still reports a medium names it, including ready (idle): Music Assistant
  // keeps the last title there ("Ready · Title · Artist", like the header).
  const status = statusOf(stateObj?.state);
  if (!stateObj || status === "off" || status === "unavailable") return undefined;
  const a = stateObj.attributes;
  const title = typeof a.media_title === "string" ? a.media_title.trim() : "";
  const artist = typeof a.media_artist === "string" ? a.media_artist.trim() : "";
  if (title && artist) return `${title} · ${artist}`;
  return title || artist || undefined;
}

export interface SpeakerView {
  id: string;
  name: string;
  icon: string;
  status: SpeakerStatus;
  available: boolean;
  /** "Title · Artist" while the player reports a medium (also when ready/idle). */
  nowPlaying: string | undefined;
  /** MA group player (or HA group). */
  group: boolean;
  /** Display names of the group player's members. */
  memberNames: string[];
  /** Volume 0…1 when the player can set it and reports a level. */
  volume: number | undefined;
  muted: boolean;
  /** The player reports `is_volume_muted`. */
  muteKnown: boolean;
  canMute: boolean;
  canGroup: boolean;
  canTurnOn: boolean;
  canTurnOff: boolean;
  ma: boolean;
  activeQueue: string | undefined;
}

/** View model of one player row. Controls are only offered while the player is available. */
export function speakerView(hass: HomeAssistant, id: string): SpeakerView {
  const stateObj = hass.states[id];
  const status = statusOf(stateObj?.state);
  const available = status !== "unavailable";
  const group = isGroupPlayer(stateObj);
  const attrIcon = stateObj?.attributes.icon;
  const registryIcon = hass.entities?.[id]?.icon;
  let icon = typeof attrIcon === "string" && attrIcon ? attrIcon : registryIcon || DEFAULT_ICON;
  if (group && icon === DEFAULT_ICON) icon = GROUP_ICON;
  const level = stateObj?.attributes.volume_level;
  const on = available && status !== "off";
  return {
    id,
    name: playerName(hass, id),
    icon,
    status,
    available,
    nowPlaying: nowPlayingText(stateObj),
    group,
    memberNames: group ? groupPlayerMembers(stateObj).map((m) => playerName(hass, m)) : [],
    volume: on && supports(stateObj, F.VOLUME_SET) && typeof level === "number" && Number.isFinite(level) ? level : undefined,
    muted: stateObj?.attributes.is_volume_muted === true,
    muteKnown: typeof stateObj?.attributes.is_volume_muted === "boolean",
    canMute: on && supports(stateObj, F.VOLUME_MUTE),
    canGroup: available && !group && supports(stateObj, F.GROUPING),
    canTurnOn: available && status === "off" && supports(stateObj, F.TURN_ON),
    canTurnOff: on && supports(stateObj, F.TURN_OFF),
    ma: isMaPlayer(hass, id),
    activeQueue: available ? activeQueueOf(stateObj) : undefined,
  };
}

/**
 * Entities whose state the tab shows: the offered players and the members of group players
 * and sync groups (their names are shown).
 */
export function shownEntityIds(hass: HomeAssistant | undefined, players: readonly string[]): string[] {
  if (!hass) return [...players];
  const ids = new Set(players);
  for (const id of players) {
    const stateObj = hass.states[id];
    for (const member of groupMembersOf(stateObj)) ids.add(member);
    if (isGroupPlayer(stateObj)) for (const member of groupPlayerMembers(stateObj)) ids.add(member);
  }
  return [...ids];
}

/** True when a hass update changes something the speakers tab shows. */
export function speakersChanged(
  previous: HomeAssistant | undefined,
  next: HomeAssistant | undefined,
  ids: readonly string[],
): boolean {
  if (!previous || !next) return previous !== next;
  if (previous.entities !== next.entities || previous.devices !== next.devices) return true;
  if (previous.locale?.language !== next.locale?.language || previous.language !== next.language) return true;
  return ids.some((id) => previous.states[id] !== next.states[id]);
}
