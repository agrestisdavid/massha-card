// When <massha-queue> asks again: player and medium change, shuffle/repeat, queue-changed events
// of the API, showing again; never for other updates (no polling); stale answers are dropped;
// "Clear queue" with two steps.

import "../helpers/dom.ts";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { QUEUE_SHARE_MS } from "../../src/api/queue-cache.ts";
import { mediaKey } from "../../src/components/player-info.ts";
import { QUEUE_CHANGE_SETTLE_MS } from "../../src/panel/queue/model.ts";
import { assertSame } from "../components/same.ts";
import type { ServiceCall } from "../helpers/fixtures.ts";
import { LIVING, flush, longQueue, mountQueue, row, rowIndices, sleep, text, type MountedQueue } from "./setup.ts";

const mounted: MountedQueue[] = [];
async function mount(...args: Parameters<typeof mountQueue>): Promise<MountedQueue> {
  const m = await mountQueue(...args);
  mounted.push(m);
  await flush(m.el);
  return m;
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  for (const m of mounted.splice(0)) m.el.remove();
});

const settleEvents = () => sleep(QUEUE_CHANGE_SETTLE_MS + 60);

/** Counts render() calls of the element. */
function countRenders(m: MountedQueue): () => number {
  let renders = 0;
  const el = m.el as unknown as { render: () => unknown };
  const original = el.render.bind(el);
  el.render = () => {
    renders += 1;
    return original();
  };
  return () => renders;
}

describe("refresh", () => {
  it("on a new medium, shuffle and repeat", async () => {
    const m = await mount();
    assert.equal(m.queueCalls().length, 1);
    await m.patch(LIVING, "playing", { media_content_id: "apple_music://track/300002", media_title: "City Lights" });
    await flush(m.el);
    assert.equal(m.queueCalls().length, 2, "new medium");
    await m.patch(LIVING, undefined, { shuffle: true });
    await flush(m.el);
    assert.equal(m.queueCalls().length, 3, "shuffle");
    await m.patch(LIVING, undefined, { repeat: "one" });
    await flush(m.el);
    assert.equal(m.queueCalls().length, 4, "repeat");
  });

  it("never for position, volume or other players; those do not even draw", async () => {
    const m = await mount();
    const renders = countRenders(m);
    await m.patch(LIVING, undefined, { media_position: 120, media_position_updated_at: "2026-11-30T12:01:00Z", volume_level: 0.8, is_volume_muted: true });
    await m.patch("media_player.kitchen", "playing", { media_title: "Elsewhere" });
    await sleep(QUEUE_CHANGE_SETTLE_MS);
    await flush(m.el);
    assert.equal(m.queueCalls().length, 1, "no polling, no refresh");
    assert.equal(renders(), 0, "no render for irrelevant updates");
    await m.patch(LIVING, "paused");
    assert.equal(renders(), 1, "a state change draws");
    assert.equal(m.queueCalls().length, 1, "pause keeps the queue");
  });

  it("on queue-changed for this player (e.g. 'add to queue' elsewhere), not for others", async () => {
    const m = await mount();
    await m.api.playMedia(LIVING, "apple_music://track/300003", { enqueue: "add" });
    await m.api.playMedia("media_player.kitchen", "apple_music://track/300003", { enqueue: "add" });
    assert.equal(m.queueCalls().length, 1, "waits for the settle time");
    await settleEvents();
    await flush(m.el);
    // Asked again (from just before the last current index, which the page holds).
    assert.deepEqual(m.queueCalls(), [{ limit: 50, offset: 0 }, { limit: 50, offset: 2 }]);
  });

  it("next: the new medium covers the event (one request, not two)", async () => {
    const m = await mount();
    await m.api.next(LIVING);
    await m.patch(LIVING, "playing", { media_content_id: "apple_music://track/300002", media_title: "City Lights" });
    await settleEvents();
    await flush(m.el);
    assert.equal(m.queueCalls().length, 2);
    assert.deepEqual(m.queueCalls()[1], { limit: 50, offset: 2 }, "the first page starts just before the last current index");
  });

  it("jump: also when HA sends the new state before the call returns, one request", async () => {
    let m!: MountedQueue;
    m = await mount({
      version: "2027.1",
      responses: {
        "music_assistant.play_queue_item": async () => {
          m.queues[LIVING]!.current_index = 6;
          const item = m.queues[LIVING]!.queue_items![6]!.media_item!;
          await m.patch(LIVING, "playing", { media_content_id: item.uri, media_title: item.name });
        },
      },
    });
    row(m.root(), 6).querySelector<HTMLButtonElement>("button")!.click();
    await flush(m.el);
    await settleEvents();
    await flush(m.el);
    assert.equal(m.queueCalls().length, 2, "initial + the new medium; the event adds none");
    assert.ok(row(m.root(), 6).classList.contains("current"));
  });

  it("on player change; a late answer of the old player is dropped (LatestOnly)", async () => {
    let release!: () => void;
    const hold = new Promise<void>((r) => {
      release = r;
    });
    const m = await mountQueue({
      responses: {
        "music_assistant.get_queue": async (call: ServiceCall) => {
          const id = String(call.target?.entity_id);
          if (id === LIVING) await hold;
          return { [id]: longQueue(id === LIVING ? 64 : 7, 1) };
        },
      },
    });
    mounted.push(m);
    m.el.playerId = "media_player.studio";
    await flush(m.el);
    assert.equal(m.root().querySelector<HTMLElement>(".list")!.getAttribute("aria-label"), "Warteschlange, 7 Titel");
    release();
    await flush(m.el);
    assert.equal(m.root().querySelector<HTMLElement>(".list")!.getAttribute("aria-label"), "Warteschlange, 7 Titel", "still the studio");
  });

  it("player change folds 'played before' again", async () => {
    const m = await mount();
    m.root().querySelector<HTMLButtonElement>(".earlier-toggle")!.click();
    await flush(m.el);
    assert.equal(rowIndices(m.root())[0], 0);
    m.el.playerId = "media_player.studio";
    await flush(m.el);
    m.el.playerId = LIVING;
    await flush(m.el);
    assert.equal(m.root().querySelector(".earlier-toggle")!.getAttribute("aria-expanded"), "false");
    assert.equal(rowIndices(m.root())[0], 3);
  });

  it("shown again after being hidden: asks again; no events while hidden", async () => {
    const m = await mount();
    m.el.remove();
    await m.api.playMedia(LIVING, "apple_music://track/300003", { enqueue: "add" });
    await settleEvents();
    assert.equal(m.queueCalls().length, 1, "detached: no request");
    document.body.append(m.el);
    await flush(m.el);
    assert.equal(m.queueCalls().length, 2);
  });

  it("shares the request per medium with player bar and header (api.queue)", async () => {
    const m = await mount();
    const stateObj = m.hass.states[LIVING];
    // A basic consumer of the same medium right after: no request of its own.
    const shared = await m.api.queue(LIVING, mediaKey(LIVING, stateObj), QUEUE_SHARE_MS);
    assert.equal(m.queueCalls().length, 1);
    assert.equal(shared!.current!.queueItemId, "qi-0003");
    assert.equal(m.api.peekQueue(LIVING, mediaKey(LIVING, stateObj))!.status, "ready");
  });
});

