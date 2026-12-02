// Independent shelf loading, paging and stale-response handling.

import { MaApiError, errorMessage, type MaApi, type MaApiErrorCode } from "../../api/ma.ts";
import { CATEGORY_MEDIA_TYPE, type LibraryOrder, type LibraryParams, type MediaItem, type MediaType, type SearchCategory } from "../../api/types.ts";
import type { MediaAvailabilityKind } from "../../core/media-availability.ts";
import { LatestOnly } from "../../core/sequencer.ts";
import { appendUnique, uniqueByUri } from "../library/model.ts";

/**
 * How a shelf shows its items:
 * - tiles:  one sideways row of tiles (<massha-media-tile>)
 * - tracks: rows (<massha-media-row>) in columns of four that scroll sideways
 * - grid:   tiles that wrap over the full width (radio stations, audiobooks)
 */
type ShelfView = "tiles" | "tracks" | "grid";

/** Library filter of "Show all" (`ctx.openTab("library", { filter })`). */
interface ShelfFilter {
  mediaType: MediaType;
  favorite?: boolean;
  /** Not understood by the library yet (change request): only offered where it is not needed. */
  orderBy?: LibraryOrder;
}

/** A shelf filled by music_assistant.search (library and providers) instead of get_library. */
interface ShelfSearch {
  query: string;
  mediaType: MediaType;
  limit: number;
}

export interface ShelfDef {
  readonly id: string;
  readonly view: ShelfView;
  /** One request, or several merged in turn. */
  readonly requests: readonly LibraryParams[];
  /** Instead of `requests`: one search (e.g. radio suggestions). */
  readonly search?: ShelfSearch;
  /** Random order: the shelf offers "Shuffle". */
  readonly random?: boolean;
  /** "Show all" leads to the library with this filter. */
  readonly showAll?: ShelfFilter;
  /** Only shown when Music Assistant offers this (core/media-availability.ts). */
  readonly needs?: MediaAvailabilityKind;
  /** Items kept after merging (default: all). */
  readonly max?: number;
  /** "Load more" (single request shelves). */
  readonly paged?: boolean;
  /** Favorites first, otherwise in the order of the answer. */
  readonly favoritesFirst?: boolean;
  /** No skeleton on the first load (a shelf that is often empty). */
  readonly quiet?: boolean;
}

interface ShelfPage {
  items: MediaItem[];
  hasMore: boolean;
}

/** Interleave lists in source order, skipping exhausted lists. */
export function interleave<T>(lists: readonly (readonly T[])[]): T[] {
  const out: T[] = [];
  const longest = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < longest; i++) for (const list of lists) if (i < list.length) out.push(list[i]!);
  return out;
}

/** Search result category of a media type ("radio" → "radio", "audiobook" → "audiobooks"). */
export function categoryOf(mediaType: MediaType): SearchCategory {
  const found = (Object.keys(CATEGORY_MEDIA_TYPE) as SearchCategory[]).find((c) => CATEGORY_MEDIA_TYPE[c] === mediaType);
  return found ?? "tracks";
}

/** Favorites first; the order inside both parts stays. */
export function favoritesFirst(items: readonly MediaItem[]): MediaItem[] {
  return [...items.filter((i) => i.favorite), ...items.filter((i) => !i.favorite)];
}

/**
 * Loads one page of a shelf. Several requests run at once; the shelf fails only when all of
 * them fail (what came is shown).
 */
export async function fetchShelf(api: MaApi, def: ShelfDef, offset = 0): Promise<ShelfPage> {
  let items: MediaItem[];
  let hasMore = false;
  if (def.search) {
    const { query, mediaType, limit } = def.search;
    const results = await api.search({ query, mediaTypes: [mediaType], limit });
    items = uniqueByUri(results[categoryOf(mediaType)] ?? []);
  } else if (def.requests.length === 1) {
    const request = def.requests[0]!;
    const page = await api.getLibrary(offset > 0 ? { ...request, offset } : request);
    items = uniqueByUri(page.items);
    hasMore = page.hasMore;
  } else {
    const answers = await Promise.allSettled(def.requests.map((request) => api.getLibrary(request)));
    const pages = answers.filter((a): a is PromiseFulfilledResult<Awaited<ReturnType<MaApi["getLibrary"]>>> => a.status === "fulfilled");
    if (pages.length === 0) throw (answers[0] as PromiseRejectedResult).reason;
    items = uniqueByUri(interleave(pages.map((p) => p.value.items)));
  }
  if (def.favoritesFirst) items = favoritesFirst(items);
  if (def.max !== undefined) items = items.slice(0, def.max);
  return { items, hasMore };
}

type ShelfStatus = "idle" | "loading" | "ready" | "error";

