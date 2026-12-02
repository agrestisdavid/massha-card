// Deploy, rollback and status flows. All side effects go through `deps`
// (logger, HA connection factory, fetch) so the flows can be tested.
// - The deploy state (version, time, resource id) lives in a local file
//   (options.stateFile), not in the served folder: everything under /local is
//   readable without login. A deploy.json left there by older versions is removed.
// - massha-card.js.gz is kept in step with massha-card.js (HA serves it to
//   gzip-accepting browsers): it is removed before the card file changes and
//   written again afterwards, so it never describes another version.

import { readFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import {
  CARD_FILE,
  assertNoToken,
  assertResourceId,
  GZ_FILE,
  LEGACY_STATE_FILE,
  PREV_FILE,
  gzipCard,
  inspectTarget,
  readState,
  removeIfPresent,
  renameWithRetry,
  sha256Hex,
  versionOf,
  writeAtomic,
  writeState,
  writeVerifiedTemp,
} from './files.mjs';
import {
  RESOURCE_PATH,
  applyResourcePlan,
  describePlan,
  listResources,
  planResource,
  versionFromResourceUrl,
  yamlModeError,
} from './resources.mjs';
import { cardHttpUrl, fetchSha, verifyServedFile } from './http-check.mjs';

export class DeployError extends Error {
  constructor(message, { hint, exitCode = 1 } = {}) {
    super(message);
    this.name = 'DeployError';
    this.hint = hint;
    this.exitCode = exitCode;
  }
}

const ROLLBACK_HINT = 'Run "node tools/deploy.mjs --rollback" to restore the previous version.';

function fsError(action, target, err) {
  const code = err && err.code ? ` (${err.code})` : '';
  return new DeployError(`Cannot ${action} ${target}${code}`, {
    hint: 'Check that the SMB share is reachable and writable from this machine (see docs/DEPLOY.md).',
  });
}

async function inspect(targetDir) {
  try {
    return await inspectTarget(targetDir);
  } catch (err) {
    if (err && err.code === 'ENOTDIR') throw new DeployError(err.message);
    throw fsError('read target directory', path.resolve(targetDir), err);
  }
}

function describeGz(target) {
  if (!target.gz) return 'none';
  if (target.current && target.gz.sha === target.current.sha) return `matches ${CARD_FILE} (${target.gz.size} bytes)`;
  return `STALE, does not match ${CARD_FILE} (${target.gz.size} bytes)`;
}

function describeInstalled(log, target) {
  log.info(`Target:   ${target.dir}`);
  if (!target.exists) {
    log.info(`          missing; parent ${target.parentExists ? 'is readable' : 'NOT found'}`);
    return;
  }
  const show = (label, file) =>
    log.info(`          ${label}: ${file ? `version ${file.version} (${file.size} bytes)` : 'none'}`);
  show(CARD_FILE, target.current);
  show(PREV_FILE, target.previous);
  log.info(`          ${GZ_FILE}: ${describeGz(target)}`);
  if (target.legacyStateFound) {
    log.warn(`${LEGACY_STATE_FILE} in the served folder is readable by anyone under /local; the next deploy or rollback removes it.`);
  }
}

/** Local state, else the legacy deploy.json of the target (older versions). */
async function loadState(options, target) {
  const local = await readState(options.stateFile);
  if (local.state) return { state: local.state, error: null, source: options.stateFile };
  if (target && target.legacyState) return { state: target.legacyState, error: local.error, source: `${LEGACY_STATE_FILE} (legacy)` };
  return { state: null, error: local.error ?? (target ? target.legacyStateError : null), source: null };
}

async function connect(options, deps) {
  const client = await deps.connect({ haUrl: options.haUrl, token: options.token, timeoutMs: options.timeoutMs });
  deps.log.info(`Home Assistant ${client.haVersion ?? '(unknown version)'} at ${options.haUrl}: authenticated`);
  return client;
}

function matchingResources(plan, token) {
  const matching = plan.resource ? [plan.resource, ...plan.duplicates] : [];
  for (const { id, url, type } of matching) {
    assertNoToken(token, id, url, type);
    assertResourceId(id);
  }
  return matching;
}

function checkpointId(options, plan, stored, target) {
  const id = plan.resource?.id ?? stored.state?.resourceId ?? null;
  assertNoToken(options.token, id, target.dir, options.stateFile);
  assertResourceId(id);
  return id;
}

async function loadPlan(client, options, version, deps) {
  const list = await listResources(client);
  const plan = planResource(list, options.haUrl, version);
  const matching = matchingResources(plan, options.token);
  deps.log.info(`Resources: ${plan.total} registered, ${matching.length} for massha-card`);
  for (const item of matching) {
    deps.log.info(`          ${item.id ?? '(no id)'}: ${item.url} (${item.type ?? 'unknown type'})`);
  }
  if (plan.duplicates.length > 0) {
    deps.log.warn(
      `${matching.length} resources point to ${RESOURCE_PATH}; only ${plan.resource.id} is changed. ` +
        'Remove the others in Settings > Dashboards > Resources so the card is not loaded twice.',
    );
  }
  return plan;
}

function nowIso(deps) {
  return (deps.now ? deps.now() : new Date()).toISOString();
}

async function verifyOrFail({ options, deps, version, sha, failureHint }) {
  const check = await verifyServedFile({
    haUrl: options.haUrl,
    version,
    expectedSha: sha,
    fetchImpl: deps.fetchImpl,
    timeoutMs: options.timeoutMs,
    attempts: deps.verifyAttempts ?? 3,
    delayMs: deps.verifyDelayMs ?? 1000,
    gzip: options.gzip,
  });
  if (!check.ok) {
    const got = check.sha ? `SHA-256 ${check.sha}` : check.error;
    const which = check.gzipMismatch ? ' for a gzip-accepting browser' : '';
    throw new DeployError(`HTTP check failed for ${check.url}${which}: expected SHA-256 ${sha}, got ${got}`, {
      hint:
        `${failureHint} If HTTP 404 persists and config/www was created after the last ` +
        'Home Assistant start, restart Home Assistant once so it serves /local.',
    });
  }
  deps.log.info(`HTTP check: ${check.url} -> SHA-256 matches`);
  if (options.gzip) {
    deps.log.info(
      check.gzipEncoding === 'gzip'
        ? `HTTP check: gzip-accepting browsers get ${GZ_FILE} (Content-Encoding: gzip), SHA-256 matches`
        : `HTTP check: Home Assistant served the plain file to a gzip-accepting browser (${GZ_FILE} not used); SHA-256 matches`,
    );
  }
  return check;
}

function summary(deps, { title, version, resource, url }) {
  deps.log.info('');
  deps.log.info(title);
  deps.log.info(`  Version:     ${version}`);
  deps.log.info(`  Resource id: ${resource.id} (${resource.action})`);
  deps.log.info(`  URL:         ${url}`);
  deps.log.info('  Reload open dashboards in every browser/app (hard refresh) to load this version.');
}

function gzPlan(options, target, sha, changing) {
  if (!options.gzip) return target.gz ? `remove ${GZ_FILE} (--no-gzip)` : null;
  if (!changing && target.gz && target.gz.sha === sha) return `keep ${GZ_FILE} (matches)`;
  return `${changing && target.gz ? `remove ${GZ_FILE} first, then ` : ''}write ${GZ_FILE} (gzip of the new ${CARD_FILE})`;
}

/** Brings massha-card.js.gz in line with `data` (or removes it with --no-gzip). */
async function syncGzip(options, target, data, out) {
  if (!options.gzip) {
    if (await removeIfPresent(target.dir, GZ_FILE)) out.info(`Removed ${GZ_FILE} (--no-gzip)`);
    return;
  }
  const sha = sha256Hex(data);
  if (target.gz && target.gz.sha === sha) return;
  const zipped = gzipCard(data);
  await writeAtomic(target.dir, GZ_FILE, zipped);
  out.info(`Wrote ${GZ_FILE} (${zipped.length} bytes, ${Math.round((100 * zipped.length) / data.length)} % of ${CARD_FILE})`);
}

async function removeLegacyState(target, options, out) {
  if (!target.legacyStateFound) return;
  try {
    if (await removeIfPresent(target.dir, LEGACY_STATE_FILE)) {
      out.info(`Removed the public ${LEGACY_STATE_FILE} from ${target.dir}; the state is kept in ${options.stateFile}`);
    }
  } catch (err) {
    out.warn(`Could not remove ${LEGACY_STATE_FILE} from ${target.dir} (${err && err.code ? err.code : err}); delete it by hand.`);
  }
}

/** Deploys options.file into the target directory. Returns the exit code. */
export async function deploy(options, deps) {
  const { log: out } = deps;
  out.info(`massha-card deploy${options.dryRun ? ' (dry run: nothing will be changed)' : ''}`);

  // 1. Source file
  const sourcePath = path.resolve(options.file);
  let data;
  try {
    data = await readFile(sourcePath);
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'EISDIR')) {
      throw new DeployError(`Card file not found: ${sourcePath}`, { hint: 'Run "npm run build" first or pass --file.' });
    }
    throw fsError('read', sourcePath, err);
  }
  if (data.length === 0) throw new DeployError(`Card file is empty: ${sourcePath}`);
  const sha = sha256Hex(data);
  const version = versionOf(sha);
  out.info(`Source:   ${sourcePath}`);
  out.info(`          ${data.length} bytes, SHA-256 ${sha}, version ${version}`);

  // 2. Target directory (read-only so far)
  const target = await inspect(options.targetDir);
  describeInstalled(out, target);
  if (!target.exists && !target.parentExists) {
    throw new DeployError(`Parent directory not found: ${target.parent}`, {
      hint: 'Is the SMB share reachable? The tool only creates the last directory level.',
    });
  }
  const unchangedFile = Boolean(target.current && target.current.sha === sha);
  const stored = await loadState(options, target);
  if (stored.error) out.warn(stored.error);

  // 3. Home Assistant: authenticate and read the resource list before writing anything
  const client = await connect(options, deps);
  try {
    const plan = await loadPlan(client, options, version, deps);
    if (plan.yamlMode) throw yamlModeError(version);
    const resourceId = checkpointId(options, plan, stored, target);

    if (options.dryRun) {
      out.info('Plan:');
      if (!target.exists) out.info(`  - create directory ${target.dir}`);
      if (unchangedFile) {
        out.info(`  - keep ${CARD_FILE} (already version ${version}) and ${PREV_FILE}`);
      } else {
        if (target.current) out.info(`  - save current ${CARD_FILE} (version ${target.current.version}) as ${PREV_FILE}`);
        out.info(`  - write ${CARD_FILE} (version ${version}) via temp file + rename`);
      }
      const gzLine = gzPlan(options, target, sha, !unchangedFile);
      if (gzLine) out.info(`  - ${gzLine}`);
      out.info(`  - write the deploy state to ${options.stateFile} (local, not served)`);
      if (target.legacyStateFound) out.info(`  - remove the public ${LEGACY_STATE_FILE} from the target`);
      out.info(`  - ${describePlan(plan)}`);
      out.info(`  - check ${cardHttpUrl(options.haUrl, version)} returns SHA-256 ${sha}${options.gzip ? ' (plain and gzip)' : ''}`);
      out.info('Dry run finished: nothing was changed.');
      return 0;
    }

    // 4. Files
    if (!target.exists) {
      try {
        await mkdir(target.dir);
      } catch (err) {
        throw fsError('create directory', target.dir, err);
      }
      out.info(`Created ${target.dir}`);
    }
    let previous;
    try {
      if (unchangedFile) {
        out.info(`${CARD_FILE} already holds version ${version}; files kept (${PREV_FILE} unchanged).`);
        previous = target.previous;
      } else {
        // A .gz of the old version must never be served next to the new file.
        if (await removeIfPresent(target.dir, GZ_FILE)) target.gz = null;
        if (target.current) {
          await writeAtomic(target.dir, PREV_FILE, target.current.data);
          out.info(`Saved previous version ${target.current.version} as ${PREV_FILE}`);
        }
        await writeAtomic(target.dir, CARD_FILE, data);
        out.info(`Wrote ${CARD_FILE} (version ${version})`);
        previous = target.current;
      }
      await syncGzip(options, target, data, out);
    } catch (err) {
      throw fsError('write card file in', target.dir, err);
    }
    const state = {
      action: 'deploy',
      targetDir: target.dir,
      version,
      sha256: sha,
      deployedAt: nowIso(deps),
      previousVersion: previous ? previous.version : null,
      previousSha256: previous ? previous.sha : null,
      resourceId,
      resourceUrl: null,
    };
    await writeStateOrFail(options, state);
    await removeLegacyState(target, options, out);

    // 5. Resource
    const undoHint = previous ? ROLLBACK_HINT : 'There is no previous version to roll back to; fix the cause and deploy again.';
    const resource = await applyResource(client, plan, `${CARD_FILE} (version ${version}) is already installed`, undoHint);
    out.info(`Resource: ${describePlan(plan)}`);
    state.resourceId = resource.id;
    state.resourceUrl = resource.url;
    await writeStateOrFail(options, state);
    client.close();

    // 6. HTTP check
    await verifyOrFail({ options, deps, version, sha, failureHint: undoHint });

    // 7. Summary
    summary(deps, { title: 'Deployed massha-card.', version, resource, url: cardHttpUrl(options.haUrl, version) });
    return 0;
  } finally {
    client.close();
  }
}

