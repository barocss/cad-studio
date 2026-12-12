import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyDoc, withNode } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import {
  handleStudioExtensionBridgeMessage,
  isSafeStudioExtensionIframeUrl,
  resolvePluginTargetBadge,
  resolveStudioUiDescriptor,
  STUDIO_EXTENSION_BRIDGE_CHANNEL,
} from '../src/plugins/studioPluginHost';
import {
  classifyAssemblyPairUi,
  evaluateStudioSdkAssembly,
} from '../src/assembly/sdkAssemblyBridge';

test('v0.4.0 Track 3: target: studio UI extension badges, iframe URL hygiene & capability-gated postMessage bridge', () => {
  assert.deepEqual(resolvePluginTargetBadge({ target: 'universal' }), { target: 'universal', label: 'Universal' });
  assert.deepEqual(resolvePluginTargetBadge({ target: 'studio' }), { target: 'studio', label: 'Studio App' });

  assert.equal(isSafeStudioExtensionIframeUrl('https://cad-plugins.barocss.com/ext/panel.html'), true);
  assert.equal(isSafeStudioExtensionIframeUrl('http://127.0.0.1:4173/panel.html'), true);
  assert.equal(isSafeStudioExtensionIframeUrl('javascript:alert(1)'), false);
  assert.equal(isSafeStudioExtensionIframeUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeStudioExtensionIframeUrl('http://evil.example/panel.html'), false);

  const sanitized = resolveStudioUiDescriptor({
    studioUi: {
      panelId: 'gear-wizard',
      title: 'Gear Wizard',
      slot: 'right-drawer',
      capabilities: ['selection:read', 'feature:insert'],
      iframeEntry: 'javascript:alert(1)',
    },
  });
  assert.ok(sanitized);
  assert.equal(sanitized.iframeEntry, undefined);

  const handlers = {
    readSelection: () => ({ nodeCount: 2 }),
    exportDocument: () => ({ format: 'barocss-cad-model' }),
  };

  // Granted capability succeeds
  const okRes = handleStudioExtensionBridgeMessage(
    { channel: STUDIO_EXTENSION_BRIDGE_CHANNEL, requestId: 'r1', capability: 'selection:read' },
    ['selection:read'],
    handlers,
  );
  assert.ok(okRes && okRes.ok);
  if (okRes?.ok) assert.deepEqual(okRes.data, { nodeCount: 2 });

  // Undeclared capability is strictly denied
  const denied = handleStudioExtensionBridgeMessage(
    { channel: STUDIO_EXTENSION_BRIDGE_CHANNEL, requestId: 'r2', capability: 'document:export' },
    ['selection:read'],
    handlers,
  );
  assert.ok(denied && !denied.ok && denied.error.includes('CAPABILITY_DENIED'));
});

test('v0.4.0 #29179: Assembly interference classifies intentional press-fit vs collision with depth & allowanceExceeded', () => {
  // Build two overlapping solids (10mm box overlapping 0.04mm with adjacent box -> thin press-fit depth ~0.02mm)
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 20] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [19.96, 0], max: [40, 20] });
  doc = withNode(doc, { kind: 'extrude', sketch: 2, height: 10 });
  const ev = evaluateDoc(doc);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  // With inferPressFitMaxDepthMm = 0.05 -> classified intentional press-fit!
  const inferred = evaluateStudioSdkAssembly(doc, ev.bodies, { inferPressFitMaxDepthMm: 0.05 });
  assert.ok(inferred);
  assert.equal(inferred.interference.intentionalPairCount, 1);
  assert.equal(inferred.interference.hasCollision, false);
  const pair = inferred.interference.pairs[0];
  assert.equal(pair.classification, 'intentional');
  assert.ok(pair.interferenceDepthMm > 0 && pair.interferenceDepthMm <= 0.05);
  assert.ok(classifyAssemblyPairUi(pair).label.includes('Intentional press-fit ✓'));

  // With tight declared maxDepthMm = 0.005 -> allowanceExceeded collision!
  const exceeded = evaluateStudioSdkAssembly(doc, ev.bodies, {
    intentional: [{ idA: 'body_1', idB: 'body_2', kind: 'press-fit', maxDepthMm: 0.005 }],
  });
  assert.ok(exceeded);
  assert.equal(exceeded.interference.hasCollision, true);
  const exPair = exceeded.interference.pairs[0];
  assert.equal(exPair.allowanceExceeded, true);
  assert.equal(classifyAssemblyPairUi(exPair).allowanceWarning, true);
});
