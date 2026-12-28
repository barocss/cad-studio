import { openChainGuidance } from '../app/sketchOpenGuidance';
import { loadStudioLocale, t as studioT, type StudioLocale, type StudioMessageKey } from '../i18n/studioI18n';
import { isShapeFixed } from '../sketch/sketch2dTransform';
import { hasAutoExtrudableRegion } from '../sketch/sketchUxV2';
import { collectSketchRegions } from '../sketch/vectorNetworkSketch';

/** Matches `computeSketchDofReport` DOF accounting for primitive shapes (`rectangle`, `circle`, `slot`). */
function computePrimitiveShapeDof(shape: SketchShape): number {
  const fixed = isShapeFixed(shape);
  if (shape.kind === 'rectangle') {
    const hasW = Boolean(shape.expressions?.width);
    const hasH = Boolean(shape.expressions?.height);
    return Math.max(0, 4 - (fixed ? 2 : 0) - (hasW ? 1 : 0) - (hasH ? 1 : 0));
  }
  if (shape.kind === 'circle') {
    const hasDiam = Boolean(shape.expressions?.diameter);
    return Math.max(0, 3 - (fixed ? 2 : 0) - (hasDiam ? 1 : 0));
  }
  if (shape.kind === 'slot') {
    const hasLen = Boolean(shape.expressions?.length);
    const hasWidth = Boolean(shape.expressions?.width);
    return Math.max(0, 4 - (fixed ? 2 : 0) - (hasLen ? 1 : 0) - (hasWidth ? 1 : 0));
  }
  return 0;
}
import type { SketchShape, SketchState } from '@barocss/cad-model/sketch';
import type { SolveResult } from '@barocss/cad-model/sketch';
import { wellFormedBezier } from '@barocss/cad-model/sketch';
import { evaluateEquationCurveShape, liveBand, sketchTextShapeError, wellFormedEquationCurve } from '@barocss/cad-model/sketch';
import { ellipseMatches } from '@barocss/cad-model/sketch/ellipse';
import { redundancy } from '@barocss/cad-model/sketch';

export type SketchBadgeTone = 'ok' | 'warn' | 'error' | 'muted';

export interface SketchProfileSummary {
  closedProfiles: number;
  openEnds: number;
  profileLabel: string;
  profileTone: SketchBadgeTone;
  constraintLabel: string | null;
  constraintTone: SketchBadgeTone;
  readyToExtrude: boolean;
}

const PROFILE_NONE = { closed: false, openEnds: 0 } as const;
const PROFILE_CLOSED = { closed: true, openEnds: 0 } as const;
const PROFILE_OPEN_TWO = { closed: false, openEnds: 2 } as const;
const EMPTY_PARAMETERS: Readonly<Record<string, number>> = {};
const EMPTY_SHAPES: readonly SketchShape[] = [];

function classifyShapeProfile(
  shape: SketchShape,
  parameters: Readonly<Record<string, number>>,
): { closed: boolean; openEnds: number } {
  if ((shape as { construction?: boolean }).construction) {
    return PROFILE_NONE;
  }
  switch (shape.kind) {
    case 'rectangle': {
      const w = Math.abs(shape.b[0] - shape.a[0]);
      const h = Math.abs(shape.b[1] - shape.a[1]);
      return w > 1e-6 && h > 1e-6 ? PROFILE_CLOSED : PROFILE_NONE;
    }
    case 'circle':
      return shape.r > 0 ? PROFILE_CLOSED : PROFILE_NONE;
    case 'slot':
      return shape.r > 0 ? PROFILE_CLOSED : PROFILE_OPEN_TWO;
    case 'polygon':
      if (
        shape.closed &&
        !shape.pending &&
        (shape.points.length >= 3 ||
          (shape.points.length === 2 &&
            (Boolean(shape.bulges?.some(b => Math.abs(b) > 1e-6)) || Boolean(shape.beziers?.some(Boolean)))))
      ) {
        return PROFILE_CLOSED;
      }
      return shape.points.length >= 2 ? PROFILE_OPEN_TWO : PROFILE_NONE;
    case 'bezier':
      return wellFormedBezier(shape) ? PROFILE_OPEN_TWO : PROFILE_NONE;
    case 'equation-curve': {
      if (!wellFormedEquationCurve(shape)) return PROFILE_OPEN_TWO;
      const ev = evaluateEquationCurveShape(shape, parameters);
      if (!ev.ok) return PROFILE_OPEN_TWO;
      return ev.result.closedProfile ? PROFILE_CLOSED : PROFILE_OPEN_TWO;
    }
    case 'text':
    default:
      return PROFILE_NONE;
  }
}