/** Applies the resource plan; on failure tells the user that the files already changed. */
async function applyResource(client, plan, filesNote, undoHint) {
  try {
    return await applyResourcePlan(client, plan);
  } catch (err) {
    const note = `${filesNote}, but the resource was not changed. ${undoHint}`;
    if (err instanceof Error) {
      err.hint = err.hint ? `${err.hint}\n${note}` : note;
      throw err;
    }
    throw new DeployError(String(err), { hint: note });
  }
}

async function writeStateOrFail({ stateFile: file, token }, state) {
  try {
    await writeState(file, state, token);
  } catch (err) {
    if (!err.code) throw err; // preserve the metadata refusal, without echoing the value
    throw fsError('write the deploy state', file, err);
  }
}

/** Swaps massha-card.js and massha-card.prev.js using verified temp files. */
async function swapFiles(dir, restoreData, currentData) {
  const tmpRestore = await writeVerifiedTemp(dir, CARD_FILE, restoreData);
  let tmpCurrent = null;
  try {
    if (currentData) tmpCurrent = await writeVerifiedTemp(dir, PREV_FILE, currentData);
    await renameWithRetry(tmpRestore, path.join(dir, CARD_FILE));
  } catch (err) {
    await rm(tmpRestore, { force: true }).catch(() => {});
    if (tmpCurrent) await rm(tmpCurrent, { force: true }).catch(() => {});
    throw err;
  }
  if (tmpCurrent) {
    try {
      await renameWithRetry(tmpCurrent, path.join(dir, PREV_FILE));
    } catch (err) {
      await rm(tmpCurrent, { force: true }).catch(() => {});
      throw err;
    }
  }
}

