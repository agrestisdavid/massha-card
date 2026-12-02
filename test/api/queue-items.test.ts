// get_queue with limit/offset (HA core #191243), play_queue_item (#193471), the fallback when the
// Music Assistant server refuses what HA announces, and the queue-changed events of the API.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MaApi, NEEDS, QUEUE_CHANGED, type QueueChangedDetail } from "../../src/api/ma.ts";
import { normalizeQueue } from "../../src/api/normalize.ts";
import type { QueuePageParams, RawQueue, RawQueueResponse } from "../../src/api/types.ts";
import { MediaPlayerFeature as F } from "../../src/core/features.ts";
import { CONFIG_ENTRY_ID, fakeHass, fixture, withState, type FakeHass, type ServiceCall } from "../helpers/fixtures.ts";

const FULL = fixture<Record<string, RawQueue>>("ma/queue-full.json");
const SERVICES = fixture<Record<string, unknown>>("hass/services-frontend.json");
const LIVING = "media_player.living_room";
const KITCHEN = "media_player.kitchen";

function haError(code: string, message: string, translationKey?: string) {
  return Object.assign(new Error(message), { code, ...(translationKey ? { translation_key: translationKey } : {}) });
}

/** get_queue like HA with core #191243: queue_items only with a limit, sliced by offset. */
function pagedResponder(queues: Record<string, RawQueue> = FULL) {
  return (call: ServiceCall) => {
    const id = String(call.target?.entity_id);
    const queue = queues[id];
    if (!queue) throw haError("home_assistant_error", "No active queue found");
    const { queue_items: all = [], ...details } = queue;
    const data = call.data ?? {};
    if (data.offset !== undefined && !data.limit) throw haError("service_validation_error", "An offset requires a limit greater than 0.", "offset_needs_limit");
    if (!data.limit) return { [id]: details };
    const offset = Number(data.offset ?? 0);
    return { [id]: { ...details, queue_items: all.slice(offset, offset + Number(data.limit)) } };
  };
}

function setup(version: string | undefined, responder: (call: ServiceCall) => unknown = pagedResponder()) {
  const hass: FakeHass = fakeHass({ responses: { "music_assistant.get_queue": responder } });
  if (version) Object.assign(hass, { services: SERVICES[version] });
  const notes: { text: string; level?: string }[] = [];
  const api = new MaApi({ hass: () => hass, configEntryId: () => CONFIG_ENTRY_ID, notify: (text, level) => notes.push({ text, level }) });
  return { hass, api, notes };
}

describe("get_queue with limit/offset", () => {
  it("sends no offset without a limit and clamps paging to the service bounds", async () => {
    const { api, hass } = setup(undefined);
    const cases: [QueuePageParams | undefined, QueuePageParams][] = [
      [undefined, {}], [{}, {}], [{ offset: 50 }, {}], [{ limit: 0, offset: 50 }, {}],
      [{ limit: 50 }, { limit: 50, offset: 0 }], [{ limit: 50, offset: 100 }, { limit: 50, offset: 100 }],
      [{ limit: 9999, offset: -3 }, { limit: 500, offset: 0 }], [{ limit: 12.7, offset: 3.9 }, { limit: 12, offset: 3 }],
      [{ limit: Number.NaN }, {}],
    ];
    for (const [options, expected] of cases) {
      await api.getQueue(LIVING, options);
      assert.deepEqual(hass.calls.at(-1)?.data, expected);
    }
  });

  it("without a limit: the basic call as before ({} data, no page)", async () => {
    const { hass, api } = setup("2026.12");
    const q = await api.getQueue(LIVING);
    assert.deepEqual(hass.calls[0]!.data, {});
    assert.equal(q!.page, undefined);
    assert.equal(q!.itemCount, 64);
    assert.equal(q!.current!.queueItemId, "qi-0003");
  });

  it("with a limit: limit and offset flat in data; queue_items become the page", async () => {
    const { hass, api } = setup("2026.12");
    const q = await api.getQueue(LIVING, { limit: 50, offset: 10 });
    assert.deepEqual(hass.calls[0]!.data, { limit: 50, offset: 10 });
    assert.deepEqual(hass.calls[0]!.target, { entity_id: LIVING });
    assert.equal(hass.calls[0]!.returnResponse, true);
    assert.equal(q!.page!.offset, 10);
    assert.equal(q!.page!.limit, 50);
    assert.equal(q!.page!.items.length, 50);
    assert.equal(q!.page!.items[0]!.queueItemId, "qi-0010");
    const last = await api.getQueue(LIVING, { limit: 50, offset: 50 });
    assert.equal(last!.page!.items.length, 14, "the last page is short");
    assert.equal(last!.page!.items.at(-1)!.queueItemId, "qi-0063");
  });

  it("normalizes queue items like current/next (radio, missing media)", async () => {
    const { api } = setup("2026.12");
    const q = await api.getQueue(LIVING, { limit: 5, offset: 39 });
    const [track, radio, lost] = q!.page!.items;
    assert.equal(track!.media!.mediaType, "track");
    assert.ok(track!.duration! > 0);
    assert.equal(radio!.media!.mediaType, "radio");
    assert.equal(radio!.duration, undefined);
    assert.equal(lost!.media, undefined);
    assert.equal(lost!.name, "Unknown Artist - Lost Signal");
  });

  it("normalizeQueue: queue_items only count when a page was asked; broken entries are dropped", () => {
    const raw = { ...FULL[LIVING]!, queue_items: [FULL[LIVING]!.queue_items![0]!, null, { name: "x" }] } as unknown as RawQueue;
    assert.equal(normalizeQueue(raw, LIVING)!.page, undefined);
    const page = normalizeQueue(raw, LIVING, { limit: 3, offset: 0 })!.page!;
    assert.equal(page.items.length, 1);
    const none = normalizeQueue({ ...FULL[KITCHEN]! }, KITCHEN, { limit: 50, offset: 0 })!;
    assert.deepEqual(none.page, { offset: 0, limit: 50, items: [] });
    const old = normalizeQueue(fixture<RawQueueResponse>("ma/queue.json")[LIVING], LIVING, { limit: 50, offset: 0 })!;
    assert.equal(old.page, undefined, "an old HA ignores the limit: no page");
  });
});

