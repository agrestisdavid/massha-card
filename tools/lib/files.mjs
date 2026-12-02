// File helpers for the deploy tool: hashing, inspection of the target
// directory, atomic writes (temp file + rename), the gzip sibling and the local
// deploy state.

import { createHash, randomBytes } from 'node:crypto';
import { mkdir, open, readFile, rename, rm, stat, readdir } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { gunzipSync, gzipSync } from 'node:zlib';

import { resourceUrlFor } from './resources.mjs';

export const CARD_FILE = 'massha-card.js';
export const PREV_FILE = 'massha-card.prev.js';
/**
 * Pre-compressed sibling. HA serves /local through aiohttp's FileResponse, which sends
 * "<file>.gz" with Content-Encoding: gzip when the browser accepts gzip (the plain file
 * otherwise), so it must always match massha-card.js.
 */
export const GZ_FILE = 'massha-card.js.gz';
/** Former state file inside the served folder (public under /local); removed on deploy. */
export const LEGACY_STATE_FILE = 'deploy.json';

/** Length of the short version derived from the SHA-256 (hex characters). */
export const VERSION_LENGTH = 10;

export function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex');
}

export function versionOf(shaHex) {
  return shaHex.slice(0, VERSION_LENGTH);
}

/** Reads a file, returns null when it does not exist. */
export async function readOptional(filePath) {
  try {
    return await readFile(filePath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
}

async function statOptional(filePath) {
  try {
    return await stat(filePath);
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) return null;
    throw err;
  }
}

/** Deterministic gzip (no file name or time in the header, level 9). */
export function gzipCard(data) {
  return gzipSync(data, { level: 9 });
}

function describeGzip(data) {
  if (!data) return null;
  let sha = null;
  try {
    sha = sha256Hex(gunzipSync(data));
  } catch {
    // corrupt: never matches
  }
  return { size: data.length, sha };
}

function describeFile(data) {
  if (!data) return null;
  const sha = sha256Hex(data);
  return { data, size: data.length, sha, version: versionOf(sha) };
}

/**
 * Inspects the target directory without changing anything.
 * Returns what is installed there and whether the directory (or its parent)
 * is readable.
 */
export async function inspectTarget(targetDir) {
  const dir = path.resolve(targetDir);
  const parent = path.dirname(dir);
  const info = await statOptional(dir);
  if (!info) {
    const parentInfo = await statOptional(parent);
    if (parentInfo && parentInfo.isDirectory()) {
      // Make sure the parent can actually be listed (permissions, SMB access).
      await readdir(parent);
    }
    return {
      dir,
      parent,
      exists: false,
      parentExists: Boolean(parentInfo && parentInfo.isDirectory()),
      current: null,
      previous: null,
      gz: null,
      legacyState: null,
      legacyStateError: null,
      legacyStateFound: false,
    };
  }
  if (!info.isDirectory()) {
    const err = new Error(`Target path exists but is not a directory: ${dir}`);
    err.code = 'ENOTDIR';
    throw err;
  }
  await readdir(dir);
  const current = describeFile(await readOptional(path.join(dir, CARD_FILE)));
  const previous = describeFile(await readOptional(path.join(dir, PREV_FILE)));
  const gz = describeGzip(await readOptional(path.join(dir, GZ_FILE)));
  const legacy = parseState(await readOptional(path.join(dir, LEGACY_STATE_FILE)), LEGACY_STATE_FILE);
  return {
    dir,
    parent,
    exists: true,
    parentExists: true,
    current,
    previous,
    gz,
    legacyState: legacy.state,
    legacyStateError: legacy.error,
    legacyStateFound: legacy.found,
  };
}

const RETRYABLE_RENAME = new Set(['EPERM', 'EBUSY', 'EACCES']);

/** fs.rename with a few retries for transient Windows/SMB locks. */
export async function renameWithRetry(from, to, { attempts = 5, delayMs = 150 } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await rename(from, to);
      return;
    } catch (err) {
      if (attempt >= attempts || !RETRYABLE_RENAME.has(err && err.code)) throw err;
      await sleep(delayMs * attempt);
    }
  }
}

// Only a successful exclusive open grants ownership of a temp path.
async function reserveTemp(dir, name, mode, random) {
  for (let attempt = 1; ; attempt++) {
    const tmp = path.join(dir, `.${name}.${process.pid}.${random(4).toString('hex')}.tmp`);
    try {
      return { tmp, file: await open(tmp, 'wx', mode) };
    } catch (err) {
      if (err.code !== 'EEXIST' || attempt >= 3) throw err;
    }
  }
}

/**
 * Writes data to a temp file in `dir`, reads it back to verify the checksum
 * and returns the temp path. The caller renames it into place.
 */
export async function writeVerifiedTemp(dir, name, data, options, random = randomBytes) {
  const { tmp, file } = await reserveTemp(dir, name, options?.mode, random);
  try {
    try {
      await file.writeFile(data, options);
    } finally {
      await file.close();
    }
    const back = await readFile(tmp);
    if (sha256Hex(back) !== sha256Hex(data)) {
      throw new Error(`Read-back check failed for temp file ${tmp}`);
    }
    return tmp;
  } catch (err) {
    await rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

/** Atomically replaces dir/name with data (temp file + rename). */
export async function writeAtomic(dir, name, data, options) {
  const tmp = await writeVerifiedTemp(dir, name, data, options);
  try {
    await renameWithRetry(tmp, path.join(dir, name));
  } catch (err) {
    await rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

function parseState(raw, label) {
  if (!raw) return { state: null, error: null, found: false };
  try {
    const state = JSON.parse(raw.toString('utf8'));
    return { state: state && typeof state === 'object' ? state : null, error: null, found: true };
  } catch (err) {
    return { state: null, error: `${label} is not valid JSON (${err.message})`, found: true };
  }
}

/** Reads the local deploy state: { state, error, found }. */
export async function readState(file) {
  return parseState(await readOptional(file), file);
}

/** Validate before creating any state file, including the provisional rollback checkpoint. */
export function assertNoToken(token, ...values) {
  if (token && values.some(value => typeof value === 'string' && value.includes(token))) {
    throw new Error('Refusing to use metadata containing the access token.');
  }
}

export function assertResourceId(id) {
  if (id != null && (typeof id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id))) {
    throw new Error('Unexpected resource id; expected a short ASCII identifier.');
  }
}

/** Writes the local deploy state (outside the served folder), creating its directory. */
export async function writeState(file, state, token) {
  assertNoToken(token, file, ...Object.values(state));
  assertResourceId(state.resourceId);
  if (state.resourceUrl != null && (!/^[0-9a-f]{10}$/.test(state.version) || state.resourceUrl !== resourceUrlFor(state.version))) {
    throw new Error('Unexpected resource URL; expected the versioned /local path of this card.');
  }
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await writeAtomic(path.dirname(file), path.basename(file), `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
}

/** Removes dir/name if present; true when a file was removed. */
export async function removeIfPresent(dir, name) {
  const file = path.join(dir, name);
  if (!(await statOptional(file))) return false;
  await rm(file, { force: true });
  return true;
}
