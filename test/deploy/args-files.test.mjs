// Tests for argument parsing, config file, state location, file helpers, HTTP check and
// output redaction.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  DEFAULTS,
  UsageError,
  insecureTokenWarning,
  isLanHost,
  isLoopbackHost,
  loadDeployConfig,
  parseCliArgs,
  stateDir,
  statePath,
} from '../../tools/lib/args.mjs';
import { inspectTarget, readState, sha256Hex, versionOf, writeAtomic, writeState, writeVerifiedTemp } from '../../tools/lib/files.mjs';
import { cardHttpUrl, verifyServedFile } from '../../tools/lib/http-check.mjs';
import { main } from '../../tools/lib/cli.mjs';
import { createScrubber } from '../../tools/lib/redact.mjs';

const CONFIG = { targetDir: '//homeassistant.local/config/www/massha-card', haUrl: 'https://ha.example.test' };
const fromConfig = (config = CONFIG) => () => config;
const NO_CONFIG = () => ({});

describe('parseCliArgs', () => {
  test('target and URL from the config file; no built-in private defaults', () => {
    const env = { MASSHA_STATE_DIR: '/tmp/massha-state' };
    const options = parseCliArgs([], env, fromConfig());
    assert.deepEqual(options, {
      mode: 'deploy',
      dryRun: false,
      file: DEFAULTS.file,
      targetDir: CONFIG.targetDir,
      haUrl: CONFIG.haUrl,
      timeoutMs: DEFAULTS.timeoutMs,
      gzip: true,
      configFile: DEFAULTS.config,
      stateFile: statePath(path.resolve('/tmp/massha-state'), CONFIG.targetDir),
    });
    assert.equal(path.basename(DEFAULTS.config), 'deploy.config.json');
    assert.ok(!JSON.stringify(DEFAULTS).match(/\d+\.\d+\.\d+\.\d+/), 'no IP address as default');
  });

  test('flags, then environment, then config file', () => {
    const env = { MASSHA_TARGET_DIR: '/mnt/config/www/massha-card', MASSHA_HA_URL: 'https://ha.example.test/' };
    const fromEnv = parseCliArgs([], env, fromConfig());
    assert.equal(fromEnv.targetDir, '/mnt/config/www/massha-card');
    assert.equal(fromEnv.haUrl, 'https://ha.example.test');
    const fromFlags = parseCliArgs(['--target-dir', 'x', '--ha-url', 'http://h.test:1', '--timeout', '50', '--dry-run', '--no-gzip'], env, fromConfig());
    assert.equal(fromFlags.targetDir, 'x');
    assert.equal(fromFlags.haUrl, 'http://h.test:1');
    assert.equal(fromFlags.timeoutMs, 50);
    assert.equal(fromFlags.dryRun, true);
    assert.equal(fromFlags.gzip, false);
  });

  test('config file: --config, MASSHA_DEPLOY_CONFIG, "none"', () => {
    const seen = [];
    const reader = (file) => {
      seen.push(file);
      return CONFIG;
    };
    parseCliArgs(['--config', 'a.json'], { MASSHA_DEPLOY_CONFIG: 'b.json' }, reader);
    parseCliArgs([], { MASSHA_DEPLOY_CONFIG: 'b.json' }, reader);
    assert.deepEqual(seen, [path.resolve('a.json'), path.resolve('b.json')]);
    const none = parseCliArgs(['--target-dir', 'x', '--ha-url', 'http://h.test'], { MASSHA_DEPLOY_CONFIG: 'none' }, () => assert.fail('not read'));
    assert.equal(none.configFile, null);
  });

  test('modes', () => {
    assert.equal(parseCliArgs(['--rollback'], {}, fromConfig()).mode, 'rollback');
    assert.equal(parseCliArgs(['--status'], {}, fromConfig()).mode, 'status');
    assert.equal(parseCliArgs(['-h'], {}, NO_CONFIG).mode, 'help');
  });

  test('usage errors', () => {
    for (const argv of [
      ['--rollback', '--status'],
      ['--rollback', '--file', 'a.js'],
      ['positional'],
      ['--nope'],
      ['--ha-url', 'not a url'],
      ['--ha-url', 'http://user:pw@h.test'],
      ['--timeout', '0'],
      ['--target-dir', ''],
    ]) {
      assert.throws(() => parseCliArgs(argv, {}, fromConfig()), UsageError, argv.join(' '));
    }
  });

  test('without target or URL anywhere: a usage error that names the ways to set them', () => {
    assert.throws(() => parseCliArgs([], {}, NO_CONFIG), /No target directory: pass --target-dir, set MASSHA_TARGET_DIR or add "targetDir"/);
    assert.throws(() => parseCliArgs(['--target-dir', 'x'], {}, NO_CONFIG), /No Home Assistant URL: pass --ha-url, set MASSHA_HA_URL or add "haUrl"/);
  });
});

