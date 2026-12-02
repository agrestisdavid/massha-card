// Command line parsing for tools/deploy.mjs.
// Target directory and Home Assistant URL have no built-in defaults (they are private): they
// come from the flags, the environment or a git-ignored deploy.config.json (see
// deploy.config.example.json), in this order.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CONFIG_FILE = 'deploy.config.json';

export const DEFAULTS = Object.freeze({
  file: 'dist/massha-card.js',
  config: path.join(REPO_ROOT, CONFIG_FILE),
  timeoutMs: 15000,
});

/** Keys allowed in deploy.config.json. */
const CONFIG_KEYS = new Set(['targetDir', 'haUrl']);

export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

export const HELP_TEXT = `Usage: node tools/deploy.mjs [options]

Installs dist/massha-card.js into Home Assistant without HACS:
copies it to <config>/www/massha-card/ (SMB), points the Lovelace resource
/local/massha-card/massha-card.js?v=<version> at it and checks it over HTTP.

Modes (default: deploy):
  --dry-run            Read everything and show what would happen; change nothing.
  --rollback           Restore massha-card.prev.js and point the resource at it.
                       Combine with --dry-run to preview.
  --status             Show installed versions, resource entry and HTTP check (read-only).
  -h, --help           Show this help.

Options:
  --file <path>        Card file to deploy (default: ${DEFAULTS.file}).
  --target-dir <dir>   Target directory, e.g. //homeassistant.local/config/www/massha-card
                       (env MASSHA_TARGET_DIR, or "targetDir" in the config file).
  --ha-url <url>       Home Assistant URL, e.g. https://homeassistant.example
                       (env MASSHA_HA_URL, or "haUrl" in the config file).
  --config <file>      Config file (env MASSHA_DEPLOY_CONFIG, default: ${CONFIG_FILE} in the
                       repository; git-ignored, see deploy.config.example.json). "none" skips it.
  --no-gzip            Do not write massha-card.js.gz (and remove an existing one).
  --timeout <ms>       Timeout for WebSocket and HTTP steps (default: ${DEFAULTS.timeoutMs}).

Environment:
  HOMEASSISTANT_TOKEN  Long-lived access token of an administrator (required).
                       It is never printed. Over http:// (not https://) it travels
                       unencrypted; the tool warns unless the host is this machine.
  MASSHA_STATE_DIR     Where the local deploy state is kept (default: the user's
                       local app data / state directory).

Exit codes: 0 success, 1 error, 2 usage error.
`;

export function envValue(env, name) {
  const value = env[name];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/**
 * Reads deploy.config.json: { "targetDir"?: string, "haUrl"?: string }. A missing file is an
 * empty config; invalid JSON or unknown keys are usage errors.
 */
export function loadDeployConfig(file) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return {};
    throw new UsageError(`Cannot read ${file} (${err && err.code ? err.code : err})`);
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new UsageError(`${file} is not valid JSON (${err.message})`);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new UsageError(`${file} must contain a JSON object`);
  const config = {};
  for (const [key, value] of Object.entries(data)) {
    if (key.startsWith('$') || key.startsWith('_')) continue; // comments such as "$comment"
    if (!CONFIG_KEYS.has(key)) throw new UsageError(`${file}: unknown key "${key}" (allowed: ${[...CONFIG_KEYS].join(', ')})`);
    if (typeof value !== 'string' || value.trim() === '') throw new UsageError(`${file}: "${key}" must be a non-empty string`);
    config[key] = value.trim();
  }
  return config;
}

/** Shared config selection for deploy and the live preview. */
export function deployConfigFile(explicit, env) {
  const option = explicit ?? envValue(env, 'MASSHA_DEPLOY_CONFIG') ?? DEFAULTS.config;
  return option === 'none' ? null : path.resolve(option);
}

export function normalizeHaUrl(raw) {
  try {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error();
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    throw new UsageError('--ha-url must be an http(s) URL without credentials, e.g. https://homeassistant.example');
  }
}

/** Directory of the local deploy state (outside the served www folder). */
export function stateDir(env = {}, platform = process.platform, home = os.homedir()) {
  const explicit = envValue(env, 'MASSHA_STATE_DIR');
  if (explicit) return path.resolve(explicit);
  if (platform === 'win32') return path.join(envValue(env, 'LOCALAPPDATA') ?? path.join(home, 'AppData', 'Local'), 'massha-card');
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'massha-card');
  return path.join(envValue(env, 'XDG_STATE_HOME') ?? path.join(home, '.local', 'state'), 'massha-card');
}

