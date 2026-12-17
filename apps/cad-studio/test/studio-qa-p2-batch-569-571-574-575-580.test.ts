import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeChamferDiagnosticSummary } from '../src/modeling/chamferDiagnosticSummary.ts';
import { inferParameterDisplayUnit } from '../src/parameters/parameterUnitInference.ts';
import { planSubdPrimitiveSpawn } from '../src/subd/subdPrimitiveSpawn.ts';
import { buildFilletSelectionSummary } from '../src/modeling/filletSelectionSummary.ts';
import {
  CANONICAL_EXPORT_FORMATS,
  formatAreaForUnit,
  formatLengthForUnit,
} from '../src/viewport/documentUnitConversion.ts';

describe('QA P2 batch (#569, #571, #574, #575, #580)', () => {
  it('scopes chamfer rejection diagnostics to selected edges and adjacent face height (#569)', () => {
    const summary = computeChamferDiagnosticSummary({
      selectedEdgeCount: 3,
      failingEdgeCount: 3,
      requestedDistanceMm: 50,
      minAdjacentFaceSpanMm: 9,
    });
    assert.deepEqual(summary, {
      chamferableCount: 0,
      selectedEdgeCount: 3,
      safeMaxMm: 9,
      requestedDistanceMm: 50,
    });
  });

  it('infers mm for CNC Flange length parameters instead of deg (#571)', () => {
    assert.equal(inferParameterDisplayUnit('flange_radius'), 'mm');
    assert.equal(inferParameterDisplayUnit('bore_radius'), 'mm');
    assert.equal(inferParameterDisplayUnit('draft_angle'), 'deg');
  });

  it('spawns first SubD primitive at origin with auto-fit enabled (#574)', () => {
    assert.deepEqual(planSubdPrimitiveSpawn(0, 24), {
      position: [0, 0, 0],
      shouldFitCamera: true,
    });
    assert.deepEqual(planSubdPrimitiveSpawn(1, 24), {
      position: [32, 0, 0],
      shouldFitCamera: true,
    });
  });

  it('unifies fillet header and footer selected edge counts (#575)', () => {
    const summary = buildFilletSelectionSummary(['e1', 'e1'], 14);
    assert.equal(summary.selectedCount, 1);
    assert.equal(summary.headerCountLabel, '1/14');
    assert.equal(summary.footerCountLabel, '1');
  });

  it('converts length and area displays to inches and includes OBJ in export formats (#580)', () => {
    assert.equal(formatLengthForUnit(25.4, 'in'), '1 in');
    assert.equal(formatAreaForUnit(1998.06, 'in'), '3.1 in²');
    assert.ok(CANONICAL_EXPORT_FORMATS.includes('obj'));
  });
});
