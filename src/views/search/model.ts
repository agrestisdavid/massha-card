// Search query keys, limits, grouping and bounded caches.

import { emptySearchResults } from "../../api/normalize.ts";
import {
  CATEGORY_MEDIA_TYPE,
  type MediaItem,
  type SearchCategory,
  type SearchParams,
  type SearchResults,
} from "../../api/types.ts";
import { DEFAULT_SEARCH_LIMIT, MAX_SEARCH_LIMIT } from "../../config.ts";

/** Wait after the last keystroke before searching. */
export const DEBOUNCE_MS = 350;
/** Shortest query that is sent to Music Assistant. */
export const MIN_QUERY_LENGTH = 2;
/** Rows per group in the "All" view. */
const GROUP_PREVIEW = 5;
/** Recent searches kept in memory. */
const RECENT_MAX = 6;
/** Result sets kept for switching back and forth between filters. */
const CACHE_MAX = 12;

/** Fixed order of the groups in "All" (and of the filter chips). */
export const GROUP_ORDER: readonly SearchCategory[] = [
  "tracks",
  "artists",
  "albums",
  "playlists",
  "radio",
  "podcasts",
  "audiobooks",
];

export type SearchFilter = "all" | SearchCategory;
export const FILTERS: readonly SearchFilter[] = ["all", ...GROUP_ORDER];

/** Everything that determines one music_assistant.search request. */
export interface SearchKey {
  query: string;
  filter: SearchFilter;
  libraryOnly: boolean;
  limit: number;
}

/** Results with the request they answer. `partial`: taken from the "All" view while the full list loads. */
export interface ResultSet {
  key: SearchKey;
  results: SearchResults;
  partial?: boolean;
}

/** Trimmed query with inner whitespace collapsed. */
export function normalizeQuery(query: string | null | undefined): string {
  return (query ?? "").trim().replace(/\s+/g, " ");
}

export function isSearchable(query: string | null | undefined): boolean {
  return normalizeQuery(query).length >= MIN_QUERY_LENGTH;
}

/** Valid per-category limit from the card configuration. */
export function clampLimit(limit: number | undefined): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) return DEFAULT_SEARCH_LIMIT;
  return Math.min(MAX_SEARCH_LIMIT, Math.max(1, Math.round(limit)));
}

/** Rows per group in "All": at most GROUP_PREVIEW, never more than the configured limit. */
export function previewSize(searchLimit: number): number {
  return Math.min(GROUP_PREVIEW, clampLimit(searchLimit));
}

/** Limit for the "All" request: one more than shown, so "Show all" knows there is more. */
export function allLimit(searchLimit: number): number {
  return previewSize(searchLimit) + 1;
}

/** "Load more": MA's search has no offset, so the limit grows step by step up to 100. */
export function nextLimit(current: number, step: number): number {
  return Math.min(MAX_SEARCH_LIMIT, current + Math.max(1, Math.round(step)));
}

/** A full answer may hide more results (MA cut it at the limit). */
export function hasMore(count: number, limit: number): boolean {
  return count >= limit && limit < MAX_SEARCH_LIMIT;
}

export function keyId(key: SearchKey): string {
  return JSON.stringify([key.query, key.filter, key.libraryOnly, key.limit]);
}

export function sameKey(a: SearchKey | undefined, b: SearchKey | undefined): boolean {
  return Boolean(a && b && keyId(a) === keyId(b));
}

/** Same request apart from the limit (i.e. a "load more" of the same list). */
export function sameList(a: SearchKey | undefined, b: SearchKey | undefined): boolean {
  return Boolean(a && b && a.query === b.query && a.filter === b.filter && a.libraryOnly === b.libraryOnly);
}

/** Parameters for MaApi.search. A single filter sends its media type as a list. */
export function searchParams(key: SearchKey): SearchParams {
  const params: SearchParams = { query: key.query, limit: key.limit, libraryOnly: key.libraryOnly };
  if (key.filter !== "all") params.mediaTypes = [CATEGORY_MEDIA_TYPE[key.filter]];
  return params;
}

interface ResultGroup {
  category: SearchCategory;
  /** Rows to show (at most the preview size). */
  items: MediaItem[];
  /** More results than shown: offer "Show all". */
  more: boolean;
}

/** Groups for the "All" view in fixed order; empty groups are left out. */
export function groupResults(results: SearchResults, preview: number): ResultGroup[] {
  const groups: ResultGroup[] = [];
  for (const category of GROUP_ORDER) {
    const all = results[category] ?? [];
    if (all.length === 0) continue;
    groups.push({ category, items: all.slice(0, preview), more: all.length > preview });
  }
  return groups;
}

/** Rows of a single-filter view. */
export function listFor(results: SearchResults, filter: SearchCategory, limit: number): MediaItem[] {
  return (results[filter] ?? []).slice(0, limit);
}

/** Number of rows a result set shows. */
export function resultCount(set: ResultSet, preview: number): number {
  if (set.key.filter === "all") return groupResults(set.results, preview).reduce((n, g) => n + g.items.length, 0);
  return listFor(set.results, set.key.filter, set.key.limit).length;
}

/**
 * While a single filter loads after "All" was shown for the same query, show that
 * category's rows from the "All" answer right away (no empty flash, no layout jump).
 */
export function interimFor(shown: ResultSet | undefined, key: SearchKey): ResultSet | undefined {
  if (!shown || shown.partial || key.filter === "all" || shown.key.filter !== "all") return undefined;
  if (shown.key.query !== key.query || shown.key.libraryOnly !== key.libraryOnly) return undefined;
  const items = shown.results[key.filter] ?? [];
  if (items.length === 0) return undefined;
  const results = emptySearchResults();
  results[key.filter] = items.slice(0, key.limit);
  return { key, results, partial: true };
}

/** Small LRU cache of result sets. */
export class ResultCache {
  private readonly map = new Map<string, ResultSet>();
  private readonly max: number;

  constructor(max: number = CACHE_MAX) {
    this.max = max;
  }

  get(key: SearchKey): ResultSet | undefined {
    const id = keyId(key);
    const value = this.map.get(id);
    if (value) {
      this.map.delete(id);
      this.map.set(id, value);
    }
    return value;
  }

  set(set: ResultSet): void {
    const id = keyId(set.key);
    this.map.delete(id);
    this.map.set(id, set);
    while (this.map.size > this.max) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }

  get size(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }
}

/** Recent search terms of this browser session. Memory only, never localStorage. */
export class RecentSearches {
  private items: string[] = [];
  private readonly max: number;

  constructor(max: number = RECENT_MAX) {
    this.max = max;
  }

  list(): string[] {
    return [...this.items];
  }

  add(query: string): void {
    const term = normalizeQuery(query);
    if (term.length < MIN_QUERY_LENGTH) return;
    const lower = term.toLowerCase();
    this.items = [term, ...this.items.filter((item) => item.toLowerCase() !== lower)].slice(0, this.max);
  }

  clear(): void {
    this.items = [];
  }
}

/** Shared by all search tabs on the page for the lifetime of the page. */
export const sessionRecent = new RecentSearches();