/** Restores massha-card.prev.js. Returns the exit code. */
export async function rollback(options, deps) {
  const { log: out } = deps;
  out.info(`massha-card rollback${options.dryRun ? ' (dry run: nothing will be changed)' : ''}`);
  const target = await inspect(options.targetDir);
  describeInstalled(out, target);
  if (!target.exists) throw new DeployError(`Target directory not found: ${target.dir}`);
  if (!target.previous) {
    throw new DeployError(`No previous version to restore: ${PREV_FILE} is missing in ${target.dir}`);
  }
  const restore = target.previous;
  const current = target.current;
  if (current && current.sha === restore.sha) {
    out.warn(`${PREV_FILE} is identical to ${CARD_FILE} (version ${restore.version}); only the resource is reset.`);
  }
  const stored = await loadState(options, target);
  const state = stored.state && typeof stored.state === 'object' ? stored.state : null;
  if (state && state.previousVersion && state.previousVersion !== restore.version) {
    out.warn(`The deploy state names previous version ${state.previousVersion}, but ${PREV_FILE} is version ${restore.version}; using the file.`);
  }

  const client = await connect(options, deps);
  try {
    const plan = await loadPlan(client, options, restore.version, deps);
    if (plan.yamlMode) throw yamlModeError(restore.version);
    const resourceId = checkpointId(options, plan, stored, target);
    const swapping = !current || current.sha !== restore.sha;

    if (options.dryRun) {
      out.info('Plan:');
      out.info(`  - restore ${PREV_FILE} (version ${restore.version}) as ${CARD_FILE}`);
      if (current) out.info(`  - keep current ${CARD_FILE} (version ${current.version}) as ${PREV_FILE}`);
      const gzLine = gzPlan(options, target, restore.sha, swapping);
      if (gzLine) out.info(`  - ${gzLine}`);
      out.info(`  - write the deploy state to ${options.stateFile} (local, not served)`);
      if (target.legacyStateFound) out.info(`  - remove the public ${LEGACY_STATE_FILE} from the target`);
      out.info(`  - ${describePlan(plan)}`);
      out.info(`  - check ${cardHttpUrl(options.haUrl, restore.version)} returns SHA-256 ${restore.sha}`);
      out.info('Dry run finished: nothing was changed.');
      return 0;
    }

    try {
      if (swapping) {
        if (await removeIfPresent(target.dir, GZ_FILE)) target.gz = null;
        await swapFiles(target.dir, restore.data, current ? current.data : null);
        out.info(`Restored version ${restore.version} as ${CARD_FILE}${current ? `; version ${current.version} is now ${PREV_FILE}` : ''}`);
      }
      await syncGzip(options, target, restore.data, out);
    } catch (err) {
      throw fsError('swap card files in', target.dir, err);
    }
    const newState = {
      action: 'rollback',
      targetDir: target.dir,
      version: restore.version,
      sha256: restore.sha,
      deployedAt: nowIso(deps),
      previousVersion: current ? current.version : null,
      previousSha256: current ? current.sha : null,
      resourceId,
      resourceUrl: null,
    };
    await writeStateOrFail(options, newState);
    await removeLegacyState(target, options, out);

    const resource = await applyResource(
      client,
      plan,
      `${CARD_FILE} was restored to version ${restore.version}`,
      'Run --rollback again to swap the files back.',
    );
    out.info(`Resource: ${describePlan(plan)}`);
    newState.resourceId = resource.id;
    newState.resourceUrl = resource.url;
    await writeStateOrFail(options, newState);
    client.close();

    await verifyOrFail({
      options,
      deps,
      version: restore.version,
      sha: restore.sha,
      failureHint: 'The rollback files and resource are in place; check the Home Assistant HTTP access.',
    });
    summary(deps, {
      title: 'Rolled back massha-card.',
      version: restore.version,
      resource,
      url: cardHttpUrl(options.haUrl, restore.version),
    });
    return 0;
  } finally {
    client.close();
  }
}

