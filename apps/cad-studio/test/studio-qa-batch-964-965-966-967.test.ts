import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildConsistentAssemblyBomSummary,
  computeAssemblyDofWithLocks,
  preserveMassPropertiesAfterRigidMove,
} from '../src/features/assembly/assemblyBomAndLockIntegrity.ts';
import {
  formatInterferencePairLabel,
  formatUnreachableJointWarning,
  stripInternalLibraryDevNotes,
} from '../src/features/assembly/assemblyIdAndNoticeSanitizer.ts';
import {
  ASSEMBLY_PANEL_TEXT_STYLE,
  computeAssemblyRibbonCompactMode,
  getAssemblyRibbonCoreItems,
} from '../src/features/assembly/assemblyRibbonAndPanelLayout.ts';
import {
  computePerforateDialogHeight,
  resolveCpuBadgeClearOfOriginGizmo,
  sanitizeSheetSurfaceError,
} from '../src/features/sheet/sheetSurfaceErrorAndLayoutGuards.ts';

test('keeps assembly BOM summary consistent, applies Lock to DOF, and retains mass after move', () => {
  const bom = buildConsistentAssemblyBomSummary([
    { id: 'p1', partName: 'T-slot profile 20 20×20', isPurchased: false, massG: 104.8, volumeMm3: 38800, locked: true, dofWhenUnlocked: 6 },
    { id: 'p2', partName: 'Angle bracket 20', isPurchased: true, massG: 61.6, volumeMm3: 22800, locked: false, dofWhenUnlocked: 6 },
  ]);

  assert.equal(bom.partCount, 2);
  assert.equal(bom.purchasedCount, 1);
  assert.equal(bom.totalMassG, 166.4);
  assert.equal(bom.rows[0]?.displayName, 'T-slot profile 20 20×20');
  assert.equal(bom.summaryMatchesRows, true);

  const dof = computeAssemblyDofWithLocks([
    { id: 'p1', locked: true, dofWhenUnlocked: 6 },
    { id: 'p2', locked: false, dofWhenUnlocked: 6 },
  ]);
  assert.equal(dof.totalDof, 6);
  assert.equal(dof.lockedCount, 1);
  assert.equal(dof.movableCount, 1);

  const moved = preserveMassPropertiesAfterRigidMove(
    { massG: 104.8, volumeMm3: 38800, surfaceAreaMm2: 17338 },
    { massG: null, volumeMm3: null, surfaceAreaMm2: 17338 },
  );
  assert.equal(moved.massG, 104.8);
  assert.equal(moved.volumeMm3, 38800);
});

test('replaces assembly internal IDs and strips internal legal review notes', () => {
  const names = { body_1: 'Extrude 8', p1: 'Angle bracket 20', p2: 'T-slot profile 20' };
  assert.equal(formatInterferencePairLabel('body_1', 'p1', names), 'Extrude 8 ∩ Angle bracket 20');

  const warn = formatUnreachableJointWarning('T-slot profile 20 (p1)', 'Base part (base)', 'ko');
  assert.doesNotMatch(warn, /\(p1\)|\(base\)/);
  assert.match(warn, /기준 파트/);

  const note = stripInternalLibraryDevNotes(
    'CC0-1.0 (written for BaroCSS; legal review before release) · 추정치 17건',
  );
  assert.doesNotMatch(note, /legal review before release/i);
  assert.equal(note, '추정치 17건');
});

test('exposes BOM and Joints in 1280px compact ribbon and enforces keep-all panel text style', () => {
  const items = getAssemblyRibbonCoreItems('ko');
  assert.ok(items.some((item) => item.id === 'bom' && item.priority === 'primary'));
  assert.ok(items.some((item) => item.id === 'joints' && item.priority === 'primary' && item.tooltip.length > 0));

  const compact = computeAssemblyRibbonCompactMode(1280, 960);
  assert.equal(compact.mode, 'compact');
  assert.equal(compact.primaryClipped, false);
  assert.equal(ASSEMBLY_PANEL_TEXT_STYLE.wordBreak, 'keep-all');
});

test('sanitizes EDGE_NOT_SHEET and b4 IDs, reserves Perforate slot height, and clears CPU badge', () => {
  const edgeErr = sanitizeSheetSurfaceError(
    '[EDGE_NOT_SHEET] n3.leg0.a|n3.start is not a corner of the sheet',
    'ko',
  );
  assert.equal(edgeErr.code, 'EDGE_NOT_SHEET');
  assert.doesNotMatch(edgeErr.message, /EDGE_NOT_SHEET|n3\.leg0\.a/);
  assert.match(edgeErr.message, /판금 굽힘 모서리/);

  const capLabel = sanitizeSheetSurfaceError('곡면 돌출 20 (1 edge) (b4)', 'ko');
  assert.doesNotMatch(capLabel.message, /\(b4\)/);

  const hidden = computePerforateDialogHeight(280, 56, false);
  const shown = computePerforateDialogHeight(280, 56, true);
  assert.equal(hidden.totalHeightPx, shown.totalHeightPx);
  assert.equal(shown.layoutShifted, false);

  const cpu = resolveCpuBadgeClearOfOriginGizmo(
    { x: 16, y: 860, width: 48, height: 22 },
    { x: 12, y: 820, width: 64, height: 64 },
    12,
  );
  assert.equal(cpu.adjusted, true);
  assert.ok(cpu.rect.x >= 12 + 64 + 12);
});
