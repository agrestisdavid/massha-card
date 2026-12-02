// Lovelace resource handling for the deploy tool: find the massha-card
// resource, plan the change and apply it via the HA WebSocket API.

export const RESOURCE_PATH = '/local/massha-card/massha-card.js';
export const RESOURCE_TYPE = 'module';

export class ResourceError extends Error {
  constructor(message, { code, hint } = {}) {
    super(message);
    this.name = 'ResourceError';
    this.code = code;
    this.hint = hint;
  }
}

export function resourceUrlFor(version) {
  return `${RESOURCE_PATH}?v=${version}`;
}

function safeDecode(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** True if a resource URL points to the massha-card file (query ignored). */
export function isCardResourceUrl(url, haUrl) {
  if (typeof url !== 'string' || url.length === 0) return false;
  let parsed;
  let base;
  try {
    base = new URL(haUrl);
    parsed = new URL(url, base);
  } catch {
    return false;
  }
  if (parsed.origin !== base.origin) return false;
  return safeDecode(parsed.pathname) === RESOURCE_PATH;
}

export function versionFromResourceUrl(url) {
  try {
    return new URL(url, 'http://placeholder.invalid').searchParams.get('v');
  } catch {
    return null;
  }
}

export async function listResources(client) {
  const result = await client.call('lovelace/resources');
  if (!Array.isArray(result)) {
    throw new ResourceError('Unexpected answer to "lovelace/resources" (expected a list)', { code: 'invalid_result' });
  }
  return result;
}

/**
 * Decides what to do with the resource list for a given version.
 * Storage-mode resources always carry an `id`; YAML-mode resources do not.
 */
export function planResource(list, haUrl, version) {
  const url = resourceUrlFor(version);
  const matches = list.filter((item) => item && isCardResourceUrl(item.url, haUrl));
  const yamlMode = list.some((item) => item && (item.id === undefined || item.id === null));
  const [primary, ...duplicates] = matches;
  let action;
  if (!primary) action = 'create';
  else if (primary.url === url && primary.type === RESOURCE_TYPE) action = 'none';
  else action = 'update';
  return { action, url, version, resource: primary ?? null, duplicates, yamlMode, total: list.length };
}

export function yamlModeError(version) {
  return new ResourceError(
    'Lovelace resources are managed in YAML mode, so they cannot be changed over the WebSocket API.',
    {
      code: 'yaml_mode',
      hint:
        'Add the resource to the "lovelace: resources:" section of configuration.yaml and reload resources, ' +
        `or switch the resource mode to storage (UI):\n  - url: ${resourceUrlFor(version)}\n    type: ${RESOURCE_TYPE}`,
    },
  );
}

function mapWriteError(err, version) {
  if (err && err.code === 'unknown_command') return yamlModeError(version);
  if (err && err.code === 'unauthorized') {
    return new ResourceError('Home Assistant refused the resource change: the token user is not an administrator.', {
      code: 'unauthorized',
      hint: 'Create the long-lived access token with an administrator account.',
    });
  }
  return err;
}

/** Applies a plan from planResource(). Returns { action, id, url }. */
export async function applyResourcePlan(client, plan) {
  if (plan.yamlMode) throw yamlModeError(plan.version);
  try {
    if (plan.action === 'none') {
      return { action: 'unchanged', id: plan.resource.id, url: plan.url };
    }
    if (plan.action === 'update') {
      const result = await client.call('lovelace/resources/update', {
        resource_id: plan.resource.id,
        res_type: RESOURCE_TYPE,
        url: plan.url,
      });
      return { action: 'updated', id: (result && result.id) || plan.resource.id, url: (result && result.url) || plan.url };
    }
    const result = await client.call('lovelace/resources/create', {
      res_type: RESOURCE_TYPE,
      url: plan.url,
    });
    if (!result || !result.id) {
      throw new ResourceError('Home Assistant did not return an id for the new resource', { code: 'invalid_result' });
    }
    return { action: 'created', id: result.id, url: result.url || plan.url };
  } catch (err) {
    throw mapWriteError(err, plan.version);
  }
}

export function describePlan(plan) {
  if (plan.action === 'create') return `create resource ${plan.url} (type ${RESOURCE_TYPE})`;
  if (plan.action === 'update') return `update resource ${plan.resource.id}: ${plan.resource.url} -> ${plan.url}`;
  return `keep resource ${plan.resource.id} (already ${plan.url})`;
}
