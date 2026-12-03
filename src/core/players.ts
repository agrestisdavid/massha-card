// Discovery of Music Assistant players and related registry lookups. Everything here
// works without admin rights: it only reads hass.states, hass.entities and hass.devices.

import { languageOf } from "../i18n/languages.ts";
import type { HomeAssistant } from "../types.ts";
import { isUnavailableState } from "./guard.ts";

export const MA_PLATFORM = "music_assistant";

const PLAYER_PREFIX = "media_player.";

/**
 * True for an entity that is a Music Assistant speaker:
 * registry platform `music_assistant` (works while unavailable) or the MA state attribute
 * `mass_player_type`; dashboard displays (`device_class: tv`) are excluded.
 * Hidden entities only count when `includeHidden` is set (explicitly configured).
 */
export function isMaSpeaker(hass: HomeAssistant, entityId: string, includeHidden = false): boolean {
  if (!entityId.startsWith(PLAYER_PREFIX)) return false;
  const entry = hass.entities?.[entityId];
  const stateObj = hass.states[entityId];
  return (entry?.platform === MA_PLATFORM || stateObj?.attributes.mass_player_type !== undefined) &&
    stateObj?.attributes.device_class !== "tv" && (includeHidden || !entry?.hidden);
}

type Registry = Pick<HomeAssistant, "states" | "entities" | "devices">;
let lastScan: (Registry & { locale: string; result: string[] }) | undefined;