/** State file for one target directory: deploy-<hash of the resolved path>.json. */
export function statePath(dir, targetDir) {
  const key = createHash('sha256').update(path.resolve(targetDir)).digest('hex').slice(0, 16);
  return path.join(dir, `deploy-${key}.json`);
}

/**
 * Parses argv (without node and script path). Throws UsageError.
 * `readConfig(file)` loads the config file (tests pass a stub).
 */
export function parseCliArgs(argv, env = {}, readConfig = loadDeployConfig) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      strict: true,
      allowPositionals: false,
      options: {
        file: { type: 'string' },
        'target-dir': { type: 'string' },
        'ha-url': { type: 'string' },
        config: { type: 'string' },
        'no-gzip': { type: 'boolean' },
        timeout: { type: 'string' },
        'dry-run': { type: 'boolean' },
        rollback: { type: 'boolean' },
        status: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (err) {
    throw new UsageError(err.message);
  }
  const v = parsed.values;
  if (v.help) return { mode: 'help' };

  if (v.rollback && v.status) throw new UsageError('--rollback and --status cannot be combined');
  const mode = v.status ? 'status' : v.rollback ? 'rollback' : 'deploy';
  if (v.file !== undefined && mode !== 'deploy') {
    throw new UsageError(`--file cannot be used with --${mode}`);
  }

  const configFile = deployConfigFile(v.config, env);
  const config = configFile ? readConfig(configFile) : {};

  const file = v.file ?? DEFAULTS.file;
  const targetDir = v['target-dir'] ?? envValue(env, 'MASSHA_TARGET_DIR') ?? config.targetDir;
  const haUrlRaw = v['ha-url'] ?? envValue(env, 'MASSHA_HA_URL') ?? config.haUrl;
  for (const [name, value] of [['--file', file], ['--target-dir', targetDir]]) {
    if (value !== undefined && value.trim() === '') throw new UsageError(`${name} must not be empty`);
  }
  const source = `${configFile ?? CONFIG_FILE} (see deploy.config.example.json)`;
  if (targetDir === undefined) {
    throw new UsageError(`No target directory: pass --target-dir, set MASSHA_TARGET_DIR or add "targetDir" to ${source}.`);
  }
  if (haUrlRaw === undefined) {
    throw new UsageError(`No Home Assistant URL: pass --ha-url, set MASSHA_HA_URL or add "haUrl" to ${source}.`);
  }

  const haUrl = normalizeHaUrl(haUrlRaw);

  let timeoutMs = DEFAULTS.timeoutMs;
  if (v.timeout !== undefined) {
    if (!/^\d+$/.test(v.timeout) || Number(v.timeout) < 1) {
      throw new UsageError('--timeout must be a positive number of milliseconds');
    }
    timeoutMs = Number(v.timeout);
  }

  return {
    mode,
    dryRun: Boolean(v['dry-run']),
    file,
    targetDir,
    haUrl,
    timeoutMs,
    gzip: !v['no-gzip'],
    configFile,
    stateFile: statePath(stateDir(env), targetDir),
  };
}

/** Loopback hosts: the token never leaves this machine. */
export function isLoopbackHost(hostname) {
  if (typeof hostname !== 'string') return false;
  return hostname.toLowerCase() === 'localhost' || hostname === '::1' || hostname === '[::1]' ||
    (isIP(hostname) === 4 && hostname.startsWith('127.'));
}

/** Private LAN hosts (RFC 1918, link-local, ULA, .local/.lan/.home names). */
export function isLanHost(hostname) {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (/^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || /^169\.254\./.test(host)) return true;
  if (/^f[cd][0-9a-f]{2}:/.test(host) || /^fe80:/.test(host)) return true;
  return /\.(local|lan|home|internal|home\.arpa)$/.test(host) || (!host.includes('.') && !host.includes(':'));
}

/**
 * Warning text when the token would travel unencrypted (http:// to another machine), else
 * undefined.
 */
export function insecureTokenWarning(haUrl) {
  const url = new URL(haUrl);
  if (url.protocol !== 'http:' || isLoopbackHost(url.hostname)) return undefined;
  const where = isLanHost(url.hostname) ? `the LAN address ${url.host}` : `${url.host}`;
  return (
    `The access token goes unencrypted over http:// (ws://) to ${where}. ` +
    'Anyone who can read this network traffic gets admin access to Home Assistant. ' +
    'Prefer an https:// URL, or run the tool where the connection is trusted.'
  );
}
