import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { starterDoc } from '@barocss/cad-model/doc';
import {
  clearStudioShadowReports,
  getStudioPluginChannels,
  getStudioShadowReports,
  isAllowedLocalDevPluginUrl,
  listLocalDevPluginsV3,
  registerLocalDevPluginV3,
  runStudioKernelShadowBenchmark,
  setStudioPluginChannels,
  STUDIO_LAB_VIEWS_V3,
  STUDIO_VERIFICATION_LABS_PLUGIN_V3,
  studioPluginHostV3,
  unregisterLocalDevPluginV3,
} from '../src/plugins/studioPluginHostV3';
import { VERIFICATION_LAB_ENTRIES } from '../src/ui/verificationLabsSearchModel';
import { findMissingI18nKeys, t as translate } from '../src/i18n/studioI18n';

const STUDIO_SRC = path.resolve(import.meta.dirname, '../src');

test('#184 CadPluginV3 registers all 59 Verification & CAE Labs lazily under channel: lab with live channel gating', () => {
  assert.equal(STUDIO_VERIFICATION_LABS_PLUGIN_V3.apiVersion, 3);
  assert.equal(STUDIO_VERIFICATION_LABS_PLUGIN_V3.channel, 'lab');
  assert.equal(STUDIO_LAB_VIEWS_V3.length, VERIFICATION_LAB_ENTRIES.length, 'every VerificationLabEntry is registered as a CadPluginV3 LazyViewSpec');

  const prev = getStudioPluginChannels();
  try {
    setStudioPluginChannels(['stable', 'lab']);
    const enabledIds = new Set(studioPluginHostV3.listViews('inspector').map(v => v.id));
    for (const entry of VERIFICATION_LAB_ENTRIES) {
      assert.equal(enabledIds.has(entry.id), true, `missing CadPluginV3 lazy view for lab "${entry.id}"`);
    }

    // Disabling `lab` channel hides all lab views immediately
    setStudioPluginChannels(['stable']);
    assert.equal(studioPluginHostV3.listViews('inspector').length, 0, 'lab views must be hidden when lab channel is off');

    // Re-enabling restores all views
    setStudioPluginChannels(['stable', 'lab']);
    assert.equal(studioPluginHostV3.listViews('inspector').length, VERIFICATION_LAB_ENTRIES.length);
  } finally {
    setStudioPluginChannels(prev);
  }
});

test('#184 Local dev .mjs URL guard, registration, atomic hot-reload, and disposal on CadPluginHostV3', () => {
  assert.equal(isAllowedLocalDevPluginUrl('http://127.0.0.1:4173/dev.mjs'), true);
  assert.equal(isAllowedLocalDevPluginUrl('http://localhost:5173/dev.mjs'), true);
  assert.equal(isAllowedLocalDevPluginUrl('blob:https://cad.barocss.com/123'), false);
  assert.equal(isAllowedLocalDevPluginUrl('https://untrusted.example.com/evil.mjs'), false);
  assert.equal(isAllowedLocalDevPluginUrl('javascript:alert(1)'), false);

  const testId = 'test.dev.hotreload';
  try {
    const first = registerLocalDevPluginV3(
      {
        apiVersion: 3,
        id: testId,
        name: 'Hot Reload Probe',
        version: '0.1.0',
        channel: 'experimental',
        contributes: {
          actions: [{ id: 'test.dev.act', label: 'Probe', entities: ['face'] }],
        },
      },
      'http://127.0.0.1:4173/probe.mjs',
    );
    assert.equal(first.reloadCount, 0);
    assert.equal(first.counts.actions, 1);
    assert.ok(studioPluginHostV3.getPlugin(testId));

    const reloaded = registerLocalDevPluginV3(
      {
        apiVersion: 3,
        id: testId,
        name: 'Hot Reload Probe',
        version: '0.1.1',
        channel: 'experimental',
        contributes: {
          actions: [{ id: 'test.dev.act', label: 'Probe v2', entities: ['face'] }],
        },
      },
      'http://127.0.0.1:4173/probe.mjs',
    );
    assert.equal(reloaded.reloadCount, 1);
    assert.equal(reloaded.version, '0.1.1');
    assert.equal(listLocalDevPluginsV3().some(r => r.id === testId), true);

    assert.equal(unregisterLocalDevPluginV3(testId), true);
    assert.equal(studioPluginHostV3.getPlugin(testId), undefined);
  } finally {
    unregisterLocalDevPluginV3(testId);
  }
});

test('#184 KernelOpShadowHarness executes real B-Rep shadow diff benchmark and records ShadowDiffReport', () => {
  clearStudioShadowReports();
  const doc = starterDoc();

  const outcome = runStudioKernelShadowBenchmark('boolean', doc, 'shadow-compare');
  assert.ok(outcome.report, 'shadow-compare must emit ShadowDiffReport');
  assert.equal(outcome.usedCandidate, false, 'shadow-compare must always return safe baseline');
  assert.equal(outcome.report.verdict, 'PROMOTE_CANDIDATE');
  assert.equal(outcome.report.baseValid, true);
  assert.equal(outcome.report.expValid, true);
  assert.equal(outcome.report.volumeDeltaMm3, 0);
  assert.equal(outcome.report.faceCountDelta, 0);
  assert.equal(outcome.report.edgeCountDelta, 0);
  assert.equal(getStudioShadowReports().length, 1);

  clearStudioShadowReports();
  assert.equal(getStudioShadowReports().length, 0);
});

test('#184 Zero static Lab/cad-cae imports, dark-mode token safety, shadcn Button, and 100% EN/KO parity', () => {
  const hostSrc = readFileSync(path.join(STUDIO_SRC, 'plugins/studioPluginHostV3.ts'), 'utf8');
  const drawerSrc = readFileSync(path.join(STUDIO_SRC, 'ui/VerificationLabsDrawer.tsx'), 'utf8');
  const tabSrc = readFileSync(path.join(STUDIO_SRC, 'ui/PluginDevKernelLabTab.tsx'), 'utf8');

  assert.doesNotMatch(hostSrc, /^import\s+.*from\s+['"]@barocss\/cad-cae/m, 'host v3 must never statically import @barocss/cad-cae');
  assert.doesNotMatch(drawerSrc, /^import\s+.*LabPanel/m, 'VerificationLabsDrawer must never statically import any LabPanel');
  assert.match(drawerSrc, /studioPluginHostV3\.listViews\('inspector'\)/, 'VerificationLabsDrawer must resolve views from CadPluginHostV3');

  for (const [name, src] of [['VerificationLabsDrawer.tsx', drawerSrc], ['PluginDevKernelLabTab.tsx', tabSrc]] as const) {
    assert.doesNotMatch(src, /<button\b/, `${name} must use shadcn <Button>`);
    assert.doesNotMatch(src, /text-accent\b|border-accent\b|text-\[var\(--accent\)\]/, `${name} must use dark-mode safe tokens`);
    assert.match(src, /useStudioT\(\)/, `${name} must use i18n hook`);
  }

  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `EN/KO parity failed: ${JSON.stringify(parity)}`);
  assert.equal(translate('en', 'pluginLab.tabDevKernelLab'), 'Plugin Dev & Kernel Lab');
  assert.equal(translate('ko', 'pluginLab.tabDevKernelLab'), '플러그인 개발 · 커널 랩');
});
