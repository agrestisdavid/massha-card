// Checks playback timing, stale request suppression and artwork URL handling.

import assert from "node:assert/strict";
import { deferred } from "../helpers/deferred.ts";
import { describe, it, mock } from "node:test";
import { isMixedContent, smallImage } from "../../src/core/image.ts";
import { currentPosition, formatTime, isProgressRunning, mediaDuration } from "../../src/core/progress.ts";
import { LatestOnly, debounce } from "../../src/core/sequencer.ts";
import type { HassEntity } from "../../src/types.ts";

const T0 = 0;
const UPDATED = new Date(T0).toISOString();

function player(state: string, attributes: Record<string, unknown>): HassEntity {
  return { entity_id: "media_player.x", state, attributes, last_changed: UPDATED, last_updated: UPDATED };
}

describe("progress", () => {
  const attrs = { media_position: 74, media_position_updated_at: UPDATED, media_duration: 214 };

  it("adds the time since the update while playing", () => {
    assert.equal(currentPosition(player("playing", attrs), T0 + 10_500), 84.5);
  });

  it("does not advance while paused/idle", () => {
    assert.equal(currentPosition(player("paused", attrs), T0 + 60_000), 74);
    assert.equal(currentPosition(player("idle", attrs), T0 + 60_000), 74);
  });

  it("clamps to 0…duration and ignores clock skew", () => {
    assert.equal(currentPosition(player("playing", attrs), T0 + 1_000_000), 214);
    assert.equal(currentPosition(player("playing", attrs), T0 - 5_000), 74);
    assert.equal(currentPosition(player("paused", { media_position: -3 })), 0);
  });

  it("handles missing values", () => {
    assert.equal(currentPosition(undefined), undefined);
    assert.equal(currentPosition(player("playing", {})), undefined);
    assert.equal(currentPosition(player("playing", { media_position: 10, media_position_updated_at: "bogus" }), T0), 10);
    assert.equal(mediaDuration(player("playing", { media_duration: 0 })), undefined);
  });

  it("runs the timer only for a playing item with a position", () => {
    assert.equal(isProgressRunning(player("playing", attrs)), true);
    assert.equal(isProgressRunning(player("paused", attrs)), false);
    assert.equal(isProgressRunning(player("playing", {})), false);
  });

  it("formatTime", () => {
    assert.equal(formatTime(0), "0:00");
    assert.equal(formatTime(74.9), "1:14");
    assert.equal(formatTime(3725), "1:02:05");
    assert.equal(formatTime(undefined), "0:00");
    assert.equal(formatTime(Number.NaN), "0:00");
    assert.equal(formatTime(-5), "0:00");
  });
});

describe("sequencer: only the newest request wins", () => {
  it("an older answer arriving late is stale", async () => {
    const seq = new LatestOnly();
    const first = deferred<string>();
    const second = deferred<string>();
    const p1 = seq.run(() => first.promise);
    const p2 = seq.run(() => second.promise);
    second.resolve("new");
    first.resolve("old");
    assert.deepEqual(await p2, { stale: false, value: "new" });
    assert.deepEqual(await p1, { stale: true });
  });

  it("errors of stale requests are swallowed, errors of the newest rethrown", async () => {
    const seq = new LatestOnly();
    const first = deferred<string>();
    const p1 = seq.run(() => first.promise);
    const p2 = seq.run(async () => {
      throw new Error("boom");
    });
    first.reject(new Error("old failure"));
    assert.deepEqual(await p1, { stale: true });
    await assert.rejects(p2, /boom/);
  });

  it("cancel makes running requests stale", async () => {
    const seq = new LatestOnly();
    const p = seq.run(async () => 1);
    seq.cancel();
    assert.deepEqual(await p, { stale: true });
    const token = seq.next();
    assert.equal(seq.isLatest(token), true);
  });

  it("debounce calls once with the last arguments; cancel and flush", () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      const calls: string[] = [];
      const fn = debounce((q: string) => calls.push(q), 350);
      fn("a");
      fn("ab");
      mock.timers.tick(349);
      assert.deepEqual(calls, []);
      fn("abc");
      mock.timers.tick(350);
      assert.deepEqual(calls, ["abc"]);
      fn("x");
      fn.cancel();
      mock.timers.tick(1000);
      assert.deepEqual(calls, ["abc"]);
      fn("y");
      fn.flush();
      assert.deepEqual(calls, ["abc", "y"]);
    } finally {
      mock.timers.reset();
    }
  });
});

