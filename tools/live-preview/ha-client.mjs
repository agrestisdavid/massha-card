// Minimal Home Assistant WebSocket client for the live preview server.
// The long-lived token is only used for the `auth` message and never leaves this module
// in a readable form: every error text is scrubbed before it is thrown.
// Uses Node's built-in WebSocket; tests can inject another implementation.

import { createScrubber } from "../lib/redact.mjs";

export class HaClientError extends Error {
  constructor(message, code = "ha_error") {
    super(message);
    this.name = "HaClientError";
    this.code = code;
  }
}

/** http(s)://host:port[/base] -> ws(s)://host:port[/base]/api/websocket */
export function toWebSocketUrl(haUrl) {
  const url = new URL(haUrl);
  if (url.protocol === "http:") url.protocol = "ws:";
  else if (url.protocol === "https:") url.protocol = "wss:";
  else throw new HaClientError(`unsupported Home Assistant URL scheme ${url.protocol}`, "invalid_url");
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/api/websocket`;
  url.search = "";
  url.hash = "";
  url.username = "";
  url.password = "";
  return url.toString();
}

function decode(data) {
  if (typeof data === "string") return data;
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString("utf8");
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString("utf8");
  return String(data);
}

/**
 * Connects and authenticates. Resolves with a client:
 *   call(msg)                      -> result (rejects with {code, message} like HA's frontend)
 *   subscribeEvents(type, handler) -> unsubscribe()
 *   onClose(handler), close(), haVersion
 */
export async function connectHa({ haUrl, token, WebSocketImpl = globalThis.WebSocket, timeoutMs = 15000 }) {
  if (typeof token !== "string" || token.length === 0) throw new HaClientError("no token (HOMEASSISTANT_TOKEN)", "no_token");
  const scrub = createScrubber([token]);
  const ws = new WebSocketImpl(toWebSocketUrl(haUrl));
  let nextId = 1;
  const pending = new Map();
  const subscriptions = new Map();
  const closeHandlers = new Set();
  let closed = false;
  let closing = false;
  let haVersion = null;

  const fail = (message, code) => new HaClientError(scrub(message), code);

  const authenticated = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(fail("Home Assistant did not answer the authentication in time", "timeout")), timeoutMs);
    ws.addEventListener("error", () => {
      clearTimeout(timer);
      reject(fail(`cannot connect to ${toWebSocketUrl(haUrl)}`, "connect_failed"));
    });
    ws.addEventListener("message", (event) => {
      let messages;
      try {
        const parsed = JSON.parse(decode(event.data));
        messages = Array.isArray(parsed) ? parsed : [parsed];
      } catch {
        return;
      }
      for (const msg of messages) {
        if (msg.type === "auth_required") {
          ws.send(JSON.stringify({ type: "auth", access_token: token }));
        } else if (msg.type === "auth_ok") {
          clearTimeout(timer);
          haVersion = msg.ha_version ?? null;
          resolve();
        } else if (msg.type === "auth_invalid") {
          clearTimeout(timer);
          reject(fail("authentication failed (check HOMEASSISTANT_TOKEN)", "auth_invalid"));
        } else if (msg.type === "result") {
          const entry = pending.get(msg.id);
          if (!entry) continue;
          pending.delete(msg.id);
          clearTimeout(entry.timer);
          if (msg.success) entry.resolve(msg.result);
          else entry.reject({ code: msg.error?.code ?? "unknown_error", message: scrub(msg.error?.message ?? "unknown error") });
        } else if (msg.type === "event") {
          subscriptions.get(msg.id)?.(msg.event);
        }
      }
    });
    ws.addEventListener("close", () => {
      clearTimeout(timer);
      closed = true;
      reject(fail("connection closed", "closed"));
      for (const entry of pending.values()) {
        clearTimeout(entry.timer);
        entry.reject({ code: "connection_lost", message: "connection to Home Assistant lost" });
      }
      pending.clear();
      if (!closing) for (const handler of closeHandlers) handler();
    });
  });

  await authenticated;

  function call(msg) {
    if (closed) return Promise.reject({ code: "connection_lost", message: "connection to Home Assistant lost" });
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject({ code: "timeout", message: `no answer to ${msg.type} within ${timeoutMs * 4} ms` });
      }, timeoutMs * 4);
      pending.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ ...msg, id }));
    });
  }

  async function subscribeEvents(eventType, handler) {
    const id = nextId;
    subscriptions.set(id, handler);
    try {
      await call({ type: "subscribe_events", event_type: eventType });
    } catch (err) {
      subscriptions.delete(id);
      throw err;
    }
    return async () => {
      subscriptions.delete(id);
      if (!closed) await call({ type: "unsubscribe_events", subscription: id }).catch(() => {});
    };
  }

  return {
    get haVersion() {
      return haVersion;
    },
    call,
    subscribeEvents,
    onClose(handler) {
      closeHandlers.add(handler);
    },
    close() {
      closing = true;
      closed = true;
      ws.close();
    },
  };
}
