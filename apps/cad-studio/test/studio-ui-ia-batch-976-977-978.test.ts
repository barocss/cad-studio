import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  resolveWorkspaceViewportLayout,
} from '../src/utils/workspaceViewportLayout.ts';
import {
  DEFAULT_FEA_SECTIONS,
  getFeaActionDisabledReason,
  getFeaResultBasisLabel,
  replaceLoadFieldValue,
  validateFeaLoadMagnitude,
} from '../src/utils/simulateFeaPanelGuards.ts';
import {
  RENDER_DEDUPED_SECTIONS,
  getCpuFallbackLightingNotice,
  resolveRenderExportPolicies,
  resolveRenderHeaderAndBannerLayout,
} from '../src/utils/renderWorkspacePolicies.ts';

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

  it('rejects negative/zero load inputs and avoids concatenation pollution', () => {
    const neg = validateFeaLoadMagnitude('-100', 'ko');
    assert.equal(neg.ok, false);
    if (!neg.ok) assert.equal(neg.code, 'must-be-positive');

    const zero = validateFeaLoadMagnitude(0, 'ko');
    assert.equal(zero.ok, false);

    assert.equal(replaceLoadFieldValue(' 250 '), '250');
    const valid = validateFeaLoadMagnitude('250', 'ko');
    assert.equal(valid.ok, true);
    if (valid.ok) assert.equal(valid.valueN, 250);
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

  it('dedupes Render sections and reserves 48px sub-toolbar height to prevent jump', () => {
    assert.equal(RENDER_DEDUPED_SECTIONS.studioLighting, 'lights');
    assert.equal(RENDER_DEDUPED_SECTIONS.shotCaptureAndCompare, 'shot-strip');
    const offsets = resolveRenderHeaderAndBannerLayout(true);
    assert.equal(offsets.reservedSubToolbarHeightPx, 48);
    assert.equal(offsets.recoveryBannerTopPx, 56);
    assert.equal(offsets.avoidsCaptureShot, true);
  });
});