export interface ShelfState {
  readonly def: ShelfDef;
  status: ShelfStatus;
  items: MediaItem[];
  /** A full page came back: "Load more" may find more. */
  hasMore: boolean;
  /** "Load more" runs, and its error (the shown items stay). */
  loadingMore: boolean;
  moreFailure: unknown;
  /** The error itself (errorDetail()) and its raw message (title only). */
  failure: unknown;
  error: string | undefined;
  errorCode: MaApiErrorCode | undefined;
  /** An answer (items or empty) came at least once. */
  loaded: boolean;
  readonly seq: LatestOnly;
}

/** What a shelf shows: its items, a skeleton (first load), an error, or nothing. */
type ShelfDisplay = "items" | "skeleton" | "error" | "hidden";

export function shelfDisplay(state: ShelfState): ShelfDisplay {
  if (state.items.length > 0) return "items";
  if (state.status === "error") return "error";
  if (state.status !== "loading" && state.status !== "idle") return "hidden";
  // First load, or a retry after an error: a skeleton (quiet shelves stay out). A refresh of an
  // empty shelf shows nothing, so nothing jumps.
  return !state.def.quiet && (!state.loaded || state.failure !== undefined) ? "skeleton" : "hidden";
}

interface ShelfHost {
  api(): MaApi | undefined;
  /** Called after every state change (re-render). */
  changed(): void;
  /** Shelves in use (e.g. radio only when available); default all. */
  active?(def: ShelfDef): boolean;
}

export class ShelfStore {
  readonly host: ShelfHost;
  readonly defs: readonly ShelfDef[];
  private readonly states = new Map<string, ShelfState>();

  constructor(host: ShelfHost, defs: readonly ShelfDef[]) {
    this.host = host;
    this.defs = defs;
    for (const def of defs) {
      this.states.set(def.id, {
        def,
        status: "idle",
        items: [],
        hasMore: false,
        loadingMore: false,
        moreFailure: undefined,
        failure: undefined,
        error: undefined,
        errorCode: undefined,
        loaded: false,
        seq: new LatestOnly(),
      });
    }
  }

  get(id: string): ShelfState {
    const state = this.states.get(id);
    if (!state) throw new Error(`unknown shelf ${id}`);
    return state;
  }

  isActive(def: ShelfDef): boolean {
    return this.host.active ? this.host.active(def) : true;
  }

  /** Shelves in use, in their fixed order. */
  all(): ShelfState[] {
    return this.defs.filter((d) => this.isActive(d)).map((d) => this.get(d.id));
  }

  /** True while any shelf in use loads. */
  get loading(): boolean {
    return this.all().some((s) => s.status === "loading");
  }

  /** True once every shelf in use has an answer (items, empty or error). */
  get settled(): boolean {
    return this.all().every((s) => s.status === "ready" || s.status === "error");
  }

  /** Loads every shelf in use (or those of `ids`) in parallel. */
  loadAll(ids?: readonly string[]): Promise<void> {
    const states = ids ? ids.map((id) => this.get(id)) : this.all();
    return Promise.all(states.map((s) => this.load(s.def.id))).then(() => undefined);
  }

  /** Loads one shelf from the start; older answers of that shelf are discarded. */
  async load(id: string): Promise<void> {
    const state = this.get(id);
    state.status = "loading";
    state.loadingMore = false;
    state.moreFailure = undefined;
    this.host.changed();
    try {
      const api = this.host.api();
      if (!api) throw new MaApiError("no_hass", "no api");
      const result = await state.seq.run(() => fetchShelf(api, state.def));
      if (result.stale) return;
      state.items = result.value.items;
      state.hasMore = Boolean(state.def.paged) && result.value.hasMore;
      state.status = "ready";
      state.loaded = true;
      state.failure = undefined;
      state.error = undefined;
      state.errorCode = undefined;
    } catch (err) {
      state.items = [];
      state.hasMore = false;
      state.status = "error";
      state.failure = err;
      state.error = errorMessage(err);
      state.errorCode = err instanceof MaApiError ? err.code : undefined;
    }
    this.host.changed();
  }

  /** Appends the next page of a paged shelf (not while it loads from the start). */
  async loadMore(id: string): Promise<void> {
    const state = this.get(id);
    if (!state.def.paged || !state.hasMore || state.loadingMore || state.status === "loading") return;
    state.loadingMore = true;
    state.moreFailure = undefined;
    this.host.changed();
    try {
      const api = this.host.api();
      if (!api) throw new MaApiError("no_hass", "no api");
      const result = await state.seq.run(() => fetchShelf(api, state.def, state.items.length));
      if (result.stale) return;
      state.items = appendUnique(state.items, result.value.items);
      state.hasMore = result.value.hasMore;
    } catch (err) {
      state.moreFailure = err;
    }
    state.loadingMore = false;
    this.host.changed();
  }
}