describe("image: Apple artwork", () => {
  const base = "https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/aa/bb/cc/aabbcc00-0000-0000-0000-000000000000/0000000000001.jpg";

  it("rewrites bb/cc/ac sizes to 300x300bb.jpg", () => {
    assert.equal(smallImage(`${base}/1000x1000bb.jpg`), `${base}/300x300bb.jpg`);
    assert.equal(smallImage(`${base}/600x600cc.jpg`), `${base}/300x300bb.jpg`);
    assert.equal(smallImage(`${base}/1000x1000ac.jpg`), `${base}/300x300bb.jpg`);
    assert.equal(smallImage(`${base}/3000x3000bb.jpg`), `${base}/300x300bb.jpg`);
  });

  it("rewrites editorial variants and keeps the query", () => {
    assert.equal(smallImage(`${base}/1000x1000SC.FPESS05.jpg`), `${base}/300x300bb.jpg`);
    assert.equal(smallImage(`${base}/1000x1000SC.DN02.jpg?l=de-DE`), `${base}/300x300bb.jpg?l=de-DE`);
    assert.equal(smallImage(`${base}/{w}x{h}bb.jpg`), `${base}/300x300bb.jpg`);
    assert.equal(smallImage(`https://is5-ssl.mzstatic.com/image/thumb/AMCArtistImages/v4/x/y_cropped.png/1000x1000bb.jpg`), "https://is5-ssl.mzstatic.com/image/thumb/AMCArtistImages/v4/x/y_cropped.png/300x300bb.jpg");
  });

  it("honours a custom size", () => {
    assert.equal(smallImage(`${base}/1000x1000bb.jpg`, 600), `${base}/600x600bb.jpg`);
  });

  it("leaves other URLs unchanged", () => {
    const others = [
      "http://192.0.2.10:8095/imageproxy?path=abc&provider=x&size=0",
      "/api/media_player_proxy/media_player.living_room?token=abc&cache=1",
      "https://www.gstatic.com/podcasts/cover.jpg",
      "data:image/svg+xml;utf8,%3Csvg%3E",
      "https://is1-ssl.mzstatic.com/image/thumb/Music/v4/no-size-here.jpg",
      "https://evil.example/mzstatic.com/x/1000x1000bb.jpg",
    ];
    for (const url of others) assert.equal(smallImage(url), url, url);
    assert.equal(smallImage(undefined), undefined);
    assert.equal(smallImage(null), undefined);
    assert.equal(smallImage(""), undefined);
  });

});

describe("image: mixed content", () => {
  it("only http: images on an https: page are mixed content", () => {
    const lan = "http://music-assistant.invalid:8095/imageproxy?path=x";
    assert.equal(isMixedContent(lan, "https:"), true);
    assert.equal(isMixedContent("HTTP://host.invalid/a.png", "https:"), true);
    assert.equal(isMixedContent(lan, "http:"), false);
    assert.equal(isMixedContent("https://is1-ssl.mzstatic.com/x/300x300bb.jpg", "https:"), false);
    assert.equal(isMixedContent("/api/media_player_proxy/media_player.x?token=1", "https:"), false);
    assert.equal(isMixedContent("data:image/svg+xml,%3Csvg%3E", "https:"), false);
    assert.equal(isMixedContent(undefined, "https:"), false);
    assert.equal(isMixedContent(lan, undefined), false, "outside a browser nothing is blocked");
  });
});
