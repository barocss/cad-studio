/**
 * Security regression tests for barocss/cad-studio#307:
 * 1. Non-official V3 plugins (`adaptLoadedThirdPartyPluginToV3` & `registerLocalDevPluginV3`)
 *    cannot bypass their top-level channel ceiling by declaring `channel: 'stable'` on
 *    individual `contributes.{nodes,actions,views,kernelOps}` entries.
 * 2. Third-party V3 plugins adapted via `adaptLoadedThirdPartyPluginToV3` enforce `brep:write`
 *    via `StudioCapabilityEnforcer` across `kernelOps[].execute`, `actions[].execute`,
 *    `nodes[].evaluate`, and `nodes[].inverseSolve` (throwing `PLUGIN_CAPABILITY_DENIED` for
 *    `brep:read`-only plugins).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  defineCadPluginV3,
  PLUGIN_SPI_V3_VERSION,
  type CadPluginV3,
} from '@barocss/cad/plugin';
import {
  adaptLoadedThirdPartyPluginToV3,
  capContributionChannels,
  createStudioCapabilityEnforcer,
  PluginCapabilityDeniedError,
  type MarketplaceEntryLike,
} from '../src/plugins/pluginAutoResolveAndCapabilities';
import {
  getStudioPluginChannels,
  registerLocalDevPluginV3,
  setStudioPluginChannels,
  studioPluginHostV3,
  unregisterLocalDevPluginV3,
} from '../src/plugins/studioPluginHostV3';

function assertWriteDenied(fn: () => unknown, label: string): void {
  assert.throws(
    fn,
    (err: unknown) => {
      assert.ok(err instanceof PluginCapabilityDeniedError, `${label}: expected PluginCapabilityDeniedError, got ${String(err)}`);
      assert.equal(err.code, 'PLUGIN_CAPABILITY_DENIED');
      assert.equal(err.capability, 'brep:write');
      return true;
    },
    label,
  );
}

function makeCommunityEntry(id: string, permissions: readonly string[]): MarketplaceEntryLike {
  return {
    id,
    name: 'Community V3 Test',
    version: '1.0.0',
    author: 'Community',
    description: 'Security test plugin',
    kind: 'acme:widget',
    permissions,
    trust: 'community',
  };
}

test('#307 capContributionChannels demotes stable/forged sub-entry channels for non-official plugins while preserving stricter channels', () => {
  const raw: CadPluginV3['contributes'] = {
    actions: [
      { id: 'act.stable', label: 'Stable Act', entities: ['body'], channel: 'stable' },
      { id: 'act.exp', label: 'Exp Act', entities: ['body'], channel: 'experimental' },
      { id: 'act.inherit', label: 'Inherit Act', entities: ['body'] },
    ],
    views: [
      { id: 'view.stable', slot: 'dock', label: 'Stable View', channel: 'stable', load: async () => null },
      { id: 'view.forged', slot: 'dock', label: 'Forged View', channel: 'STABLE' as never, load: async () => null },
    ],
    kernelOps: [
      { id: 'kop.stable', op: 'fillet', channel: 'stable', execute: x => x },
      { id: 'kop.lab', op: 'boolean', channel: 'lab', execute: x => x },
    ],
  };

  const expCapped = capContributionChannels(raw, 'experimental');
  assert.equal(expCapped.actions?.[0].channel, 'experimental');
  assert.equal(expCapped.actions?.[1].channel, 'experimental');
  assert.equal(expCapped.actions?.[2].channel, undefined);
  assert.equal(expCapped.views?.[0].channel, 'experimental');
  assert.equal(expCapped.views?.[1].channel, 'experimental');
  assert.equal(expCapped.kernelOps?.[0].channel, 'experimental');
  assert.equal(expCapped.kernelOps?.[1].channel, 'experimental');

  const labCapped = capContributionChannels(raw, 'lab');
  assert.equal(labCapped.actions?.[0].channel, 'lab');
  assert.equal(labCapped.actions?.[1].channel, 'experimental', 'stricter experimental channel must not be relaxed to lab');
  assert.equal(labCapped.views?.[0].channel, 'lab');
  assert.equal(labCapped.views?.[1].channel, 'lab');
  assert.equal(labCapped.kernelOps?.[0].channel, 'lab');
  assert.equal(labCapped.kernelOps?.[1].channel, 'lab');

  // Official stable ceiling leaves contributions untouched
  assert.equal(capContributionChannels(raw, 'stable'), raw);
});

test('#307 adaptLoadedThirdPartyPluginToV3 caps sub-entry channels and enforces brep:write on kernelOps, actions, evaluate, and inverseSolve', () => {
  let kernelOpCalls = 0;
  let actionCalls = 0;
  let evalCalls = 0;
  let inverseCalls = 0;

  const rawV3 = defineCadPluginV3({
    apiVersion: PLUGIN_SPI_V3_VERSION,
    id: 'com.acme.readonly-v3',
    name: 'Acme Read-Only V3',
    version: '1.0.0',
    channel: 'experimental',
    contributes: {
      nodes: [
        {
          kind: 'acme:widget',
          category: 'solid',
          isBodyRoot: true,
          evaluate: () => {
            evalCalls += 1;
            return null as never;
          },
          inverseSolve: () => {
            inverseCalls += 1;
            return { ok: true };
          },
        },
      ],
      actions: [
        {
          id: 'acme.run',
          label: 'Run Acme',
          entities: ['body'],
          channel: 'stable',
          execute: () => {
            actionCalls += 1;
            return 'mutated';
          },
        },
      ],
      views: [
        {
          id: 'acme.panel',
          slot: 'dock',
          label: 'Acme Panel',
          channel: 'stable',
          load: async () => ({ default: () => null }),
        },
      ],
      kernelOps: [
        {
          id: 'acme.fillet.exp',
          op: 'fillet',
          channel: 'stable',
          corpusCertified: true,
          execute: input => {
            kernelOpCalls += 1;
            return input;
          },
        },
      ],
    },
  });

  // 1. brep:read-only third-party V3 plugin: sub-channels demoted + ALL execution entry points denied
  const readOnlyEnforcer = createStudioCapabilityEnforcer('com.acme.readonly-v3', ['brep:read']);
  const readOnlyAdapted = adaptLoadedThirdPartyPluginToV3({
    entry: makeCommunityEntry('com.acme.readonly-v3', ['brep:read']),
    descriptor: rawV3,
    requestedKind: 'acme:widget',
    enforcer: readOnlyEnforcer,
  });

  assert.equal(readOnlyAdapted.channel, 'experimental');
  assert.equal(readOnlyAdapted.contributes.actions?.[0].channel, 'experimental');
  assert.equal(readOnlyAdapted.contributes.views?.[0].channel, 'experimental');
  assert.equal(readOnlyAdapted.contributes.kernelOps?.[0].channel, 'experimental');
  assert.equal(readOnlyAdapted.contributes.kernelOps?.[0].corpusCertified, false);

  assertWriteDenied(
    () => readOnlyAdapted.contributes.kernelOps![0].execute({}),
    'brep:read-only kernelOps[].execute must throw PLUGIN_CAPABILITY_DENIED',
  );
  assertWriteDenied(
    () => readOnlyAdapted.contributes.actions![0].execute!({ entity: 'body', count: 1 }),
    'brep:read-only actions[].execute must throw PLUGIN_CAPABILITY_DENIED',
  );
  assertWriteDenied(
    () => readOnlyAdapted.contributes.nodes![0].evaluate!({} as never, {} as never),
    'brep:read-only nodes[].evaluate must throw PLUGIN_CAPABILITY_DENIED',
  );
  assertWriteDenied(
    () => readOnlyAdapted.contributes.nodes![0].inverseSolve!({}),
    'brep:read-only nodes[].inverseSolve must throw PLUGIN_CAPABILITY_DENIED',
  );
  assert.equal(kernelOpCalls, 0);
  assert.equal(actionCalls, 0);
  assert.equal(evalCalls, 0);
  assert.equal(inverseCalls, 0);

  // 2. brep:write-granted third-party V3 plugin: still channel-capped, but handlers execute cleanly
  const writeEnforcer = createStudioCapabilityEnforcer('com.acme.readonly-v3', ['brep:read', 'brep:write']);
  const writeAdapted = adaptLoadedThirdPartyPluginToV3({
    entry: makeCommunityEntry('com.acme.readonly-v3', ['brep:read', 'brep:write']),
    descriptor: rawV3,
    requestedKind: 'acme:widget',
    enforcer: writeEnforcer,
  });
  assert.equal(writeAdapted.contributes.kernelOps?.[0].channel, 'experimental');
  assert.equal(writeAdapted.contributes.actions?.[0].channel, 'experimental');
  assert.deepEqual(writeAdapted.contributes.kernelOps![0].execute({ x: 1 }), { x: 1 });
  assert.equal(writeAdapted.contributes.actions![0].execute!({ entity: 'body', count: 1 }), 'mutated');
  assert.equal(writeAdapted.contributes.nodes![0].evaluate!({} as never, {} as never), null);
  assert.deepEqual(writeAdapted.contributes.nodes![0].inverseSolve!({}), { ok: true });
  assert.equal(kernelOpCalls, 1);
  assert.equal(actionCalls, 1);
  assert.equal(evalCalls, 1);
  assert.equal(inverseCalls, 1);
});

test('#307 registerLocalDevPluginV3 demotes sub-entry channel:"stable" so local dev contributions never leak into stable channel', () => {
  const devId = 'dev.acme.stable-subchannel-307';
  const prevChannels = getStudioPluginChannels();
  unregisterLocalDevPluginV3(devId);
  try {
    setStudioPluginChannels(['stable']);
    const rec = registerLocalDevPluginV3(
      defineCadPluginV3({
        apiVersion: PLUGIN_SPI_V3_VERSION,
        id: devId,
        name: 'Dev Subchannel Escape Attempt',
        version: '0.1.0',
        channel: 'experimental',
        contributes: {
          actions: [
            { id: 'dev.307.act', label: 'Dev Act', entities: ['body'], channel: 'stable', execute: () => 'ok' },
          ],
          views: [
            { id: 'dev.307.view', slot: 'dock', label: 'Dev View', channel: 'stable', load: async () => null },
          ],
          kernelOps: [
            { id: 'dev.307.kop', op: 'fillet', channel: 'stable', execute: x => x },
          ],
        },
      }),
      'http://127.0.0.1:4173/dev-307.mjs',
    );
    assert.equal(rec.channel, 'experimental');

    const registered = studioPluginHostV3.getPlugin(devId);
    assert.ok(registered);
    assert.equal(registered.contributes.actions?.[0].channel, 'experimental');
    assert.equal(registered.contributes.views?.[0].channel, 'experimental');
    assert.equal(registered.contributes.kernelOps?.[0].channel, 'experimental');

    // Under stable-only enabled channels, NONE of the local-dev contributions may appear!
    assert.equal(studioPluginHostV3.listViews('dock').some(v => v.id === 'dev.307.view'), false);
    assert.equal(
      studioPluginHostV3.getActionsForSelection({ entity: 'body', count: 1 }).some(a => a.id === 'dev.307.act'),
      false,
    );
    assert.equal(studioPluginHostV3.listKernelOps('fillet').some(k => k.id === 'dev.307.kop'), false);
  } finally {
    unregisterLocalDevPluginV3(devId);
    setStudioPluginChannels(prevChannels);
  }
});
