// Verifies that synthetic fixtures preserve the HA response shapes without private data.

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { SEARCH_CATEGORIES } from "../../src/api/types.ts";
import { fixture } from "../helpers/fixtures.ts";

const ITEM_KEYS = ["media_type", "uri", "name", "version", "image", "favorite", "explicit"];

function assertItem(item: Record<string, unknown>, where: string) {
  for (const key of ITEM_KEYS) assert.ok(key in item, `${where}: missing ${key}`);
  assert.match(String(item.uri), /^[a-z_]+[a-z0-9_-]*:\/\/[a-z_]+\//, `${where}: uri`);
}

describe("fixture structure", () => {
  it("search: all seven categories, items with the MA item keys", () => {
    const s = fixture<Record<string, Record<string, unknown>[]>>("ma/search.json");
    assert.deepEqual(Object.keys(s).sort(), [...SEARCH_CATEGORIES].sort());
    for (const [category, items] of Object.entries(s)) items.forEach((item, i) => assertItem(item, `${category}[${i}]`));
    const track = s.tracks![0]!;
    assert.ok(Array.isArray(track.artists) && "album" in track);
  });

  it("library: {items, limit, offset, order_by, media_type}", () => {
    for (const type of ["track", "album", "artist", "playlist", "radio", "podcast", "audiobook"]) {
      const lib = fixture<Record<string, unknown>>(`ma/library-${type}.json`);
      assert.deepEqual(Object.keys(lib).sort(), ["items", "limit", "media_type", "offset", "order_by"]);
      assert.equal(lib.media_type, type);
      (lib.items as Record<string, unknown>[]).forEach((item, i) => assertItem(item, `${type}[${i}]`));
    }
  });

  it("queue: keyed by entity id; items is a number", () => {
    const q = fixture<Record<string, Record<string, unknown>>>("ma/queue.json");
    for (const [id, queue] of Object.entries(q)) {
      assert.match(id, /^media_player\./);
      for (const key of ["queue_id", "active", "name", "items", "shuffle_enabled", "repeat_mode", "current_index", "elapsed_time", "current_item", "next_item"]) {
        assert.ok(key in queue, `${id}: ${key}`);
      }
      assert.equal(typeof queue.items, "number");
    }
  });

  it("browse: media_class/children with media_content_id", () => {
    for (const type of ["album", "playlist", "artist", "artist-provider"]) {
      const b = fixture<Record<string, unknown>>(`ma/browse-${type}.json`);
      for (const key of ["title", "media_class", "media_content_type", "media_content_id", "children_media_class", "can_play", "can_expand", "thumbnail", "not_shown", "children"]) {
        assert.ok(key in b, `${type}: ${key}`);
      }
    }
  });

  it("browse tree: every folder of the root and of a folder can be opened by its id", () => {
    const { root, folders } = fixture<{ root: { children: Record<string, unknown>[] }; folders: Record<string, { children: Record<string, unknown>[] }> }>("ma/browse-tree.json");
    for (const page of [root, ...Object.values(folders)]) {
      for (const child of page.children.filter((c) => c.media_content_type === "folder")) {
        const id = String(child.media_content_id);
        assert.ok(id in folders, id);
        assert.equal((JSON.parse(id) as string[])[1], child.title);
        assert.deepEqual([child.media_class, child.can_play, child.can_expand], ["directory", false, true]);
      }
    }
  });

  it("states: MA players carry mass_player_type except when unavailable", () => {
    const states = fixture<Record<string, { state: string; attributes: Record<string, unknown> }>>("hass/states.json");
    assert.equal(states["media_player.living_room"]!.attributes.mass_player_type, "player");
    assert.equal("mass_player_type" in states["media_player.bedroom"]!.attributes, false);
    assert.equal(states["media_player.bedroom"]!.state, "unavailable");
  });
});

describe("fixtures are anonymized", () => {
  const dir = fileURLToPath(new URL("../fixtures/", import.meta.url));
  const files = (function list(path: string): string[] {
    return readdirSync(path).flatMap((name) => {
      const full = join(path, name);
      return statSync(full).isDirectory() ? list(full) : [full];
    });
  })(dir);

  it("contain no private IP addresses or external URLs", () => {
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      assert.doesNotMatch(text, /\b(?:192\.168|10|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+|mzstatic\.com|gstatic\.com|https?:\/\/(?!www\.w3\.org\/2000\/svg)/i, file);
    }
  });
});
