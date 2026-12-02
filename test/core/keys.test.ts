// Checks that repeat keys remain unique and stable when rows are appended.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { uniqueKeys } from "../../src/core/keys.ts";

describe("uniqueKeys", () => {
  it("keeps unique values, numbers repeats in order", () => {
    assert.deepEqual(uniqueKeys(["a", "b", "a", "a"]), ["a", "b", "a#2", "a#3"]);
    assert.deepEqual(uniqueKeys([]), []);
  });

  it("appending a URI that looks like a generated suffix never duplicates a key", () => {
    for (const values of [["a", "a", "a#2"], ["a", "a#2", "a", "a#2", "a#2#2"]]) {
      const keys = uniqueKeys(values);
      assert.equal(new Set(keys).size, values.length);
      assert.deepEqual(keys.slice(0, -1), uniqueKeys(values.slice(0, -1)));
    }
  });

  it("appending keeps the earlier keys", () => {
    const first = uniqueKeys(["x", "y", "x"]);
    const more = uniqueKeys(["x", "y", "x", "z", "y"]);
    assert.deepEqual(more.slice(0, first.length), first);
    assert.equal(new Set(more).size, more.length);
  });
});
