// Pure helpers of the queue column: loaded block, paging, windowing and the update keys.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { QueueInfo, QueueItem } from "../../src/api/types.ts";
import {
  FALLBACK_VIEWPORT_PX,
  OVERSCAN_ROWS,
  PAGE_SIZE,
  ROW_HEIGHT_PX,
  addPage,
  covers,
  earlierCount,
  firstPageOffset,
  listEnd,
  listFromInfo,
  nextPage,
  pageCovers,
  playerViewKey,
  previousPage,
  queueRefreshKey,
  renderedIndices,
  shownRange,
  visibleRange,
  type QueueList,
} from "../../src/panel/queue/model.ts";
import type { HassEntity } from "../../src/types.ts";
import { fixture } from "../helpers/fixtures.ts";

const item = (i: number): QueueItem => ({ queueItemId: `q-${i}`, name: `Track ${i}` });
const items = (from: number, to: number) => Array.from({ length: to - from }, (_, k) => item(from + k));
const info = (total: number, current: number | undefined, offset?: number, count = PAGE_SIZE): QueueInfo => ({
  entityId: "media_player.x",
  queueId: "q",
  active: true,
  name: "X",
  itemCount: total,
  shuffle: false,
  repeat: "off",
  currentIndex: current,
  elapsed: 0,
  ...(offset !== undefined ? { page: { offset, limit: count, items: items(offset, Math.min(total, offset + count)) } } : {}),
});
const ids = (list: QueueList) => list.items.map((x) => x.queueItemId);

describe("queue list", () => {
  it("from an answer: its page, or nothing loaded", () => {
    const list = listFromInfo(info(64, 3, 0));
    assert.deepEqual([list.total, list.currentIndex, list.start, list.items.length, listEnd(list)], [64, 3, 0, 50, 50]);
    const none = listFromInfo(info(64, 3));
    assert.deepEqual([none.items.length, none.start], [0, 0]);
  });

  it("pages after, before and overlapping extend the block; a gap replaces it", () => {
    let list = listFromInfo(info(200, 60, 50));
    list = addPage(list, { offset: 100, limit: 50, items: items(100, 150) });
    assert.deepEqual([list.start, listEnd(list)], [50, 150]);
    list = addPage(list, { offset: 0, limit: 50, items: items(0, 50) });
    assert.deepEqual([list.start, listEnd(list)], [0, 150]);
    assert.deepEqual(ids(list).slice(48, 52), ["q-48", "q-49", "q-50", "q-51"]);
    // Overlap: the page's items win.
    list = addPage(list, { offset: 140, limit: 20, items: items(140, 160).map((x) => ({ ...x, name: "new" })) });
    assert.deepEqual([listEnd(list), list.items[140]!.name, list.items[139]!.name], [160, "new", "Track 139"]);
    // Gap: replaced.
    const far = addPage(list, { offset: 180, limit: 20, items: items(180, 200) });
    assert.deepEqual([far.start, listEnd(far)], [180, 200]);
  });

  it("the answer of a page updates length and current index", () => {
    const list = addPage(listFromInfo(info(64, 3, 0)), { offset: 50, limit: 50, items: items(50, 66) }, { itemCount: 66, currentIndex: 4 });
    assert.deepEqual([list.total, list.currentIndex, listEnd(list)], [66, 4, 66]);
  });

  it("next and previous page, coverage", () => {
    const list = listFromInfo(info(120, 60, 50));
    assert.deepEqual(nextPage(list), { offset: 100, limit: PAGE_SIZE });
    assert.deepEqual(previousPage(list), { offset: 0, limit: 50 });
    assert.deepEqual(previousPage(listFromInfo(info(120, 30, 20))), { offset: 0, limit: 20 });
    assert.equal(previousPage(listFromInfo(info(120, 3, 0))), undefined);
    assert.equal(nextPage(addPage(list, { offset: 100, limit: 50, items: items(100, 120) })), undefined, "end of the queue");
    assert.equal(covers(list, 50), true);
    assert.equal(covers(list, 100), false);
    assert.equal(pageCovers(info(120, 60, 50).page, 60), true);
    assert.equal(pageCovers(info(120, 60, 0).page, 60), false);
    assert.equal(pageCovers(undefined, 0), false);
  });

  it("shown rows: from the current item, or the loaded earlier ones when unfolded", () => {
    const list = listFromInfo(info(64, 3, 0));
    assert.deepEqual(shownRange(list, false), [3, 50]);
    assert.deepEqual(shownRange(list, true), [0, 50]);
    assert.equal(earlierCount(list), 3);
    const noCurrent = listFromInfo(info(5, undefined, 0));
    assert.deepEqual(shownRange(noCurrent, false), [0, 5]);
    assert.equal(earlierCount(noCurrent), 0);
    const late = listFromInfo(info(500, 120, 119));
    assert.deepEqual(shownRange(late, false), [120, 169]);
    assert.deepEqual(shownRange(late, true), [119, 169]);
    assert.equal(earlierCount(late), 120);
  });

  it("first page around the last current index (next/previous: one request)", () => {
    assert.equal(firstPageOffset(undefined), 0);
    assert.equal(firstPageOffset(0), 0);
    assert.equal(firstPageOffset(120), 119);
  });
});

