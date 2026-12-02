// Radio shelf definitions and the debounced provider search. Provider stations come from search rather than browse.

import type { MaApi } from "../../api/ma.ts";
import type { MediaItem, SearchParams } from "../../api/types.ts";
import { PROBE_TERMS } from "../../core/media-availability.ts";
import { LatestOnly } from "../../core/sequencer.ts";
import { uniqueByUri } from "../library/model.ts";
import { DEBOUNCE_MS, MIN_QUERY_LENGTH } from "../search/model.ts";
import type { ShelfDef } from "../shelves/shelf.ts";

export const RADIO_DEBOUNCE_MS = DEBOUNCE_MS;
const RADIO_MIN_QUERY = MIN_QUERY_LENGTH;
export const MINE_LIMIT = 60;
export const SUGGESTION_LIMIT = 30;
export const SEARCH_LIMIT = 40;
const SUGGESTION_QUERY = PROBE_TERMS[1];

export const RADIO_SHELVES = [
  {
    id: "mine",
    view: "grid",
    requests: [{ mediaType: "radio", orderBy: "sort_name", limit: MINE_LIMIT }],
    favoritesFirst: true,
    paged: true,
  },
  {
    id: "suggestions",
    view: "grid",
    requests: [],
    search: { query: SUGGESTION_QUERY, mediaType: "radio", limit: SUGGESTION_LIMIT },
    quiet: true,
  },
] as const satisfies readonly ShelfDef[];

export type RadioShelfId = (typeof RADIO_SHELVES)[number]["id"];

/** Trimmed query with single spaces. */
export function normalizeQuery(query: string | null | undefined): string {
  return (query ?? "").trim().replace(/\s+/g, " ");
}

export function isSearchable(query: string | null | undefined): boolean {
  return normalizeQuery(query).length >= RADIO_MIN_QUERY;
}

/** music_assistant.search parameters of the station search: radio only. */
export function stationSearch(query: string): SearchParams {
  return { query: normalizeQuery(query), mediaTypes: ["radio"], limit: SEARCH_LIMIT };
}

type SearchStatus = "idle" | "loading" | "ready" | "error";

interface StationResults {
  /** Query of the shown answer. */
  query: string;
  items: MediaItem[];
}

/** Station search: newest answer wins; the last answer stays while a newer one loads. */
export class StationSearch {
  status: SearchStatus = "idle";
  /** Query of the running or last request. */
  query = "";
  shown: StationResults | undefined;
  failure: unknown;
  private readonly seq = new LatestOnly();

  /** Drops running requests and the results (empty field). */
  clear(): void {
    this.seq.cancel();
    this.status = "idle";
    this.query = "";
    this.shown = undefined;
    this.failure = undefined;
  }

  /** Searches `query`; resolves false when a newer request overtook it. */
  async run(api: MaApi | undefined, query: string, changed: () => void): Promise<boolean> {
    const q = normalizeQuery(query);
    this.query = q;
    this.status = "loading";
    this.failure = undefined;
    changed();
    try {
      if (!api) throw new Error("no api");
      const result = await this.seq.run(() => api.search(stationSearch(q)));
      if (result.stale) return false;
      this.shown = { query: q, items: uniqueByUri(result.value.radio) };
      this.status = "ready";
    } catch (err) {
      this.status = "error";
      this.failure = err;
    }
    changed();
    return true;
  }
}
