// Minimal fake Home Assistant for the deploy tests, without dependencies:
// - HTTP: GET /local/<path> served from `wwwDir`
// - WebSocket at /api/websocket (RFC 6455 framing implemented by hand) with
//   auth and the lovelace/resources commands.

import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function encodeFrame(opcode, payload) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf8');
  let header;
  if (body.length < 126) {
    header = Buffer.from([0x80 | opcode, body.length]);
  } else if (body.length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(body.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(body.length), 2);
  }
  return Buffer.concat([header, body]);
}

/** Parses complete client frames from `buffer`; returns { frames, rest }. */
function decodeFrames(buffer) {
  const frames = [];
  let offset = 0;
  while (buffer.length - offset >= 2) {
    const b0 = buffer[offset];
    const b1 = buffer[offset + 1];
    let length = b1 & 0x7f;
    let pos = offset + 2;
    if (length === 126) {
      if (buffer.length - pos < 2) break;
      length = buffer.readUInt16BE(pos);
      pos += 2;
    } else if (length === 127) {
      if (buffer.length - pos < 8) break;
      length = Number(buffer.readBigUInt64BE(pos));
      pos += 8;
    }
    const masked = (b1 & 0x80) !== 0;
    let mask = null;
    if (masked) {
      if (buffer.length - pos < 4) break;
      mask = buffer.subarray(pos, pos + 4);
      pos += 4;
    }
    if (buffer.length - pos < length) break;
    const payload = Buffer.from(buffer.subarray(pos, pos + length));
    if (mask) for (let i = 0; i < payload.length; i += 1) payload[i] ^= mask[i % 4];
    frames.push({ fin: (b0 & 0x80) !== 0, opcode: b0 & 0x0f, payload });
    offset = pos + length;
  }
  return { frames, rest: buffer.subarray(offset) };
}

/**
 * Starts the fake. Options:
 *  token        accepted access token
 *  wwwDir       directory served under /local
 *  mode         'storage' (default) or 'yaml'
 *  resources    initial resource list (ids are dropped in yaml mode)
 *  admin        false -> create/update answer "unauthorized"
 *  silent       true -> never send auth_required (timeout tests)
 *  tamper       true -> /local responses get extra bytes (SHA mismatch)
 *  noGzip       true -> never serve a .gz sibling (like a server without that feature)
 *  tamperGzip   true -> only the gzip answers get extra bytes
 *
 * Like aiohttp's FileResponse (HA /local), a request that accepts gzip gets
 * "<file>.gz" with Content-Encoding: gzip when that sibling exists.
 *  authInvalidMessage  custom message for auth_invalid
 *  version      HA version reported on login
 *  onCommand    optional fixture handler for other commands; return the result or throw
 */
