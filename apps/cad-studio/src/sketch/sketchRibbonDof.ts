import { diagnoseSketchWithGcs } from '@barocss/cad-model/sketch';
import type { SketchState } from '../viewport/Viewport';

export type RibbonDofTone = 'idle' | 'fully-defined' | 'under-defined' | 'over-constrained';

export interface RibbonSketchDofSummary {
  readonly tone: RibbonDofTone;
  readonly entityCount: number;
  readonly dof: number;
  readonly label: string;
}

export interface SketchConstraintPreset {
  readonly id: 'coincident' | 'parallel' | 'perpendicular' | 'tangent' | 'equal' | 'symmetric' | 'fix';
  readonly label: string;
  readonly shortLabel: string;
  readonly glyph: string;
  readonly hint: string;
}

export const SKETCH_CONSTRAINT_PRESETS: readonly SketchConstraintPreset[] = Object.freeze([
  Object.freeze({ id: 'coincident', label: 'Coincident', shortLabel: 'Coinc', glyph: '⊙', hint: 'Lock two endpoints or point-on-curve together' }),
  Object.freeze({ id: 'parallel', label: 'Parallel', shortLabel: 'Paral', glyph: '∥', hint: 'Keep two line segments parallel' }),
  Object.freeze({ id: 'perpendicular', label: 'Perpendicular', shortLabel: 'Perp', glyph: '⊥', hint: 'Lock two segments at 90°' }),
  Object.freeze({ id: 'tangent', label: 'Tangent', shortLabel: 'Tang', glyph: '⏣', hint: 'Make an arc or circle smooth tangent to a line or arc' }),
  Object.freeze({ id: 'equal', label: 'Equal', shortLabel: 'Equal', glyph: '=', hint: 'Constrain two lengths or radii to stay equal' }),
  Object.freeze({ id: 'symmetric', label: 'Symmetric', shortLabel: 'Sym', glyph: '⫰', hint: 'Mirror geometry symmetrically across a centerline' }),
  Object.freeze({ id: 'fix', label: 'Fix', shortLabel: 'Fix', glyph: '⚓', hint: 'Anchor a vertex or entity at its current coordinates' }),
]);

/**
 * Computes a live, zero-throw DOF summary for the Sketch ribbon solver status pill.
 * Uses `@barocss/cad-model/sketch`'s GCS diagnostics (`diagnoseSketchWithGcs`) so users
 * always see whether the sketch is Ready, Under-defined (N DOF), Fully defined, or Over-constrained.
 */
export function computeRibbonSketchDofSummary(sketch: SketchState | null): RibbonSketchDofSummary {
  if (!sketch) {
    return Object.freeze({ tone: 'idle', entityCount: 0, dof: 0, label: 'Sketch Ready' });
  }
  const shapes = [
    ...(sketch.done ?? []),
    ...(sketch.shape ? [sketch.shape] : []),
  ];
  if (shapes.length === 0) {
    return Object.freeze({ tone: 'idle', entityCount: 0, dof: 0, label: 'Ready · 0 entities' });
  }

  let totalDof = 0;
  let overConstrained = false;
  let entityCount = 0;

  for (const shape of shapes) {
    if (shape.kind === 'polygon') {
      entityCount += Math.max(1, shape.points.length);
      if (shape.pending || shape.points.length < 3) {
        totalDof += Math.max(2, shape.points.length * 2);
        continue;
      }
      try {
        const diag = diagnoseSketchWithGcs(shape);
        if (!diag) {
          totalDof += Math.max(2, shape.points.length * 2);
        } else if (
          diag.status === 'over-constrained' ||
          diag.conflictingConstraintIds.length > 0 ||
          diag.redundantConstraintIds.length > 0
        ) {
          overConstrained = true;
        } else {
          totalDof += Math.max(0, diag.dof);
        }
      } catch {
        totalDof += 2;
      }
    } else if (shape.kind === 'circle') {
      entityCount += 1;
      totalDof += 3;
    } else if (shape.kind === 'rectangle') {
      entityCount += 4;
      totalDof += 4;
    } else {
      entityCount += 1;
      totalDof += 2;
    }
  }

  if (overConstrained) {
    return Object.freeze({
      tone: 'over-constrained',
      entityCount,
      dof: 0,
      label: 'Over-constrained',
    });
  }
  if (totalDof === 0) {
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
    dof: totalDof,
    label: `Under-defined · ${totalDof} DOF`,
  });
}
