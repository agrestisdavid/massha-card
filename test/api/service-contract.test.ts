// Validates service payloads, targets, response flags and guard requirements against HA service schemas.

import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { MaApi, NEEDS } from "../../src/api/ma.ts";
import type { Enqueue, LibraryOrder, MediaType, RawQueueResponse, RawSearchResponse } from "../../src/api/types.ts";
import { MediaPlayerFeature as F } from "../../src/core/features.ts";
import { LIBRARY_CATEGORIES, SORT_ORDERS } from "../../src/views/library/model.ts";
import { CONFIG_ENTRY_ID, fakeHass, fixture, withState, type FakeHass, type ServiceCall } from "../helpers/fixtures.ts";

interface FieldSchema {
  required?: boolean;
  type: "text" | "number" | "boolean" | "select" | "entity" | "object" | "config_entry";
  multiple?: boolean;
  options?: string[];
  min?: number;
  max?: number;
  section?: string;
}

interface ServiceSchema {
  fields: Record<string, FieldSchema>;
  target: { domain: string; integration?: string; supported_features?: number[] } | null;
  response: "required" | "none";
}

type SchemaSet = Record<string, ServiceSchema | string>;
const SCHEMA = fixture<SchemaSet>("hass/services.json");
/** Services of newer HA versions (core #191243 get_queue limit/offset, #193471 play_queue_item). */
const NEXT_SCHEMA = fixture<SchemaSet>("hass/services-next.json");
const service = (name: string, schemas: SchemaSet = SCHEMA): ServiceSchema => {
  const s = schemas[name];
  assert.ok(s && typeof s === "object", `no frozen schema for ${name}`);
  return s;
};

const ALL_FEATURES = Object.values(F).reduce((sum, bit) => sum | bit, 0);
const LIVING = "media_player.living_room";
const KITCHEN = "media_player.kitchen";

/** hass in which the players support every feature, so no control is stopped by the guard. */
function contractHass(): FakeHass {
  const base = fakeHass({
    responses: {
      "music_assistant.search": fixture<RawSearchResponse>("ma/search.json"),
      "music_assistant.get_library": (call: ServiceCall) => ({ items: [], limit: call.data?.limit ?? 25, offset: 0, order_by: "name", media_type: call.data?.media_type }),
      "music_assistant.get_queue": fixture<RawQueueResponse>("ma/queue.json"),
    },
    ws: () => fixture("ma/browse-album.json"),
  });
  let states = withState(base.states, LIVING, "playing", { supported_features: ALL_FEATURES });
  states = withState(states, KITCHEN, "idle", { supported_features: ALL_FEATURES });
  base.states = states;
  return base;
}

function checkValue(where: string, field: FieldSchema, value: unknown): void {
  const values = field.multiple ? (assert.ok(Array.isArray(value), `${where}: list expected`), value as unknown[]) : [value];
  for (const v of values) {
    switch (field.type) {
      case "text":
      case "config_entry":
      case "entity":
        assert.equal(typeof v, "string", `${where}: string expected, got ${JSON.stringify(v)}`);
        break;
      case "boolean":
        assert.equal(typeof v, "boolean", `${where}: boolean expected`);
        break;
      case "number":
        assert.equal(typeof v, "number", `${where}: number expected`);
        if (field.min !== undefined) assert.ok((v as number) >= field.min, `${where}: ${String(v)} < ${field.min}`);
        if (field.max !== undefined) assert.ok((v as number) <= field.max, `${where}: ${String(v)} > ${field.max}`);
        break;
      case "select":
        assert.ok(field.options!.includes(v as string), `${where}: ${JSON.stringify(v)} not in ${field.options!.join("|")}`);
        break;
      case "object":
        // media_id: a string or a list of strings (object selector).
        assert.ok(typeof v === "string" || (Array.isArray(v) && v.every((x) => typeof x === "string")), `${where}: uri(s) expected`);
        break;
    }
  }
}

/** Checks one recorded call against the frozen schema. */
function checkCall(call: ServiceCall, schemas: SchemaSet = SCHEMA): void {
  const name = `${call.domain}.${call.service}`;
  const schema = service(name, schemas);
  const data = call.data ?? {};
  for (const [key, value] of Object.entries(data)) {
    const field = schema.fields[key];
    assert.ok(field, `${name}: unknown field "${key}" (HA would answer 400)`);
    checkValue(`${name}.${key}`, field, value);
  }
  for (const [key, field] of Object.entries(schema.fields)) {
    if (field.required) assert.ok(key in data, `${name}: required field "${key}" missing`);
  }
  for (const section of new Set(Object.values(schema.fields).map((f) => f.section).filter(Boolean))) {
    assert.ok(!(section! in data), `${name}: section "${section}" sent nested; HA wants its fields flat`);
  }
  if (schema.target) {
    const id = call.target?.entity_id;
    assert.ok(typeof id === "string" && id.startsWith(`${schema.target.domain}.`), `${name}: target ${schema.target.domain}.* expected`);
  } else {
    assert.equal(call.target, undefined, `${name}: no target expected`);
  }
  assert.equal(Boolean(call.returnResponse), schema.response === "required", `${name}: return_response must be ${schema.response === "required"}`);
  assert.equal(call.notifyOnError, false, `${name}: the card shows its own hints`);
}

