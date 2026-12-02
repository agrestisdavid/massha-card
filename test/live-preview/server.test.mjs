// Live preview server with a fake Home Assistant (no network): blocked calls never reach HA,
// allowed reads pass, and the long-lived token never appears in anything sent to the browser.

import assert from "node:assert/strict";
import { request } from "node:http";
import { after, before, describe, it } from "node:test";
import { BLOCKED_CODE, LiveBridge } from "../../tools/live-preview/bridge.mjs";
import { mapEntityRegistryDisplay, themeVars } from "../../tools/live-preview/hass-store.mjs";
import { allowedHostHeaders, assertBindAllowed, isLoopbackHost, startHttpServer } from "../../tools/live-preview/server.mjs";
import { FAKE_ENTRY, FAKE_TOKEN, PRIVATE_STATES, fakeEntityRegistry, fakeHa, serviceCalls } from "./helpers.mjs";

const HA_URL = "http://ha.invalid:8123";

const RESPONSES = {
  "music_assistant.search": (msg) => ({ tracks: [{ media_type: "track", uri: "demo://track/1", name: msg.service_data.name }], albums: [] }),
  "music_assistant.get_library": { items: [], limit: 25, offset: 0, order_by: "name", media_type: "album" },
  // A response that echoes the token must be scrubbed on the way to the browser.
  "music_assistant.get_queue": { "media_player.living_room": { queue_id: "q1", items: 3, note: `token ${FAKE_TOKEN}` } },
  // Would be answered by HA if it ever got through: proves blocked calls never arrive.
  "music_assistant.play_media": null,
  "media_player.media_play_pause": null,
  "button.press": null,
};

/** Every response body the browser received during the tests. */
const received = [];

function rawRequest(base, path, { method = "GET", headers = {}, body } = {}) {
  const url = new URL(path, base);
  return new Promise((resolve, reject) => {
    const req = request(url, { method, headers }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        received.push(text);
        resolve({ status: res.statusCode, headers: res.headers, text });
      });
    });
    req.on("error", reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

const postJson = (base, path, value, headers = {}) =>
  rawRequest(base, path, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(value) });