describe("windowing", () => {
  it("visible rows plus overscan, clamped to the list", () => {
    assert.deepEqual(visibleRange(0, 560, 0, 500), [0, 10 + OVERSCAN_ROWS]);
    assert.deepEqual(visibleRange(5600, 560, 0, 500), [100 - OVERSCAN_ROWS, 110 + OVERSCAN_ROWS]);
    assert.deepEqual(visibleRange(5600 + 100, 560, 100, 500), [100 - OVERSCAN_ROWS, 110 + OVERSCAN_ROWS], "list offset inside the scroller");
    assert.deepEqual(visibleRange(1e9, 560, 0, 500), [500, 500]);
    assert.deepEqual(visibleRange(0, 560, 0, 0), [0, 0]);
    assert.deepEqual(visibleRange(0, 560, 0, 4), [0, 4]);
    const fallback = visibleRange(0, 0, 0, 500);
    assert.deepEqual(fallback, [0, Math.ceil(FALLBACK_VIEWPORT_PX / ROW_HEIGHT_PX) + OVERSCAN_ROWS], "no size yet: the assumed viewport");
  });

  it("500 rows: a column draws a few dozen at any position", () => {
    for (const top of [0, 7000, 27000]) {
      const [from, to] = visibleRange(top, 900, 0, 500);
      assert.ok(to - from <= Math.ceil(900 / ROW_HEIGHT_PX) + 2 * OVERSCAN_ROWS + 1, `${from}-${to}`);
    }
  });

  it("rendered rows keep the focus stop outside the window", () => {
    assert.deepEqual(renderedIndices([2, 5], undefined), [2, 3, 4]);
    assert.deepEqual(renderedIndices([2, 5], 3), [2, 3, 4]);
    assert.deepEqual(renderedIndices([20, 23], 0), [0, 20, 21, 22]);
    assert.deepEqual(renderedIndices([0, 2], 9), [0, 1, 9]);
  });
});

describe("update keys", () => {
  const states = fixture<Record<string, HassEntity>>("hass/states.json");
  const living = states["media_player.living_room"]!;
  const change = (attributes: Record<string, unknown>, state = living.state): HassEntity => ({ ...living, state, attributes: { ...living.attributes, ...attributes } });

  it("refresh on player, medium, shuffle and repeat; not on position or volume", () => {
    const key = queueRefreshKey("media_player.living_room", living);
    assert.notEqual(queueRefreshKey("media_player.office", living), key);
    assert.notEqual(queueRefreshKey("media_player.living_room", change({ media_content_id: "x" })), key);
    assert.notEqual(queueRefreshKey("media_player.living_room", change({ shuffle: true })), key);
    assert.notEqual(queueRefreshKey("media_player.living_room", change({ repeat: "one" })), key);
    assert.equal(queueRefreshKey("media_player.living_room", change({ media_position: 99, volume_level: 0.9, media_position_updated_at: "now" })), key);
    assert.equal(queueRefreshKey("media_player.living_room", change({}, "paused")), key, "pause keeps the queue");
  });

  it("the view key ignores position and volume but sees what the column shows", () => {
    const key = playerViewKey(living);
    assert.equal(playerViewKey(change({ media_position: 99, volume_level: 0.9, is_volume_muted: true, media_position_updated_at: "now" })), key);
    for (const attributes of [{ media_title: "x" }, { media_artist: "x" }, { entity_picture: "x" }, { supported_features: 1 }, { active_queue: null }, { friendly_name: "x" }]) {
      assert.notEqual(playerViewKey(change(attributes)), key, JSON.stringify(attributes));
    }
    assert.notEqual(playerViewKey(change({}, "paused")), key);
    assert.equal(playerViewKey(undefined), "");
  });
});