function collationLocale(hass: HomeAssistant): string {
  const raw = hass.locale?.language || hass.language;
  if (raw) {
    try {
      // Canonicalize without losing the extensions that Intl.Collator uses for sorting.
      return Intl.getCanonicalLocales(raw)[0];
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  return languageOf(hass);
}

/**
 * Players offered by the card.
 * - With `players` configured: exactly that list in that order (duplicates removed),
 *   hidden or currently missing entities included.
 * - Otherwise: all MA speakers, sorted by display name.
 * The scan is cached while the registries, states and sorting language stay the same.
 */
export function getPlayers(hass: HomeAssistant | undefined, players?: readonly string[]): string[] {
  if (players?.length) return [...new Set(players)];
  if (!hass) return [];
  const { states, entities, devices } = hass;
  const locale = collationLocale(hass);
  if (lastScan && lastScan.states === states && lastScan.entities === entities && lastScan.devices === devices && lastScan.locale === locale) {
    return lastScan.result;
  }
  const ids = new Set<string>();
  for (const id of Object.keys(hass.entities ?? {})) {
    if (isMaSpeaker(hass, id)) ids.add(id);
  }
  for (const id of Object.keys(hass.states)) {
    if (!ids.has(id) && isMaSpeaker(hass, id)) ids.add(id);
  }
  const collator = new Intl.Collator(locale);
  const result = [...ids].sort((a, b) => collator.compare(playerName(hass, a), playerName(hass, b)));
  lastScan = { states, entities, devices, locale, result };
  return result;
}

/** Display name: friendly_name, else registry name, else device name, else the entity id. */
export function playerName(hass: HomeAssistant | undefined, entityId: string): string {
  if (!hass) return entityId;
  const friendly = hass.states[entityId]?.attributes.friendly_name;
  if (typeof friendly === "string" && friendly) return friendly;
  const entry = hass.entities?.[entityId];
  if (entry?.name) return entry.name;
  const device = entry?.device_id ? hass.devices?.[entry.device_id] : undefined;
  return device?.name_by_user || device?.name || entityId;
}

/** True when the player exists and is not unavailable/unknown. */
export function isPlayerAvailable(hass: HomeAssistant | undefined, entityId: string | undefined): boolean {
  if (!hass || !entityId) return false;
  return !isUnavailableState(hass.states[entityId]?.state);
}

/**
 * Default player: the configured `entity` when it is offered or exists, else the first
 * playing player, else the first available one, else the first in the list.
 */
export function defaultPlayer(
  hass: HomeAssistant | undefined,
  players: readonly string[],
  configured?: string,
): string | undefined {
  if (configured && (players.includes(configured) || hass?.states[configured])) return configured;
  if (!hass) return players[0];
  return (
    players.find((id) => hass.states[id]?.state === "playing") ??
    players.find((id) => isPlayerAvailable(hass, id)) ??
    players[0]
  );
}

/**
 * True for an entity of the Music Assistant platform: registry platform `music_assistant`,
 * or (no registry entry yet) the MA state attribute `mass_player_type`.
 */
export function isMaEntity(hass: HomeAssistant | undefined, entityId: string | undefined): boolean {
  if (!hass || !entityId) return false;
  const entry = hass.entities?.[entityId];
  if (entry) return entry.platform === MA_PLATFORM;
  return hass.states[entityId]?.attributes.mass_player_type !== undefined;
}

interface EntryScore {
  /** Devices with a MA entity that carry the entry. */
  ma: number;
  /** Devices without a MA entity that carry the entry (evidence for another integration). */
  foreign: number;
}

let lastScores: (Pick<Registry, "entities" | "devices"> & { scores: Map<string, EntryScore> }) | undefined;

/** Config entries of all devices, counted by whether the device hosts a MA entity. */
function entryScores(hass: HomeAssistant): Map<string, EntryScore> {
  const entities = hass.entities ?? {};
  const devices = hass.devices ?? {};
  if (lastScores && lastScores.entities === entities && lastScores.devices === devices) return lastScores.scores;
  const maDevices = new Set<string>();
  for (const entry of Object.values(entities)) {
    if (entry.platform === MA_PLATFORM && entry.device_id) maDevices.add(entry.device_id);
  }
  const scores = new Map<string, EntryScore>();
  for (const [id, device] of Object.entries(devices)) {
    const hasMa = maDevices.has(device.id || id);
    for (const entry of device.config_entries ?? []) {
      const score = scores.get(entry) ?? { ma: 0, foreign: 0 };
      if (hasMa) score.ma += 1;
      else score.foreign += 1;
      scores.set(entry, score);
    }
  }
  lastScores = { entities, devices, scores };
  return scores;
}

/**
 * The MA entry among `candidates`: the one on the most devices with MA entities (the MA
 * entry sits on every MA device, an integration merged into some of them only on those),
 * then the one on fewer devices without MA entities. Undefined while still ambiguous: a
 * foreign entry is never guessed.
 */
function pickMaEntry(candidates: readonly string[], scores: Map<string, EntryScore>): string | undefined {
  const unique = [...new Set(candidates)];
  if (unique.length <= 1) return unique[0];
  const score = (entry: string): EntryScore => scores.get(entry) ?? { ma: 0, foreign: 0 };
  const ranked = unique.sort((a, b) => score(b).ma - score(a).ma || score(a).foreign - score(b).foreign);
  const [first, second] = ranked;
  const best = score(first);
  const runnerUp = score(second);
  return best.ma > 0 && (best.ma !== runnerUp.ma || best.foreign !== runnerUp.foreign) ? first : undefined;
}

/**
 * MA config entry id without admin rights (hass.entities carries no config entry). Order:
 * 1. the configured value,
 * 2. the config entry shared by the devices of all given players; a device merged with
 *    another integration (e.g. a kiosk tablet or a cast speaker, matched by MAC) carries both
 *    entries and often the foreign one as `primary_config_entry`, so among several shared
 *    entries the one on the devices of the `music_assistant` platform wins (see pickMaEntry),
 * 3. players of several MA instances (nothing shared): the MA entry of the first player device.
 * Undefined when the players have no devices or the entry stays ambiguous (the editor offers
 * an override).
 */
export function resolveConfigEntryId(
  hass: HomeAssistant | undefined,
  playerIds: readonly string[],
  configured?: string,
): string | undefined {
  if (configured) return configured;
  if (!hass) return undefined;
  const [first, ...others] = playerIds
    .map((id) => {
      const deviceId = hass.entities?.[id]?.device_id;
      return deviceId ? hass.devices?.[deviceId] : undefined;
    })
    .filter((d): d is NonNullable<typeof d> => Boolean(d && d.config_entries?.length));
  if (!first) return undefined;
  let common = new Set(first.config_entries);
  for (const device of others) {
    common = new Set(device.config_entries.filter((entry) => common.has(entry)));
  }
  const scores = entryScores(hass);
  return pickMaEntry(common.size > 0 ? [...common] : first.config_entries, scores);
}

const buttonIndex = new WeakMap<object, Map<string, string[]>>();

function maButtonsByDevice(hass: HomeAssistant): Map<string, string[]> {
  const entities = hass.entities ?? {};
  let index = buttonIndex.get(entities);
  if (!index) {
    index = new Map();
    for (const entry of Object.values(entities)) {
      if (!entry.entity_id.startsWith("button.") || entry.platform !== MA_PLATFORM || !entry.device_id) continue;
      const list = index.get(entry.device_id) ?? [];
      list.push(entry.entity_id);
      index.set(entry.device_id, list);
    }
    buttonIndex.set(entities, index);
  }
  return index;
}

/**
 * The MA "favorite current song" button on the player's device: a `button.*` entity of the
 * platform `music_assistant` on the same device with a known translation_key. A button with
 * another or no key is never used, even when it is the only one (its purpose is unknown).
 */
export function findFavoriteButton(hass: HomeAssistant | undefined, playerId: string | undefined): string | undefined {
  if (!hass || !playerId) return undefined;
  const deviceId = hass.entities?.[playerId]?.device_id;
  if (!deviceId) return undefined;
  const buttons = maButtonsByDevice(hass).get(deviceId) ?? [];
  return buttons.find((id) => hass.entities[id]?.translation_key === "favorite_now_playing");
}
