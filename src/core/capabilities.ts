// Detects what this Home Assistant release offers and remembers per-player refusals for the session.

import { isRecord } from "./values.ts";

type Capability = "queueItems" | "playQueueItem";

/** Domain of the Music Assistant services. */
const DOMAIN = "music_assistant";

/** Description of `music_assistant.<name>`, or undefined when HA does not offer it. */
export function maService(hass: object | undefined, name: string): Record<string, unknown> | undefined {
  const services = hass && "services" in hass ? hass.services : undefined;
  if (!isRecord(services)) return undefined;
  const domain = services[DOMAIN];
  if (!isRecord(domain)) return undefined;
  const service = domain[name];
  return isRecord(service) ? service : undefined;
}

/**
 * True when `fields` has `name`, at the top level or inside a section (sections are UI groups:
 * `{ <section>: { fields: { … } } }`; their fields are still sent flat).
 */
export function hasField(fields: unknown, name: string): boolean {
  if (!isRecord(fields)) return false;
  if (Object.hasOwn(fields, name)) return true;
  return Object.values(fields).some((entry) => isRecord(entry) && isRecord(entry.fields) && Object.hasOwn(entry.fields, name));
}

/** get_queue can return the queue's items (`limit`/`offset`, answer `queue_items`). */
export function queueItems(hass: object | undefined): boolean {
  return hasField(maService(hass, "get_queue")?.fields, "limit");
}

/** music_assistant.play_queue_item exists (jump to an item of the active queue). */
export function playQueueItem(hass: object | undefined): boolean {
  return maService(hass, "play_queue_item") !== undefined;
}

/**
 * First Home Assistant release whose browse_media includes Music Assistant's browse tree
 * (core PR 196965). Older ones only list the library.
 */
export const BROWSE_TREE_VERSION = "2027.1";

/** True when the Home Assistant release passes on Music Assistant's browse tree. */
export function browseTree(hass: { config?: { version?: string } } | undefined): boolean {
  const release = /^(\d+)\.(\d+)/.exec(hass?.config?.version ?? "");
  if (!release) return false;
  const [year, month] = BROWSE_TREE_VERSION.split(".").map(Number) as [number, number];
  return Number(release[1]) > year || (Number(release[1]) === year && Number(release[2]) >= month);
}

/**
 * Refusals by the Music Assistant server for the session, per capability and player: HA
 * announces the service, but the server cannot do it (e.g. "Command requires schema 101").
 */
export class CapabilityMemory {
  private readonly failed = new Map<Capability, Set<string>>();

  /** Remembers that `playerId` cannot use `capability` (until the page reloads). */
  markFailed(capability: Capability, playerId: string): void {
    let players = this.failed.get(capability);
    if (!players) {
      players = new Set();
      this.failed.set(capability, players);
    }
    players.add(playerId);
  }

  hasFailed(capability: Capability, playerId: string | undefined): boolean {
    return playerId !== undefined && (this.failed.get(capability)?.has(playerId) ?? false);
  }

  /** Forgets all refusals (or those of one capability). */
  clear(capability?: Capability): void {
    if (capability) this.failed.delete(capability);
    else this.failed.clear();
  }
}

/** What the queue of a player can show and do. */
export interface QueueCapabilities {
  /** The full list (get_queue with limit/offset). */
  items: boolean;
  /** A tap on an item jumps there (play_queue_item); needs the list for the item ids. */
  jump: boolean;
}

/** Capabilities of one player: announced by HA and not refused by its server this session. */
export function queueCapabilities(hass: object | undefined, playerId: string | undefined, memory?: CapabilityMemory): QueueCapabilities {
  const items = playerId !== undefined && queueItems(hass) && !memory?.hasFailed("queueItems", playerId);
  const jump = items && playQueueItem(hass) && !memory?.hasFailed("playQueueItem", playerId);
  return { items, jump };
}
