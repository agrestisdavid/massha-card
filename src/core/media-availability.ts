// Detects optional radio and audiobook views via small library and provider queries.
// Results are shared per API instance; incomplete HA setup is retried rather than cached.

import { MaApiError, type MaApi } from "../api/ma.ts";
import { CATEGORY_MEDIA_TYPE } from "../api/types.ts";

export interface MediaAvailability {
  /** Radio stations exist in the library or a configured provider offers stations. */
  radio: boolean;
  /** Audiobooks exist in the library or a configured provider offers audiobooks. */
  audiobooks: boolean;
}

export type MediaAvailabilityKind = keyof MediaAvailability;

/** A substring search first, then a word search for providers that require one. */
export const PROBE_TERMS = ["a", "radio"] as const;
/** Items asked for per request. */
export const PROBE_LIMIT = 1;
/** Upper bound of requests per probe: two library pages and two searches. */
export const PROBE_MAX_REQUESTS = 4;

const KINDS: readonly MediaAvailabilityKind[] = ["radio", "audiobooks"];
type Listener = (value: MediaAvailability) => void;

interface Entry {
  /** Last result (undefined until the first probe ended). */
  value: MediaAvailability | undefined;
  /** Running or finished probe; reused until a refresh. */
  probe: Promise<MediaAvailability> | undefined;
  /** Number of the newest probe: older ones do not overwrite it. */
  token: number;
  readonly listeners: Set<Listener>;
}

const entries = new WeakMap<MaApi, Entry>();

function entryFor(api: MaApi): Entry {
  let entry = entries.get(api);
  if (!entry) {
    entry = { value: undefined, probe: undefined, token: 0, listeners: new Set() };
    entries.set(api, entry);
  }
  return entry;
}

function same(a: MediaAvailability | undefined, b: MediaAvailability): boolean {
  return a !== undefined && a.radio === b.radio && a.audiobooks === b.audiobooks;
}

interface ProbeResult {
  value: MediaAvailability;
  /** False when every request failed because the card is not set up yet (do not keep). */
  keep: boolean;
}

/** Probe both library categories and the provider in parallel; retry only missing categories. */
async function probeMediaAvailability(api: MaApi): Promise<ProbeResult> {
  const found: MediaAvailability = { radio: false, audiobooks: false };
  let answered = false;
  let notSetUp = false;
  const failed = (err: unknown): void => {
    if (err instanceof MaApiError && err.code !== "service") notSetUp = true;
  };
  const library = (kind: MediaAvailabilityKind): Promise<void> =>
    api.getLibrary({ mediaType: CATEGORY_MEDIA_TYPE[kind], limit: PROBE_LIMIT }).then((page) => {
      answered = true;
      if (page.items.length > 0) found[kind] = true;
    }, failed);
  const search = (query: string, kinds: readonly MediaAvailabilityKind[]): Promise<void> =>
    api.search({ query, mediaTypes: kinds.map((k) => CATEGORY_MEDIA_TYPE[k]), limit: PROBE_LIMIT }).then((results) => {
      answered = true;
      for (const kind of kinds) if (results[kind].length > 0) found[kind] = true;
    }, failed);

  await Promise.all([library("radio"), library("audiobooks"), search(PROBE_TERMS[0], KINDS)]);
  const missing = KINDS.filter((kind) => !found[kind]);
  if (missing.length > 0 && !(notSetUp && !answered)) await search(PROBE_TERMS[1], missing);
  return { value: Object.freeze(found), keep: answered || !notSetUp };
}

function publish(entry: Entry, value: MediaAvailability): void {
  if (same(entry.value, value)) return;
  entry.value = value;
  for (const listener of [...entry.listeners]) {
    try {
      listener(value);
    } catch (err) {
      console.error("massha-card: media availability listener failed", err);
    }
  }
}

/**
 * What Music Assistant offers. The first call probes; later calls get the same (running or
 * finished) answer for this api instance. `refresh: true` probes again.
 */
export function getMediaAvailability(api: MaApi, options: { refresh?: boolean } = {}): Promise<MediaAvailability> {
  const entry = entryFor(api);
  if (entry.probe && !options.refresh) return entry.probe;
  const token = ++entry.token;
  const probe = probeMediaAvailability(api).then(({ value, keep }) => {
    if (token !== entry.token) return entry.value ?? value;
    if (!keep) entry.probe = undefined;
    publish(entry, value);
    return value;
  });
  entry.probe = probe;
  return probe;
}

/** Probes again (e.g. after the user configured a provider); listeners hear about changes. */
export function refreshMediaAvailability(api: MaApi): Promise<MediaAvailability> {
  return getMediaAvailability(api, { refresh: true });
}

/** The last known answer, synchronously (undefined before the first probe ended). */
export function peekMediaAvailability(api: MaApi): MediaAvailability | undefined {
  return entries.get(api)?.value;
}

/** Calls `listener` whenever the answer for `api` changes; returns the unsubscribe. */
export function onMediaAvailability(api: MaApi, listener: (value: MediaAvailability) => void): () => void {
  const entry = entryFor(api);
  entry.listeners.add(listener);
  return () => {
    entry.listeners.delete(listener);
  };
}
