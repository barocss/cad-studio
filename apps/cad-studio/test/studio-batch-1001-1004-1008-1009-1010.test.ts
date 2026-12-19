import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildCenteredDialogStyle,
  clampDialogToViewport,
  detectDialogOverflow,
} from '../src/utils/dialogViewportClamp.ts';
import {
  diffAnalysisSnapshots,
  evaluateAnalysisFreshness,
  reconcileAnalysisResultOnInputChange,
} from '../src/utils/analysisResultFreshness.ts';
import {
  getQuickstartCardLabel,
  getTemplateCategoryLabel,
  handleOnboardingDialogKeyDown,
  resolveOnboardingLaunchTarget,
} from '../src/utils/onboardingCatalogI18n.ts';
import {
  createSettingsDialogA11yProps,
  getSettingsModuleCopy,
  getSettingsTabLabel,
  handleSettingsEscapeKey,
  UNIFIED_SETTINGS_TABS,
} from '../src/utils/settingsExportCollabI18n.ts';
import {
  buildMediaQuery,
  normalizeLegacyBreakpoint,
  partitionNoticesBySlot,
  RESPONSIVE_BREAKPOINTS_PX,
  resolveBreakpointToken,
  routeStudioNotice,
} from '../src/utils/responsiveBreakpointsAndNotices.ts';

describe('dialogViewportClamp', () => {
  it('detects top-left clipping and recenters dialog inside viewport', () => {
    const clipped = { left: -120, top: -64, width: 480, height: 360 };
    const viewport = { width: 1280, height: 720 };

    const report = detectDialogOverflow(clipped, viewport);
    assert.equal(report.isClipped, true);
    assert.ok(report.overflowLeft > 0);
    assert.ok(report.overflowTop > 0);

    const clamped = clampDialogToViewport(clipped, viewport);
    assert.equal(clamped.wasClamped, true);
    assert.equal(clamped.wasCentered, true);
    assert.equal(clamped.left, 400);
    assert.equal(clamped.top, 180);
  });

  it('caps max dimensions and builds fixed centered style for narrow viewports', () => {
    const style = buildCenteredDialogStyle(1000, 900, { width: 800, height: 600 }, 16);
    assert.equal(style.position, 'fixed');
    assert.equal(style.maxWidth, '768px');
    assert.equal(style.maxHeight, '568px');
    assert.equal(style.left, '16px');
    assert.equal(style.top, '16px');
    assert.equal(style.overflow, 'auto');
  });
});

describe('analysisResultFreshness', () => {
  const baseSnapshot = {
    materialId: 'al-6061',
    meshSignature: 'mesh-v1',
    loadSignature: '250N',
    constraintSignature: 'fixed-base',
    geometryVersion: 3,
  };

  it('marks buckling result stale on material or mesh changes instead of silent fresh', () => {
    const updated = { ...baseSnapshot, materialId: 'steel-1018', meshSignature: 'mesh-v2' };
    assert.deepEqual(diffAnalysisSnapshots(baseSnapshot, updated), ['material_changed', 'mesh_changed']);

    const freshness = evaluateAnalysisFreshness(
      { kind: 'buckling', result: { factor: 2.1 }, snapshot: baseSnapshot, computedAt: 1000 },
      updated,
      'ko',
    );
    assert.equal(freshness.status, 'stale');
    assert.equal(freshness.hasRetainedResult, true);
    assert.match(freshness.badgeLabel, /재해석 필요/);
    assert.match(freshness.noticeMessage, /재질 변경/);
    assert.match(freshness.noticeMessage, /메시 변경/);
  });

  it('retains previous result with notice when load changes from 250N to 500N', () => {
    const updated = { ...baseSnapshot, loadSignature: '500N' };
    const reconciled = reconcileAnalysisResultOnInputChange(
      { kind: 'static', result: { maxStressMpa: 42 }, snapshot: baseSnapshot, computedAt: 1000 },
      updated,
      'en',
    );
    assert.notEqual(reconciled.entry.result, null);
    assert.equal(reconciled.freshness.status, 'stale');
    assert.deepEqual(reconciled.freshness.reasons, ['load_changed']);
    assert.match(reconciled.freshness.noticeMessage, /load changed/);
  });
});

