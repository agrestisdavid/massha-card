import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../../tools/check-private.mjs', import.meta.url));
const allowlist = 'test/release/allowed-test-values.tsv';
const ip = [10, 23, 45, 67].join('.');
const email = ['fixture', 'mail.invalid'].join('@');
const token = prefix => prefix + 'x'.repeat(40);
const jwt = (header = '{"alg":"HS256"}') => [header, '{"iss":"fixture"}', 'signature']
  .map(part => Buffer.from(part).toString('base64url')).join('.');

function repo(t) {
  const root = mkdtempSync(join(tmpdir(), 'privacy-test-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const git = (...args) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd: root, stdio: 'pipe' });
  git('init', '-q');
  function put(path, content) { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), content); }
  function commit() {
    execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.org', '-c', 'commit.gpgsign=false', 'commit', '-q', '-F', '-'], { cwd: root, input: 'Test fixture\n' });
  }
  function run(...args) {
    const { error, status, stdout, stderr } = spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' });
    if (error) throw error;
    return { status, out: stdout + stderr };
  }
  return { put, git, commit, run, root };
}

test('clean success is silent; documentation ranges, loopback and example/noreply email are safe', t => {
  const r = repo(t);
  r.put('docs.md', '192.0.2.0 198.51.100.255 203.0.113.8 127.255.0.42 0.0.0.0 999.4.4.4\n' +
    'hello@example.com demo@example.test 123+demo@users.noreply.github.com noreply@github.com');
  r.put('.gitignore', 'private/\n');
  r.git('add', '.'); r.commit();
  r.put('not-staged.txt', email);
  assert.deepEqual(r.run(), { status: 0, out: '' });
  assert.deepEqual(r.run('--ref', 'HEAD'), { status: 0, out: '' });
});

test('finds internal review markers in text and filenames without printing their values', t => {
  const r = repo(t);
  const marker = (prefix, number) => [prefix, number].join('-');
  const short = marker('Z', 73), long = marker('ZX', 42);
  const lines = [`(${long})`, `${short}: issue`, long, `x_${long}`, `${short}_x`];
  r.put('notes.md', lines.join('\n'));
  r.put(`file-${long}_suffix.md`, '');
  r.put(`prefix_${short}.md`, '');
  r.git('add', '.'); r.commit();
  for (const args of [[], ['--ref', 'HEAD']]) {
    const { status, out } = r.run(...args);
    assert.equal(status, 1);
    assert.deepEqual(out.trimEnd().split(/\r?\n/), [
      'file-[redacted]_suffix.md:1: internal marker in path',
      'prefix_[redacted].md:1: internal marker in path',
      ...lines.map((_, i) => `notes.md:${i + 1}: internal marker`),
    ]);
  }
});

test('technical names, CSS variables, versions and timestamps are not internal markers', t => {
  const r = repo(t);
  r.put('notes.md', [
    'UTF-8 SHA-256 BSD-3-Clause ES2022 IPv4 F10 V1 T0 H264 PR 191243',
    ['--ZX', '42: 1rem; color: var(--color-Z', '73);'].join('-'),
    ['--flag_ZX', '42 ZX42 prefixZX', '42 ZX', '42suffix'].join('-'),
    '^1.2.3 >=2.0.0 <3.0.0 1.0.0 - 2.0.0',
    '2026-01-31 2026-01-31T12:34:56.789Z 2026-01-31T12:34:56+01:00',
  ].join('\n'));
  r.git('add', '.');
  assert.deepEqual(r.run(), { status: 0, out: '' });
});

test('reports line and rule, not secrets, including JWT/HA and GitHub token families', t => {
  const r = repo(t);
  const prefixes = ['ghp_', 'gho_', 'ghu_', 'ghs_', 'ghr_', 'github_pat_'];
  const lines = [...prefixes.map(token), jwt(), jwt('{ "alg": "HS256" }'), email, ip, [0, 0, 0, 1].join('.')];
  r.put('with spaces.txt', lines.join('\r\n')); r.git('add', '.');
  const { status, out } = r.run();
  assert.equal(status, 1);
  assert.deepEqual(out.trimEnd().split(/\r?\n/), [...prefixes.map(() => 'GitHub token'), 'JWT', 'JWT', 'email', 'IPv4', 'IPv4']
    .map((rule, i) => `with spaces.txt:${i + 1}: ${rule}`));
  for (const value of lines) assert.ok(!out.includes(value));
});

