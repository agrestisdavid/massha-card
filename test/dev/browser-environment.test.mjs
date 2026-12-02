import { test } from "node:test";
import assert from "node:assert/strict";
import { browserEnvironment } from "../../tools/browser/session.mjs";

test("the browser child gets display settings but not the HA credential", () => {
  const env = { DISPLAY: ":1", SystemRoot: "system", HOMEASSISTANT_TOKEN: "test-only", HomeAssistant_Token: "test-only" };
  assert.deepEqual(browserEnvironment(env), { DISPLAY: ":1", SystemRoot: "system" });
  assert.equal(env.HOMEASSISTANT_TOKEN, "test-only", "the Node bridge keeps its own environment");
});
