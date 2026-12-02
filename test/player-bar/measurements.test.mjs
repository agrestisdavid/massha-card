import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkBarMeasurements } from "../../tools/browser/player.mjs";

test("refreshing measurements can start from nothing or replace stale variants", t => {
  const dir = mkdtempSync(join(tmpdir(), "bar-measurements-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "measurements.json");
  const current = { 720: { plain: { barHeight: 80 } } };
  checkBarMeasurements(file, current, true);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), current);
  writeFileSync(file, JSON.stringify({ 720: { legacy: {}, plain: { barHeight: 60 } } }));
  assert.deepEqual(checkBarMeasurements(file, current, false), ["player bar 720px: barHeight"]);
  checkBarMeasurements(file, current, true);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), current);
});
