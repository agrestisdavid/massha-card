import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createScrubber } from "../../tools/lib/redact.mjs";
import { screenshotName } from "../../tools/live-preview/shots.mjs";
import { startFakeHa } from "../deploy/helpers/fake-ha.mjs";
import { FAKE_TOKEN, fakeHa } from "./helpers.mjs";

const env = { HOMEASSISTANT_TOKEN: FAKE_TOKEN, MASSHA_DEPLOY_CONFIG: "none", SystemRoot: process.env.SystemRoot ?? "" };

test("theme and view filenames are scrubbed, bounded and safe path components", () => {
  const scrub = createScrubber([FAKE_TOKEN]);
  const name = screenshotName("speakers", `../${FAKE_TOKEN}/${"dark".repeat(128)}:dark`, "390x844", scrub);
  assert.match(name, /^[a-zA-Z0-9_-]{1,140}$/);
  assert.ok(!name.includes(FAKE_TOKEN));
  assert.notEqual(screenshotName("a", "a/b", "1x1", scrub), screenshotName("a", "a:b", "1x1", scrub));
});

test("both CLI error paths scrub user input", () => {
  for (const script of ["server", "shots"]) {
    const run = spawnSync(process.execPath, [`tools/live-preview/${script}.mjs`, "--" + FAKE_TOKEN], { env, encoding: "utf8" });
    assert.notEqual(run.status, 0);
    assert.ok(!run.stderr.includes(FAKE_TOKEN));
    assert.match(run.stderr, /\[redacted\]/);
  }
});

test("server CLI, theme data, service errors and the private log scrub the credential", { timeout: 15000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), "massha-output-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fixture = fakeHa({ browse() { throw { code: "fixture_error", message: "error: " + FAKE_TOKEN }; } });
  const ha = await startFakeHa({ token: FAKE_TOKEN, version: "version-" + FAKE_TOKEN, onCommand(msg) {
    if (msg.type === "frontend/get_themes") return { themes: { [FAKE_TOKEN]: {} }, default_theme: FAKE_TOKEN };
    if (msg.type === "subscribe_events" || msg.type === "unsubscribe_events") return null;
    return fixture.call(msg);
  } });
  t.after(() => ha.close());
  const child = spawn(process.execPath, ["tools/live-preview/server.mjs", "--ha-url", ha.url, "--port", "0", "--log-dir", dir], { env, stdio: ["ignore", "pipe", "pipe"] });
  const closed = once(child, "close");
  t.after(async () => { child.kill(); await closed; });
  let output = "";
  const base = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("preview readiness timed out")), 8000);
    const collect = chunk => {
      output += chunk;
      const match = /read-only\): (http:\/\/127\.0\.0\.1:\d+)\/live\//.exec(output);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    child.once("exit", () => { clearTimeout(timer); reject(new Error("preview exited")); });
  });
  assert.match(output, /HA version-\[redacted\]/);
  const snapshot = await (await fetch(base + "/live/api/snapshot")).json();
  assert.deepEqual(snapshot.themes.names, ["[redacted]"]);
  const theme = await fetch(base + "/live/api/theme?name=" + encodeURIComponent(snapshot.themes.names[0]));
  assert.equal(theme.status, 200, "a scrubbed name must still resolve for the preview");
  const response = await (await fetch(base + "/live/api/ws", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "media_player/browse_media", entity_id: "media_player.demo", media_content_id: FAKE_TOKEN }) })).text();
  assert.match(response, /error: \[redacted\]/);
  const calls = readFileSync(join(dir, "calls.jsonl"), "utf8");
  assert.match(calls, /\[redacted\]/);
  for (const value of [output, response, JSON.stringify(snapshot), calls]) assert.ok(!value.includes(FAKE_TOKEN));
});