/** Every call the API can make, with every optional parameter it knows. */
async function exerciseApi(api: MaApi): Promise<void> {
  const mediaTypes: MediaType[] = ["artist", "album", "track", "playlist", "radio", "podcast", "audiobook"];
  await api.search({ query: "demo", mediaTypes, limit: 100, libraryOnly: true, artist: "Demo Artist", album: "Night Drive" });
  for (const mediaType of LIBRARY_CATEGORIES) {
    for (const orderBy of SORT_ORDERS) {
      await api.getLibrary({ mediaType, orderBy: orderBy as LibraryOrder, favorite: true, search: "x", limit: 50, offset: 50 });
    }
  }
  await api.getLibrary({ mediaType: "album", albumType: ["album", "single"], albumArtistsOnly: true });
  await api.getQueue(LIVING);
  for (const enqueue of ["play", "replace", "next", "replace_next", "add"] satisfies Enqueue[]) {
    await api.playMedia(LIVING, "apple_music://album/200001", { enqueue, mediaType: "album" });
  }
  await api.playMedia(LIVING, ["apple_music://track/1", "apple_music://track/2"], { enqueue: "add" });
  await api.playMedia(LIVING, "apple_music://album/200001", { enqueue: "replace", radioMode: true, startItem: "apple_music://track/300002" });
  await api.transferQueue(LIVING, KITCHEN, true);
  await api.playPause(LIVING);
  await api.next(LIVING);
  await api.previous(LIVING);
  await api.seek(LIVING, 74.6);
  await api.shuffleSet(LIVING, true);
  for (const repeat of ["off", "all", "one"] as const) await api.repeatSet(LIVING, repeat);
  await api.volumeSet(LIVING, 1.3);
  await api.volumeSet(LIVING, -1);
  await api.volumeMute(LIVING, true);
  await api.turnOn(LIVING);
  await api.turnOff(LIVING);
  await api.join(LIVING, [KITCHEN]);
  await api.unjoin(KITCHEN);
  await api.clearPlaylist(LIVING);
  await api.pressFavorite(LIVING);
  await api.browse(LIVING, "library://album/21", "album");
}