describe("clear queue", () => {
  it("two steps; the button keeps the focus; the column asks again", async () => {
    const m = await mount();
    const clear = () => m.root().querySelector<HTMLButtonElement>(".clear")!;
    const button = clear();
    assert.equal(button.getAttribute("aria-label"), "Warteschlange leeren");
    button.focus();
    button.click();
    await flush(m.el);
    assertSame(clear(), button, "one element in both steps");
    assert.equal(text(m.root(), ".clear"), "Leeren?");
    assert.equal(button.getAttribute("aria-label"), "Warteschlange leeren? Zum Bestätigen erneut tippen.");
    assert.equal(m.calls("media_player.clear_playlist").length, 0);
    // MA empties the queue.
    m.queues[LIVING] = { ...m.queues[LIVING]!, items: 0, current_index: null, current_item: null, next_item: null, queue_items: [] };
    button.click();
    await flush(m.el);
    assert.equal(m.calls("media_player.clear_playlist").length, 1);
    assert.deepEqual(m.ctx.notices, [{ text: "Warteschlange geleert", level: undefined }]);
    await settleEvents();
    await flush(m.el);
    assert.equal(m.queueCalls().length, 2);
    assert.equal(text(m.root(), ".placeholder .title"), "Die Warteschlange ist leer");
    assertSame(clear(), button, "still the same button");
    assert.equal(button.getAttribute("aria-disabled"), "true");
    assertSame(m.root().activeElement, button, "focus kept");
  });

  it("a player change resets the confirmation", async () => {
    const m = await mount();
    m.root().querySelector<HTMLButtonElement>(".clear")!.click();
    await flush(m.el);
    assert.equal(text(m.root(), ".clear"), "Leeren?");
    m.el.playerId = "media_player.studio";
    await flush(m.el);
    assert.equal(text(m.root(), ".clear"), "", "player change resets it");
  });

  it("not offered without CLEAR_PLAYLIST", async () => {
    const m = await mount();
    await m.patch(LIVING, undefined, { supported_features: 512 });
    assertSame(m.root().querySelector(".clear"), null);
    assert.ok(row(m.root(), 3));
  });
});