export async function startFakeHa(options = {}) {
  const state = {
    token: options.token ?? 'valid-token',
    mode: options.mode ?? 'storage',
    admin: options.admin ?? true,
    silent: options.silent ?? false,
    tamper: options.tamper ?? false,
    authInvalidMessage: options.authInvalidMessage ?? 'Invalid access token or password',
    resources: (options.resources ?? []).map((r) => ({ ...r })),
    commands: [],
    authAttempts: 0,
    httpRequests: [],
  };
  if (state.mode === 'yaml') {
    state.resources = state.resources.map(({ id, ...rest }) => rest);
  }
  const sockets = new Set();

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://fake');
    state.httpRequests.push(url.pathname + url.search);
    if (req.method !== 'GET' || !url.pathname.startsWith('/local/') || !options.wwwDir) {
      res.writeHead(404).end('Not found');
      return;
    }
    const rel = decodeURIComponent(url.pathname.slice('/local/'.length));
    const file = path.resolve(options.wwwDir, rel);
    if (!file.startsWith(path.resolve(options.wwwDir) + path.sep)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    try {
      const acceptsGzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] ?? ''));
      const zipped = acceptsGzip && !options.noGzip ? await readFile(`${file}.gz`).catch(() => null) : null;
      if (zipped) {
        state.gzipServed = (state.gzipServed ?? 0) + 1;
        let body = zipped;
        if (state.tamper || state.tamperGzip) body = gzipSync(Buffer.concat([gunzipSync(zipped), Buffer.from('\n// tampered\n')]));
        res.writeHead(200, { 'content-type': 'text/javascript', 'content-encoding': 'gzip' }).end(body);
        return;
      }
      let body = await readFile(file);
      if (state.tamper) body = Buffer.concat([body, Buffer.from('\n// tampered\n')]);
      res.writeHead(200, { 'content-type': 'text/javascript' }).end(body);
    } catch {
      res.writeHead(404).end('Not found');
    }
  });

  server.on('upgrade', (req, socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    if (new URL(req.url, 'http://fake').pathname !== '/api/websocket') {
      socket.end('HTTP/1.1 404 Not Found\r\n\r\n');
      return;
    }
    const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + WS_GUID).digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    const send = (msg) => {
      if (!socket.destroyed) socket.write(encodeFrame(0x1, JSON.stringify(msg)));
    };
    let authed = false;
    let buffer = Buffer.alloc(0);
    if (!state.silent) send({ type: 'auth_required', ha_version: '2099.1.0' });

    socket.on('data', (chunk) => {
      const decoded = decodeFrames(Buffer.concat([buffer, chunk]));
      buffer = decoded.rest;
      for (const frame of decoded.frames) {
        if (frame.opcode === 0x8) {
          if (!socket.destroyed) socket.end(encodeFrame(0x8, frame.payload.subarray(0, 2)));
          return;
        }
        if (frame.opcode === 0x9) {
          socket.write(encodeFrame(0xa, frame.payload));
          continue;
        }
        if (frame.opcode !== 0x1) continue;
        const msg = JSON.parse(frame.payload.toString('utf8'));
        if (!authed) {
          if (msg.type !== 'auth') continue;
          state.authAttempts += 1;
          if (msg.access_token === state.token) {
            authed = true;
            send({ type: 'auth_ok', ha_version: options.version ?? '2099.1.0' });
          } else {
            send({ type: 'auth_invalid', message: state.authInvalidMessage });
            socket.end(encodeFrame(0x8, Buffer.from([0x03, 0xe8])));
          }
          continue;
        }
        state.commands.push({ ...msg });
        if (options.onCommand) {
          Promise.resolve().then(() => options.onCommand(msg)).then(
            value => send(value === undefined ? handleCommand(state, msg) : result(msg.id, value)),
            err => send(failure(msg.id, err?.code ?? 'fixture_error', err?.message ?? 'fixture error')),
          );
        } else send(handleCommand(state, msg));
      }
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    state,
    async close() {
      for (const socket of sockets) socket.destroy();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

function result(id, value) {
  return { id, type: 'result', success: true, result: value };
}

function failure(id, code, message) {
  return { id, type: 'result', success: false, error: { code, message } };
}

function handleCommand(state, msg) {
  const { id, type } = msg;
  if (type === 'lovelace/resources') {
    return result(id, state.resources.map((r) => ({ ...r })));
  }
  if (type === 'lovelace/resources/create' || type === 'lovelace/resources/update') {
    if (state.mode === 'yaml') return failure(id, 'unknown_command', 'Unknown command.');
    if (!state.admin) return failure(id, 'unauthorized', 'Unauthorized');
    if (type === 'lovelace/resources/create') {
      const item = { id: randomBytes(16).toString('hex'), type: msg.res_type, url: msg.url };
      state.resources.push(item);
      return result(id, { ...item });
    }
    const item = state.resources.find((r) => r.id === msg.resource_id);
    if (!item) return failure(id, 'not_found', `Unable to find resource_id ${msg.resource_id}`);
    if (msg.res_type !== undefined) item.type = msg.res_type;
    if (msg.url !== undefined) item.url = msg.url;
    return result(id, { ...item });
  }
  return failure(id, 'unknown_command', 'Unknown command.');
}