describe('deploy config file', () => {
  test('missing file is empty; keys are checked; $comment is allowed', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'massha-config-'));
    try {
      assert.deepEqual(loadDeployConfig(path.join(dir, 'none.json')), {});
      const file = path.join(dir, 'deploy.config.json');
      await writeFile(file, JSON.stringify({ $comment: 'x', targetDir: ' //h/www/massha-card ', haUrl: 'http://h:8123' }));
      assert.deepEqual(loadDeployConfig(file), { targetDir: '//h/www/massha-card', haUrl: 'http://h:8123' });
      await writeFile(file, '{broken');
      assert.throws(() => loadDeployConfig(file), /not valid JSON/);
      await writeFile(file, JSON.stringify({ token: 'x' }));
      assert.throws(() => loadDeployConfig(file), /unknown key "token"/);
      await writeFile(file, JSON.stringify({ haUrl: 1 }));
      assert.throws(() => loadDeployConfig(file), /must be a non-empty string/);
      await writeFile(file, '[]');
      assert.throws(() => loadDeployConfig(file), /JSON object/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('the example in the repository has placeholders only and parses', async () => {
    const example = path.join(path.dirname(DEFAULTS.config), 'deploy.config.example.json');
    const config = loadDeployConfig(example);
    assert.deepEqual(Object.keys(config).sort(), ['haUrl', 'targetDir']);
    assert.doesNotMatch(await readFile(example, 'utf8'), /\b(?:192\.168|10)\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\./);
  });
});

describe('local deploy state', () => {
  test('state directory per platform, overridable', () => {
    assert.equal(stateDir({ MASSHA_STATE_DIR: '/x/state' }), path.resolve('/x/state'));
    assert.equal(stateDir({ LOCALAPPDATA: 'C:/Users/u/AppData/Local' }, 'win32', 'C:/Users/u'), path.join('C:/Users/u/AppData/Local', 'massha-card'));
    assert.equal(stateDir({}, 'linux', '/home/u'), path.join('/home/u', '.local', 'state', 'massha-card'));
    assert.equal(stateDir({ XDG_STATE_HOME: '/s' }, 'linux', '/home/u'), path.join('/s', 'massha-card'));
    assert.equal(stateDir({}, 'darwin', '/Users/u'), path.join('/Users/u', 'Library', 'Application Support', 'massha-card'));
  });

  test('unsafe resource IDs and noncanonical URLs never reach a state file', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'massha-state-'));
    const file = path.join(dir, 'state.json');
    const token = 'dummy-credential';
    const version = '0123456789';
    const resourceUrl = '/local/massha-card/massha-card.js?v=' + version;
    const valid = { resourceId: 'res1', resourceUrl, version };
    try {
      for (const [extra, expected] of [
        [{ resourceId: '../other' }, /resource id/], [{ resourceId: 'a'.repeat(65) }, /resource id/],
        [{ resourceUrl: 'https://ha.example.test' + resourceUrl }, /resource URL/],
        [{ resourceUrl: resourceUrl + '&extra=x' }, /resource URL/],
        [{ resourceUrl: resourceUrl + token }, /access token/], [{ targetDir: token }, /access token/],
      ]) {
        await assert.rejects(writeState(file, { ...valid, ...extra }, token), expected);
        assert.equal((await readState(file)).found, false);
      }
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  test('one state file per target, outside the target', async () => {
    const a = statePath('/s', '//h/config/www/massha-card');
    assert.notEqual(a, statePath('/s', '//other/config/www/massha-card'));
    assert.match(path.basename(a), /^deploy-[0-9a-f]{16}\.json$/);
    const dir = await mkdtemp(path.join(os.tmpdir(), 'massha-state-'));
    try {
      const file = path.join(dir, 'nested', 'deploy-x.json');
      assert.deepEqual(await readState(file), { state: null, error: null, found: false });
      await writeState(file, { version: 'v1' });
      assert.deepEqual((await readState(file)).state, { version: 'v1' });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('insecure token warning', () => {
  test('http to another machine warns, LAN named as such; https and loopback do not', () => {
    assert.match(insecureTokenWarning('http://192.168.0.250:8123'), /unencrypted over http:\/\/ \(ws:\/\/\) to the LAN address 192\.168\.0\.250:8123/);
    assert.match(insecureTokenWarning('http://homeassistant.local'), /LAN address homeassistant\.local/);
    assert.match(insecureTokenWarning('http://ha.example.test'), /to ha\.example\.test\./);
    assert.equal(insecureTokenWarning('https://ha.example.test'), undefined);
    assert.equal(insecureTokenWarning('http://127.0.0.1:8123'), undefined);
    assert.equal(insecureTokenWarning('http://localhost:8123'), undefined);
    assert.equal(insecureTokenWarning('http://[::1]:8123'), undefined);
  });

  test('host classes', () => {
    for (const host of ['10.1.2.3', '172.16.0.1', '172.31.255.1', '192.168.1.1', '169.254.1.1', 'fd00::1', 'nas.lan', 'homeassistant']) {
      assert.equal(isLanHost(host), true, host);
    }
    for (const host of ['172.32.0.1', '8.8.8.8', 'example.test', '2001:db8::1']) assert.equal(isLanHost(host), false, host);
    assert.equal(isLoopbackHost('127.0.0.2'), true);
    assert.equal(isLoopbackHost('app.localhost'), false);
    assert.equal(isLoopbackHost('192.168.1.1'), false);
  });
});

describe('file helpers', () => {
  test('version is the first 10 hex chars of the SHA-256', () => {
    const sha = sha256Hex(Buffer.from('abc'));
    assert.equal(sha, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    assert.equal(versionOf(sha), 'ba7816bf8f');
  });

  test('writeVerifiedTemp preserves an existing file when exclusive creates keep colliding', async (t) => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'massha-files-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const fixed = size => Buffer.alloc(size, 1);
    const options = { mode: 0o600, flag: 'wx' };
    const previous = await writeVerifiedTemp(dir, 'state.json', 'first', options, fixed);
    await assert.rejects(writeVerifiedTemp(dir, 'state.json', 'second', options, fixed), { code: 'EEXIST' });
    assert.equal(await readFile(previous, 'utf8'), 'first');
    assert.deepEqual(await readdir(dir), [path.basename(previous)]);
  });

  test('writeVerifiedTemp retries a colliding bundle name without overwriting it', async (t) => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'massha-files-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const previous = await writeVerifiedTemp(dir, 'card.js', 'first', undefined, size => Buffer.alloc(size, 1));
    let attempt = 0;
    const fresh = await writeVerifiedTemp(dir, 'card.js', 'second', undefined, size => Buffer.alloc(size, ++attempt));
    assert.notEqual(fresh, previous);
    assert.equal(await readFile(previous, 'utf8'), 'first');
    assert.equal(await readFile(fresh, 'utf8'), 'second');
  });

  test('writeVerifiedTemp cleans up its own file after a failed verification', async (t) => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'massha-files-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    await assert.rejects(writeVerifiedTemp(dir, 'card.js', 'text', { encoding: 'utf16le' }), /Read-back check failed/);
    assert.deepEqual(await readdir(dir), []);
  });

  test('writeAtomic replaces the file and leaves no temp files', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'massha-files-'));
    try {
      await writeAtomic(dir, 'a.txt', 'one');
      await writeAtomic(dir, 'a.txt', 'two');
      assert.equal(await readFile(path.join(dir, 'a.txt'), 'utf8'), 'two');
      assert.deepEqual(await readdir(dir), ['a.txt']);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('inspectTarget reports missing dir, files, the .gz and a legacy deploy.json', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'massha-inspect-'));
    try {
      const missing = await inspectTarget(path.join(root, 'card'));
      assert.equal(missing.exists, false);
      assert.equal(missing.parentExists, true);
      const noParent = await inspectTarget(path.join(root, 'no', 'card'));
      assert.equal(noParent.parentExists, false);

      await writeAtomic(root, 'massha-card.js', 'x');
      await writeFile(path.join(root, 'deploy.json'), '{broken');
      await writeFile(path.join(root, 'massha-card.js.gz'), gzipSync(Buffer.from('x')));
      const info = await inspectTarget(root);
      assert.equal(info.current.version, versionOf(sha256Hex(Buffer.from('x'))));
      assert.equal(info.previous, null);
      assert.equal(info.gz.sha, info.current.sha);
      assert.equal(info.legacyStateFound, true);
      assert.match(info.legacyStateError, /not valid JSON/);
      await writeFile(path.join(root, 'massha-card.js.gz'), 'not gzip');
      assert.equal((await inspectTarget(root)).gz.sha, null);
      await assert.rejects(inspectTarget(path.join(root, 'massha-card.js')), /not a directory/);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('verifyServedFile', () => {
  async function withServer(handler, fn) {
    const server = createServer(handler);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      return await fn(`http://127.0.0.1:${server.address().port}`);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  }

  test('builds the versioned URL', () => {
    assert.equal(cardHttpUrl('http://h.test:8123', 'abc'), 'http://h.test:8123/local/massha-card/massha-card.js?v=abc');
  });

  test('ok on matching SHA, retries until the file appears', async () => {
    let hits = 0;
    await withServer(
      (req, res) => {
        hits += 1;
        if (hits === 1) res.writeHead(404).end();
        else res.writeHead(200).end('body');
      },
      async (base) => {
        const check = await verifyServedFile({ haUrl: base, version: 'v', expectedSha: sha256Hex(Buffer.from('body')), attempts: 3, delayMs: 0 });
        assert.equal(check.ok, true);
        assert.equal(check.attempt, 2);
      },
    );
  });

  test('fails on mismatch and on timeout', async () => {
    await withServer(
      (req, res) => res.writeHead(200).end('other'),
      async (base) => {
        const check = await verifyServedFile({ haUrl: base, version: 'v', expectedSha: 'x', attempts: 2, delayMs: 0 });
        assert.equal(check.ok, false);
        assert.equal(check.sha, sha256Hex(Buffer.from('other')));
      },
    );
    await withServer(
      () => {},
      async (base) => {
        const check = await verifyServedFile({ haUrl: base, version: 'v', expectedSha: 'x', attempts: 1, timeoutMs: 200 });
        assert.equal(check.ok, false);
        assert.match(check.error, /timed out/);
      },
    );
  });

  test('with gzip: asks plain and as a gzip browser; both must match', async () => {
    const body = Buffer.from('body');
    const seen = [];
    let zipped = gzipSync(body);
    await withServer(
      (req, res) => {
        const gz = /gzip/.test(String(req.headers['accept-encoding']));
        seen.push(gz ? 'gzip' : 'identity');
        if (gz) res.writeHead(200, { 'content-encoding': 'gzip' }).end(zipped);
        else res.writeHead(200).end(body);
      },
      async (base) => {
        const ok = await verifyServedFile({ haUrl: base, version: 'v', expectedSha: sha256Hex(body), attempts: 1, gzip: true });
        assert.equal(ok.ok, true);
        assert.equal(ok.gzipEncoding, 'gzip');
        assert.deepEqual(seen, ['identity', 'gzip']);
        zipped = gzipSync(Buffer.from('old version'));
        const stale = await verifyServedFile({ haUrl: base, version: 'v', expectedSha: sha256Hex(body), attempts: 1, gzip: true });
        assert.equal(stale.ok, false);
        assert.equal(stale.gzipMismatch, true);
      },
    );
  });
});

describe('redaction and in-process main', () => {
  test('secret scrubber replaces every occurrence', () => {
    const redact = createScrubber(['secret-value', '']);
    assert.equal(redact('a secret-value b secret-value'), 'a [redacted] b [redacted]');
  });

  test('main uses the injected connection and never prints the token', async () => {
    const token = 'in-process-token-abcdef';
    const chunks = [];
    const sink = { write: (s) => chunks.push(String(s)) };
    const code = await main({
      argv: ['--status', '--target-dir', path.join(os.tmpdir(), 'massha-missing-dir-test'), '--ha-url', 'http://h.test:1'],
      env: { HOMEASSISTANT_TOKEN: `${token}\n`, MASSHA_DEPLOY_CONFIG: 'none', MASSHA_STATE_DIR: path.join(os.tmpdir(), 'massha-state-test') },
      stdout: sink,
      stderr: sink,
      deps: {
        connect: async ({ token: received }) => {
          assert.equal(received, token, 'token is trimmed');
          throw new Error(`connection refused for ${token}`);
        },
        fetchImpl: () => assert.fail('no HTTP expected without a file'),
      },
    });
    assert.equal(code, 1);
    const output = chunks.join('');
    assert.ok(!output.includes(token));
    assert.match(output, /\[redacted\]/);
  });

  test('main warns before connecting when the token would go over http to a LAN address', async () => {
    const out = [];
    const err = [];
    let connected = false;
    await main({
      argv: ['--status', '--target-dir', path.join(os.tmpdir(), 'massha-missing-dir-test'), '--ha-url', 'http://192.168.0.250:8123'],
      env: { HOMEASSISTANT_TOKEN: 'secret-token-xyz', MASSHA_DEPLOY_CONFIG: 'none', MASSHA_STATE_DIR: path.join(os.tmpdir(), 'massha-state-test') },
      stdout: { write: (s) => out.push(String(s)) },
      stderr: { write: (s) => err.push(String(s)) },
      deps: {
        connect: async () => {
          connected = true;
          assert.match(err.join(''), /Warning: The access token goes unencrypted over http:\/\/ \(ws:\/\/\) to the LAN address 192\.168\.0\.250:8123/);
          throw new Error('offline');
        },
        fetchImpl: () => assert.fail('no HTTP expected'),
      },
    });
    assert.ok(connected);
    assert.ok(!err.join('').includes('secret-token-xyz'));
  });
});
