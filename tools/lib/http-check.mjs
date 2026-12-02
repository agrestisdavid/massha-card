// HTTP check: fetch the served card file from Home Assistant and compare its
// SHA-256 with the expected one. With a .gz sibling in the target folder, HA
// (aiohttp FileResponse) answers gzip-accepting clients with that file, so the
// check asks once without and once with gzip; fetch decodes the gzip answer.

import { setTimeout as sleep } from 'node:timers/promises';
import { sha256Hex } from './files.mjs';
import { RESOURCE_PATH } from './resources.mjs';

export function cardHttpUrl(haUrl, version) {
  const url = new URL(RESOURCE_PATH, haUrl);
  if (version) url.searchParams.set('v', version);
  return url.toString();
}

/**
 * One GET with timeout. Never throws; returns { status, sha, size, encoding, error }.
 * `acceptEncoding`: "identity" (plain file) or "gzip" (the .gz sibling when HA has one).
 */
export async function fetchSha(url, { fetchImpl = globalThis.fetch, timeoutMs = 15000, acceptEncoding = 'identity' } = {}) {
  try {
    const response = await fetchImpl(url, {
      cache: 'no-store',
      headers: { 'cache-control': 'no-cache', 'accept-encoding': acceptEncoding },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      // Drain the body so the connection can be reused/closed.
      await response.arrayBuffer().catch(() => {});
      return { status: response.status, sha: null, size: null, encoding: null, error: `HTTP ${response.status}` };
    }
    const encoding = response.headers.get('content-encoding');
    const body = Buffer.from(await response.arrayBuffer());
    return { status: response.status, sha: sha256Hex(body), size: body.length, encoding, error: null };
  } catch (err) {
    const timedOut = err && (err.name === 'TimeoutError' || err.name === 'AbortError');
    const cause = err && err.cause && err.cause.code ? ` (${err.cause.code})` : '';
    return {
      status: null,
      sha: null,
      size: null,
      encoding: null,
      error: timedOut ? `timed out after ${timeoutMs} ms` : `request failed${cause}`,
    };
  }
}

/**
 * Checks that <haUrl>/local/massha-card/massha-card.js?v=<version> serves a
 * file with the expected SHA-256, plain and (with `gzip`) for a gzip-accepting
 * browser. Retries a few times because a file written over SMB can take a
 * moment to become visible. `gzipEncoding` reports what HA sent to gzip clients.
 */
export async function verifyServedFile({
  haUrl,
  version,
  expectedSha,
  fetchImpl = globalThis.fetch,
  timeoutMs = 15000,
  attempts = 3,
  delayMs = 1000,
  gzip = false,
}) {
  const url = cardHttpUrl(haUrl, version);
  let last = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    last = await fetchSha(url, { fetchImpl, timeoutMs, acceptEncoding: 'identity' });
    if (last.sha === expectedSha && gzip) {
      const zipped = await fetchSha(url, { fetchImpl, timeoutMs, acceptEncoding: 'gzip' });
      if (zipped.sha === expectedSha) return { ok: true, url, attempt, ...last, gzipEncoding: zipped.encoding };
      last = { ...zipped, error: zipped.error ? `${zipped.error} (gzip)` : null, gzipMismatch: true };
    } else if (last.sha === expectedSha) {
      return { ok: true, url, attempt, ...last, gzipEncoding: null };
    }
    if (attempt < attempts) await sleep(delayMs);
  }
  return { ok: false, url, attempt: attempts, ...last };
}
