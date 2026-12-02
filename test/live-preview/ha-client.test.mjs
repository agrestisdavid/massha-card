// HA WebSocket client of the live preview with a fake socket: the token is only sent in the
// auth message and never appears in error texts.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { connectHa, toWebSocketUrl } from "../../tools/live-preview/ha-client.mjs";
import { FAKE_TOKEN } from "./helpers.mjs";

/** Fake WebSocket speaking a tiny part of HA's protocol. */
function fakeSocketClass({ authOk = true, onCommand } = {}) {
  const instances = [];
  class FakeSocket {
    constructor(url) {
      this.url = url;
      this.sent = [];
      this.listeners = { open: [], message: [], error: [], close: [] };
      instances.push(this);
      setTimeout(() => this.receive({ type: "auth_required", ha_version: "2026.11.3" }), 0);
    }
    addEventListener(type, listener) {
      this.listeners[type].push(listener);
    }
    receive(msg) {
      for (const l of this.listeners.message) l({ data: JSON.stringify(msg) });
    }
    send(text) {
      const msg = JSON.parse(text);
      this.sent.push(msg);
      if (msg.type === "auth") {
        setTimeout(() => this.receive(authOk && msg.access_token === FAKE_TOKEN ? { type: "auth_ok", ha_version: "2026.11.3" } : { type: "auth_invalid", message: `Invalid access token ${msg.access_token}` }), 0);
        return;
      }
      const reply = onCommand?.(msg, this);
      if (reply) setTimeout(() => this.receive({ id: msg.id, type: "result", ...reply }), 0);
    }
    close() {
      for (const l of this.listeners.close) l({});
    }
  }
  return { FakeSocket, instances };
}

describe("live preview HA client", () => {
  it("builds the websocket URL", () => {
    assert.equal(toWebSocketUrl("http://ha.invalid:8123"), "ws://ha.invalid:8123/api/websocket");
    assert.equal(toWebSocketUrl("https://ha.invalid/base/"), "wss://ha.invalid/base/api/websocket");
  });

  it("authenticates, sends commands with ids and delivers events", async () => {
    const { FakeSocket, instances } = fakeSocketClass({
      onCommand: (msg, socket) => {
        if (msg.type === "subscribe_events") {
          setTimeout(() => socket.receive({ id: msg.id, type: "event", event: { data: { entity_id: "media_player.x" } } }), 5);
          return { success: true, result: null };
        }
        if (msg.type === "get_states") return { success: true, result: [] };
        return { success: false, error: { code: "unknown_command", message: `no ${msg.type} for ${FAKE_TOKEN}` } };
      },
    });
    const client = await connectHa({ haUrl: "http://ha.invalid:8123", token: FAKE_TOKEN, WebSocketImpl: FakeSocket });
    assert.equal(client.haVersion, "2026.11.3");
    assert.deepEqual(await client.call({ type: "get_states" }), []);
    const event = new Promise((resolve) => client.subscribeEvents("state_changed", resolve));
    assert.equal((await event).data.entity_id, "media_player.x");
    await assert.rejects(client.call({ type: "nope" }), (err) => err.code === "unknown_command" && !err.message.includes(FAKE_TOKEN) && err.message.includes("[redacted]"));
    const sent = instances[0].sent;
    const withToken = sent.filter((m) => JSON.stringify(m).includes(FAKE_TOKEN));
    assert.equal(withToken.length, 1);
    assert.equal(withToken[0].type, "auth");
    client.close();
  });

  it("fails without leaking the token when authentication is refused", async () => {
    const { FakeSocket } = fakeSocketClass({ authOk: false });
    await assert.rejects(
      connectHa({ haUrl: "http://ha.invalid:8123", token: FAKE_TOKEN, WebSocketImpl: FakeSocket }),
      (err) => err.code === "auth_invalid" && !String(err.message).includes(FAKE_TOKEN),
    );
    await assert.rejects(connectHa({ haUrl: "http://ha.invalid:8123", token: "", WebSocketImpl: FakeSocket }), (err) => err.code === "no_token");
  });
});