test('scans filenames for binary files; scans UTF-16 BOM text; does not print binary content', t => {
  const r = repo(t);
  r.put(`binary_${ip}.bin`, Buffer.from('\0' + email));
  r.put('wide.txt', Buffer.from('\ufeff\n' + email, 'utf16le')); r.git('add', '.'); r.commit();
  for (const args of [[], ['--ref', 'HEAD']]) {
    const { status, out } = r.run(...args);
    assert.equal(status, 1);
    assert.match(out, /binary_\[redacted\]\.bin:1: IPv4 in path/);
    assert.match(out, /wide\.txt:2: email/);
    assert.equal(out.trimEnd().split('\n').length, 2);
    assert.ok(!out.includes(ip)); assert.ok(!out.includes(email));
  }
});

test('a ref scans committed bytes and deleted filenames, using local optional patterns', t => {
  const r = repo(t);
  r.put('.gitignore', 'private/\n'); r.put('old-FIXTURE-31.txt', 'ok\nFIXTURE-42\n'); r.git('add', '.'); r.commit();
  r.git('rm', '-q', 'old-FIXTURE-31.txt'); r.put('new.txt', 'public'); r.git('add', '.'); r.commit();
  r.put('private/scan-patterns.txt', ' # ignored comment\n\nFIXTURE-\\d+\r\n');
  assert.deepEqual(r.run(), { status: 0, out: '' });
  assert.deepEqual(r.run('--ref', 'HEAD'), { status: 0, out: '' });
  const { status, out } = r.run('--ref', 'HEAD~1');
  assert.equal(status, 1);
  assert.match(out, /old-\[redacted\]\.txt:1: local pattern in path/);
  assert.match(out, /old-\[redacted\]\.txt:2: local pattern/);
  r.put('new.txt', 'local edit\n' + ip);
  assert.equal(r.run().status, 1); assert.equal(r.run('--ref', 'HEAD').status, 0);
});

test('exceptions apply only to the exact test path and literal in the chosen snapshot', t => {
  const r = repo(t);
  r.put('test/net.ts', ip + ' ' + email); r.put(allowlist, `test/net.ts\t${ip}\ntest/net.ts\t${email}\n`);
  r.git('add', '.'); r.commit();
  assert.deepEqual(r.run(), { status: 0, out: '' });
  r.put(allowlist, '');
  assert.equal(r.run().status, 1); assert.deepEqual(r.run('--ref', 'HEAD'), { status: 0, out: '' });
  r.put(allowlist, `test/net.ts\t${ip}\ntest/net.ts\t${email}\n`);
  r.put('other.ts', ip); r.git('add', 'other.ts');
  assert.match(r.run().out, /other\.ts:1: IPv4/);
  r.put('private/scan-patterns.txt', 'fixture@mail');
  assert.match(r.run().out, /test\/net\.ts:1: local pattern/);
  r.put('private/scan-patterns.txt', ''); r.put(allowlist, `test/net.ts\t${token('ghp_')}`);
  assert.equal(r.run().status, 2);
});

test('bad arguments, unknown refs and malformed local patterns fail the check', t => {
  const r = repo(t);
  r.put('hello', 'world'); r.git('add', '.'); r.commit();
  for (const args of [['--ref'], ['--typo'], ['--ref', 'missing-tag'], ['--ref', '--help']]) assert.equal(r.run(...args).status, 2);
  r.put('private/file.txt', 'accidentally staged'); r.git('add', 'private/file.txt');
  assert.match(r.run().out, /private\/file\.txt:1: tracked private file/);
  r.put('private/scan-patterns.txt', '#ok\n(private-fragment\n');
  const { status, out } = r.run();
  assert.equal(status, 2); assert.match(out, /patterns\.txt:2: invalid/); assert.ok(!out.includes('private-fragment'));
});
