// Minimal Home Assistant WebSocket client (auth + request/response).
// Uses the WebSocket implementation built into Node 24; a different
// implementation can be injected for tests.

import { createScrubber } from './redact.mjs';

export class HaWsError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'HaWsError';
    this.code = code;
  }
}

/** http(s)://host:port[/base] -> ws(s)://host:port[/base]/api/websocket */
export function toWebSocketUrl(haUrl) {
  const url = new URL(haUrl);
  if (url.protocol === 'http:') url.protocol = 'ws:';
  else if (url.protocol === 'https:') url.protocol = 'wss:';
  else throw new HaWsError(`Unsupported Home Assistant URL scheme: ${url.protocol}`, 'invalid_url');
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/api/websocket`;
  url.search = '';
  url.hash = '';
  url.username = '';
  url.password = '';
  return url.toString();
}

function decodeData(data) {
  if (typeof data === 'string') return data;
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8');
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('utf8');
  return String(data);
}

function parseMessages(data) {
  const parsed = JSON.parse(decodeData(data));
  // HA may coalesce several messages into one JSON array.
  return Array.isArray(parsed) ? parsed : [parsed];
}

class HaConnection {
  #ws;
  #timeoutMs;
  #sanitize;
  #nextId = 1;
  #pending = new Map();
  #closed = false;

  constructor(ws, timeoutMs, sanitize) {
    this.#ws = ws;
    this.#timeoutMs = timeoutMs;
    this.#sanitize = sanitize;
    this.haVersion = null;
  }

  /** Sends a command and resolves with its `result`; rejects with HaWsError. */
  call(type, payload = {}) {
    if (this.#closed) {
      return Promise.reject(new HaWsError('Connection to Home Assistant is closed', 'closed'));
    }
    const id = this.#nextId;
    this.#nextId += 1;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new HaWsError(`Timed out after ${this.#timeoutMs} ms waiting for "${type}"`, 'timeout'));
      }, this.#timeoutMs);
      this.#pending.set(id, { resolve, reject, timer });
      try {
        this.#ws.send(JSON.stringify({ ...payload, id, type }));
      } catch (err) {
        clearTimeout(timer);
        this.#pending.delete(id);
        reject(new HaWsError(`Could not send "${type}": ${this.#sanitize(err.message)}`, 'send_failed'));
      }
    });
  }

  dispatch(msg) {
    if (!msg || msg.type !== 'result') return;
    const entry = this.#pending.get(msg.id);
    if (!entry) return;
    this.#pending.delete(msg.id);
    clearTimeout(entry.timer);
    if (msg.success) {
      entry.resolve(msg.result);
    } else {
      const code = (msg.error && msg.error.code) || 'unknown_error';
      const message = (msg.error && msg.error.message) || 'Unknown error';
      entry.reject(new HaWsError(this.#sanitize(message), code));
    }
  }

  failAll(error) {
    for (const [id, entry] of this.#pending) {
      clearTimeout(entry.timer);
      entry.reject(error);
      this.#pending.delete(id);
    }
  }

  markClosed() {
    this.#closed = true;
    this.failAll(new HaWsError('Connection to Home Assistant was closed', 'closed'));
  }

  close() {
    if (this.#closed) return;
    this.markClosed();
    try {
      this.#ws.close(1000);
    } catch {
      // ignore: socket may already be closing
    }
  }
}

/**
 * Opens a WebSocket to Home Assistant and authenticates with the access token.
 * Resolves with a connection offering `call(type, payload)` and `close()`.
 */
export function connectHa({ haUrl, token, timeoutMs = 15000, WebSocketImpl = globalThis.WebSocket }) {
  const sanitize = createScrubber([token]);
  let url;
  try {
    url = toWebSocketUrl(haUrl);
  } catch (err) {
    return Promise.reject(err instanceof HaWsError ? err : new HaWsError(`Invalid Home Assistant URL: ${haUrl}`, 'invalid_url'));
  }
  if (typeof WebSocketImpl !== 'function') {
    return Promise.reject(new HaWsError('No WebSocket implementation available (Node 22+ required)', 'no_websocket'));
  }

  return new Promise((resolve, reject) => {
    let ws;
    try {
      ws = new WebSocketImpl(url);
    } catch (err) {
      reject(new HaWsError(`Cannot open WebSocket to ${url}: ${sanitize(err.message)}`, 'connect_failed'));
      return;
    }
    try {
      ws.binaryType = 'arraybuffer';
    } catch {
      // not supported by every implementation
    }

    const conn = new HaConnection(ws, timeoutMs, sanitize);
    let phase = 'connect';
    let settled = false;

    const timer = setTimeout(() => {
      fail(new HaWsError(`Timed out after ${timeoutMs} ms waiting for Home Assistant at ${url} (${phase} phase)`, 'timeout'));
    }, timeoutMs);

    function fail(error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      conn.close();
      reject(error);
    }

    function succeed() {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(conn);
    }

    function handshake(msg) {
      if (msg.type === 'auth_required') {
        phase = 'auth';
        conn.haVersion = msg.ha_version ?? null;
        try {
          ws.send(JSON.stringify({ type: 'auth', access_token: token }));
        } catch (err) {
          fail(new HaWsError(`Could not send auth message: ${sanitize(err.message)}`, 'send_failed'));
        }
      } else if (msg.type === 'auth_ok') {
        if (msg.ha_version) conn.haVersion = msg.ha_version;
        phase = 'ready';
        succeed();
      } else if (msg.type === 'auth_invalid') {
        const detail = msg.message ? ` (${sanitize(msg.message)})` : '';
        fail(new HaWsError(`Home Assistant rejected the access token${detail}. Check HOMEASSISTANT_TOKEN.`, 'auth_invalid'));
      }
    }

    ws.addEventListener('message', (event) => {
      let messages;
      try {
        messages = parseMessages(event.data);
      } catch {
        const error = new HaWsError('Received invalid JSON from Home Assistant', 'invalid_message');
        if (!settled) fail(error);
        else conn.failAll(error);
        return;
      }
      for (const msg of messages) {
        if (!settled) handshake(msg);
        else conn.dispatch(msg);
      }
    });

    ws.addEventListener('error', () => {
      const error = new HaWsError(`Cannot connect to Home Assistant WebSocket at ${url} (${phase} phase)`, 'connect_failed');
      if (!settled) fail(error);
      else conn.failAll(error);
    });

    ws.addEventListener('close', (event) => {
      const code = event && typeof event.code === 'number' ? ` (code ${event.code})` : '';
      if (!settled) fail(new HaWsError(`Home Assistant closed the connection during the ${phase} phase${code}`, 'closed'));
      conn.markClosed();
    });
  });
}
