// Tests for tools/lib/resources.mjs with an injected fake client.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RESOURCE_PATH,
  ResourceError,
  applyResourcePlan,
  isCardResourceUrl,
  listResources,
  planResource,
  resourceUrlFor,
  versionFromResourceUrl,
} from '../../tools/lib/resources.mjs';
import { HaWsError } from '../../tools/lib/ha-ws.mjs';

const HA = 'http://ha.example.test:8123';

function fakeClient(handler) {
  const calls = [];
  return {
    calls,
    async call(type, payload = {}) {
      calls.push({ type, ...payload });
      return handler(type, payload);
    },
  };
}

describe('resource matching', () => {
  test('matches the card path regardless of query', () => {
    assert.ok(isCardResourceUrl(RESOURCE_PATH, HA));
    assert.ok(isCardResourceUrl(`${RESOURCE_PATH}?v=abc`, HA));
    assert.ok(isCardResourceUrl(`${RESOURCE_PATH}?hacstag=1&v=abc`, HA));
    assert.ok(isCardResourceUrl(`${HA}${RESOURCE_PATH}?v=1`, HA));
  });
  test('ignores other paths and other origins', () => {
    assert.ok(!isCardResourceUrl('/local/massha-card/massha-card.prev.js', HA));
    assert.ok(!isCardResourceUrl('/hacsfiles/massha-card/massha-card.js', HA));
    assert.ok(!isCardResourceUrl(`https://cdn.example.test${RESOURCE_PATH}`, HA));
    assert.ok(!isCardResourceUrl(undefined, HA));
  });
  test('reads the version from the query', () => {
    assert.equal(versionFromResourceUrl(`${RESOURCE_PATH}?v=0123456789`), '0123456789');
    assert.equal(versionFromResourceUrl(RESOURCE_PATH), null);
    assert.equal(resourceUrlFor('abc'), `${RESOURCE_PATH}?v=abc`);
  });
});

describe('planResource', () => {
  test('create when no resource matches', () => {
    const plan = planResource([{ id: '1', type: 'module', url: '/local/other.js' }], HA, 'v1');
    assert.equal(plan.action, 'create');
    assert.equal(plan.url, `${RESOURCE_PATH}?v=v1`);
    assert.equal(plan.yamlMode, false);
  });
  test('update when the version or type differs', () => {
    assert.equal(planResource([{ id: '1', type: 'module', url: `${RESOURCE_PATH}?v=v0` }], HA, 'v1').action, 'update');
    assert.equal(planResource([{ id: '1', type: 'js', url: `${RESOURCE_PATH}?v=v1` }], HA, 'v1').action, 'update');
  });
  test('none when already correct', () => {
    assert.equal(planResource([{ id: '1', type: 'module', url: `${RESOURCE_PATH}?v=v1` }], HA, 'v1').action, 'none');
  });
  test('reports duplicates and YAML mode', () => {
    const plan = planResource(
      [
        { id: '1', type: 'module', url: `${RESOURCE_PATH}?v=a` },
        { id: '2', type: 'module', url: `${RESOURCE_PATH}?v=b` },
      ],
      HA,
      'v1',
    );
    assert.equal(plan.resource.id, '1');
    assert.deepEqual(plan.duplicates.map((d) => d.id), ['2']);
    assert.equal(planResource([{ type: 'module', url: '/local/x.js' }], HA, 'v1').yamlMode, true);
  });
});

describe('applyResourcePlan', () => {
  test('updates the matching resource', async () => {
    const client = fakeClient((type, p) => ({ id: p.resource_id, type: p.res_type, url: p.url }));
    const plan = planResource([{ id: 'r1', type: 'module', url: `${RESOURCE_PATH}?v=old` }], HA, 'new');
    const result = await applyResourcePlan(client, plan);
    assert.deepEqual(result, { action: 'updated', id: 'r1', url: `${RESOURCE_PATH}?v=new` });
    assert.deepEqual(client.calls, [
      { type: 'lovelace/resources/update', resource_id: 'r1', res_type: 'module', url: `${RESOURCE_PATH}?v=new` },
    ]);
  });

  test('creates a module resource', async () => {
    const client = fakeClient((type, p) => ({ id: 'new-id', type: p.res_type, url: p.url }));
    const result = await applyResourcePlan(client, planResource([], HA, 'v1'));
    assert.deepEqual(result, { action: 'created', id: 'new-id', url: `${RESOURCE_PATH}?v=v1` });
    assert.deepEqual(client.calls, [{ type: 'lovelace/resources/create', res_type: 'module', url: `${RESOURCE_PATH}?v=v1` }]);
  });

  test('does nothing when the resource is already correct', async () => {
    const client = fakeClient(() => assert.fail('no call expected'));
    const plan = planResource([{ id: 'r1', type: 'module', url: `${RESOURCE_PATH}?v=v1` }], HA, 'v1');
    assert.deepEqual(await applyResourcePlan(client, plan), { action: 'unchanged', id: 'r1', url: `${RESOURCE_PATH}?v=v1` });
    assert.equal(client.calls.length, 0);
  });

  test('YAML mode: refuses before calling, or maps unknown_command', async () => {
    const yamlPlan = planResource([{ type: 'module', url: '/local/x.js' }], HA, 'v1');
    const silent = fakeClient(() => assert.fail('no call expected'));
    await assert.rejects(applyResourcePlan(silent, yamlPlan), (err) => err instanceof ResourceError && err.code === 'yaml_mode');

    const rejecting = fakeClient(() => {
      throw new HaWsError('Unknown command.', 'unknown_command');
    });
    await assert.rejects(applyResourcePlan(rejecting, planResource([], HA, 'v1')), (err) => {
      assert.equal(err.code, 'yaml_mode');
      assert.match(err.hint, /type: module/);
      assert.match(err.hint, /\?v=v1/);
      return true;
    });
  });

  test('maps unauthorized and passes other errors through', async () => {
    const unauthorized = fakeClient(() => {
      throw new HaWsError('Unauthorized', 'unauthorized');
    });
    await assert.rejects(applyResourcePlan(unauthorized, planResource([], HA, 'v1')), /not an administrator/);
    const other = fakeClient(() => {
      throw new HaWsError('boom', 'home_assistant_error');
    });
    await assert.rejects(applyResourcePlan(other, planResource([], HA, 'v1')), /boom/);
  });

  test('listResources rejects a non-list answer', async () => {
    await assert.rejects(listResources(fakeClient(() => ({}))), ResourceError);
    assert.deepEqual(await listResources(fakeClient(() => [])), []);
  });
});
