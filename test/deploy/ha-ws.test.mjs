// Tests for tools/lib/ha-ws.mjs against the in-process fake HA and a fake
// WebSocket implementation.

import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { HaWsError, connectHa, toWebSocketUrl } from '../../tools/lib/ha-ws.mjs';
import { startFakeHa } from './helpers/fake-ha.mjs';

const TOKEN = 'ws-test-token-0123456789';

describe('toWebSocketUrl', () => {
  test('maps http/https to ws/wss and appends /api/websocket', () => {
    assert.equal(toWebSocketUrl('http://ha.example.test:8123'), 'ws://ha.example.test:8123/api/websocket');
    assert.equal(toWebSocketUrl('https://ha.example.test/'), 'wss://ha.example.test/api/websocket');
  });
  test('rejects other schemes', () => {
    assert.throws(() => toWebSocketUrl('ftp://ha.example.test'), HaWsError);
  });
});

describe('connectHa against fake HA', () => {
  let ha;
  afterEach(async () => {
    if (ha) await ha.close();
    ha = null;
  });

  test('authenticates and runs commands', async () => {
    ha = await startFakeHa({ token: TOKEN, resources: [{ id: 'a', type: 'module', url: '/local/x.js' }] });
    const client = await connectHa({ haUrl: ha.url, token: TOKEN, timeoutMs: 3000 });
    try {
      assert.equal(client.haVersion, '2099.1.0');
      const list = await client.call('lovelace/resources');
      assert.deepEqual(list, [{ id: 'a', type: 'module', url: '/local/x.js' }]);
      const created = await client.call('lovelace/resources/create', { res_type: 'module', url: '/local/y.js' });
      assert.equal(created.url, '/local/y.js');
      assert.equal(ha.state.commands[1].res_type, 'module');
    } finally {
      client.close();
    }
  });

  test('maps error results to HaWsError with code', async () => {
    ha = await startFakeHa({ token: TOKEN });
    const client = await connectHa({ haUrl: ha.url, token: TOKEN, timeoutMs: 3000 });
    try {
      await assert.rejects(client.call('no/such/command'), (err) => err instanceof HaWsError && err.code === 'unknown_command');
    } finally {
      client.close();
    }
  });

  test('rejects an invalid token with auth_invalid', async () => {
    ha = await startFakeHa({ token: 'other' });
    await assert.rejects(connectHa({ haUrl: ha.url, token: TOKEN, timeoutMs: 3000 }), (err) => {
      assert.equal(err.code, 'auth_invalid');
      assert.ok(!err.message.includes(TOKEN));
      return true;
    });
  });

  test('redacts the token if HA echoes it', async () => {
    ha = await startFakeHa({ token: 'other', authInvalidMessage: `bad ${TOKEN}` });
    await assert.rejects(connectHa({ haUrl: ha.url, token: TOKEN, timeoutMs: 3000 }), (err) => {
      assert.ok(!err.message.includes(TOKEN));
      assert.match(err.message, /\[redacted\]/);
      return true;
    });
  });

  test('times out when no auth_required arrives', async () => {
    ha = await startFakeHa({ token: TOKEN, silent: true });
    const started = Date.now();
    await assert.rejects(connectHa({ haUrl: ha.url, token: TOKEN, timeoutMs: 300 }), (err) => err.code === 'timeout');
    assert.ok(Date.now() - started < 3000);
  });

  test('fails when nothing listens', async () => {
    ha = await startFakeHa({ token: TOKEN });
    const url = ha.url;
    await ha.close();
    ha = null;
    await assert.rejects(connectHa({ haUrl: url, token: TOKEN, timeoutMs: 3000 }), (err) =>
      ['connect_failed', 'closed'].includes(err.code),
    );
  });
});

/** Scriptable WebSocket stand-in implementing the EventTarget subset used. */
class FakeSocket extends EventTarget {
  static instances = [];
  constructor(url) {
    super();
    this.url = url;
    this.sent = [];
    this.closed = false;
    FakeSocket.instances.push(this);
  }
  send(text) {
    this.sent.push(JSON.parse(text));
  }
  close() {
    this.closed = true;
  }
  receive(msg) {
    const event = new Event('message');
    event.data = JSON.stringify(msg);
    this.dispatchEvent(event);
  }
}

describe('connectHa with an injected WebSocket', () => {
  test('per-call timeout and coalesced messages', async () => {
    FakeSocket.instances = [];
    const pending = connectHa({ haUrl: 'http://ha.example.test:8123', token: TOKEN, timeoutMs: 200, WebSocketImpl: FakeSocket });
    const socket = FakeSocket.instances[0];
    assert.equal(socket.url, 'ws://ha.example.test:8123/api/websocket');
    socket.receive({ type: 'auth_required', ha_version: '1.0' });
    assert.deepEqual(socket.sent[0], { type: 'auth', access_token: TOKEN });
    socket.receive({ type: 'auth_ok', ha_version: '1.0' });
    const client = await pending;

    const first = client.call('one');
    const second = client.call('two');
    assert.deepEqual(socket.sent.slice(1).map((m) => [m.id, m.type]), [[1, 'one'], [2, 'two']]);
    // HA may send several results as one JSON array.
    socket.receive([
      { id: 2, type: 'result', success: true, result: 'B' },
      { id: 1, type: 'result', success: true, result: 'A' },
    ]);
    assert.equal(await first, 'A');
    assert.equal(await second, 'B');

    await assert.rejects(client.call('never'), (err) => err.code === 'timeout');
    client.close();
    assert.equal(socket.closed, true);
    await assert.rejects(client.call('after-close'), (err) => err.code === 'closed');
  });
});
