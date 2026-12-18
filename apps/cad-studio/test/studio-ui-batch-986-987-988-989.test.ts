import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  formatPluginPermissionLabel,
  getPluginModalTabs,
  getUnifiedPluginSpiSubtitle,
  shouldShowDeveloperPluginTools,
  toggleExclusiveModal,
} from '../src/utils/pluginsModalGuards.ts';
import {
  MORE_TOOLS_LABELS,
  deduplicateLibraryParts,
  filterLibraryParts,
  resolveCloudSaveDefaultName,
  sanitizeSpecTechnicalTerms,
} from '../src/utils/libraryAndVersionsI18n.ts';
import {
  SKETCH_TOP_BAR_LABELS,
  THEME_CONTRAST_TOKENS,
  formatSingleSnapBadge,
  resolvePlanePickerTopOffsetPx,
} from '../src/utils/sketchBarAndContrastTokens.ts';
import {
  applyShellCommand,
  registerShellOpenFacePick,
  shouldKeepShellActiveOnFaceClick,
  startShellCommand,
} from '../src/utils/shellCommandFacePickFlow.ts';

describe('pluginsModalGuards', () => {
  it('syncs active tab border, unifies SPI v3, gates dev tools, and enforces modal mutex', () => {
    const prodTabs = getPluginModalTabs('marketplace', false, 'ko');
    assert.equal(prodTabs.length, 1);
    assert.equal(shouldShowDeveloperPluginTools(false), false);

    const devTabs = getPluginModalTabs('developer-lab', true, 'ko');
    assert.equal(devTabs[0].hasActiveBorder, false);
    assert.equal(devTabs[1].hasActiveBorder, true);
    assert.equal(devTabs[1].ariaSelected, true);

    assert.ok(getUnifiedPluginSpiSubtitle('ko').includes('SPI v3'));
    assert.equal(formatPluginPermissionLabel('brep:read', 'ko'), '모델 형상 읽기');
    assert.equal(toggleExclusiveModal('plugins', 'library'), 'library');
    assert.equal(toggleExclusiveModal('library', 'library'), null);
  });
});

describe('libraryAndVersionsI18n', () => {
  it('deduplicates library parts, syncs cloud save name, and sanitizes DAG/OPFS/API domain', () => {
    const raw = [
      { id: '1', name: 'Hex Standoff', category: 'Fasteners' },
      { id: '2', name: 'Hex Standoff', category: 'Fasteners' },
      { id: '3', name: 'Involute Spline Shaft', category: 'Drivetrain' },
    ];
    assert.equal(deduplicateLibraryParts(raw).length, 2);
    assert.equal(filterLibraryParts(raw, 'spline').length, 1);
    assert.equal(resolveCloudSaveDefaultName('Bracket-01'), 'Bracket-01');
    assert.equal(resolveCloudSaveDefaultName('   '), 'Untitled CAD Part');
    assert.equal(MORE_TOOLS_LABELS.ko.versions, '프로젝트 및 버전');

    const sanitized = sanitizeSpecTechnicalTerms('Equations · DAG · OPFS · api.barocss.com', 'ko');
    assert.ok(!sanitized.includes('DAG'));
    assert.ok(!sanitized.includes('OPFS'));
    assert.ok(!sanitized.includes('api.barocss.com'));
  });
});

describe('sketchBarAndContrastTokens', () => {
  it('provides Cancel Esc label, single snap badge, banner clearance, and dark-mode contrast classes', () => {
    assert.equal(SKETCH_TOP_BAR_LABELS.ko.cancelLabel, '취소 Esc');
    assert.equal(formatSingleSnapBadge(0.5, 'ko'), '스냅 0.5 mm');
    assert.equal(resolvePlanePickerTopOffsetPx(true), 56);
    assert.ok(THEME_CONTRAST_TOKENS.dark.statusPillClass.includes('bg-slate-900/85'));
    assert.ok(!THEME_CONTRAST_TOKENS.dark.activeToggleClass.includes('-accent'));
  });
});

describe('shellCommandFacePickFlow', () => {
  it('keeps ribbon-entered Shell command active on face click and starts live preview', () => {
    const started = startShellCommand('ribbon', 2.5);
    assert.equal(shouldKeepShellActiveOnFaceClick(started), true);

    const picked = registerShellOpenFacePick(started, 'face-top');
    assert.equal(picked.active, true);
    assert.equal(picked.phase, 'previewing');
    assert.equal(picked.previewVisible, true);
    assert.deepEqual(picked.openFaceIds, ['face-top']);

    const applied = applyShellCommand(picked);
    assert.equal(applied.active, false);
    assert.equal(applied.phase, 'applied');
  });
});
