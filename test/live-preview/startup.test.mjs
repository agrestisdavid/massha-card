import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DEFAULTS, UsageError, insecureTokenWarning, isLoopbackHost } from "../../tools/lib/args.mjs";
import { assertBindAllowed, resolveHaUrl, startLivePreview } from "../../tools/live-preview/server.mjs";

test("explicit HA URL, environment and local deploy config in precedence order", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "massha-config-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const config = join(dir, "settings.json");
  const base = "http://127.0.0.1";
  writeFileSync(config, JSON.stringify({ haUrl: base + "/file/", targetDir: dir }));
  const env = { MASSHA_DEPLOY_CONFIG: config, MASSHA_HA_URL: base + "/massha", HOMEASSISTANT_URL: base + "/ha" };
  assert.equal(resolveHaUrl(base, env), base);
  assert.equal(resolveHaUrl(undefined, env), env.MASSHA_HA_URL);
  delete env.MASSHA_HA_URL;
  assert.equal(resolveHaUrl(undefined, env), env.HOMEASSISTANT_URL);
  delete env.HOMEASSISTANT_URL;
  assert.equal(resolveHaUrl(undefined, env), base + "/file");
  assert.throws(() => resolveHaUrl(undefined, env, "none"), UsageError);
  env.MASSHA_DEPLOY_CONFIG = "none";
  assert.equal(resolveHaUrl(undefined, env, config), base + "/file");
  assert.equal(resolveHaUrl(undefined, {}, undefined, file => {
    assert.equal(file, DEFAULTS.config);
    return { haUrl: base };
  }), base);
});

test("missing HA URL fails with all sources before connecting", async () => {
  let connections = 0;
  await assert.rejects(startLivePreview({ config: "none", token: "unused" }, {
    env: {}, connect() { connections++; },
  }), { name: "UsageError", message: /--ha-url.*MASSHA_HA_URL.*HOMEASSISTANT_URL.*haUrl.*deploy\.config\.json.*--config.*MASSHA_DEPLOY_CONFIG/ });
  assert.equal(connections, 0);
});

test("transport warning precedes authentication, even in quiet screenshot mode", async () => {
  for (const [haUrl, warn] of [["http://ha.example.test", true], ["https://ha.example.test", false], ["http://127.0.0.1", false]]) {
    const events = [];
    await assert.rejects(startLivePreview({ haUrl, config: "none", token: "unused", quiet: true }, {
      env: {}, warn: message => events.push(message), connect() { events.push("connect"); throw new Error("offline"); },
    }), /offline/);
    assert.deepEqual(events, warn ? [`Warning: ${insecureTokenWarning(haUrl)}`, "connect"] : ["connect"]);
  }
});

test("only localhost and numeric loopback literals bypass bind consent and transport warnings", () => {
  for (const host of ["127.1.2.3", "::1", "[::1]", "LOCALHOST"]) {
    assert.ok(isLoopbackHost(host));
    assert.doesNotThrow(() => assertBindAllowed(host));
  }
  for (const host of ["127.example.test", "127.0.0.1.example.test", "127.256.0.1", "app.localhost", "::ffff:127.0.0.1", "[localhost]"]) {
    assert.equal(isLoopbackHost(host), false);
    assert.throws(() => assertBindAllowed(host), /--allow-remote/);
  }
  assert.match(insecureTokenWarning("http://127.example.test"), /unencrypted/);
});