/** Read-only status report. Returns 0 if everything is consistent, else 1. */
export async function status(options, deps) {
  const { log: out } = deps;
  const problems = [];
  out.info('massha-card status (read-only)');

  let target = null;
  try {
    target = await inspect(options.targetDir);
    describeInstalled(out, target);
    if (!target.exists) problems.push(`target directory ${target.dir} does not exist`);
    else if (!target.current) problems.push(`${CARD_FILE} is missing in the target directory`);
    if (target.gz && target.current && target.gz.sha !== target.current.sha) {
      problems.push(`${GZ_FILE} does not match ${CARD_FILE}: gzip-accepting browsers would get another version (deploy again)`);
    }
  } catch (err) {
    problems.push(err.message);
  }
  const stored = await loadState(options, target);
  if (stored.state) {
    const s = stored.state;
    out.info(
      `Deploy state (${stored.source}): ${s.action ?? 'deploy'} of version ${s.version ?? '?'} at ${s.deployedAt ?? '?'}, ` +
        `previous ${s.previousVersion ?? 'none'}, resource ${s.resourceId ?? 'unknown'}`,
    );
    if (target && target.current && s.version && s.version !== target.current.version) {
      problems.push(`the deploy state says version ${s.version}, but ${CARD_FILE} is version ${target.current.version}`);
    }
  } else {
    out.info(`Deploy state: none in ${options.stateFile} (deployed from another machine?)`);
  }
  if (stored.error) problems.push(stored.error);
  const fileVersion = target && target.current ? target.current.version : null;

  let client = null;
  try {
    client = await connect(options, deps);
    const list = await listResources(client);
    const plan = planResource(list, options.haUrl, fileVersion ?? 'unknown');
    const matching = matchingResources(plan, options.token);
    out.info(`Resources: ${plan.total} registered, ${matching.length} for massha-card${plan.yamlMode ? ' (YAML mode)' : ''}`);
    for (const item of matching) {
      out.info(`          ${item.id ?? '(no id)'}: ${item.url} (${item.type ?? 'unknown type'})`);
    }
    if (matching.length === 0) problems.push(`no Lovelace resource points to ${RESOURCE_PATH}`);
    if (matching.length > 1) problems.push(`${matching.length} resources point to ${RESOURCE_PATH} (card would load twice)`);
    if (plan.resource && fileVersion) {
      const resVersion = versionFromResourceUrl(plan.resource.url);
      if (resVersion !== fileVersion) {
        problems.push(`resource version ${resVersion ?? '(none)'} differs from file version ${fileVersion}`);
      }
      if (plan.resource.type !== 'module') problems.push(`resource type is ${plan.resource.type}, expected module`);
    }
  } catch (err) {
    problems.push(err.message);
  } finally {
    if (client) client.close();
  }

  if (target && target.current) {
    const url = cardHttpUrl(options.haUrl, target.current.version);
    for (const acceptEncoding of target.gz ? ['identity', 'gzip'] : ['identity']) {
      const check = await fetchSha(url, { fetchImpl: deps.fetchImpl, timeoutMs: options.timeoutMs, acceptEncoding });
      const label = acceptEncoding === 'gzip' ? ` (gzip${check.encoding === 'gzip' ? `, ${GZ_FILE} served` : ', plain file served'})` : '';
      if (check.sha === target.current.sha) {
        out.info(`HTTP check: ${url}${label} -> SHA-256 matches`);
      } else {
        const got = check.sha ? `SHA-256 ${check.sha}` : check.error;
        out.info(`HTTP check: ${url}${label} -> ${got}`);
        problems.push(`HTTP check failed${label} (${got})`);
      }
    }
  }

  out.info('');
  if (problems.length === 0) {
    out.info('Status: OK');
    return 0;
  }
  out.info(`Status: ${problems.length} problem(s)`);
  for (const problem of problems) out.info(`  - ${problem}`);
  return 1;
}