/**
 * Summarizes the active sketch's profile readiness (closed loops vs open ends)
 * and constraint/DOF status for the Sketch Inspector badge strip and quick-Extrude CTA.
 */
export function sketchProfileSummary(
  sketch: Pick<SketchState, 'shape' | 'done' | 'band'> & Partial<Pick<SketchState, 'selectedRegionIds'>>,
  solved: SolveResult | null,
  parameters: Readonly<Record<string, number>> = EMPTY_PARAMETERS,
  locale: StudioLocale = loadStudioLocale(),
): SketchProfileSummary {
  const tr = (key: StudioMessageKey, params?: Record<string, string | number>) => studioT(locale, key, params);
  const shapes: SketchShape[] = [
    ...(sketch.done ?? EMPTY_SHAPES),
    ...(sketch.shape ? [sketch.shape] : []),
  ];
  let closedProfiles = 0;
  let openEnds = 0;
  let openPaths = 0;
  let validBand = false;
  if (sketch.band) {
    const lb = liveBand(sketch as SketchState);
    if (lb && !('error' in lb)) {
      closedProfiles += 1;
      validBand = true;
    }
  }
  for (const item of shapes) {
    const info = classifyShapeProfile(item, parameters);
    if (info.closed) closedProfiles += 1;
    if (info.openEnds > 0) openPaths += 1;
    openEnds += info.openEnds;
  }

  const detectedRegionCount = collectSketchRegions(shapes).length;
  const effectiveClosedCount = detectedRegionCount > 0 ? detectedRegionCount : closedProfiles;

  let profileLabel: string;
  let profileTone: SketchBadgeTone;
  if (effectiveClosedCount > 0 && openEnds === 0) {
    profileLabel = tr('sketch.summary.closedProfileReady', { count: effectiveClosedCount });
    profileTone = 'ok';
  } else if (openEnds > 0) {
    profileLabel = effectiveClosedCount > 0
      ? tr('sketch.summary.closedAndOpenEnds', { closed: effectiveClosedCount, open: openEnds })
      : tr('sketch.summary.openContour', { open: openEnds });
    profileTone = 'warn';
  } else {
    profileLabel = tr('sketch.summary.drawProfile');
    profileTone = 'muted';
  }

  let constraintLabel: string | null = null;
  let constraintTone: SketchBadgeTone = 'muted';
  let isFullyConstrained = false;
  const active = sketch.shape;
  if (validBand) {
    constraintLabel = tr('sketch.summary.bandProfile');
    constraintTone = 'ok';
  } else if (active) {
    if (active.kind === 'polygon') {
      if (active.closed && !active.pending) {
        if (active.ellipse && ellipseMatches(active)) {
          constraintLabel = tr('sketch.summary.ellipse');
          constraintTone = 'ok';
        } else if (solved) {
          if (!solved.ok) {
            if (/too many points|64 segments/i.test(solved.reason ?? '')) {
              constraintLabel = tr('sketch.summary.complexOutline');
              constraintTone = 'muted';
            } else {
              constraintLabel = tr('sketch.summary.constraintConflict');
              constraintTone = 'error';
            }
          } else {
            const extra = redundancy(solved);
            if (extra > 0) {
              constraintLabel = tr('sketch.summary.overConstrained', { count: extra });
              constraintTone = 'error';
            } else if (solved.dof === 0) {
              constraintLabel = tr('sketch.summary.fullyConstrained');
              constraintTone = 'ok';
              isFullyConstrained = true;
            } else {
              constraintLabel = tr('sketch.summary.underConstrained', { dof: solved.dof });
              constraintTone = 'warn';
            }
          }
        } else {
          constraintLabel = tr('sketch.summary.fullyConstrained');
          constraintTone = 'ok';
          isFullyConstrained = true;
        }
      }
    } else if (active.kind === 'rectangle' || active.kind === 'circle' || active.kind === 'slot') {
      const primDof = computePrimitiveShapeDof(active);
      if (primDof > 0) {
        constraintLabel = tr('sketch.summary.underConstrained', { dof: primDof });
        constraintTone = 'warn';
      } else {
        constraintLabel = tr('sketch.summary.fullyConstrained');
        constraintTone = 'ok';
        isFullyConstrained = true;
      }
    }
  }
  if (openEnds > 0 && isFullyConstrained) {
    constraintLabel = tr('sketch.summary.activeShapeConstrained');
    constraintTone = 'muted';
  }

  const hasActiveRegions = (sketch.selectedRegionIds?.length ?? 0) > 0;
  const hasDetectedRegions = effectiveClosedCount > 0 || hasActiveRegions || hasAutoExtrudableRegion(shapes, sketch.selectedRegionIds);
  const readyToExtrude = effectiveClosedCount > 0 || hasActiveRegions || hasDetectedRegions;
  const effectiveProfileLabel =
    hasActiveRegions && openPaths > 0
      ? tr(
          openPaths === 1 ? 'sketch.summary.regionReadyOpenGuidesOne' : 'sketch.summary.regionReadyOpenGuidesMany',
          { count: sketch.selectedRegionIds?.length ?? 1, open: openPaths },
        )
      : effectiveClosedCount > 0 && openPaths > 0
        ? tr(
            openPaths === 1 ? 'sketch.summary.closedReadyOpenGuidesOne' : 'sketch.summary.closedReadyOpenGuidesMany',
            { count: effectiveClosedCount, open: openPaths },
          )
        : hasDetectedRegions && openPaths > 0
          ? tr(
              openPaths === 1 ? 'sketch.summary.enclosedReadyOpenGuidesOne' : 'sketch.summary.enclosedReadyOpenGuidesMany',
              { open: openPaths },
            )
          : profileLabel;
  const effectiveProfileTone: SketchBadgeTone = readyToExtrude ? 'ok' : profileTone;

  return {
    closedProfiles: effectiveClosedCount,
    openEnds,
    profileLabel: effectiveProfileLabel,
    profileTone: effectiveProfileTone,
    constraintLabel,
    constraintTone,
    readyToExtrude,
  };
}

