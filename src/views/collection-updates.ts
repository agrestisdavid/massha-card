// Invalidation rules for library collections, tiles and rows.
import type { HomeAssistant } from "../types.ts";
import { languageOf } from "../i18n/index.ts";

/** True when a hass update concerns the view: language and registry (config entry) only. */
export function collectionHassRelevant(previous: HomeAssistant | undefined, next: HomeAssistant | undefined): boolean {
  if (!previous || !next) return previous !== next;
  if (previous === next) return false;
  if (languageOf(previous) !== languageOf(next)) return true;
  return previous.entities !== next.entities || previous.devices !== next.devices;
}

/**
 * hass object for list rows (massha-media-row reads only the language): the previous one is
 * kept until the language changes, so a player update does not touch every row.
 */
export function rowHassFor(previous: HomeAssistant | undefined, next: HomeAssistant | undefined): HomeAssistant | undefined {
  return previous && next && languageOf(previous) === languageOf(next) ? previous : next;
}