describe("getQueuePage: capabilities and fallback", () => {
  it("HA 2026.11: always the basic call (no limit sent)", async () => {
    const { hass, api } = setup("2026.11");
    const q = await api.getQueuePage(LIVING, { limit: 50, offset: 0 });
    assert.deepEqual(hass.calls.map((c) => c.data), [{}]);
    assert.equal(q!.page, undefined);
  });

  it("HA 2026.12: the page", async () => {
    const { hass, api } = setup("2026.12");
    const q = await api.getQueuePage(LIVING, { limit: 50, offset: 0 });
    assert.deepEqual(hass.calls.map((c) => c.data), [{ limit: 50, offset: 0 }]);
    assert.equal(q!.page!.items.length, 50);
  });

  for (const [label, err] of [
    ["server_too_old", haError("service_validation_error", "This action requires a newer Music Assistant server version.", "server_too_old")],
    ["schema", haError("home_assistant_error", "Command requires schema 101")],
    ["extra keys", haError("invalid_format", "extra keys not allowed @ data['limit']")],
  ] as const) {
    it(`server refuses the page (${label}): basic answer, remembered per player for the session`, async () => {
      const paged = pagedResponder();
      const { hass, api, notes } = setup("2027.1", (call) => {
        if (call.data?.limit) throw err;
        return paged(call);
      });
      assert.deepEqual(api.queueCapabilities(LIVING), { items: true, jump: true });
      const q = await api.getQueuePage(LIVING, { limit: 50, offset: 0 });
      assert.equal(q!.page, undefined);
      assert.equal(q!.current!.queueItemId, "qi-0003", "the basic details are there");
      assert.deepEqual(hass.calls.map((c) => c.data), [{ limit: 50, offset: 0 }, {}]);
      assert.deepEqual(api.queueCapabilities(LIVING), { items: false, jump: false });
      assert.deepEqual(api.queueCapabilities("media_player.studio"), { items: true, jump: true }, "other players keep it");
      await api.getQueuePage(LIVING, { limit: 50, offset: 0 });
      assert.deepEqual(hass.calls.map((c) => c.data), [{ limit: 50, offset: 0 }, {}, {}], "no second try this session");
      assert.deepEqual(notes, [], "quietly");
    });
  }

  it("passing errors and 'no queue' are not a refusal: thrown, not remembered, no second call", async () => {
    for (const err of [haError("home_assistant_error", "No active queue found"), haError("timeout", "timeout"), haError("3", "Connection lost")]) {
      const { hass, api } = setup("2026.12", () => {
        throw err;
      });
      await assert.rejects(api.getQueuePage(LIVING, { limit: 50, offset: 0 }));
      assert.equal(hass.calls.length, 1);
      assert.equal(api.queueCapabilities(LIVING).items, true);
    }
  });

  it("when the basic call fails too, its error is thrown and nothing is remembered", async () => {
    const { hass, api } = setup("2026.12", (call) => {
      throw call.data?.limit ? haError("home_assistant_error", "Strange") : haError("home_assistant_error", "No active queue found");
    });
    await assert.rejects(api.getQueuePage(LIVING, { limit: 50, offset: 0 }), /No active queue/);
    assert.equal(hass.calls.length, 2);
    assert.equal(api.queueCapabilities(LIVING).items, true);
  });

  it("api.queue with a page serves the basic consumers too (one request per medium)", async () => {
    const { hass, api } = setup("2026.12");
    const [paged, basic] = await Promise.all([api.queue(LIVING, "k1", 0, { limit: 50, offset: 0 }), api.queue(LIVING, "k1", 1000)]);
    assert.equal(hass.calls.length, 1);
    assert.equal(paged, basic);
    assert.equal(api.peekQueue(LIVING, "k1")!.queue!.page!.items.length, 50);
    // A basic request already running is shared with a page consumer (who then asks for the page itself).
    const first = api.queue(LIVING, "k2", 1000);
    const second = api.queue(LIVING, "k2", 1000, { limit: 50, offset: 0 });
    assert.equal(await first, await second);
    assert.equal(hass.calls.length, 2);
  });
});