describe('onboardingCatalogI18n', () => {
  it('unifies all 3 launch surfaces to dialog route with ARIA and Escape handling', () => {
    for (const surface of ['template-gallery-modal', 'quickstart-overlay', 'ai-starter-parts'] as const) {
      const target = resolveOnboardingLaunchTarget(surface);
      assert.equal(target.route, 'templates');
      assert.equal(target.role, 'dialog');
      assert.equal(target.ariaModal, true);
      assert.equal(target.closeOnEscape, true);
    }

    let closed = false;
    assert.equal(handleOnboardingDialogKeyDown('Enter', () => { closed = true; }), false);
    assert.equal(closed, false);
    assert.equal(handleOnboardingDialogKeyDown('Escape', () => { closed = true; }), true);
    assert.equal(closed, true);
  });

  it('provides EN/KO labels for categories and quickstart cards', () => {
    assert.equal(getTemplateCategoryLabel('parametric-parts', 'en'), 'Parametric Parts');
    assert.equal(getTemplateCategoryLabel('parametric-parts', 'ko'), '파라메트릭 부품');
    assert.equal(getQuickstartCardLabel('nema17-motor-bracket', 'en').title, 'NEMA-17 Motor Bracket');
    assert.equal(getQuickstartCardLabel('blank-sketch', 'ko').title, '빈 스케치');
  });
});

describe('settingsExportCollabI18n', () => {
  it('exposes 4 unified settings tabs and localized module copy with dialog props', () => {
    assert.deepEqual(UNIFIED_SETTINGS_TABS, ['general', 'appearance', 'shortcuts-gestures', 'developer']);
    assert.equal(getSettingsTabLabel('shortcuts-gestures', 'ko'), '단축키 및 제스처');

    const glbKo = getSettingsModuleCopy('GlbExportSection', 'ko');
    assert.equal(glbKo.primaryAction, 'GLB 내보내기');

    const a11y = createSettingsDialogA11yProps('DxfImportDialog', 'en');
    assert.equal(a11y.role, 'dialog');
    assert.equal(a11y['aria-modal'], true);
    assert.equal(a11y['aria-label'], 'Import DXF');

    let dismissed = false;
    assert.equal(handleSettingsEscapeKey('Escape', () => { dismissed = true; }), true);
    assert.equal(dismissed, true);
  });
});

describe('responsiveBreakpointsAndNotices', () => {
  it('standardizes legacy breakpoints into 1440/1280/1024/768 tokens', () => {
    assert.deepEqual(RESPONSIVE_BREAKPOINTS_PX, {
      wide: 1440,
      desktop: 1280,
      tablet: 1024,
      compact: 768,
    });
    assert.equal(normalizeLegacyBreakpoint(1279), 1280);
    assert.equal(normalizeLegacyBreakpoint(1260), 1280);
    assert.equal(normalizeLegacyBreakpoint(1240), 1280);
    assert.equal(normalizeLegacyBreakpoint(1180), 1024);
    assert.equal(resolveBreakpointToken(900), 'tablet');
    assert.equal(buildMediaQuery('tablet'), '(max-width: 1024px)');
  });

  it('routes transient notices to StudioNoticeStack and persistent notices to ViewportStatusBar', () => {
    const transient = routeStudioNotice({
      id: 'n1',
      severity: 'success',
      message: 'Exported STL',
      channel: 'transient',
      createdAt: 10,
    });
    const persistent = routeStudioNotice({
      id: 'n2',
      severity: 'warning',
      message: 'Units mismatch',
      channel: 'persistent',
      createdAt: 20,
    });

    assert.equal(transient.slot, 'StudioNoticeStack');
    assert.equal(transient.autoDismissMs, 3500);
    assert.equal(persistent.slot, 'ViewportStatusBar');
    assert.equal(persistent.autoDismissMs, null);

    const grouped = partitionNoticesBySlot([transient, persistent]);
    assert.equal(grouped.transientStack.length, 1);
    assert.equal(grouped.statusBar.length, 1);
  });
});
