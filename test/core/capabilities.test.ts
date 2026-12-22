// Checks queue feature detection from service descriptions and per-player fallback after a refusal.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CapabilityMemory,
  browseTree,
  hasField,
  maService,
  playQueueItem,
  queueCapabilities,
  queueItems,
} from "../../src/core/capabilities.ts";
import { fixture } from "../helpers/fixtures.ts";

const SERVICES = fixture<Record<string, unknown>>("hass/services-frontend.json");
const hassOf = (version: string) => ({ services: SERVICES[version] });

describe("capabilities", () => {
  it("Basic queue: neither the list nor the jump", () => {
    const hass = hassOf("2026.11");
    assert.ok(maService(hass, "get_queue"), "get_queue is there");
    assert.equal(queueItems(hass), false);
    assert.equal(playQueueItem(hass), false);
  });

  it("Pageable queue: get_queue takes limit, no jump yet", () => {
    const hass = hassOf("2026.12");
    assert.equal(queueItems(hass), true);
    assert.equal(playQueueItem(hass), false);
  });

  it("Selectable queue items: list and jump", () => {
    const hass = hassOf("2027.1");
    assert.equal(queueItems(hass), true);
    assert.equal(playQueueItem(hass), true);
  });

  it("no services, other shapes and other domains: false, never a throw", () => {
    for (const hass of [undefined, {}, { services: null }, { services: [] }, { services: { music_assistant: null } }, { services: { music_assistant: { get_queue: "x" } } }]) {
      assert.equal(queueItems(hass), false);
      assert.equal(playQueueItem(hass), false);
    }
    // A limit field elsewhere does not count.
    const other = { services: { music_assistant: { get_library: { fields: { limit: {} } } }, other: { get_queue: { fields: { limit: {} } } } } };
    assert.equal(queueItems(other), false);
    assert.equal(playQueueItem({ services: { other: { play_queue_item: {} } } }), false);
  });

  it("finds limit at the top level and inside a section (UI group)", () => {
    assert.equal(hasField({ limit: {} }, "limit"), true);
    assert.equal(hasField({ pagination: { collapsed: true, fields: { limit: {}, offset: {} } } }, "limit"), true);
    assert.equal(hasField({ pagination: { collapsed: true, fields: { offset: {} } } }, "limit"), false);
    assert.equal(hasField(undefined, "limit"), false);
    assert.equal(queueItems({ services: { music_assistant: { get_queue: { fields: { pagination: { fields: { limit: {} } } } } } } }), true);
  });

  it("Music Assistant's browse tree: by the Home Assistant release, from 2027.1 on", () => {
    const at = (version?: string) => browseTree({ config: { version } });
    for (const version of ["2027.1.0", "2027.1.0b2", "2027.1.0.dev20261222", "2027.12.1", "2028.1.0"]) assert.equal(at(version), true, version);
    for (const version of ["2026.12.3", "2026.2.0", undefined, "", "unknown"]) assert.equal(at(version), false, String(version));
    assert.equal(browseTree(undefined), false);
    assert.equal(browseTree({}), false);
  });

  it("the memory keeps refusals per capability and player for the session", () => {
    const memory = new CapabilityMemory();
    assert.equal(memory.hasFailed("queueItems", "media_player.a"), false);
    memory.markFailed("queueItems", "media_player.a");
    assert.equal(memory.hasFailed("queueItems", "media_player.a"), true);
    assert.equal(memory.hasFailed("queueItems", "media_player.b"), false, "per player");
    assert.equal(memory.hasFailed("playQueueItem", "media_player.a"), false, "per capability");
    assert.equal(memory.hasFailed("queueItems", undefined), false);
    memory.markFailed("playQueueItem", "media_player.b");
    memory.clear("queueItems");
    assert.equal(memory.hasFailed("queueItems", "media_player.a"), false);
    assert.equal(memory.hasFailed("playQueueItem", "media_player.b"), true);
    memory.clear();
    assert.equal(memory.hasFailed("playQueueItem", "media_player.b"), false);
  });

  it("queueCapabilities: jump needs the list; refusals fall back per player", () => {
    const memory = new CapabilityMemory();
    const a = "media_player.a";
    assert.deepEqual(queueCapabilities(hassOf("2026.11"), a, memory), { items: false, jump: false });
    assert.deepEqual(queueCapabilities(hassOf("2026.12"), a, memory), { items: true, jump: false });
    assert.deepEqual(queueCapabilities(hassOf("2027.1"), a, memory), { items: true, jump: true });
    assert.deepEqual(queueCapabilities(hassOf("2027.1"), undefined, memory), { items: false, jump: false }, "no player");
    // play_queue_item without the list (a hypothetical HA): no jump, there are no item ids.
    const jumpOnly = { services: { music_assistant: { get_queue: { fields: {} }, play_queue_item: { fields: {} } } } };
    assert.deepEqual(queueCapabilities(jumpOnly, a, memory), { items: false, jump: false });
    memory.markFailed("playQueueItem", a);
    assert.deepEqual(queueCapabilities(hassOf("2027.1"), a, memory), { items: true, jump: false });
    memory.markFailed("queueItems", a);
    assert.deepEqual(queueCapabilities(hassOf("2027.1"), a, memory), { items: false, jump: false });
    assert.deepEqual(queueCapabilities(hassOf("2027.1"), "media_player.b", memory), { items: true, jump: true }, "other players keep it");
    assert.deepEqual(queueCapabilities(hassOf("2027.1"), a), { items: true, jump: true }, "without a memory: what HA announces");
  });
});
