// Scan one publishable snapshot, never the contents of .git or arbitrary untracked files.
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

const ALLOWLIST = 'test/release/allowed-test-values.tsv';
const PATTERNS = 'private/scan-patterns.txt';
const IPV4 = /(?<!\d)(?:\d{1,3}\.){3}\d{1,3}(?!\d)/g;
const EMAIL = /(?<![\w.%+-])[\w.%+-]+@(?:[a-z\d-]+\.)+[a-z]{2,}\b/gi;
// Skip CSS custom properties and CLI flags. Underscores, unlike letters and digits, delimit markers.
const INTERNAL_MARKER = /--[\w-]+|(?<![A-Za-z0-9])([A-Z]{1,2}-\d+)(?![A-Za-z0-9])/g;
const GITHUB = /(?:github_pat_|gh[pousr]_)[a-zA-Z0-9_]{20,}/g;
const JWT = /(?<![\w-])((?:ey|ew)[\w-]+)\.[\w-]+\.[\w-]+/g;

function git(cwd, args, options) {
  return execFileSync('git', args, { cwd, maxBuffer: 64 * 1024 * 1024, ...options });
}

// NUL-terminated Git records preserve tabs, newlines and spaces in paths.
function entries(root, tree) {
  const args = tree ? ['ls-tree', '-rlz', '--full-tree', tree] : ['ls-files', '--stage', '-z'];
  return git(root, args).toString().split('\0').filter(Boolean).map(record => {
    const tab = record.indexOf('\t');
    const path = record.slice(tab + 1);
    const [mode, second, third, size] = record.slice(0, tab).split(/\s+/);
    if (!tree && third !== '0') throw new Error('Resolve unmerged index entries before scanning.');
    return { path, submodule: mode === '160000', oid: tree ? third : second, size: Number(size) };
  });
}

// Inspect symlink text rather than reading a file outside the snapshot. Reject a directory
// replaced by a symlink, which would otherwise redirect ordinary tracked children elsewhere.
function worktreeReader(root) {
  const dirs = new Set([root]);
  function checkDir(dir) {
    if (dirs.has(dir)) return;
    checkDir(dirname(dir));
    if (lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new Error(`Not following a symlinked parent: ${relative(root, dir)}`);
    }
    dirs.add(dir);
  }
  return path => {
    const file = join(root, path);
    checkDir(dirname(file));
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat || stat.isDirectory()) return; // locally removed or replaced
    if (stat.isSymbolicLink()) return readlinkSync(file, { encoding: 'buffer' });
    if (!stat.isFile()) throw new Error(`Not a regular file: ${path}`);
    return readFileSync(file);
  };
}

// Batch by byte size. Reading one object per child process is expensive on Windows;
// loading every historical screenshot into a single buffer is expensive everywhere.
function readTree(root, files, visit) {
  let batch = [], size = 0;
  function flush() {
    if (!batch.length) return;
    const data = git(root, ['cat-file', '--batch'], {
      input: batch.map(file => file.oid + '\n').join(''), maxBuffer: size + batch.length * 128,
    });
    let at = 0;
    for (const file of batch) {
      const end = data.indexOf(10, at);
      if (data.toString('ascii', at, end) !== `${file.oid} blob ${file.size}`) throw new Error('Unexpected Git object response.');
      at = end + 1;
      visit(file.path, data.subarray(at, at + file.size));
      at += file.size + 1;
    }
    batch = []; size = 0;
  }
  for (const file of files) {
    if (file.submodule) continue; // outer Git tree tracks the name, not the contents
    if (size + file.size > 4 * 1024 * 1024 || batch.length >= 512) flush();
    batch.push(file); size += file.size;
  }
  flush();
}

function textOf(data) {
  if (!data) return;
  if (data[0] === 255 && data[1] === 254) return new TextDecoder('utf-16le').decode(data);
  if (data[0] === 254 && data[1] === 255) return new TextDecoder('utf-16be').decode(data);
  if (!data.includes(0)) return data.toString('utf8');
}

function privatePatterns(root) {
  let source;
  try { source = readFileSync(join(root, PATTERNS), 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  return source.split(/\r?\n/).flatMap((line, i) => {
    const pattern = line.trim();
    if (!pattern || pattern.startsWith('#')) return [];
    try { return [new RegExp(pattern, 'g')]; }
    catch { throw new Error(`${PATTERNS}:${i + 1}: invalid regular expression`); }
  });
}

function validIPv4(ip) {
  return /^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip) && ip.split('.').every(n => Number(n) <= 255);
}
function reserved(ip) {
  const [a, b, c, d] = ip.split('.').map(Number);
  return a === 127 || (a === 0 && b === 0 && c === 0 && d === 0) ||
    (a === 192 && b === 0 && c === 2) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113);
}