describe("play_queue_item", () => {
  const allFeatures = Object.values(F).reduce((sum, bit) => sum | bit, 0);

  it("goes through the guard and needs PLAY_MEDIA", async () => {
    assert.equal(NEEDS.playQueueItem, F.PLAY_MEDIA);
    const { hass, api, notes } = setup("2027.1");
    assert.equal(await api.playQueueItem(LIVING, "qi-0010"), true);
    assert.deepEqual(
      hass.calls.map((c) => [`${c.domain}.${c.service}`, c.data, c.target, c.notifyOnError, Boolean(c.returnResponse)]),
      [["music_assistant.play_queue_item", { queue_item_id: "qi-0010" }, { entity_id: LIVING }, false, false]],
    );
    // Unavailable, missing PLAY_MEDIA, no player: no call, a hint.
    hass.states = withState(hass.states, LIVING, "unavailable");
    assert.equal(await api.playQueueItem(LIVING, "qi-0011"), false);
    hass.states = withState(hass.states, LIVING, "playing", { supported_features: allFeatures & ~F.PLAY_MEDIA });
    assert.equal(await api.playQueueItem(LIVING, "qi-0011"), false);
    assert.equal(await api.playQueueItem(undefined, "qi-0011"), false);
    assert.equal(hass.calls.length, 1);
    assert.equal(notes.length, 3);
    assert.ok(notes.every((n) => n.level === "warning"));
  });

  it("a server that is too old turns the jump off for this player; other errors do not", async () => {
    const { hass, api, notes } = setup("2027.1");
    let fail: Error = haError("home_assistant_error", "Queue item not found");
    hass.callService = async (domain, service, data, target) => {
      hass.calls.push({ domain, service, data, target, notifyOnError: false, returnResponse: false });
      throw fail;
    };
    assert.equal(await api.playQueueItem(LIVING, "qi-0099"), false);
    assert.equal(api.queueCapabilities(LIVING).jump, true, "a stale item id is not a refusal");
    fail = haError("service_validation_error", "This action requires a newer Music Assistant server version.", "server_too_old");
    assert.equal(await api.playQueueItem(LIVING, "qi-0005"), false);
    assert.deepEqual(api.queueCapabilities(LIVING), { items: true, jump: false });
    assert.equal(api.queueCapabilities(KITCHEN).jump, true);
    assert.equal(notes.length, 2);
    assert.ok(notes.every((n) => n.level === "error"));
  });
});

describe("queue-changed events", () => {
  function recording() {
    const { hass, api } = setup("2027.1");
    hass.states = withState(withState(hass.states, LIVING, "playing", { supported_features: 0x7fffff }), KITCHEN, "idle", { supported_features: 0x7fffff });
    const events: QueueChangedDetail[] = [];
    const stop = api.onQueueChanged((detail) => events.push(detail));
    return { hass, api, events, stop };
  }

  it("after every successful action that changes a queue", async () => {
    const { api, events } = recording();
    await api.playMedia(LIVING, "apple_music://album/200001", { enqueue: "add" });
    await api.clearPlaylist(LIVING);
    await api.playQueueItem(LIVING, "qi-0007");
    await api.next(LIVING);
    await api.previous(LIVING);
    await api.transferQueue(KITCHEN, LIVING, true);
    await api.transferQueue(LIVING);
    assert.deepEqual(events, [
      { entityId: LIVING, action: "play_media" },
      { entityId: LIVING, action: "clear" },
      { entityId: LIVING, action: "jump" },
      { entityId: LIVING, action: "next" },
      { entityId: LIVING, action: "previous" },
      { entityId: KITCHEN, action: "transfer" },
      { entityId: LIVING, action: "transfer" },
      { entityId: LIVING, action: "transfer" },
    ]);
  });

  it("not for other controls, rejected or failed calls; the listener can unsubscribe", async () => {
    const { hass, api, events, stop } = recording();
    await api.seek(LIVING, 10);
    await api.volumeSet(LIVING, 0.5);
    await api.shuffleSet(LIVING, true);
    await api.playPause(LIVING);
    await api.next("media_player.bedroom"); // unavailable: rejected by the guard
    hass.callService = async () => {
      throw haError("home_assistant_error", "Strange");
    };
    await api.clearPlaylist(LIVING);
    assert.deepEqual(events, []);
    hass.callService = async () => ({ context: { id: "x" } });
    stop();
    await api.next(LIVING);
    assert.deepEqual(events, []);
  });

  it("is a plain EventTarget event (api.events)", async () => {
    const { api } = recording();
    const seen: string[] = [];
    api.events.addEventListener(QUEUE_CHANGED, (ev) => seen.push((ev as CustomEvent<QueueChangedDetail>).detail.entityId));
    await api.next(LIVING);
    assert.deepEqual(seen, [LIVING]);
  });
});
