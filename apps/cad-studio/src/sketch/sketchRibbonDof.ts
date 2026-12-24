import type { SketchState } from '../viewport/Viewport';
import { getSketchShapes } from './sketch2dTransform';
import { computeSketchDofReport, type SketchDofReport } from './sketchDofReport';

export type RibbonDofTone = 'idle' | 'fully-defined' | 'under-defined' | 'over-constrained';

export interface RibbonSketchDofSummary {
  readonly tone: RibbonDofTone;
  readonly entityCount: number;
  readonly dof: number;
  readonly label: string;
}

export interface SketchConstraintPreset {
  readonly id: 'coincident' | 'midpoint' | 'parallel' | 'perpendicular' | 'tangent' | 'equal' | 'symmetric' | 'fix';
  readonly label: string;
  readonly shortLabel: string;
  readonly glyph: string;
  readonly hint: string;
}

export const SKETCH_CONSTRAINT_PRESETS: readonly SketchConstraintPreset[] = Object.freeze([
  Object.freeze({ id: 'coincident', label: 'Coincident', shortLabel: 'Coinc', glyph: '⊙', hint: 'Lock two endpoints or point-on-curve together' }),
  Object.freeze({ id: 'midpoint', label: 'Midpoint', shortLabel: 'Mid', glyph: '△', hint: 'Snap a point or circle center to the exact midpoint of a line segment' }),
  Object.freeze({ id: 'parallel', label: 'Parallel', shortLabel: 'Paral', glyph: '∥', hint: 'Keep two line segments parallel' }),
  Object.freeze({ id: 'perpendicular', label: 'Perpendicular', shortLabel: 'Perp', glyph: '⊥', hint: 'Lock two segments at 90°' }),
  Object.freeze({ id: 'tangent', label: 'Tangent', shortLabel: 'Tang', glyph: '⏣', hint: 'Make an arc or circle smooth tangent to a line or arc' }),
  Object.freeze({ id: 'equal', label: 'Equal', shortLabel: 'Equal', glyph: '=', hint: 'Constrain two lengths or radii to stay equal' }),
  Object.freeze({ id: 'symmetric', label: 'Symmetric', shortLabel: 'Sym', glyph: '⫰', hint: 'Mirror geometry symmetrically across a centerline' }),
  Object.freeze({ id: 'fix', label: 'Fix', shortLabel: 'Fix', glyph: '⚓', hint: 'Anchor a vertex or entity at its current coordinates' }),
]);

export interface ComputeRibbonSketchDofOptions {
  readonly dofReport?: SketchDofReport | null;
}

/**
 * Computes a live, zero-throw DOF summary for the Sketch ribbon solver status pill.
 * Uses `@barocss/cad-model/sketch`'s GCS diagnostics (`diagnoseSketchWithGcs`) so users
 * always see whether the sketch is Ready, Under-defined (N DOF), Fully defined, or Over-constrained.
 */
export function computeRibbonSketchDofSummary(
  sketch: SketchState | null,
  precomputed?: ComputeRibbonSketchDofOptions,
): RibbonSketchDofSummary {
  if (!sketch) {
    return Object.freeze({ tone: 'idle', entityCount: 0, dof: 0, label: 'Sketch Ready' });
  }
  const shapes = getSketchShapes(sketch);
  if (shapes.length === 0) {
    return Object.freeze({ tone: 'idle', entityCount: 0, dof: 0, label: 'Ready · 0 entities' });
  }

  let entityCount = 0;
  for (const shape of shapes) {
    if (shape.kind === 'polygon') {
      entityCount += Math.max(1, shape.points.length);
    } else if (shape.kind === 'rectangle') {
      entityCount += 4;
    } else {
      entityCount += 1;
    }
  }

  const report = precomputed && 'dofReport' in precomputed
    ? (precomputed.dofReport ?? null)
    : computeSketchDofReport(sketch);
  if (!report) {
    return Object.freeze({
      tone: 'under-defined',
      entityCount,
      dof: Math.max(2, entityCount * 2),
      label: `Under-defined · ${Math.max(2, entityCount * 2)} DOF`,
    });
  }
  if (report.status === 'over-constrained') {
    return Object.freeze({
      tone: 'over-constrained',
      entityCount,
      dof: 0,
      label: 'Over-constrained',
    });
  }
  if (report.status === 'fully-constrained' || report.dof === 0) {
    return Object.freeze({
      tone: 'fully-defined',
      entityCount,
      dof: 0,
      label: 'Fully defined ✓',
    });
  }
  return Object.freeze({
    tone: 'under-defined',
    entityCount,
    dof: report.dof,
    label: `Under-defined · ${report.dof} DOF`,
  });
}
