// Runs tools/deploy.mjs as a child process with a controlled environment.

import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { statePath } from '../../../tools/lib/args.mjs';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const DEPLOY_SCRIPT = path.join(REPO_ROOT, 'tools', 'deploy.mjs');

/** Local deploy state of the child processes (never the developer's real one). */
export const STATE_DIR = mkdtempSync(path.join(os.tmpdir(), 'massha-deploy-state-'));
process.on('exit', () => rmSync(STATE_DIR, { recursive: true, force: true }));

/** State file the CLI writes for a target directory. */
export function statePathFor(targetDir) {
  return statePath(STATE_DIR, targetDir);
}

/** Distinctive fake token; tests assert it never shows up in any output. */
export const SECRET_TOKEN = 'test-token-7f3a9c1e5b2d8046-must-never-be-printed';

/** Every output produced by runCli in this process, for the global token check. */
export const allOutputs = [];

/**
 * Runs the CLI asynchronously (the fake HA lives in this process, so a
 * synchronous spawn would deadlock). Never inherits real HA settings.
 */
export function runCli(args, { token = SECRET_TOKEN, env = {}, cwd = REPO_ROOT, timeoutMs = 30000 } = {}) {
  const childEnv = { ...process.env };
  delete childEnv.HOMEASSISTANT_TOKEN;
  delete childEnv.MASSHA_TARGET_DIR;
  delete childEnv.MASSHA_HA_URL;
  // Never read the developer's deploy.config.json or write into their state directory.
  childEnv.MASSHA_DEPLOY_CONFIG = 'none';
  childEnv.MASSHA_STATE_DIR = STATE_DIR;
  childEnv.MASSHA_VERIFY_ATTEMPTS = '1';
  childEnv.MASSHA_VERIFY_DELAY_MS = '0';
  if (token !== null) childEnv.HOMEASSISTANT_TOKEN = token;
  Object.assign(childEnv, env);
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [DEPLOY_SCRIPT, ...args],
      { cwd, env: childEnv, timeout: timeoutMs, windowsHide: true },
      (error, stdout, stderr) => {
        const code = error ? (typeof error.code === 'number' ? error.code : -1) : 0;
        const run = { code, stdout: String(stdout), stderr: String(stderr), args };
        allOutputs.push(run);
        resolve(run);
      },
    );
  });
}

/** Creates a temp sandbox: <root>/www (served as /local), <root>/www/massha-card target. */
export async function makeSandbox() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'massha-deploy-test-'));
  const wwwDir = path.join(root, 'www');
  const targetDir = path.join(wwwDir, 'massha-card');
  const buildDir = path.join(root, 'build');
  await mkdir(wwwDir);
  await mkdir(buildDir);
  let counter = 0;
  return {
    root,
    wwwDir,
    targetDir,
    /** Writes a fake build file and returns its path. */
    async writeBuild(content) {
      counter += 1;
      const file = path.join(buildDir, `card-${counter}.js`);
      await writeFile(file, content);
      return file;
    },
    async cleanup() {
      await rm(root, { recursive: true, force: true });
    },
  };
}
