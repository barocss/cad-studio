import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  computeDetailViewProjection,
  planDrawingModeTransition,
  syncVectorExportSheetSize,
} from '../src/utils/drawingSheetModeAndDetail.ts';
import {
  DEFAULT_DRAWING_INSPECTOR_SECTIONS,
  DRAWING_DEDUPED_CONTROL_MAP,
  getDrawingToolRailItems,
  getInspectionCsvDisabledTooltip,
  handleDrawingEscapeKey,
  resolveRecoveryBannerLayout,
  toggleInspectorSection,
} from '../src/utils/drawingInspectorAndRailI18n.ts';
import {
  formatPublicTitleBlockRevision,
  sanitizeSurfaceRoughnessToken,
  sanitizeVectorExportSummary,
  shouldHideExportSdkBadge,
} from '../src/utils/drawingPublicLabelSanitizer.ts';

describe('drawingSheetModeAndDetail', () => {
  it('keeps active A4 sheet size synced with vector export defaults', () => {
    assert.equal(syncVectorExportSheetSize('A4', 'A3'), 'A4');
    assert.equal(syncVectorExportSheetSize(undefined, undefined), 'A4');
    assert.equal(syncVectorExportSheetSize(null, 'A3'), 'A3');
  });

  it('prevents forced mode switch on Detail A and projects geometry inside circle', () => {
    const plan = planDrawingModeTransition('standard', 'add-detail-view', 'A4', 'ko');
    assert.equal(plan.nextMode, 'standard');
    assert.equal(plan.sheetSize, 'A4');
    assert.equal(plan.preservesExistingAnnotations, true);
    assert.equal(plan.notice, null);

    const detail = computeDetailViewProjection(
      [
        { x1: 2, y1: 1, x2: 6, y2: 1 },
        { x1: 50, y1: 50, x2: 60, y2: 60 },
      ],
      [0, 0],
      10,
      2,
      'A',
      'ko',
    );
    assert.equal(detail.hasGeometry, true);
    assert.equal(detail.segments.length, 1);
    assert.deepEqual(detail.segments[0], { x1: 4, y1: 2, x2: 12, y2: 2 });
    assert.equal(detail.label, '상세 A · 2:1');
    assert.equal(detail.emptyReason, null);
  });
});

describe('drawingInspectorAndRailI18n', () => {
  it('provides localized title and aria-label for all 8 left rail buttons', () => {
    const koItems = getDrawingToolRailItems('ko');
    assert.equal(koItems.length, 8);
    for (const item of koItems) {
      assert.ok(item.title.length > 0);
      assert.equal(item.title, item.ariaLabel);
    }
    assert.equal(koItems[1].title, '시트 맞춤');
  });

  it('collapses inspector defaults, dedupes controls, and clears snap marker on Escape', () => {
    assert.equal(DEFAULT_DRAWING_INSPECTOR_SECTIONS[0].expanded, true);
    assert.equal(DEFAULT_DRAWING_INSPECTOR_SECTIONS[1].expanded, false);
    assert.equal(DRAWING_DEDUPED_CONTROL_MAP.detail, 'views-and-details.detail-view');

    const toggled = toggleInspectorSection(DEFAULT_DRAWING_INSPECTOR_SECTIONS, 'annotations');
    assert.equal(toggled.find((s) => s.id === 'annotations')?.expanded, true);

    assert.ok(getInspectionCsvDisabledTooltip(0, 'ko'));
    assert.equal(getInspectionCsvDisabledTooltip(2, 'ko'), null);

    const layout = resolveRecoveryBannerLayout(true, 360);
    assert.equal(layout.avoidsAutoDimension, true);
    assert.equal(layout.rightOffsetPx, 372);

    const escaped = handleDrawingEscapeKey({
      activeTool: 'linear-dim',
      snapMarker: [12, 24],
    });
    assert.equal(escaped.activeTool, 'select');
    assert.equal(escaped.snapMarker, null);
  });
});

describe('drawingPublicLabelSanitizer', () => {
  it('strips SRC hashes, internal face/setup tokens, SDK badges, and debug edge counts', () => {
    assert.equal(
      formatPublicTitleBlockRevision('SRC d195196b18ee0a9d', 2, 'ko'),
      '리비전 2',
    );
    assert.equal(sanitizeSurfaceRoughnessToken('face:top', 'ko'), '윗면');
    assert.equal(sanitizeSurfaceRoughnessToken('setup-op1', 'ko'), '셋업 1');
    assert.equal(
      sanitizeVectorExportSummary(
        '1:1 · A4 · front 16, top 12, right 14, isometric 18 edges',
      ),
      '1:1 · A4',
    );
    assert.equal(shouldHideExportSdkBadge('SDK'), true);
    assert.equal(shouldHideExportSdkBadge('ISO'), false);
  });
});
