// CLI wiring for tools/deploy.mjs: argument parsing, token handling,
// redacted output and exit codes.

import { HELP_TEXT, UsageError, insecureTokenWarning, parseCliArgs } from './args.mjs';
import { deploy, rollback, status } from './deploy-core.mjs';
import { connectHa } from './ha-ws.mjs';
import { createScrubber } from './redact.mjs';

export const EXIT_OK = 0;
export const EXIT_ERROR = 1;
export const EXIT_USAGE = 2;

export function createLogger({ stdout, stderr, redact }) {
  return {
    info: (message = '') => stdout.write(`${redact(message)}\n`),
    warn: (message) => stderr.write(`${redact(`Warning: ${message}`)}\n`),
    error: (message) => stderr.write(`${redact(`Error: ${message}`)}\n`),
    hint: (message) => stderr.write(`${redact(`Hint: ${message}`)}\n`),
  };
}

const MODES = { deploy, rollback, status };

/**
 * Runs the tool and resolves with the exit code.
 * `deps` may override connect/fetchImpl/now/verifyAttempts/verifyDelayMs (tests).
 */
export async function main({ argv, env, stdout, stderr, deps = {} }) {
  const rawToken = typeof env.HOMEASSISTANT_TOKEN === 'string' ? env.HOMEASSISTANT_TOKEN : '';
  const token = rawToken.trim();
  const redact = createScrubber([rawToken, token]);
  const log = createLogger({ stdout, stderr, redact });

  let options;
  try {
    options = parseCliArgs(argv, env);
  } catch (err) {
    if (err instanceof UsageError) {
      log.error(err.message);
      log.error('Run "node tools/deploy.mjs --help" for usage.');
      return EXIT_USAGE;
    }
    throw err;
  }
  if (options.mode === 'help') {
    stdout.write(redact(HELP_TEXT));
    return EXIT_OK;
  }
  if (token === '') {
    log.error('HOMEASSISTANT_TOKEN is not set.');
    log.error('Create a long-lived access token (HA profile > Security) for an admin user and export it.');
    return EXIT_USAGE;
  }
  const insecure = insecureTokenWarning(options.haUrl);
  if (insecure) log.warn(insecure);

  const runDeps = {
    log,
    connect: deps.connect ?? ((opts) => connectHa(opts)),
    fetchImpl: deps.fetchImpl ?? globalThis.fetch,
    now: deps.now,
    verifyAttempts: deps.verifyAttempts,
    verifyDelayMs: deps.verifyDelayMs,
  };
  try {
    return await MODES[options.mode]({ ...options, token }, runDeps);
  } catch (err) {
    log.error(err && err.message ? err.message : String(err));
    if (err && err.hint) log.hint(err.hint);
    return err && Number.isInteger(err.exitCode) ? err.exitCode : EXIT_ERROR;
  }
}
