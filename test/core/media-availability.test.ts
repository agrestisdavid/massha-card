// Checks cached library and provider probes for radio and audiobook availability.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MaApi } from "../../src/api/ma.ts";
import type { RawMediaItem, RawSearchResponse } from "../../src/api/types.ts";
import {
  PROBE_LIMIT,
  PROBE_MAX_REQUESTS,
  PROBE_TERMS,
  getMediaAvailability,
  onMediaAvailability,
  peekMediaAvailability,
  refreshMediaAvailability,
  type MediaAvailability,
} from "../../src/core/media-availability.ts";
import { CONFIG_ENTRY_ID, fakeHass, type FakeHass, type ServiceCall } from "../helpers/fixtures.ts";

const station = (n: number): RawMediaItem => ({ media_type: "radio", uri: `demo_radio://station/${n}`, name: `Demo FM ${n}`, version: "", image: null, favorite: false, explicit: null });
const book = (n: number): RawMediaItem => ({ media_type: "audiobook", uri: `library://audiobook/${n}`, name: `Demo Book ${n}`, version: "", image: null, favorite: false, explicit: null });

interface World {
  /** Library items per media type (empty when missing). */
  library?: Partial<Record<string, RawMediaItem[]>>;
  /** Provider results per search term and category. */
  providers?: Record<string, Partial<Record<string, RawMediaItem[]>>>;
  /** Throws for these services ("get_library", "search"). */
  fail?: string[];
}

function emptySearch(): RawSearchResponse {
  return { artists: [], albums: [], tracks: [], playlists: [], radio: [], audiobooks: [], podcasts: [] };
}

function world(w: World = {}): FakeHass {
  return fakeHass({
    responses: {
      "music_assistant.get_library": (call: ServiceCall) => {
        if (w.fail?.includes("get_library")) throw Object.assign(new Error("Music Assistant timed out"), { code: "timeout" });
        const type = String(call.data?.media_type);
        const items = (w.library?.[type] ?? []).slice(0, Number(call.data?.limit ?? 25));
        return { items, limit: call.data?.limit ?? 25, offset: 0, order_by: "name", media_type: type };
      },
      "music_assistant.search": (call: ServiceCall) => {
        if (w.fail?.includes("search")) throw Object.assign(new Error("Music Assistant timed out"), { code: "timeout" });
        const result = emptySearch();
        const hits = w.providers?.[String(call.data?.name)] ?? {};
        const types = (call.data?.media_type as string[] | undefined) ?? [];
        if (types.includes("radio")) result.radio = (hits.radio ?? []).slice(0, Number(call.data?.limit));
        if (types.includes("audiobook")) result.audiobooks = (hits.audiobooks ?? []).slice(0, Number(call.data?.limit));
        return result;
      },
    },
  });
}

function apiOf(hass: FakeHass | undefined, entry: string | undefined = CONFIG_ENTRY_ID): MaApi {
  return new MaApi({ hass: () => hass, configEntryId: () => entry, notify: () => assert.fail("no hint expected") });
}

function maCalls(hass: FakeHass): ServiceCall[] {
  return hass.calls.filter((c) => c.domain === "music_assistant");
}

describe("media availability: probe", () => {
  it("library entries make a type available; requests are flat with limit 1", async () => {
    const hass = world({ library: { radio: [station(1)], audiobook: [book(1)] } });
    const value = await getMediaAvailability(apiOf(hass));
    assert.deepEqual(value, { radio: true, audiobooks: true });
    const calls = maCalls(hass);
    // Library pages and one search, all at once; no fallback search (everything found).
    assert.deepEqual(
      calls.map((c) => c.data),
      [
        { config_entry_id: CONFIG_ENTRY_ID, media_type: "radio", limit: PROBE_LIMIT },
        { config_entry_id: CONFIG_ENTRY_ID, media_type: "audiobook", limit: PROBE_LIMIT },
        { config_entry_id: CONFIG_ENTRY_ID, name: PROBE_TERMS[0], media_type: ["radio", "audiobook"], limit: PROBE_LIMIT },
      ],
    );
    assert.ok(calls.every((c) => c.returnResponse === true && c.target === undefined));
  });

  it("a provider without library entries counts for radio", async () => {
    const hass = world({ providers: { a: { radio: [station(7)] } } });
    assert.deepEqual(await getMediaAvailability(apiOf(hass)), { radio: true, audiobooks: false });
    const searches = maCalls(hass).filter((c) => c.service === "search");
    // The fallback term only asks for what is still missing.
    assert.deepEqual(
      searches.map((c) => [c.data?.name, c.data?.media_type]),
      [
        ["a", ["radio", "audiobook"]],
        ["radio", ["audiobook"]],
      ],
    );
  });

  it("a provider that only answers the second term is found by the fallback search", async () => {
    const hass = world({ providers: { radio: { radio: [station(2)], audiobooks: [book(2)] } } });
    assert.deepEqual(await getMediaAvailability(apiOf(hass)), { radio: true, audiobooks: true });
    const searches = maCalls(hass).filter((c) => c.service === "search");
    assert.deepEqual(searches.map((c) => c.data?.name), ["a", "radio"]);
    assert.deepEqual(searches[1]!.data?.media_type, ["radio", "audiobook"]);
  });

  it("nothing anywhere: neither, with at most four light requests", async () => {
    const hass = world();
    assert.deepEqual(await getMediaAvailability(apiOf(hass)), { radio: false, audiobooks: false });
    const calls = maCalls(hass);
    assert.equal(calls.length, PROBE_MAX_REQUESTS);
    assert.ok(calls.every((c) => c.data?.limit === 1), "every request asks for one item");
  });

  it("errors count as not available, without a hint (and without throwing)", async () => {
    const hass = world({ fail: ["get_library", "search"] });
    // apiOf fails the test on any hint.
    assert.deepEqual(await getMediaAvailability(apiOf(hass)), { radio: false, audiobooks: false });
  });

  it("an error of one request does not hide what another one found", async () => {
    const hass = world({ fail: ["get_library"], providers: { a: { radio: [station(3)] } } });
    assert.deepEqual(await getMediaAvailability(apiOf(hass)), { radio: true, audiobooks: false });
  });
});

