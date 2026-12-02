// Pure helpers of <massha-queue>: the loaded part of the queue list, paging, windowing and the
// keys that decide when the queue is fetched again or the column draws. No Lit, no DOM.

import type { QueueInfo, QueueItem, QueuePage, QueuePageParams } from "../../api/types.ts";
import { mediaKey } from "../../components/player-info.ts";
import type { HassEntity } from "../../types.ts";

/** Items per get_queue page. */
export const PAGE_SIZE = 50;
/** Height of one list row (px): 40 px cover + 8 px padding above and below. */
export const ROW_HEIGHT_PX = 56;
/** Rows rendered above and below the visible part. */
export const OVERSCAN_ROWS = 6;
/** Viewport assumed before the column has a size (first render, tests without layout). */
export const FALLBACK_VIEWPORT_PX = 900;
/** "Load more" starts by itself when the end of the list is this close (px). */
export const LOAD_MORE_THRESHOLD_PX = 2 * ROW_HEIGHT_PX;
/**
 * After a queue-changed event the column waits this long before it asks again: next/previous
 * and jumps change the medium as well, and that refresh then covers the event.
 */
export const QUEUE_CHANGE_SETTLE_MS = 400;

/**
 * The loaded part of the queue: one contiguous block of items from `start` (absolute index), the
 * queue's length and its current index. Immutable: every change returns a new object.
 */
export interface QueueList {
  /** Number of items in the queue (`items` of get_queue). */
  readonly total: number;
  /** Absolute index of the current item; undefined when nothing is current. */
  readonly currentIndex: number | undefined;
  /** Absolute index of items[0]. */
  readonly start: number;
  readonly items: readonly QueueItem[];
}

export function listEnd(list: QueueList): number {
  return list.start + list.items.length;
}

/** List from a get_queue answer (its page, or nothing loaded yet). */
export function listFromInfo(info: QueueInfo): QueueList {
  const base: QueueList = { total: info.itemCount, currentIndex: info.currentIndex, start: info.page?.offset ?? 0, items: [] };
  return info.page ? addPage(base, info.page, info) : base;
}

/**
 * Adds a page. A page that touches or overlaps the loaded block extends it (its items win);
 * one with a gap replaces it. `info` (the answer the page came with) updates length and current
 * index.
 */
export function addPage(list: QueueList, page: QueuePage, info?: Pick<QueueInfo, "itemCount" | "currentIndex">): QueueList {
  const total = info?.itemCount ?? list.total;
  const currentIndex = info ? info.currentIndex : list.currentIndex;
  const pageEnd = page.offset + page.items.length;
  const end = listEnd(list);
  if (list.items.length === 0 || page.offset > end || pageEnd < list.start) {
    return { total, currentIndex, start: page.offset, items: page.items };
  }
  const start = Math.min(list.start, page.offset);
  const stop = Math.max(end, pageEnd);
  const items: QueueItem[] = [];
  for (let i = start; i < stop; i++) {
    const fromPage = i >= page.offset && i < pageEnd ? page.items[i - page.offset] : undefined;
    const item = fromPage ?? (i >= list.start && i < end ? list.items[i - list.start] : undefined);
    if (!item) break;
    items.push(item);
  }
  return { total, currentIndex, start, items };
}

/** True when the absolute `index` is loaded. */
export function covers(list: Pick<QueueList, "start" | "items">, index: number): boolean {
  return index >= list.start && index < list.start + list.items.length;
}

/** Same for a page of an answer. */
export function pageCovers(page: QueuePage | undefined, index: number): boolean {
  return page !== undefined && covers({ start: page.offset, items: page.items }, index);
}

/** Next page after the loaded block, or undefined at the end of the queue. */
export function nextPage(list: QueueList, size = PAGE_SIZE): Required<QueuePageParams> | undefined {
  const end = listEnd(list);
  return end < list.total ? { offset: end, limit: size } : undefined;
}

/** Page before the loaded block (for "played before"), or undefined at the start. */
export function previousPage(list: QueueList, size = PAGE_SIZE): Required<QueuePageParams> | undefined {
  if (list.start <= 0) return undefined;
  const offset = Math.max(0, list.start - size);
  return { offset, limit: list.start - offset };
}

/** Items before the current one ("played before (N)"). */
export function earlierCount(list: QueueList): number {
  return Math.max(0, Math.min(list.currentIndex ?? 0, list.total));
}

/**
 * Absolute indices shown as rows: from the current item on, or (expanded) from the first loaded
 * earlier item on; up to the end of the loaded block.
 */
export function shownRange(list: QueueList, expanded: boolean): [number, number] {
  const end = listEnd(list);
  const from = expanded ? list.start : Math.min(end, Math.max(list.start, list.currentIndex ?? 0));
  return [from, end];
}

/**
 * Offset of the first page for a fresh request: around the last known current index (next and
 * previous then usually need one request), else the start of the queue.
 */
export function firstPageOffset(previousCurrent: number | undefined): number {
  return previousCurrent === undefined ? 0 : Math.max(0, previousCurrent - 1);
}

/**
 * Rows of a `count`-row list (each `rowHeight` high) that lie in the viewport, plus `overscan`
 * rows on each side: [from, to) relative to the list. `listTop` is the list's offset inside the
 * scrolling element.
 */
export function visibleRange(
  scrollTop: number,
  viewportHeight: number,
  listTop: number,
  count: number,
  rowHeight = ROW_HEIGHT_PX,
  overscan = OVERSCAN_ROWS,
): [number, number] {
  if (count <= 0) return [0, 0];
  const viewport = viewportHeight > 0 ? viewportHeight : FALLBACK_VIEWPORT_PX;
  const top = scrollTop - listTop;
  const from = Math.max(0, Math.min(count, Math.floor(top / rowHeight) - overscan));
  const to = Math.max(from, Math.min(count, Math.ceil((top + viewport) / rowHeight) + overscan));
  return [from, to];
}

/** Rendered rows: the window plus the row that holds the keyboard focus stop, ascending. */
export function renderedIndices(window: readonly [number, number], keep: number | undefined): number[] {
  const out: number[] = [];
  for (let i = window[0]; i < window[1]; i++) out.push(i);
  if (keep !== undefined && (keep < window[0] || keep >= window[1])) {
    out.push(keep);
    out.sort((a, b) => a - b);
  }
  return out;
}

function attr(stateObj: HassEntity | undefined, key: string): string {
  const value = stateObj?.attributes[key];
  return value === undefined || value === null ? "" : String(value);
}

/**
 * Key that decides when the queue is fetched again: player, medium (media_content_id, title),
 * shuffle and repeat. Position, volume and other updates keep it (no polling).
 */
export function queueRefreshKey(playerId: string | undefined, stateObj: HassEntity | undefined): string {
  return [mediaKey(playerId, stateObj), attr(stateObj, "shuffle"), attr(stateObj, "repeat")].join("|");
}

/** What the column shows of the player; other attribute changes (position, volume) do not draw. */
export function playerViewKey(stateObj: HassEntity | undefined): string {
  if (!stateObj) return "";
  const keys = ["media_content_id", "media_title", "media_artist", "media_album_name", "media_album_artist", "entity_picture", "shuffle", "repeat", "supported_features", "active_queue", "app_id", "source", "friendly_name"];
  return [stateObj.state, ...keys.map((k) => attr(stateObj, k))].join("\u0000");
}
