// End-to-end tests: tools/deploy.mjs as a child process against a fake HA
// (HTTP /local + WebSocket) and a temp target directory.

import { after, afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, stat, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { startFakeHa } from './helpers/fake-ha.mjs';
import { gunzipSync } from 'node:zlib';
import { SECRET_TOKEN, allOutputs, makeSandbox, runCli, statePathFor } from './helpers/run-cli.mjs';

const RESOURCE_PATH = '/local/massha-card/massha-card.js';

function sha(text) {
  return createHash('sha256').update(text).digest('hex');
}
function version(text) {
  return sha(text).slice(0, 10);
}

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function snapshot(dir) {
  if (!(await exists(dir))) return null;
  const out = {};
  for (const name of (await readdir(dir)).sort()) {
    out[name] = sha(await readFile(path.join(dir, name)));
  }
  return out;
}

function assertNoToken(run) {
  assert.ok(!run.stdout.includes(SECRET_TOKEN), `token leaked to stdout of ${run.args.join(' ')}`);
  assert.ok(!run.stderr.includes(SECRET_TOKEN), `token leaked to stderr of ${run.args.join(' ')}`);
}

const V1 = 'console.info("massha-card test build one");\n';
const V2 = 'console.info("massha-card test build two");\n';

after(() => {
  // Global guard: the token must not appear in any output of any run.
  assert.ok(allOutputs.length > 0);
  for (const run of allOutputs) assertNoToken(run);
});

describe('deploy CLI', () => {
  let box;
  let ha;

  beforeEach(async () => {
    box = await makeSandbox();
  });

  afterEach(async () => {
    if (ha) await ha.close();
    ha = null;
    await box.cleanup();
  });

  async function start(options = {}) {
    ha = await startFakeHa({ token: SECRET_TOKEN, wwwDir: box.wwwDir, ...options });
    return ha;
  }

  function common() {
    return ['--target-dir', box.targetDir, '--ha-url', ha.url, '--timeout', '5000'];
  }

  test('creates directory, file, .gz, local state and resource on first deploy', async () => {
    await start();
    const file = await box.writeBuild(V1);
    const run = await runCli(['--file', file, ...common()]);
    assert.equal(run.code, 0, run.stderr);
    assertNoToken(run);

    assert.equal(await readFile(path.join(box.targetDir, 'massha-card.js'), 'utf8'), V1);
    assert.equal(await exists(path.join(box.targetDir, 'massha-card.prev.js')), false);
    // The state is local, nothing about it under /local; the .gz matches the card.
    assert.equal(await exists(path.join(box.targetDir, 'deploy.json')), false);
    assert.equal(gunzipSync(await readFile(path.join(box.targetDir, 'massha-card.js.gz'))).toString('utf8'), V1);
    assert.ok(ha.state.gzipServed >= 1, 'the HTTP check also asked as a gzip-accepting browser');
    assert.match(run.stdout, /Content-Encoding: gzip/);
    const leftovers = (await readdir(box.targetDir)).filter((n) => n.endsWith('.tmp'));
    assert.deepEqual(leftovers, []);

    assert.equal(ha.state.resources.length, 1);
    const [res] = ha.state.resources;
    assert.equal(res.url, `${RESOURCE_PATH}?v=${version(V1)}`);
    assert.equal(res.type, 'module');
    assert.deepEqual(
      ha.state.commands.map((c) => c.type),
      ['lovelace/resources', 'lovelace/resources/create'],
    );

    const state = JSON.parse(await readFile(statePathFor(box.targetDir), 'utf8'));
    assert.equal(state.version, version(V1));
    assert.equal(state.sha256, sha(V1));
    assert.equal(state.previousVersion, null);
    assert.equal(state.resourceId, res.id);
    assert.ok(!Number.isNaN(Date.parse(state.deployedAt)));

    assert.ok(ha.state.httpRequests.includes(`${RESOURCE_PATH}?v=${version(V1)}`));
    assert.match(run.stdout, new RegExp(`Version:\\s+${version(V1)}`));
    assert.match(run.stdout, new RegExp(`Resource id: ${res.id} \\(created\\)`));
    assert.match(run.stdout, /massha-card\.js\?v=/);
    assert.match(run.stdout, /Reload open dashboards/);
  });

  test('refuses credential-bearing resource metadata before installing a file', async () => {
    await start({ resources: [{ id: 'res1', type: 'module', url: `${RESOURCE_PATH}?v=${SECRET_TOKEN}` }] });
    const run = await runCli(['--file', await box.writeBuild(V1), ...common()]);
    assert.equal(run.code, 1);
    assertNoToken(run);
    assert.match(run.stderr, /metadata containing the access token/);
    assert.equal(await exists(box.targetDir), false);
    assert.equal(await exists(statePathFor(box.targetDir)), false);
  });

  test('a rejected resource response leaves only the safe checkpoint', async () => {
    await start({ onCommand: msg => msg.type === 'lovelace/resources/create' ? { id: SECRET_TOKEN, url: msg.url } : undefined });
    const run = await runCli(['--file', await box.writeBuild(V1), ...common()]);
    assert.equal(run.code, 1);
    assertNoToken(run);
    assert.match(run.stderr, /metadata containing the access token/);
    const raw = await readFile(statePathFor(box.targetDir), 'utf8');
    assert.ok(!raw.includes(SECRET_TOKEN));
    assert.equal(JSON.parse(raw).resourceId, null);
    assert.equal(JSON.parse(raw).resourceUrl, null);
  });

  test('updates an existing resource and keeps the previous file', async () => {
    await mkdir(box.targetDir);
    await writeFile(path.join(box.targetDir, 'massha-card.js'), V1);
    await start({
      resources: [
        { id: 'other1', type: 'module', url: '/hacsfiles/other-card/other-card.js?hacstag=1' },
        { id: 'res1', type: 'js', url: `${RESOURCE_PATH}?v=${version(V1)}` },
      ],
    });
    const file = await box.writeBuild(V2);
    const run = await runCli(['--file', file, ...common()]);
    assert.equal(run.code, 0, run.stderr);

    assert.equal(await readFile(path.join(box.targetDir, 'massha-card.js'), 'utf8'), V2);
    assert.equal(await readFile(path.join(box.targetDir, 'massha-card.prev.js'), 'utf8'), V1);
    const res = ha.state.resources.find((r) => r.id === 'res1');
    assert.equal(res.url, `${RESOURCE_PATH}?v=${version(V2)}`);
    assert.equal(res.type, 'module');
    assert.equal(ha.state.resources.length, 2, 'no new resource must be created');
    const update = ha.state.commands.find((c) => c.type === 'lovelace/resources/update');
    assert.equal(update.resource_id, 'res1');

    const state = JSON.parse(await readFile(statePathFor(box.targetDir), 'utf8'));
    assert.equal(state.version, version(V2));
    assert.equal(state.previousVersion, version(V1));
    assert.equal(state.resourceId, 'res1');
    assert.match(run.stdout, /Resource id: res1 \(updated\)/);
  });

  test('redeploying the same file keeps the previous version and the resource', async () => {
    await start();
    const one = await box.writeBuild(V1);
    const two = await box.writeBuild(V2);
    assert.equal((await runCli(['--file', one, ...common()])).code, 0);
    assert.equal((await runCli(['--file', two, ...common()])).code, 0);
    const before = ha.state.commands.length;
    const run = await runCli(['--file', two, ...common()]);
    assert.equal(run.code, 0, run.stderr);
    assert.equal(await readFile(path.join(box.targetDir, 'massha-card.prev.js'), 'utf8'), V1);
    const newCommands = ha.state.commands.slice(before).map((c) => c.type);
    assert.deepEqual(newCommands, ['lovelace/resources'], 'no resource write expected');
    assert.match(run.stdout, /\(unchanged\)/);
  });

  test('dry run writes nothing and changes no resource', async () => {
    await start({ resources: [{ id: 'res1', type: 'module', url: `${RESOURCE_PATH}?v=0000000000` }] });
    const file = await box.writeBuild(V1);
    const before = await snapshot(box.wwwDir);
    const run = await runCli(['--dry-run', '--file', file, ...common()]);
    assert.equal(run.code, 0, run.stderr);
    assertNoToken(run);
    assert.deepEqual(await snapshot(box.wwwDir), before);
    assert.equal(await exists(box.targetDir), false, 'target directory must not be created');
    assert.deepEqual(ha.state.commands.map((c) => c.type), ['lovelace/resources']);
    assert.equal(ha.state.resources[0].url, `${RESOURCE_PATH}?v=0000000000`);
    assert.match(run.stdout, /create directory/);
    assert.match(run.stdout, /update resource res1/);
    assert.match(run.stdout, /Dry run finished: nothing was changed/);
  });

  test('dry run with an existing installation leaves files untouched', async () => {
    await start();
    const one = await box.writeBuild(V1);
    assert.equal((await runCli(['--file', one, ...common()])).code, 0);
    const before = await snapshot(box.targetDir);
    const commands = ha.state.commands.length;
    const two = await box.writeBuild(V2);
    const run = await runCli(['--dry-run', '--file', two, ...common()]);
    assert.equal(run.code, 0, run.stderr);
    assert.deepEqual(await snapshot(box.targetDir), before);
    assert.deepEqual(ha.state.commands.slice(commands).map((c) => c.type), ['lovelace/resources']);
    assert.match(run.stdout, /save current massha-card\.js/);
  });

  test('rollback restores the previous version, resource, .gz and state', async () => {
    await start();
    const one = await box.writeBuild(V1);
    const two = await box.writeBuild(V2);
    assert.equal((await runCli(['--file', one, ...common()])).code, 0);
    assert.equal((await runCli(['--file', two, ...common()])).code, 0);

    const dry = await runCli(['--rollback', '--dry-run', ...common()]);
    assert.equal(dry.code, 0, dry.stderr);
    assert.equal(await readFile(path.join(box.targetDir, 'massha-card.js'), 'utf8'), V2);

    const run = await runCli(['--rollback', ...common()]);
    assert.equal(run.code, 0, run.stderr);
    assertNoToken(run);
    assert.equal(await readFile(path.join(box.targetDir, 'massha-card.js'), 'utf8'), V1);
    assert.equal(await readFile(path.join(box.targetDir, 'massha-card.prev.js'), 'utf8'), V2);
    assert.equal(ha.state.resources.length, 1);
    assert.equal(ha.state.resources[0].url, `${RESOURCE_PATH}?v=${version(V1)}`);
    const state = JSON.parse(await readFile(statePathFor(box.targetDir), 'utf8'));
    assert.equal(state.action, 'rollback');
    assert.equal(gunzipSync(await readFile(path.join(box.targetDir, 'massha-card.js.gz'))).toString('utf8'), V1);
    assert.equal(state.version, version(V1));
    assert.equal(state.previousVersion, version(V2));
    assert.equal(state.resourceId, ha.state.resources[0].id);
    assert.ok(ha.state.httpRequests.includes(`${RESOURCE_PATH}?v=${version(V1)}`));
    assert.match(run.stdout, /Rolled back massha-card/);
    const leftovers = (await readdir(box.targetDir)).filter((n) => n.endsWith('.tmp'));
    assert.deepEqual(leftovers, []);
  });

  test('rollback without a previous version fails', async () => {
    await start();
    const one = await box.writeBuild(V1);
    assert.equal((await runCli(['--file', one, ...common()])).code, 0);
    const run = await runCli(['--rollback', ...common()]);
    assert.equal(run.code, 1);
    assert.match(run.stderr, /No previous version/);
  });

  test('fails with a rollback hint when the served file has a different SHA-256', async () => {
    await start();
    const one = await box.writeBuild(V1);
    assert.equal((await runCli(['--file', one, ...common()])).code, 0);
    ha.state.tamper = true;
    const two = await box.writeBuild(V2);
    const run = await runCli(['--file', two, ...common()]);
    assert.equal(run.code, 1);
    assertNoToken(run);
    assert.match(run.stderr, /HTTP check failed/);
    assert.match(run.stderr, /expected SHA-256 [0-9a-f]{64}, got SHA-256 [0-9a-f]{64}/);
    assert.match(run.stderr, /--rollback/);
  });

  test('first deploy with a wrong SHA-256 fails without suggesting a rollback', async () => {
    await start({ tamper: true });
    const file = await box.writeBuild(V1);
    const run = await runCli(['--file', file, ...common()]);
    assert.equal(run.code, 1);
    assert.match(run.stderr, /HTTP check failed/);
    assert.match(run.stderr, /no previous version/);
  });

  test('fails with a clear message in YAML resource mode (existing resources)', async () => {
    await start({ mode: 'yaml', resources: [{ type: 'module', url: '/local/some-card.js' }] });
    const file = await box.writeBuild(V1);
    const run = await runCli(['--file', file, ...common()]);
    assert.equal(run.code, 1);
    assertNoToken(run);
    assert.match(run.stderr, /YAML mode/);
    assert.match(run.stderr, /type: module/);
    assert.equal(await exists(box.targetDir), false, 'nothing is written when YAML mode is detected up front');
    assert.ok(!ha.state.commands.some((c) => c.type !== 'lovelace/resources'));
  });

  test('fails with a clear message in YAML resource mode (empty list, create rejected)', async () => {
    await start({ mode: 'yaml' });
    const file = await box.writeBuild(V1);
    const run = await runCli(['--file', file, ...common()]);
    assert.equal(run.code, 1);
    assert.match(run.stderr, /YAML mode/);
    assert.match(run.stderr, new RegExp(`url: ${RESOURCE_PATH.replace(/\./g, '\\.')}\\?v=${version(V1)}`));
    assert.match(run.stderr, /already installed, but the resource was not changed/);
    assert.match(run.stderr, /no previous version/);
    assert.doesNotMatch(run.stderr, /Error: Hint/);
  });

  test('reports a non-admin token', async () => {
    await start({ admin: false });
    const file = await box.writeBuild(V1);
    const run = await runCli(['--file', file, ...common()]);
    assert.equal(run.code, 1);
    assert.match(run.stderr, /not an administrator/);
  });

  test('rejected token fails without printing it, even if HA echoes it', async () => {
    await start({ token: 'another-token', authInvalidMessage: `Invalid token ${SECRET_TOKEN}` });
    const file = await box.writeBuild(V1);
    const run = await runCli(['--file', file, ...common()]);
    assert.equal(run.code, 1);
    assertNoToken(run);
    assert.match(run.stderr, /rejected the access token/);
    assert.match(run.stderr, /\[redacted\]/);
    assert.equal(await exists(box.targetDir), false);
  });

  test('times out cleanly when Home Assistant does not answer', async () => {
    await start({ silent: true });
    const file = await box.writeBuild(V1);
    const started = Date.now();
    const run = await runCli(['--file', file, '--target-dir', box.targetDir, '--ha-url', ha.url, '--timeout', '400']);
    assert.equal(run.code, 1);
    assert.match(run.stderr, /Timed out after 400 ms/);
    assert.ok(Date.now() - started < 10000);
    assert.equal(await exists(box.targetDir), false);
  });

  test('fails when Home Assistant is unreachable', async () => {
    await start();
    const url = ha.url;
    await ha.close();
    ha = null;
    const file = await box.writeBuild(V1);
    const run = await runCli(['--file', file, '--target-dir', box.targetDir, '--ha-url', url, '--timeout', '3000']);
    assert.equal(run.code, 1);
    assert.match(run.stderr, /Cannot connect to Home Assistant|closed the connection/);
  });

  test('status reports a consistent installation read-only', async () => {
    await start();
    const one = await box.writeBuild(V1);
    assert.equal((await runCli(['--file', one, ...common()])).code, 0);
    const before = await snapshot(box.targetDir);
    const commands = ha.state.commands.length;
    const run = await runCli(['--status', ...common()]);
    assert.equal(run.code, 0, run.stdout + run.stderr);
    assertNoToken(run);
    assert.match(run.stdout, /Status: OK/);
    assert.match(run.stdout, new RegExp(`version ${version(V1)}`));
    assert.deepEqual(await snapshot(box.targetDir), before);
    assert.deepEqual(ha.state.commands.slice(commands).map((c) => c.type), ['lovelace/resources']);
  });

  test('status reports problems with exit code 1', async () => {
    await start({ resources: [{ id: 'res1', type: 'module', url: `${RESOURCE_PATH}?v=0000000000` }] });
    await mkdir(box.targetDir);
    await writeFile(path.join(box.targetDir, 'massha-card.js'), V1);
    const run = await runCli(['--status', ...common()]);
    assert.equal(run.code, 1);
    assert.match(run.stdout, /resource version 0000000000 differs/);
  });

  test('missing card file is an error', async () => {
    await start();
    const run = await runCli(['--file', path.join(box.root, 'nope.js'), ...common()]);
    assert.equal(run.code, 1);
    assert.match(run.stderr, /Card file not found/);
  });

  test('removes a public deploy.json of older versions and reuses its resource id', async () => {
    await mkdir(box.targetDir);
    await writeFile(path.join(box.targetDir, 'massha-card.js'), V1);
    await writeFile(path.join(box.targetDir, 'deploy.json'), JSON.stringify({ version: version(V1), resourceId: 'res1' }));
    await start({ resources: [{ id: 'res1', type: 'module', url: `${RESOURCE_PATH}?v=${version(V1)}` }] });
    const status = await runCli(['--status', ...common()]);
    assert.match(status.stderr, /deploy\.json in the served folder is readable by anyone/);
    assert.match(status.stdout, /Deploy state \(deploy\.json \(legacy\)\)/);
    const file = await box.writeBuild(V2);
    const run = await runCli(['--file', file, ...common()]);
    assert.equal(run.code, 0, run.stderr);
    assert.equal(await exists(path.join(box.targetDir, 'deploy.json')), false);
    assert.match(run.stdout, /Removed the public deploy\.json/);
    const state = JSON.parse(await readFile(statePathFor(box.targetDir), 'utf8'));
    assert.equal(state.resourceId, 'res1');
  });

  test('--no-gzip removes the .gz; a stale .gz is a status problem', async () => {
    await start();
    const one = await box.writeBuild(V1);
    assert.equal((await runCli(['--file', one, ...common()])).code, 0);
    const gz = path.join(box.targetDir, 'massha-card.js.gz');
    assert.equal(await exists(gz), true);
    // A stale .gz (e.g. a manual copy) would give gzip browsers another version.
    await writeFile(path.join(box.targetDir, 'massha-card.js'), V2);
    await writeFile(path.join(box.targetDir, 'massha-card.js.gz'), await readFile(gz));
    const status = await runCli(['--status', ...common()]);
    assert.equal(status.code, 1);
    assert.match(status.stdout, /massha-card\.js\.gz does not match massha-card\.js/);
    const plain = await box.writeBuild(V2);
    const run = await runCli(['--file', plain, '--no-gzip', ...common()]);
    assert.equal(run.code, 0, run.stderr);
    assert.equal(await exists(gz), false);
    assert.match(run.stdout, /Removed massha-card\.js\.gz \(--no-gzip\)/);
  });

  test('a server that ignores the .gz still passes the check', async () => {
    await start({ noGzip: true });
    const file = await box.writeBuild(V1);
    const run = await runCli(['--file', file, ...common()]);
    assert.equal(run.code, 0, run.stderr);
    assert.match(run.stdout, /served the plain file to a gzip-accepting browser/);
  });

  test('a .gz that does not match fails the check for gzip browsers only', async () => {
    await start();
    const one = await box.writeBuild(V1);
    assert.equal((await runCli(['--file', one, ...common()])).code, 0);
    ha.state.tamperGzip = true;
    const status = await runCli(['--status', ...common()]);
    assert.equal(status.code, 1);
    assert.match(status.stdout, /HTTP check failed \(gzip, massha-card\.js\.gz served\)/);
    const two = await box.writeBuild(V2);
    const run = await runCli(['--file', two, ...common()]);
    assert.equal(run.code, 1);
    assert.match(run.stderr, /HTTP check failed for .* for a gzip-accepting browser/);
  });

  test('target and URL from a config file; flags win', async () => {
    await start();
    const config = path.join(box.root, 'deploy.config.json');
    await writeFile(config, JSON.stringify({ $comment: 'local', targetDir: box.targetDir, haUrl: ha.url }));
    const file = await box.writeBuild(V1);
    const run = await runCli(['--config', config, '--file', file, '--timeout', '5000']);
    assert.equal(run.code, 0, run.stderr);
    assert.equal(await readFile(path.join(box.targetDir, 'massha-card.js'), 'utf8'), V1);
    const other = path.join(box.wwwDir, 'other');
    const dry = await runCli(['--config', config, '--target-dir', other, '--dry-run', '--file', file]);
    assert.equal(dry.code, 0, dry.stderr);
    assert.match(dry.stdout, new RegExp(`Target:\\s+${other.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}`));
    await writeFile(config, JSON.stringify({ target: 'typo' }));
    const bad = await runCli(['--config', config, '--status']);
    assert.equal(bad.code, 2);
    assert.match(bad.stderr, /unknown key "target"/);
  });

});

describe('deploy CLI usage', () => {
  test('--help exits 0', async () => {
    const run = await runCli(['--help']);
    assert.equal(run.code, 0);
    assert.match(run.stdout, /Usage: node tools\/deploy\.mjs/);
    assert.match(run.stdout, /HOMEASSISTANT_TOKEN/);
  });

  test('unknown option exits 2', async () => {
    const run = await runCli(['--frobnicate']);
    assert.equal(run.code, 2);
    assert.match(run.stderr, /Unknown option/);
  });

  test('conflicting modes exit 2', async () => {
    assert.equal((await runCli(['--rollback', '--status'])).code, 2);
    assert.equal((await runCli(['--status', '--file', 'x.js'])).code, 2);
  });

  test('invalid --ha-url and --timeout exit 2', async () => {
    const run = await runCli(['--target-dir', 'x', '--ha-url', 'ftp://example.invalid']);
    assert.equal(run.code, 2);
    assert.match(run.stderr, /--ha-url must be an http/);
    assert.equal((await runCli(['--target-dir', 'x', '--ha-url', 'http://127.0.0.1:9', '--timeout', 'soon'])).code, 2);
  });

  test('without target or URL (no flags, env or config file) exits 2 and names the config file', async () => {
    const noTarget = await runCli(['--dry-run', '--ha-url', 'http://127.0.0.1:9']);
    assert.equal(noTarget.code, 2);
    assert.match(noTarget.stderr, /No target directory: pass --target-dir, set MASSHA_TARGET_DIR or add "targetDir"/);
    assert.match(noTarget.stderr, /deploy\.config\.example\.json/);
    const noUrl = await runCli(['--dry-run', '--target-dir', 'x']);
    assert.equal(noUrl.code, 2);
    assert.match(noUrl.stderr, /No Home Assistant URL/);
  });

  test('missing token exits 2 before touching anything', async () => {
    const run = await runCli(['--dry-run', '--target-dir', 'x', '--ha-url', 'http://127.0.0.1:9'], { token: null });
    assert.equal(run.code, 2);
    assert.match(run.stderr, /HOMEASSISTANT_TOKEN is not set/);
  });

  test('token passed by mistake as an argument is not echoed', async () => {
    const run = await runCli(['--bogus', SECRET_TOKEN]);
    assert.equal(run.code, 2);
    assertNoToken(run);
  });
});
