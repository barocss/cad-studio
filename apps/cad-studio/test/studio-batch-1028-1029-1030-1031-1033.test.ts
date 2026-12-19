import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  CANONICAL_MATE_KINDS,
  createPendingMatePreview,
  formatMateWarning,
  isGeometryEligibleForMate,
  listMateKindsForMode,
} from '../src/utils/matePreviewAndPanelGuard.ts';
import {
  clearInterferenceSelection,
  selectInterferenceResult,
} from '../src/utils/interferenceSelectionHighlight.ts';
import {
  buildFrameBomFromMembers,
  claimFrameInlineEditorSlot,
} from '../src/utils/frameBomConsistency.ts';
import { resolveSynchronizedDocumentChrome } from '../src/utils/documentContextConsistency.ts';
import {
  auditOutlineNoneFocusSafety,
  buildAccessibleButtonProps,
  getPaletteNoSketchTextReason,
} from '../src/utils/buttonA11yAndFocusRing.ts';

describe('matePreviewAndPanelGuard', () => {
  it('requires preview confirmation, keeps mates panel active, and unifies 16 mate kinds', () => {
    assert.equal(CANONICAL_MATE_KINDS.length, 16);
    assert.deepEqual(listMateKindsForMode('create'), listMateKindsForMode('edit'));
    assert.equal(isGeometryEligibleForMate('concentric', 'planar-face'), false);
    assert.equal(isGeometryEligibleForMate('concentric', 'cylindrical-face'), true);

    const preview = createPendingMatePreview({
      kind: 'concentric',
      firstRefId: 'hole-a',
      firstGeometry: 'cylindrical-face',
      secondRefId: 'hole-b',
      secondGeometry: 'cylindrical-face',
    });
    assert.equal(preview.status, 'preview');
    assert.equal(preview.activePanel, 'mates');
    assert.equal(preview.requiresConfirmation, true);
    assert.equal(preview.canCommit, true);
    assert.match(formatMateWarning('NOT_CONNECTED', 'ko'), /완전히 연결/);
  });
});

describe('interferenceSelectionHighlight', () => {
  it('highlights both parts and overlap region while keeping interference panel open', () => {
    const state = selectInterferenceResult({
      id: 'int-1',
      firstPartId: 'part-a',
      secondPartId: 'part-b',
      overlapVolumeMm3: 12.4,
      label: 'Part A / Part B',
    });
    assert.equal(state.keepResultsPanelOpen, true);
    assert.equal(state.activePanel, 'interference');
    assert.deepEqual(state.highlightedPartIds, ['part-a', 'part-b']);
    assert.equal(state.overlapRegionTargetId, 'overlap:int-1');

    const cleared = clearInterferenceSelection();
    assert.equal(cleared.keepResultsPanelOpen, true);
    assert.deepEqual(cleared.highlightedPartIds, []);
  });
});

describe('frameBomConsistency', () => {
  it('aggregates generated frame members directly into matching BOM rows', () => {
    const members = Array.from({ length: 8 }, (_, idx) => ({
      id: `m-${idx + 1}`,
      profile: 'RHS 40×40×3',
      lengthMm: 500,
    }));
    const bom = buildFrameBomFromMembers(members);
    assert.equal(bom.length, 1);
    assert.equal(bom[0].quantity, 8);
    assert.equal(bom[0].totalLengthMm, 4000);
    assert.equal(bom[0].summaryLabel, 'RHS 40×40×3 · 8 pcs');

    const slot = claimFrameInlineEditorSlot('width-editor');
    assert.equal(slot.allowCanvasDuplicate, false);
  });
});

describe('documentContextConsistency', () => {
  it('keeps header title, active bottom tab, and BOM source document aligned', () => {
    const chrome = resolveSynchronizedDocumentChrome(
      [
        { id: 'doc-part', title: 'Bracket-01', kind: 'part' },
        { id: 'doc-asm', title: 'Assembly 6', kind: 'assembly' },
      ],
      'doc-asm',
    );
    assert.equal(chrome?.headerTitle, 'Assembly 6');
    assert.equal(chrome?.bomSourceDocumentId, 'doc-asm');
    assert.equal(chrome?.tabs.find((t) => t.id === 'doc-asm')?.ariaCurrent, 'page');
    assert.equal(chrome?.tabs.find((t) => t.id === 'doc-part')?.ariaCurrent, undefined);
  });
});

describe('buttonA11yAndFocusRing', () => {
  it('provides aria-label/title, checks focus-visible safety, and localizes palette error', () => {
    const props = buildAccessibleButtonProps('Close dialog');
    assert.equal(props['aria-label'], 'Close dialog');
    assert.equal(props.title, 'Close dialog');

    assert.equal(
      auditOutlineNoneFocusSafety({ removesOutline: true, hasFocusVisibleRing: false }).safe,
      false,
    );
    assert.equal(
      auditOutlineNoneFocusSafety({ removesOutline: true, hasFocusVisibleRing: true }).safe,
      true,
    );
    assert.equal(getPaletteNoSketchTextReason('ko').reason, '먼저 스케치 텍스트를 추가하세요.');
  });
});
