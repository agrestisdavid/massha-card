// Library lists per category: loading, "load more", cache and stale-answer handling.
// Every category keeps its own toolbar settings, items and scroll position, so switching
// back to a category shows the last loaded state without a new request.

import { MaApiError, errorMessage, errorReason, type ErrorReason, type MaApi, type MaApiErrorCode } from "../../api/ma.ts";
import type { MediaItem } from "../../api/types.ts";
import { LatestOnly } from "../../core/sequencer.ts";
import {
  LIBRARY_CATEGORIES,
  appendUnique,
  defaultQuery,
  libraryRequest,
  sortOrdersFor,
  uniqueByUri,
  type LibraryCategory,
  type ListQuery,
} from "./model.ts";

type ListStatus = "idle" | "loading" | "ready" | "error";

export interface CategoryState {
  readonly category: LibraryCategory;
  /** Current toolbar settings (the filter text may run ahead of the loaded list). */
  query: ListQuery;
  /** Settings the shown items were loaded with. */
  loadedQuery: ListQuery | undefined;
  items: MediaItem[];
  /** Offset for the next "load more". */
  nextOffset: number;
  hasMore: boolean;
  status: ListStatus;
  loadingMore: boolean;
  /** Raw error message (for a title or a log; show errorText() instead). */
  error: string | undefined;
  errorCode: MaApiErrorCode | undefined;
  /** Reason for an own error text (api errorText()). */
  errorReason: ErrorReason | undefined;
  /** The error itself (for api errorText()). */
  failure: unknown;
  /** Scroll position of the list (kept per category). */
  scrollTop: number;
  /** Increases whenever a restart delivered a new first page. */
  generation: number;
  readonly seq: LatestOnly;
}

interface ListStoreHost {
  api(): MaApi | undefined;
  /** Called after every state change (re-render). */
  changed(category: LibraryCategory): void;
  /** Errors of "load more" (the list itself stays): raw message and the error (errorText()). */
  notifyError(message: string, error: unknown): void;
}

export class LibraryListStore {
  readonly host: ListStoreHost;
  private readonly states = new Map<LibraryCategory, CategoryState>();

  constructor(host: ListStoreHost) {
    this.host = host;
  }

  get(category: LibraryCategory): CategoryState {
    let state = this.states.get(category);
    if (!state) {
      state = {
        category,
        query: defaultQuery(),
        loadedQuery: undefined,
        items: [],
        nextOffset: 0,
        hasMore: false,
        status: "idle",
        loadingMore: false,
        error: undefined,
        errorCode: undefined,
        errorReason: undefined,
        failure: undefined,
        scrollTop: 0,
        generation: 0,
        seq: new LatestOnly(),
      };
      this.states.set(category, state);
    }
    return state;
  }

  /** Categories that were loaded at least once (cache). */
  cached(): LibraryCategory[] {
    return LIBRARY_CATEGORIES.filter((c) => this.states.get(c)?.loadedQuery !== undefined);
  }

  /** Loads the first page unless the category was loaded (or is loading) already. */
  ensure(category: LibraryCategory): Promise<void> | undefined {
    const state = this.get(category);
    if (state.status !== "idle") return undefined;
    return this.restart(category);
  }

  /** Changes toolbar settings; restarts the list when they differ. */
  update(category: LibraryCategory, patch: Partial<ListQuery>, restart = true): Promise<void> | undefined {
    const state = this.get(category);
    const next = { ...state.query, ...patch };
    if (!sortOrdersFor(category).includes(next.orderBy)) next.orderBy = defaultQuery().orderBy;
    state.query = next;
    this.host.changed(category);
    return restart ? this.restart(category) : undefined;
  }

  /** Loads the first page for the current settings; older answers are discarded. */
  async restart(category: LibraryCategory): Promise<void> {
    const state = this.get(category);
    const query = { ...state.query };
    state.status = "loading";
    state.loadingMore = false;
    state.error = undefined;
    state.errorCode = undefined;
    state.errorReason = undefined;
    state.failure = undefined;
    this.host.changed(category);
    try {
      const result = await state.seq.run(() => this.fetch(category, query, 0));
      if (result.stale) return;
      const page = result.value;
      state.items = uniqueByUri(page.items);
      state.nextOffset = page.offset + page.items.length;
      state.hasMore = page.hasMore;
      state.loadedQuery = query;
      state.status = "ready";
      state.scrollTop = 0;
      state.generation += 1;
    } catch (err) {
      state.items = [];
      state.hasMore = false;
      state.loadedQuery = query;
      state.status = "error";
      state.error = errorMessage(err);
      state.errorCode = err instanceof MaApiError ? err.code : undefined;
      state.errorReason = errorReason(err);
      state.failure = err;
    }
    this.host.changed(category);
  }

  /** Appends the next page (offset += page size). */
  async loadMore(category: LibraryCategory): Promise<void> {
    const state = this.get(category);
    if (state.status !== "ready" || !state.hasMore || state.loadingMore || !state.loadedQuery) return;
    const query = state.loadedQuery;
    const offset = state.nextOffset;
    state.loadingMore = true;
    this.host.changed(category);
    try {
      const result = await state.seq.run(() => this.fetch(category, query, offset));
      if (result.stale) return;
      const page = result.value;
      state.items = appendUnique(state.items, page.items);
      state.nextOffset = offset + page.items.length;
      state.hasMore = page.hasMore;
      state.loadingMore = false;
    } catch (err) {
      state.loadingMore = false;
      this.host.notifyError(errorMessage(err), err);
    }
    this.host.changed(category);
  }

  private fetch(category: LibraryCategory, query: ListQuery, offset: number) {
    const api = this.host.api();
    if (!api) return Promise.reject(new MaApiError("no_hass", "no api"));
    return api.getLibrary(libraryRequest(category, query, offset));
  }
}