describe("media availability: cache and refresh", () => {
  it("one probe per api instance; a new api (card reload) probes again", async () => {
    const hass = world({ providers: { a: { radio: [station(1)] } } });
    const api = apiOf(hass);
    assert.equal(peekMediaAvailability(api), undefined, "nothing known before the first probe");
    const first = getMediaAvailability(api);
    const second = getMediaAvailability(api);
    assert.ok(first === second, "a running probe is shared");
    await first;
    const count = maCalls(hass).length;
    assert.deepEqual(await getMediaAvailability(api), { radio: true, audiobooks: false });
    assert.equal(maCalls(hass).length, count, "cached: no new requests");
    assert.deepEqual(peekMediaAvailability(api), { radio: true, audiobooks: false });
    await getMediaAvailability(apiOf(hass));
    assert.equal(maCalls(hass).length, count * 2, "another api instance probes on its own");
  });

  it("service errors are kept (until refresh); a card that is not set up yet probes again", async () => {
    const failing = world({ fail: ["get_library", "search"] });
    const api = apiOf(failing);
    await getMediaAvailability(api);
    const count = maCalls(failing).length;
    await getMediaAvailability(api);
    assert.equal(maCalls(failing).length, count, "error result cached");

    let hass: FakeHass | undefined;
    const early = new MaApi({ hass: () => hass, configEntryId: () => (hass ? CONFIG_ENTRY_ID : undefined), notify: () => assert.fail("no hint") });
    assert.deepEqual(await getMediaAvailability(early), { radio: false, audiobooks: false });
    hass = world({ library: { radio: [station(1)] } });
    assert.deepEqual(await getMediaAvailability(early), { radio: true, audiobooks: false }, "probed again once set up");
  });

  it("refresh probes again and listeners hear only about changes", async () => {
    const w: World = {};
    const hass = world(w);
    const api = apiOf(hass);
    const heard: MediaAvailability[] = [];
    const off = onMediaAvailability(api, (value) => heard.push(value));
    await getMediaAvailability(api);
    assert.deepEqual(heard, [{ radio: false, audiobooks: false }], "the first answer is a change");
    await refreshMediaAvailability(api);
    assert.equal(heard.length, 1, "same answer: no call");
    w.library = { audiobook: [book(1)] };
    assert.deepEqual(await refreshMediaAvailability(api), { radio: false, audiobooks: true });
    assert.deepEqual(heard.at(-1), { radio: false, audiobooks: true });
    assert.deepEqual(peekMediaAvailability(api), { radio: false, audiobooks: true });
    off();
    w.library = {};
    await refreshMediaAvailability(api);
    assert.equal(heard.length, 2, "unsubscribed");
  });

  it("an older probe that ends late does not overwrite a newer one", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let slow = true;
    const hass = fakeHass({
      responses: {
        "music_assistant.get_library": async (call: ServiceCall) => {
          if (slow) await gate;
          const type = String(call.data?.media_type);
          return { items: slow && type === "radio" ? [station(1)] : [], limit: 1, offset: 0, order_by: "name", media_type: type };
        },
        "music_assistant.search": () => emptySearch(),
      },
    });
    const api = apiOf(hass);
    const old = getMediaAvailability(api);
    await Promise.resolve();
    slow = false;
    assert.deepEqual(await refreshMediaAvailability(api), { radio: false, audiobooks: false });
    slow = true;
    release();
    await old;
    assert.deepEqual(peekMediaAvailability(api), { radio: false, audiobooks: false }, "the newer answer stays");
  });
});
