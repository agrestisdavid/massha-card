// Checks that player views share queue reads and use the same artwork fallback.

import assert from "node:assert/strict";
import { deferred } from "../helpers/deferred.ts";
import { describe, it } from "node:test";
import { MaApi } from "../../src/api/ma.ts";
import { QueueCache } from "../../src/api/queue-cache.ts";
import type { QueueInfo, RawQueueResponse } from "../../src/api/types.ts";
import { coverSource, mediaKey, queueKey } from "../../src/components/player-info.ts";
import type { HassEntity } from "../../src/types.ts";
import { CONFIG_ENTRY_ID, fakeHass, fixture, withState } from "../helpers/fixtures.ts";

const queues = fixture<RawQueueResponse>("ma/queue.json");

const info = (name: string): QueueInfo => ({
  entityId: "media_player.x",
  queueId: name,
  active: true,
  name,
  itemCount: 1,
  shuffle: false,
  repeat: "off",
  elapsed: 0,
});

describe("QueueCache", () => {
  it("one request per player and key; a new key asks again", async () => {
    const cache = new QueueCache();
    let calls = 0;
    const fetch = async () => info(`q${++calls}`);
    const [a, b] = await Promise.all([cache.load("p", "k1", fetch), cache.load("p", "k1", fetch)]);
    assert.equal(calls, 1);
    assert.equal(a, b);
    assert.equal((await cache.load("p", "k1", fetch))!.name, "q1", "a finished answer is reused for the same key");
    assert.equal((await cache.load("p", "k2", fetch))!.name, "q2");
    assert.equal((await cache.load("other", "k2", fetch))!.name, "q3", "per player");
    assert.equal(cache.peek("p", "k1"), undefined, "an older key is gone");
    assert.equal(cache.peek("p", "k2")!.status, "ready");
  });

  it("maxAgeMs: 0 asks again; a refresh keeps the last answer visible until it arrives", async () => {
    let now = 1000;
    const cache = new QueueCache(() => now);
    await cache.load("p", "k", async () => info("old"));
    const next = deferred<QueueInfo>();
    const refresh = cache.load("p", "k", () => next.promise, 0);
    assert.deepEqual([cache.peek("p", "k")!.status, cache.peek("p", "k")!.queue!.name], ["ready", "old"]);
    next.resolve(info("new"));
    assert.equal((await refresh)!.name, "new");
    assert.equal(cache.peek("p", "k")!.queue!.name, "new");
    // Younger than maxAgeMs: reused; older: asked again.
    now += 2000;
    let calls = 0;
    await cache.load("p", "k", async () => info(`x${++calls}`), 3000);
    assert.equal(calls, 0);
    await cache.load("p", "k", async () => info(`x${++calls}`), 1000);
    assert.equal(calls, 1);
  });

  it("a running request is shared even with maxAgeMs; errors reach every caller; stale answers do not overwrite", async () => {
    const cache = new QueueCache();
    const first = deferred<QueueInfo | undefined>();
    const a = cache.load("p", "k", () => first.promise);
    const b = cache.load("p", "k", async () => info("never"), 5000);
    assert.equal(cache.peek("p", "k")!.status, "loading");
    first.reject(new Error("No active queue"));
    await assert.rejects(a, /No active queue/);
    await assert.rejects(b, /No active queue/);
    assert.deepEqual([cache.peek("p", "k")!.status, cache.peek("p", "k")!.queue], ["error", undefined]);

    const slow = deferred<QueueInfo | undefined>();
    const old = cache.load("p", "k1", () => slow.promise);
    await cache.load("p", "k2", async () => info("current"));
    slow.resolve(info("late"));
    assert.equal((await old)!.name, "late", "the caller still gets its answer");
    assert.equal(cache.peek("p", "k2")!.queue!.name, "current");
    assert.equal(cache.peek("p", "k1"), undefined);
    cache.clear("p");
    assert.equal(cache.peek("p", "k2"), undefined);
  });
});

describe("MaApi.queue", () => {
  it("player views share one get_queue per medium", async () => {
    const hass = fakeHass({ responses: { "music_assistant.get_queue": queues } });
    const api = new MaApi({ hass: () => hass, configEntryId: () => CONFIG_ENTRY_ID, notify: () => {} });
    const id = "media_player.living_room";
    const key = queueKey(id, hass.states[id])!;
    const [bar, player] = await Promise.all([api.queue(id, key), api.queue(id, key, 3000)]);
    assert.equal(hass.calls.filter((c) => c.service === "get_queue").length, 1);
    assert.equal(bar, player);
    assert.equal(api.peekQueue(id, key)!.queue!.current!.media!.uri, "apple_music://track/300001");
    await api.queue(id, key, 0);
    assert.equal(hass.calls.filter((c) => c.service === "get_queue").length, 2, "explicit refresh");
    assert.equal(api.peekQueue(undefined, key), undefined);
    assert.equal(api.peekQueue(id, undefined), undefined);
  });
});

describe("coverSource", () => {
  const hass = fakeHass();
  const studio = hass.states["media_player.studio"]!;
  const snapshot = (status: "loading" | "ready" | "error", queue?: QueueInfo) => ({ key: "k", status, queue, at: 0 });
  const studioQueue = (image?: string, uri = String(studio.attributes.media_content_id)): QueueInfo => ({
    ...info("studio"),
    current: {
      queueItemId: "qi",
      name: "x",
      media: { uri, mediaType: "track", name: "Quiet Morning", subtitle: "", image, favorite: false, explicit: false, raw: { media_type: "track", uri, name: "x" } },
    },
  });
  const apple = "https://is1-ssl.mzstatic.com/image/thumb/Music/demo/1000x1000bb.jpg";

  it("queue image of the current item before the full-size proxy picture", () => {
    assert.match(String(studio.attributes.entity_picture), /^\/api\/media_player_proxy\//);
    assert.equal(coverSource(studio, snapshot("ready", studioQueue(apple))), apple);
  });

  it("no picture while the queue for this medium loads (no swap)", () => {
    assert.equal(coverSource(studio, snapshot("loading")), undefined);
  });

  it("entity_picture as fallback: no request, error, other item, item without image, no MA queue", () => {
    const picture = studio.attributes.entity_picture;
    assert.equal(coverSource(studio, undefined), picture);
    assert.equal(coverSource(studio, snapshot("error")), picture);
    assert.equal(coverSource(studio, snapshot("ready", studioQueue(apple, "apple_music://track/999"))), picture);
    assert.equal(coverSource(studio, snapshot("ready", studioQueue(undefined))), picture);
    const patio = hass.states["media_player.patio"]!;
    assert.equal(coverSource(patio, snapshot("loading")), patio.attributes.entity_picture, "external source: never waits for a queue");
  });

  it("nothing loaded: no cover", () => {
    assert.equal(coverSource(hass.states["media_player.kitchen"], snapshot("ready", studioQueue(apple))), undefined);
    assert.equal(coverSource(undefined, undefined), undefined);
  });

  it("queueKey: only for media that can come from a MA queue", () => {
    const states = hass.states as Record<string, HassEntity>;
    assert.equal(queueKey("media_player.studio", studio), mediaKey("media_player.studio", studio));
    assert.equal(queueKey("media_player.patio", states["media_player.patio"]), undefined, "AirPlay source");
    assert.equal(queueKey("media_player.kitchen", states["media_player.kitchen"]), undefined, "nothing loaded");
    assert.equal(queueKey(undefined, studio), undefined);
    const off = withState(states, "media_player.studio", "off")["media_player.studio"];
    assert.equal(queueKey("media_player.studio", off), undefined);
  });
});
