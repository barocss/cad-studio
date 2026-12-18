import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  GLOBAL_COMMAND_PALETTE_SHORTCUT,
  isPaletteAvailableInWorkspace,
  searchPaletteCommands,
  shouldOpenCommandPalette,
} from '../src/utils/commandPaletteIndex.ts';
import {
  createDialogPrimitiveProps,
  getSemanticZIndex,
  handleDialogPrimitiveEscape,
  INTEGER_FONT_SCALE_PX,
  mapLegacyZIndexToLayer,
  normalizeFontSizePx,
} from '../src/utils/designSystemTokens.ts';
import {
  classifyComponentPack,
  evaluateShellQualityGate,
  isComponentVisible,
} from '../src/utils/shellArchitecturePolicy.ts';
import {
  listKernelPluginCatalog,
  resolveKernelPluginPresentation,
} from '../src/utils/kernelPluginExposureRegistry.ts';
import {
  buildSafeRepairDescriptor,
  formatSafeValueButtonLabel,
} from '../src/utils/featureDiagnosticRepairI18n.ts';

describe('commandPaletteIndex', () => {
  it('finds drawing, manufacture, simulate, render, and assembly commands in EN and KO', () => {
    assert.equal(GLOBAL_COMMAND_PALETTE_SHORTCUT, 'Mod+K');
    assert.equal(isPaletteAvailableInWorkspace('drawing'), true);
    assert.equal(shouldOpenCommandPalette({ key: 'k', ctrlKey: true }), true);
    assert.equal(shouldOpenCommandPalette({ key: 'K', metaKey: true }), true);
    assert.equal(shouldOpenCommandPalette({ key: 'k', ctrlKey: true, shiftKey: true }), false);

    assert.equal(searchPaletteCommands('도면', 'ko')[0]?.id, 'drawing.open-workspace');
    assert.equal(searchPaletteCommands('치수', 'ko')[0]?.id, 'drawing.add-dimension');
    assert.equal(searchPaletteCommands('toolpath', 'en')[0]?.id, 'manufacture.generate-toolpath');
    assert.equal(searchPaletteCommands('좌굴', 'ko')[0]?.id, 'simulate.run-buckling');
    assert.equal(searchPaletteCommands('렌더', 'ko')[0]?.id, 'render.open-workspace');
    assert.equal(searchPaletteCommands('BOM', 'ko')[0]?.id, 'assembly.open-bom');
  });
});

describe('designSystemTokens', () => {
  it('enforces integer font scale >= 11px and maps legacy z-index values to 6 semantic layers', () => {
    assert.deepEqual(INTEGER_FONT_SCALE_PX, {
      caption: 11,
      ui: 12,
      body: 13,
      title: 14,
    });
    assert.equal(normalizeFontSizePx(9.5).normalizedPx, 11);
    assert.equal(normalizeFontSizePx(10.5).wasAdjusted, true);
    assert.equal(normalizeFontSizePx(12.5).normalizedPx, 13);

    assert.equal(mapLegacyZIndexToLayer(0), 'canvas');
    assert.equal(mapLegacyZIndexToLayer(14), 'panel');
    assert.equal(mapLegacyZIndexToLayer(35), 'modal');
    assert.equal(getSemanticZIndex('toast'), 50);

    const dialog = createDialogPrimitiveProps('Plugin Marketplace');
    assert.equal(dialog.role, 'dialog');
    assert.equal(dialog['aria-modal'], true);
    let closed = false;
    assert.equal(handleDialogPrimitiveEscape('Escape', () => { closed = true; }), true);
    assert.equal(closed, true);
  });
});

describe('shellArchitecturePolicy', () => {
  it('isolates developer-only controls and evaluates G1/G2/G3 quality gates', () => {
    assert.equal(classifyComponentPack('TierAKernelControls').pack, 'developer');
    assert.equal(isComponentVisible('TierAKernelControls', { developerModeEnabled: false }), false);
    assert.equal(isComponentVisible('TierAKernelControls', { developerModeEnabled: true }), true);
    assert.equal(isComponentVisible('Viewport', { developerModeEnabled: false }), true);

    const passingG1 = evaluateShellQualityGate('G1', {
      importantRuleCount: 54,
      inlineStyleCount: 589,
      initialCanvasRatio: 0.72,
      overlapCount: 0,
      developerUiVisibleByDefault: false,
    });
    assert.equal(passingG1.passed, true);

    const failingG3 = evaluateShellQualityGate('G3', {
      importantRuleCount: 54,
      inlineStyleCount: 589,
      initialCanvasRatio: 0.72,
      overlapCount: 0,
      developerUiVisibleByDefault: false,
    });
    assert.equal(failingG3.passed, false);
    assert.equal(failingG3.violations.length, 2);
  });
});

describe('kernelPluginExposureRegistry', () => {
  it('exposes explicit state, EN/KO labels, and disabled tooltips for 3 unwired plugins', () => {
    const ids = listKernelPluginCatalog().map((item) => item.id);
    assert.deepEqual(ids, ['convergent-mesh', 'mold-plastics', 'vcarve-text']);

    const disabledMesh = resolveKernelPluginPresentation('convergent-mesh', 'ko');
    assert.equal(disabledMesh?.enabled, false);
    assert.match(disabledMesh?.tooltip ?? '', /플러그인 설정/);

    const enabledMold = resolveKernelPluginPresentation(
      'mold-plastics',
      'en',
      new Set(['mold-plastics']),
    );
    assert.equal(enabledMold?.enabled, true);
    assert.equal(enabledMold?.tooltip, null);

    const plannedText = resolveKernelPluginPresentation('vcarve-text', 'ko', new Set(['vcarve-text']));
    assert.equal(plannedText?.enabled, false);
    assert.equal(plannedText?.exposure, 'planned');
  });
});

describe('featureDiagnosticRepairI18n', () => {
  it('formats safe-value repair button labels in EN and KO', () => {
    assert.equal(formatSafeValueButtonLabel('2.8 mm', 'en'), 'Apply safe value (2.8 mm)');
    assert.equal(formatSafeValueButtonLabel('2.8 mm', 'ko'), '안전값 적용 (2.8 mm)');

    const descriptor = buildSafeRepairDescriptor({
      feature: 'shell',
      fieldKey: 'thickness',
      formattedValueWithUnit: '2.8 mm',
      locale: 'ko',
    });
    assert.equal(descriptor.featureLabel, '쉘');
    assert.equal(descriptor.label, '안전값 적용 (2.8 mm)');
  });
});
