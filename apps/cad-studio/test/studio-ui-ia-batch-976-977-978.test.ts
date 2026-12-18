import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  getWorkspaceTreeRoleLabel,
  resolveWorkspaceViewportLayout,
} from '../src/utils/workspaceViewportLayout.ts';
import {
  DEFAULT_FEA_SECTIONS,
  assertValidFeaLoadMagnitude,
  getFeaActionDisabledReason,
  getFeaResultBasisLabel,
  matchFeaShortcut,
  replaceLoadFieldValue,
  validateFeaLoadMagnitude,
} from '../src/utils/simulateFeaPanelGuards.ts';
import {
  RENDER_DEDUPED_SECTIONS,
  getCpuFallbackLightingNotice,
  matchRenderShotShortcut,
  resolveRenderExportPolicies,
  resolveRenderHeaderAndBannerLayout,
} from '../src/utils/renderWorkspacePolicies.ts';

const readSrc = (rel: string) =>
  readFileSync(resolve(import.meta.dirname, '..', rel), 'utf8');

describe('workspaceViewportLayout', () => {
  it('keeps 650px+ center 3D viewport on 1280px screen by overlaying AI chat', () => {
    const layout = resolveWorkspaceViewportLayout(
      {
        viewportWidthPx: 1280,
        workspace: 'simulate',
        requestedLeftTreeWidthPx: 440,
        rightPanelOpen: true,
        rightPanelWidthPx: 299,
        requestedAiChatOpen: true,
        aiChatWidthPx: 359,
      },
      'ko',
    );
    assert.equal(layout.leftTreeWidthPx, 260);
    assert.equal(layout.aiChatAsOverlay, true);
    assert.equal(layout.aiChatDockedWidthPx, 0);
    assert.ok(layout.centerViewportWidthPx >= 650);
    assert.equal(layout.meetsViewportFloor, true);
    assert.equal(layout.viewCubeVisible, true);
    assert.equal(layout.leftTreeRoleLabel, '해석 구성');
    assert.equal(getWorkspaceTreeRoleLabel('render', 'en'), 'Scene objects');
  });

  it('rejects non-finite, non-positive, or below-minimum widths with RangeError', () => {
    assert.throws(
      () =>
        resolveWorkspaceViewportLayout({
          viewportWidthPx: Number.NaN,
          workspace: 'model',
          rightPanelOpen: false,
          requestedAiChatOpen: false,
        }),
      RangeError,
    );
    assert.throws(
      () =>
        resolveWorkspaceViewportLayout({
          viewportWidthPx: 240,
          workspace: 'model',
          rightPanelOpen: false,
          requestedAiChatOpen: false,
        }),
      RangeError,
    );
    assert.throws(
      () =>
        resolveWorkspaceViewportLayout({
          viewportWidthPx: 1280,
          workspace: 'model',
          requestedLeftTreeWidthPx: -50,
          rightPanelOpen: false,
          requestedAiChatOpen: false,
        }),
      RangeError,
    );
  });
});

describe('simulateFeaPanelGuards', () => {
  it('collapses advanced solver logs and provides localized disabled tooltips', () => {
    assert.equal(DEFAULT_FEA_SECTIONS.find((s) => s.id === 'advanced')?.expanded, false);
    assert.ok(
      getFeaActionDisabledReason(
        'add-fixed-support',
        {
          hasSolidBody: true,
          hasSelectedFace: false,
          hasFixedSupport: false,
          hasLoadCondition: false,
        },
        'ko',
      ),
    );
    assert.ok(
      getFeaActionDisabledReason(
        'run-fea',
        {
          hasSolidBody: true,
          hasSelectedFace: true,
          hasFixedSupport: true,
          hasLoadCondition: false,
        },
        'ko',
      ),
    );
    assert.equal(
      getFeaActionDisabledReason(
        'run-fea',
        {
          hasSolidBody: true,
          hasSelectedFace: true,
          hasFixedSupport: true,
          hasLoadCondition: true,
        },
        'ko',
      ),
      null,
    );
    assert.equal(getFeaResultBasisLabel('element-peak', 'ko'), '요소 평균 기준 최대 응력');
    assert.equal(getFeaResultBasisLabel('nodal-peak', 'ko'), '노드 보간 기준 최대 응력');
  });

  it('rejects negative/zero load inputs with RangeError and avoids concatenation pollution', () => {
    const neg = validateFeaLoadMagnitude('-100', 'ko');
    assert.equal(neg.ok, false);
    if (!neg.ok) assert.equal(neg.code, 'must-be-positive');

    const zero = validateFeaLoadMagnitude(0, 'ko');
    assert.equal(zero.ok, false);

    assert.throws(() => assertValidFeaLoadMagnitude(-100, 'ko'), RangeError);
    assert.throws(() => assertValidFeaLoadMagnitude('abc', 'en'), RangeError);
    assert.equal(assertValidFeaLoadMagnitude('250', 'en'), 250);

    assert.equal(replaceLoadFieldValue(' 250 '), '250');
    const valid = validateFeaLoadMagnitude('250', 'ko');
    assert.equal(valid.ok, true);
    if (valid.ok) assert.equal(valid.valueN, 250);
  });

  it('guards FEA keyboard shortcuts against IME composition and matches event.code', () => {
    assert.equal(
      matchFeaShortcut({ code: 'Enter', ctrlKey: true, isComposing: true }),
      null,
    );
    assert.equal(
      matchFeaShortcut({ code: 'Escape', keyCode: 229 }),
      null,
    );
    assert.equal(matchFeaShortcut({ code: 'Enter', ctrlKey: true }), 'run-fea');
    assert.equal(matchFeaShortcut({ code: 'Escape' }), 'cancel-edit');
  });
});