function allowedValues(source) {
  const exceptions = new Set();
  for (const [i, line] of (source ?? '').split(/\r?\n/).entries()) {
    if (!line || line.startsWith('#')) continue;
    const [path, value, extra] = line.split('\t');
    if (!path.startsWith('test/') || path === ALLOWLIST || extra !== undefined || !value ||
        (!validIPv4(value) && value.match(EMAIL)?.[0] !== value)) {
      throw new Error(`${ALLOWLIST}:${i + 1}: expected exact test path, tab, and an IPv4 or email literal`);
    }
    exceptions.add(line);
  }
  return exceptions;
}

function scan(args) {
  if (args.length && !(args.length === 2 && args[0] === '--ref' && args[1])) throw new Error('Usage: node tools/check-private.mjs [--ref <ref>]');
  const root = join(git(process.cwd(), ['rev-parse', '--show-toplevel']).toString().trimEnd());
  const tree = args.length && git(root, ['rev-parse', '--verify', '--end-of-options', `${args[1]}^{tree}`]).toString().trim();
  const files = entries(root, tree);
  const read = worktreeReader(root);
  const allowFile = files.find(file => file.path === ALLOWLIST && !file.submodule);
  const exceptions = allowedValues(allowFile && textOf(tree ? git(root, ['cat-file', 'blob', allowFile.oid]) : read(ALLOWLIST)));
  const patterns = privatePatterns(root);
  let found = false;

  function matches(line, accept, report) {
    for (const m of line.matchAll(EMAIL)) {
      const email = m[0].toLowerCase(), domain = email.split('@')[1];
      if (!/^example\./.test(domain) && !['users.noreply.github.com', 'noreply.github.com'].includes(domain) && email !== 'noreply@github.com' && !accept(m[0])) report('email', m);
    }
    for (const m of line.matchAll(IPV4)) if (validIPv4(m[0]) && !reserved(m[0]) && !accept(m[0])) report('IPv4', m);
    for (const m of line.matchAll(INTERNAL_MARKER)) if (m[1]) report('internal marker', m);
    for (const m of line.matchAll(GITHUB)) report('GitHub token', m);
    // HA long-lived access tokens are signed JWTs. Accept standard compact headers as
    // well as base64url-encoded JSON headers with whitespace before the first key.
    for (const m of line.matchAll(JWT)) {
      if (m[1].startsWith('eyJ')) report('JWT', m);
      else {
        try { if (typeof JSON.parse(Buffer.from(m[1], 'base64url').toString()).alg === 'string') report('JWT', m); }
        catch { /* dotted identifiers are not tokens */ }
      }
    }
    for (const pattern of patterns) for (const m of line.matchAll(pattern)) report('local pattern', m);
  }

  const labels = new Map();
  function finding(path, i, rule) {
    found = true;
    console.error(`${labels.get(path) ?? path}:${i}: ${rule}`);
  }
  for (const { path } of files) {
    const ranges = [], rules = new Set();
    matches(path, () => false, (rule, m) => { rules.add(rule); ranges.push([m.index, m.index + m[0].length]); });
    // Preserve a useful location without echoing a token (or private name) found in the path itself.
    let label = '', at = 0;
    for (const [start, end] of ranges.sort((a, b) => a[0] - b[0])) {
      if (end <= at) continue;
      if (start >= at) label += path.slice(at, start) + '[redacted]';
      at = end;
    }
    labels.set(path, (label + path.slice(at)).replace(/[\x00-\x1f\x7f]/g, c => JSON.stringify(c).slice(1, -1)));
    for (const rule of rules) finding(path, 1, `${rule} in path`);
    if (path.startsWith('private/')) finding(path, 1, 'tracked private file');
  }
  function visit(path, data) {
    const content = textOf(data);
    if (content === undefined) return;
    for (const [i, line] of content.split(/\r\n|\n|\r/).entries()) {
      const rules = new Set();
      const accept = value => exceptions.has(`${path}\t${value}`) ||
        (path === ALLOWLIST && exceptions.has(line) && line.endsWith(`\t${value}`));
      matches(line, accept, rule => rules.add(rule));
      for (const rule of rules) finding(path, i + 1, rule);
    }
  }
  if (tree) readTree(root, files, visit);
  else for (const file of files) if (!file.submodule) visit(file.path, read(file.path));
  return found ? 1 : 0;
}

try { process.exitCode = scan(process.argv.slice(2)); }
catch (error) { console.error(error.message); process.exitCode = 2; }
