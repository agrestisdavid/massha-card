// Field comparison used by the live evaluation (invented data only).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compareShapes, formatComparison, shapeOfAll } from "../../tools/live-preview/shape.mjs";

describe("live preview shape comparison", () => {
  it("reports new fields, missing fields and type changes, folding nested paths", () => {
    const live = shapeOfAll([{ items: [{ name: "a", image: "x", extra: { deep: 1 } }], limit: 25 }]);
    const fixture = shapeOfAll([{ items: [{ name: "b", image: null, owner: "o" }], limit: 25 }]);
    const diff = compareShapes(live, fixture);
    assert.deepEqual(diff.onlyLive, ["$.items[].extra"]);
    assert.deepEqual(diff.onlyFixture, ["$.items[].owner"]);
    assert.deepEqual(diff.types, [{ path: "$.items[].image", live: ["string"], fixture: ["null"] }]);
    const text = formatComparison("demo", diff);
    assert.match(text, /\$\.items\[\]\.extra/);
    assert.ok(!text.includes('"a"') && !text.includes('"x"') && !text.includes("25"), "values never appear");
  });

  it("finds no difference for equal structures", () => {
    const a = shapeOfAll([{ list: [1, 2], name: "n" }]);
    const diff = compareShapes(a, shapeOfAll([{ list: [3], name: "m" }]));
    assert.deepEqual(diff, { onlyLive: [], onlyFixture: [], types: [] });
    assert.match(formatComparison("same", diff), /No differences/);
  });
});