describe('renderWorkspacePolicies', () => {
  it('aligns Export video disabled state with WebGPU fallback policy', () => {
    const cpu = resolveRenderExportPolicies(false, 'ko');
    assert.equal(cpu.captureShotDisabled, true);
    assert.equal(cpu.compareShotsDisabled, true);
    assert.equal(cpu.exportImageDisabled, true);
    assert.equal(cpu.exportVideoDisabled, true);
    assert.ok(cpu.disabledReason);

    const gpu = resolveRenderExportPolicies(true, 'ko');
    assert.equal(gpu.exportVideoDisabled, false);
    assert.equal(gpu.disabledReason, null);
    assert.ok(getCpuFallbackLightingNotice(false, 'ko'));
    assert.equal(getCpuFallbackLightingNotice(true, 'ko'), null);
  });

  it('dedupes Render sections, reserves 48px sub-toolbar height, and rejects smaller heights', () => {
    assert.equal(RENDER_DEDUPED_SECTIONS.studioLighting, 'lights');
    assert.equal(RENDER_DEDUPED_SECTIONS.shotCaptureAndCompare, 'shot-strip');
    const offsets = resolveRenderHeaderAndBannerLayout(true);
    assert.equal(offsets.reservedSubToolbarHeightPx, 48);
    assert.equal(offsets.recoveryBannerTopPx, 56);
    assert.equal(offsets.avoidsCaptureShot, true);

    assert.throws(() => resolveRenderHeaderAndBannerLayout(true, 12), RangeError);
    assert.throws(() => resolveRenderHeaderAndBannerLayout(true, Number.NaN), RangeError);
  });

  it('guards Render shot shortcuts against IME composition and matches event.code', () => {
    assert.equal(matchRenderShotShortcut({ code: 'Escape', isComposing: true }), null);
    assert.equal(matchRenderShotShortcut({ code: 'KeyS', ctrlKey: true, shiftKey: true, keyCode: 229 }), null);
    assert.equal(matchRenderShotShortcut({ code: 'Escape' }), 'exit-compare');
    assert.equal(matchRenderShotShortcut({ code: 'KeyS', ctrlKey: true, shiftKey: true }), 'capture-shot');
  });
});

describe('i18n split domain and host wiring', () => {
  it('defines EN/KO workspace-ui.json within 40KB budget with 100% key parity', () => {
    const enRaw = readSrc('src/i18n/locales/en/workspace-ui.json');
    const koRaw = readSrc('src/i18n/locales/ko/workspace-ui.json');
    assert.ok(Buffer.byteLength(enRaw, 'utf8') < 40_000, 'en/workspace-ui.json exceeds 40KB');
    assert.ok(Buffer.byteLength(koRaw, 'utf8') < 40_000, 'ko/workspace-ui.json exceeds 40KB');
    const en = JSON.parse(enRaw) as Record<string, string>;
    const ko = JSON.parse(koRaw) as Record<string, string>;
    assert.deepEqual(Object.keys(en).sort(), Object.keys(ko).sort());
    for (const k of Object.keys(en)) {
      assert.ok(en[k].trim().length > 0, `Empty EN key: ${k}`);
      assert.ok(ko[k].trim().length > 0, `Empty KO key: ${k}`);
    }
  });

  it('wires small host files with IME-safe event.code shortcuts and helper guards', () => {
    const leftNavSrc = readSrc('src/ui/LeftNavigationPanel.tsx');
    assert.match(leftNavSrc, /getWorkspaceTreeRoleLabel/);
    assert.match(leftNavSrc, /isComposing/);
    assert.match(leftNavSrc, /e\.code/);

    const shotsStripSrc = readSrc('src/ui/RenderShotsStrip.tsx');
    assert.match(shotsStripSrc, /resolveRenderExportPolicies/);
    assert.match(shotsStripSrc, /matchRenderShotShortcut/);
  });
});