const STATUS_EMPTY = { text: '', warn: false } as const;

export function sketchStatus(s: SketchShape | null, solved: SolveResult | null, tool?: string, parameters: Readonly<Record<string, number>> = {}): { readonly text: string; readonly warn: boolean } {
  if (!s) return STATUS_EMPTY;
  const locale = loadStudioLocale();
  if (s.kind === 'slot') {
    return s.r > 0
      ? { text: studioT(locale, 'sketch.status.slot'), warn: false }
      : { text: studioT(locale, 'sketch.status.slotDraft'), warn: true };
  }
  if (s.kind === 'text') {
    const err = sketchTextShapeError(s);
    return err ? { text: err, warn: true } : { text: studioT(locale, 'sketch.status.textHint', { text: s.text.slice(0, 18) }), warn: false };
  }
  if (s.kind === 'bezier') {
    if (!wellFormedBezier(s)) return { text: studioT(locale, 'sketch.status.bezierInvalid'), warn: true };
    if (s.poles.length === 3) {
      return tool === 'bezier'
        ? { text: studioT(locale, 'sketch.status.bezierQuadActive'), warn: true }
        : { text: studioT(locale, 'sketch.status.bezierQuad'), warn: false };
    }
    return { text: studioT(locale, 'sketch.status.bezierCubic'), warn: false };
  }
  if (s.kind === 'equation-curve') {
    if (!wellFormedEquationCurve(s)) {
      return { text: studioT(locale, 'sketch.status.equationCurveIncomplete'), warn: true };
    }
    const ev = evaluateEquationCurveShape(s, parameters);
    if (!ev.ok) return { text: ev.error, warn: true };
    const mode = s.mode === 'parametric' ? 'x(t), y(t)' : 'y = f(x)';
    return ev.result.closedProfile
      ? { text: studioT(locale, 'sketch.status.equationCurveClosed', { mode }), warn: false }
      : { text: studioT(locale, 'sketch.status.equationCurveOpen', { mode }), warn: !s.construction };
  }
  if (s.kind !== 'polygon') {
    const primDof = computePrimitiveShapeDof(s);
    if (primDof > 0) {
      return { text: studioT(locale, 'sketch.summary.underConstrained', { dof: primDof }), warn: true };
    }
    return { text: studioT(locale, 'sketch.status.fullyDefined'), warn: false };
  }
  if (!s.closed && !s.pending && s.construction) return { text: studioT(locale, 'sketch.status.openConstruction'), warn: false };
  if (!s.closed) return { text: openChainGuidance(s, tool), warn: true };
  if (s.pending) return { text: studioT(locale, 'sketch.status.pendingArc'), warn: true };
  if (s.ellipse && ellipseMatches(s)) return { text: studioT(locale, 'sketch.status.ellipse'), warn: false };
  if (!solved) return { text: studioT(locale, 'sketch.status.outlineClosed'), warn: false };
  if (!solved.ok) return { text: solved.reason, warn: true };
  const extra = redundancy(solved);
  if (extra > 0) return { text: `Over-defined · ${extra} redundant`, warn: true };
  return solved.dof === 0 ? { text: studioT(locale, 'sketch.status.fullyDefined'), warn: false }
    : { text: studioT(locale, 'sketch.summary.underConstrained', { dof: solved.dof }), warn: true };
}
