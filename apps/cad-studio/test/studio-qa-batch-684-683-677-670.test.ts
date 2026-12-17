import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveConstraintBadgePlacement } from '../src/sketch/constraintBadgeFilter';
import { resolveSlotDimensionReadout } from '../src/sketch/slotDimensionReadout';
import { buildVisibleFeatureTreeRows } from '../src/ui/modelTreeBossNodes';
import { formatGridStepLabel, formatLengthInUnit } from '../src/ui/unitDisplayFormat';

test('#684: hides H badge on diagonal/polygon edges and offsets badge away from length label', () => {
  const horiz = resolveConstraintBadgePlacement({ x0: 0, y0: 0, x1: 20, y1: 0 });
  assert.equal(horiz.showHorizontal, true);
  assert.equal(horiz.showVertical, false);
  assert.ok(Math.hypot(horiz.offsetPx[0], horiz.offsetPx[1]) >= 14);

  const diag = resolveConstraintBadgePlacement({ x0: 0, y0: 0, x1: 20, y1: 15 });
  assert.equal(diag.showHorizontal, false);
  assert.equal(diag.showVertical, false);

  const vert = resolveConstraintBadgePlacement({ x0: 5, y0: 0, x1: 5, y1: 18 });
  assert.equal(vert.showVertical, true);
  assert.equal(vert.showHorizontal, false);
});

test('#683: derives consistent non-zero slot width instead of rendering 44.4 × 0', () => {
  const fromRadius = resolveSlotDimensionReadout({ overallLengthMm: 44.4, widthMm: 0, radiusMm: 8 });
  assert.equal(fromRadius.widthMm, 16);
  assert.equal(fromRadius.label, '44.4 × 16');

  const fromArea = resolveSlotDimensionReadout({ overallLengthMm: 44.4, widthMm: 0, areaMm2: 633.4 });
  assert.ok(fromArea.widthMm > 14 && fromArea.widthMm < 17);
  assert.doesNotMatch(fromArea.label, /× 0$/);
});

test('#677: keeps joined boss features visible in model tree with live distance labels', () => {
  const rows = buildVisibleFeatureTreeRows([
    { id: 'f_plate', kind: 'extrude', label: 'Extrude', booleanOp: 'new', distanceMm: 8 },
    { id: 'f_boss', kind: 'cylinder', label: 'Cylinder', booleanOp: 'join', distanceMm: 18 },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[1].label, 'Cylinder 18');
  assert.equal(rows[1].isJoinedBoss, true);
});

test('#670: formats section offsets and grid labels using the active display unit', () => {
  assert.equal(formatLengthInUnit(-41.5, 'mm'), '-41.5mm');
  assert.equal(formatLengthInUnit(-25.4, 'in'), '-1in');
  assert.equal(formatGridStepLabel(25.4, 'in'), '1in');
  assert.equal(formatGridStepLabel(1, 'mm'), '1mm');
});