describe("service contract (HA schema fixture)", () => {
  it("every call the API makes fits HA's schema", async () => {
    const hass = contractHass();
    const notes: string[] = [];
    const api = new MaApi({ hass: () => hass, configEntryId: () => CONFIG_ENTRY_ID, notify: (text) => notes.push(text) });
    await exerciseApi(api);
    assert.deepEqual(notes, [], "no control was rejected");
    const services = new Set(hass.calls.map((c) => `${c.domain}.${c.service}`));
    assert.deepEqual(
      [...services].sort(),
      Object.keys(SCHEMA).filter((k) => !k.startsWith("_") && k !== "media_player.browse_media").sort(),
      "every frozen service is exercised (and nothing else is called)",
    );
    for (const call of hass.calls) checkCall(call);
  });

  it("a mapped MA user: the username rides the three calls that accept it and nothing else", async () => {
    const hass = contractHass();
    const notes: string[] = [];
    const api = new MaApi({
      hass: () => hass,
      configEntryId: () => CONFIG_ENTRY_ID,
      maUsername: () => "contract-user",
      notify: (text) => notes.push(text),
    });
    await exerciseApi(api);
    assert.deepEqual(notes, []);
    for (const call of hass.calls) checkCall(call);
    const mapped = hass.calls.filter((call) => "username" in (call.data ?? {}));
    assert.deepEqual(
      [...new Set(mapped.map((c) => `${c.domain}.${c.service}`))].sort(),
      ["music_assistant.get_library", "music_assistant.play_media", "music_assistant.search"],
    );
    for (const call of mapped) assert.equal(call.data!.username, "contract-user");
  });

  it("browse uses the keys of media_player.browse_media (WS form)", async () => {
    const hass = contractHass();
    const api = new MaApi({ hass: () => hass, configEntryId: () => CONFIG_ENTRY_ID, notify: () => {} });
    await api.browse(LIVING, "library://album/21", "album");
    const [msg] = hass.wsCalls;
    const { type, entity_id: entityId, ...data } = msg!;
    assert.equal(type, "media_player/browse_media");
    assert.equal(entityId, LIVING);
    const schema = service("media_player.browse_media");
    assert.deepEqual(Object.keys(data).sort(), Object.keys(schema.fields).sort());
    for (const [key, value] of Object.entries(data)) checkValue(`browse.${key}`, schema.fields[key]!, value);
  });

  it("NEEDS is at least as strict as HA's supported_features filter of every control", () => {
    const controls: Record<string, keyof typeof NEEDS> = {
      "media_player.media_play_pause": "playPause",
      "media_player.media_next_track": "next",
      "media_player.media_previous_track": "previous",
      "media_player.media_seek": "seek",
      "media_player.shuffle_set": "shuffle",
      "media_player.repeat_set": "repeat",
      "media_player.volume_set": "volumeSet",
      "media_player.volume_mute": "volumeMute",
      "media_player.turn_on": "turnOn",
      "media_player.turn_off": "turnOff",
      "media_player.join": "group",
      "media_player.unjoin": "group",
      "media_player.clear_playlist": "clearPlaylist",
      "music_assistant.play_media": "playMedia",
      "music_assistant.transfer_queue": "transfer",
      "button.press": "favorite",
    };
    for (const [name, key] of Object.entries(controls)) {
      const masks = service(name).target?.supported_features ?? [];
      const need = NEEDS[key];
      // HA accepts an entity that supports one of the masks fully; the card must not allow less.
      const ok = masks.length === 0 || masks.some((mask) => (need & mask) === mask);
      assert.ok(ok, `${name}: NEEDS.${key} = ${need} does not cover HA's ${masks.join(" or ")}`);
      // And not stricter than needed (a button would be hidden for no reason).
      if (masks.length === 1) assert.equal(need, masks[0], `${name}: NEEDS.${key}`);
      else if (masks.length === 0) assert.equal(need, 0, `${name}: NEEDS.${key}`);
    }
  });

  it("the card's own option lists are subsets of HA's", () => {
    const order = service("music_assistant.get_library").fields.order_by!.options!;
    for (const value of SORT_ORDERS) assert.ok(order.includes(value), value);
    const types = service("music_assistant.get_library").fields.media_type!.options!;
    for (const value of LIBRARY_CATEGORIES) assert.ok(types.includes(value), value);
  });

  it("HA is only called from src/api/ma.ts (one place for guard and contract)", () => {
    const src = fileURLToPath(new URL("../../src/", import.meta.url));
    const files = (function list(dir: string): string[] {
      return readdirSync(dir).flatMap((name) => {
        const full = join(dir, name);
        return statSync(full).isDirectory() ? list(full) : [full];
      });
    })(src);
    const callers = files
      .filter((file) => /\.(callService|callWS)\(/.test(readFileSync(file, "utf8")))
      .map((file) => relative(src, file).split("\\").join("/"));
    assert.deepEqual(callers, ["api/ma.ts"]);
  });

  it("newer HA: get_queue pages and play_queue_item fit the services of core #191243/#193471", async () => {
    const hass = contractHass();
    Object.assign(hass, { services: fixture<Record<string, unknown>>("hass/services-frontend.json")["2027.1"] });
    const notes: string[] = [];
    const api = new MaApi({ hass: () => hass, configEntryId: () => CONFIG_ENTRY_ID, notify: (text) => notes.push(text) });
    await api.getQueue(LIVING, { limit: 50 });
    await api.getQueue(LIVING, { limit: 500, offset: 1000 });
    await api.getQueue(LIVING, { offset: 25 });
    await api.getQueuePage(LIVING, { limit: 50, offset: 50 });
    await api.queue(LIVING, "k", 0, { limit: 1, offset: 0 });
    await api.playQueueItem(LIVING, "qi-0001");
    assert.deepEqual(notes, []);
    assert.deepEqual(
      [...new Set(hass.calls.map((c) => `${c.domain}.${c.service}`))].sort(),
      Object.keys(NEXT_SCHEMA).filter((k) => !k.startsWith("_")).sort(),
      "both new services are exercised",
    );
    for (const call of hass.calls) checkCall(call, NEXT_SCHEMA);
    // The basic call still fits the 2026.11 schema (no fields at all).
    for (const call of hass.calls.filter((c) => c.service === "get_queue" && Object.keys(c.data ?? {}).length === 0)) checkCall(call);
    assert.ok(
      hass.calls.every((c) => c.service !== "get_queue" || !("offset" in (c.data ?? {})) || "limit" in (c.data ?? {})),
      "offset never without limit (offset_needs_limit)",
    );
    const masks = service("music_assistant.play_queue_item", NEXT_SCHEMA).target!.supported_features!;
    assert.ok(masks.every((mask) => mask === NEEDS.playQueueItem), "NEEDS.playQueueItem equals HA's filter (PLAY_MEDIA)");
  });

  it("the checker itself rejects nested options, unknown fields and a missing response flag", () => {
    const base: ServiceCall = {
      domain: "music_assistant",
      service: "search",
      data: { config_entry_id: "x", name: "y" },
      target: undefined,
      notifyOnError: false,
      returnResponse: true,
    };
    assert.doesNotThrow(() => checkCall(base));
    assert.throws(() => checkCall({ ...base, data: { ...base.data, search_options: { limit: 5 } } }), /unknown field "search_options"/);
    assert.throws(() => checkCall({ ...base, data: { ...base.data, limit: 500 } }), /> 100/);
    assert.throws(() => checkCall({ ...base, data: { name: "y" } }), /required field "config_entry_id"/);
    assert.throws(() => checkCall({ ...base, returnResponse: false }), /return_response/);
    assert.throws(() => checkCall({ ...base, data: { ...base.data, media_type: ["song"] } }), /not in/);
  });
});