describe("live preview server (fake HA)", () => {
  let ha;
  let bridge;
  let http;
  const proxied = [];

  before(async () => {
    ha = fakeHa({
      responses: RESPONSES,
      browse: (msg) => {
        if (msg.entity_id === "media_player.missing") throw { code: "browse_media_failed", message: `failed with ${FAKE_TOKEN}` };
        return { title: "Demo Album", media_content_id: msg.media_content_id, media_class: "album", children: [] };
      },
    });
    bridge = new LiveBridge({ ha, flushMs: 5 });
    await bridge.start();
    const fetchImpl = async (url, init) => {
      proxied.push({ url: String(url), init });
      if (String(url).includes("/api/echo")) {
        return new Response(`{"leak":"${FAKE_TOKEN}"}`, { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(new Uint8Array([137, 80, 78, 71]), { status: 200, headers: { "content-type": "image/png", "set-cookie": FAKE_TOKEN, etag: FAKE_TOKEN, "cache-control": FAKE_TOKEN, "x-test": FAKE_TOKEN, expires: "Tue, 01 Jan 2030 00:00:00 GMT" } });
    };
    http = await startHttpServer({ bridge, haUrl: HA_URL, secrets: [FAKE_TOKEN], port: 0, fetchImpl });
  });

  after(async () => {
    await bridge.stop();
    await http.close();
  });

  it("serves a snapshot with states, registries, language and theme names", async () => {
    const res = await rawRequest(http.url, "/live/api/snapshot");
    assert.equal(res.status, 200);
    const snap = JSON.parse(res.text);
    assert.deepEqual(Object.keys(snap.states).sort(), ["button.living_room_favorite", "media_player.living_room"]);
    assert.equal(snap.entities["button.living_room_favorite"].translation_key, "favorite_now_playing");
    assert.equal(snap.entities["button.living_room_favorite"].entity_category, "config");
    assert.equal(snap.devices.dev1.primary_config_entry, FAKE_ENTRY);
    assert.equal(snap.language, "de");
    assert.deepEqual(snap.themes.names, ["demo-theme"]);
    // Only the language is kept from the core config (no location data).
    assert.ok(!res.text.includes("Somewhere"));
  });

  it("gives the browser only media players, MA buttons, their registry entries and minimal devices", async () => {
    const res = await rawRequest(http.url, "/live/api/snapshot");
    const snap = JSON.parse(res.text);
    assert.deepEqual(Object.keys(snap.entities).sort(), ["button.living_room_favorite", "media_player.living_room"]);
    assert.deepEqual(Object.keys(snap.devices), ["dev1"]);
    assert.deepEqual(Object.keys(snap.devices.dev1).sort(), ["area_id", "config_entries", "id", "manufacturer", "model", "name", "name_by_user", "primary_config_entry"]);
    for (const secret of ["camera-access-token-demo", "5.678", "armed_away", "router", "02:00:00:00:00:01", "serial-0001", "10.0.0.", "SN-DEMO"]) {
      assert.ok(!res.text.toLowerCase().includes(secret.toLowerCase()), `snapshot leaks ${secret}`);
    }
    // Server side the same minimal view (shots.mjs reads it).
    assert.deepEqual(Object.keys(bridge.states).sort(), ["button.living_room_favorite", "media_player.living_room"]);
  });

  it("does not push state changes of other entities", async () => {
    const pushed = [];
    const unsubscribe = bridge.subscribe((name, data) => pushed.push([name, data]));
    for (const s of PRIVATE_STATES) ha.emit("state_changed", { data: { entity_id: s.entity_id, new_state: { ...s, state: "changed" } } });
    await new Promise((r) => setTimeout(r, 30));
    unsubscribe();
    assert.deepEqual(pushed, []);
    for (const s of PRIVATE_STATES) assert.equal(bridge.states[s.entity_id], undefined);
  });

  it("forwards allowed reads with return_response and returns HA's {context, response}", async () => {
    const before = serviceCalls(ha).length;
    const res = await postJson(http.url, "/live/api/service", {
      domain: "music_assistant",
      service: "search",
      data: { config_entry_id: FAKE_ENTRY, name: "demo", limit: 5 },
      returnResponse: true,
    });
    assert.equal(res.status, 200);
    const body = JSON.parse(res.text);
    assert.equal(body.result.response.tracks[0].name, "demo");
    assert.ok(body.result.context);
    const sent = ha.calls.filter((m) => m.type === "call_service").at(-1);
    assert.equal(serviceCalls(ha).length, before + 1);
    assert.equal(sent.return_response, true);
    assert.deepEqual(sent.service_data, { config_entry_id: FAKE_ENTRY, name: "demo", limit: 5 });
    assert.equal(sent.target, undefined);

    const queue = await postJson(http.url, "/live/api/service", {
      domain: "music_assistant",
      service: "get_queue",
      data: {},
      target: { entity_id: "media_player.living_room" },
      returnResponse: true,
    });
    assert.equal(queue.status, 200);
    assert.deepEqual(ha.calls.filter((m) => m.type === "call_service").at(-1).target, { entity_id: "media_player.living_room" });
  });

  it("blocks controlling calls with 403 before they reach Home Assistant", async () => {
    const before = ha.calls.length;
    const attempts = [
      { domain: "music_assistant", service: "play_media", data: { media_id: "demo://track/1", enqueue: "play" }, target: { entity_id: "media_player.living_room" }, returnResponse: false },
      { domain: "music_assistant", service: "transfer_queue", data: {}, target: { entity_id: "media_player.living_room" }, returnResponse: false },
      { domain: "media_player", service: "media_play_pause", data: {}, target: { entity_id: "media_player.living_room" }, returnResponse: false },
      { domain: "media_player", service: "volume_set", data: { volume_level: 0.5 }, target: { entity_id: "media_player.living_room" } },
      { domain: "media_player", service: "join", data: { group_members: ["media_player.kitchen"] }, target: { entity_id: "media_player.living_room" } },
      { domain: "media_player", service: "unjoin", data: {}, target: { entity_id: "media_player.living_room" } },
      { domain: "button", service: "press", data: {}, target: { entity_id: "button.living_room_favorite" } },
      { domain: "music_assistant", service: "search", data: { name: "x" }, returnResponse: false },
    ];
    for (const attempt of attempts) {
      const res = await postJson(http.url, "/live/api/service", attempt);
      assert.equal(res.status, 403, `${attempt.domain}.${attempt.service}`);
      assert.equal(JSON.parse(res.text).error.code, BLOCKED_CODE);
    }
    const ws = await postJson(http.url, "/live/api/ws", { type: "config_entries/get", domain: "music_assistant" });
    assert.equal(ws.status, 403);
    assert.equal(JSON.parse(ws.text).error.code, BLOCKED_CODE);
    assert.equal(ha.calls.length, before, "no message reached Home Assistant");
    const blocked = bridge.log.filter((e) => e.allowed === false);
    assert.ok(blocked.length >= attempts.length + 1);
    assert.ok(blocked.every((e) => typeof e.reason === "string" && e.reason.length > 0));
  });

  it("passes WS media_player/browse_media with only the known keys", async () => {
    const res = await postJson(http.url, "/live/api/ws", {
      type: "media_player/browse_media",
      entity_id: "media_player.living_room",
      media_content_id: "library://album/1",
      media_content_type: "album",
    });
    assert.equal(res.status, 200);
    assert.equal(JSON.parse(res.text).result.title, "Demo Album");
    const sent = ha.calls.at(-1);
    assert.deepEqual(Object.keys(sent).sort(), ["entity_id", "media_content_id", "media_content_type", "type"]);
  });

  it("returns HA errors as {code, message} without the token", async () => {
    const res = await postJson(http.url, "/live/api/ws", { type: "media_player/browse_media", entity_id: "media_player.missing" });
    assert.equal(res.status, 200);
    const body = JSON.parse(res.text);
    assert.equal(body.error.code, "browse_media_failed");
    assert.match(body.error.message, /\[redacted\]/);
    assert.ok(!res.text.includes(FAKE_TOKEN));
    const entry = bridge.log.at(-1);
    assert.equal(entry.allowed, true);
    assert.equal(entry.ok, false);
  });

  it("serves theme variables with modes", async () => {
    const res = await rawRequest(http.url, "/live/api/theme?name=demo-theme&mode=dark");
    const theme = JSON.parse(res.text);
    assert.equal(theme.vars["--primary-color"], "#112233");
    assert.equal(theme.vars["--rgb-primary-color"], "17, 34, 51");
    assert.equal(theme.vars["--demo-surface"], "#000000");
    assert.equal(theme.vars["--primary-text-color"], "#eeeeee");
    const missing = await rawRequest(http.url, "/live/api/theme?name=nope&mode=dark");
    assert.equal(missing.status, 404);
  });

  it("pushes state changes as server-sent events", async () => {
    const url = new URL("/live/api/events", http.url);
    const chunks = [];
    const done = new Promise((resolve, reject) => {
      const req = request(url, (res) => {
        res.on("data", (c) => {
          chunks.push(c.toString("utf8"));
          if (chunks.join("").includes("event: states")) {
            req.destroy();
            resolve();
          }
        });
      });
      req.on("error", (err) => (err.code === "ECONNRESET" ? resolve() : reject(err)));
      req.end();
      setTimeout(() => {
        ha.emit("state_changed", {
          data: {
            entity_id: "media_player.living_room",
            new_state: { entity_id: "media_player.living_room", state: "paused", attributes: { leak: FAKE_TOKEN }, last_changed: "", last_updated: "" },
          },
        });
      }, 50);
    });
    await done;
    const text = chunks.join("");
    received.push(text);
    assert.match(text, /event: states/);
    assert.match(text, /"state":"paused"/);
    assert.equal(bridge.states["media_player.living_room"].state, "paused");
  });

  it("forwards relative HA image URLs without credentials", async () => {
    const res = await rawRequest(http.url, "/api/media_player_proxy/media_player.living_room?token=entity-access-token&cache=abc", {
      headers: { Authorization: "Bearer from-browser", Cookie: "session=1" },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers["content-type"], "image/png");
    assert.equal(res.headers["set-cookie"], undefined);
    assert.equal(res.headers["x-content-type-options"], "nosniff");
    assert.equal(res.headers["cache-control"], "no-store");
    assert.equal(res.headers.etag, undefined);
    assert.equal(res.headers["x-test"], undefined);
    assert.equal(res.headers.expires, "Tue, 01 Jan 2030 00:00:00 GMT");
    assert.ok(!JSON.stringify(res.headers).includes(FAKE_TOKEN));
    const last = proxied.at(-1);
    assert.equal(last.url, `${HA_URL}/api/media_player_proxy/media_player.living_room?token=entity-access-token&cache=abc`);
    const headers = new Headers(last.init.headers);
    assert.equal(headers.get("authorization"), null);
    assert.equal(headers.get("cookie"), null);
    assert.equal(last.init.method, "GET");
    assert.ok(!JSON.stringify(last.init).includes(FAKE_TOKEN));
  });

  it("does not forward writes or foreign paths", async () => {
    const count = proxied.length;
    const post = await rawRequest(http.url, "/api/services/media_player/media_play", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    assert.equal(post.status, 404);
    const del = await rawRequest(http.url, "/api/media_player_proxy/x", { method: "DELETE" });
    assert.equal(del.status, 404);
    const other = await rawRequest(http.url, "/auth/token");
    assert.equal(other.status, 404);
    assert.equal(proxied.length, count);
  });

  it("rejects non-image responses without copying their headers or body", async () => {
    const res = await rawRequest(http.url, "/api/echo");
    assert.equal(res.status, 502);
    assert.match(res.text, /supported image/);
    assert.ok(!res.text.includes("leak"));
  });

  it("refuses foreign Host headers and non-JSON posts", async () => {
    const foreign = await rawRequest(http.url, "/live/api/snapshot", { headers: { Host: "evil.example:80" } });
    assert.equal(foreign.status, 421);
    const form = await rawRequest(http.url, "/live/api/service", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ domain: "music_assistant", service: "search", returnResponse: true }),
    });
    assert.equal(form.status, 415);
  });

  it("never sends the long-lived token to the browser", async () => {
    // Everything the browser could ask for, including answers that contained the token.
    await rawRequest(http.url, "/live/api/snapshot");
    await rawRequest(http.url, "/live/api/calls");
    await postJson(http.url, "/live/api/service", {
      domain: "music_assistant",
      service: "get_queue",
      data: {},
      target: { entity_id: "media_player.living_room" },
      returnResponse: true,
    });
    await postJson(http.url, "/live/api/service", { domain: "music_assistant", service: "play_media", data: { media_id: FAKE_TOKEN } });
    assert.ok(received.length > 10);
    for (const text of received) assert.ok(!text.includes(FAKE_TOKEN), `token leaked in: ${text.slice(0, 120)}`);
    assert.ok(received.some((t) => t.includes("[redacted]")), "the leaking fixtures were scrubbed");
  });
});

describe("live preview store helpers", () => {
  it("maps the compressed entity registry like the HA frontend and reports unknown keys", () => {
    const { entities, unmappedKeys } = mapEntityRegistryDisplay(fakeEntityRegistry());
    assert.deepEqual(entities["media_player.living_room"], {
      entity_id: "media_player.living_room",
      device_id: "dev1",
      platform: "music_assistant",
      translation_key: "media_player",
      labels: [],
    });
    assert.equal(entities["button.living_room_favorite"].entity_category, "config");
    assert.deepEqual(unmappedKeys, ["np"]);
  });

  it("builds theme variables: base, then the mode, with --rgb for hex colors", () => {
    const vars = themeVars({ "primary-color": "#abc", "x-size": 4, modes: { light: { "primary-color": "#ffffff" } } }, "light");
    assert.equal(vars["--primary-color"], "#ffffff");
    assert.equal(vars["--rgb-primary-color"], "255, 255, 255");
    assert.equal(vars["--x-size"], "4");
    assert.deepEqual(themeVars(undefined, "dark"), {});
  });
});

describe("live preview bind address", () => {
  it("loopback only, unless --allow-remote is given on purpose", () => {
    for (const host of ["127.0.0.1", "localhost", "::1", "[::1]"]) {
      assert.equal(isLoopbackHost(host), true, host);
      assert.doesNotThrow(() => assertBindAllowed(host));
    }
    for (const host of ["0.0.0.0", "::", "192.168.0.20"]) {
      assert.equal(isLoopbackHost(host), false, host);
      assert.throws(() => assertBindAllowed(host), /not a loopback address.*--allow-remote/);
      assert.doesNotThrow(() => assertBindAllowed(host, true));
    }
  });

  it("binds localhost on IPv4 and checks loopback Host names at the actual port", async () => {
    const bridge = new LiveBridge({ ha: fakeHa() });
    const http = await startHttpServer({ bridge, haUrl: HA_URL, host: "localhost", port: 0 });
    try {
      assert.equal(http.server.address().address, "127.0.0.1");
      const port = http.server.address().port;
      for (const [name, status] of [["127.2.3.4", 204], ["127.example.test", 421], ["[::1]", 204]]) {
        assert.equal((await rawRequest(http.url, "/favicon.ico", { headers: { Host: name + ":" + port } })).status, status);
      }
    } finally { await http.close(); }
  });

  it("startHttpServer refuses a LAN bind without allowRemote", async () => {
    const bridge = new LiveBridge({ ha: fakeHa() });
    await assert.rejects(async () => startHttpServer({ bridge, haUrl: HA_URL, host: "0.0.0.0", port: 0 }), /--allow-remote/);
  });

  it("Host headers: loopback names; with remote access also the bind address or all interfaces", () => {
    assert.deepEqual(allowedHostHeaders("127.0.0.1", 5174), ["127.0.0.1:5174", "localhost:5174", "[::1]:5174"]);
    assert.deepEqual(allowedHostHeaders("192.168.0.20", 5174), ["127.0.0.1:5174", "localhost:5174", "[::1]:5174"], "not without allowRemote");
    assert.ok(allowedHostHeaders("192.168.0.20", 5174, true).includes("192.168.0.20:5174"));
    const interfaces = { eth0: [{ family: "IPv4", address: "192.168.0.20" }, { family: "IPv6", address: "fe80::1" }, { family: "IPv6", address: "fd00::20" }] };
    const all = allowedHostHeaders("0.0.0.0", 80, true, interfaces, "Desk");
    assert.ok(all.includes("192.168.0.20:80"));
    assert.ok(all.includes("[fd00::20]:80"));
    assert.ok(all.includes("desk:80"));
    assert.ok(!all.some((h) => h.startsWith("[fe80")));
  });
});
