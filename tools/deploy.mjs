#!/usr/bin/env node
// Installs a local build in Home Assistant without HACS. See docs/DEPLOY.md.

import { main } from './lib/cli.mjs';

const verifyAttempts = Number.parseInt(process.env.MASSHA_VERIFY_ATTEMPTS ?? '', 10);
const verifyDelayMs = Number.parseInt(process.env.MASSHA_VERIFY_DELAY_MS ?? '', 10);

const code = await main({
  argv: process.argv.slice(2),
  env: process.env,
  stdout: process.stdout,
  stderr: process.stderr,
  deps: {
    verifyAttempts: verifyAttempts > 0 ? verifyAttempts : undefined,
    verifyDelayMs: verifyDelayMs >= 0 ? verifyDelayMs : undefined,
  },
});

process.exitCode = code;
// Do not hang on a half-closed socket; give stdout/stderr time to flush.
setTimeout(() => process.exit(code), 2000).unref();
