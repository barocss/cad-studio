import { openChainGuidance } from '../app/sketchOpenGuidance';
import { loadStudioLocale, t as studioT, type StudioLocale, type StudioMessageKey } from '../i18n/studioI18n';
import { hasAutoExtrudableRegion } from '../sketch/sketchUxV2';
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
    openEnds += info.openEnds;
  }

  let profileLabel: string;
  let profileTone: SketchBadgeTone;
  if (closedProfiles > 0 && openEnds === 0) {
    profileLabel = tr('sketch.summary.closedProfileReady', { count: closedProfiles });
    profileTone = 'ok';
  } else if (openEnds > 0) {
    profileLabel = closedProfiles > 0
      ? tr('sketch.summary.closedAndOpenEnds', { closed: closedProfiles, open: openEnds })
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
      constraintLabel = tr('sketch.summary.fullyConstrained');
      constraintTone = 'ok';
      isFullyConstrained = true;
    }
  }
  if (openEnds > 0 && isFullyConstrained) {
    constraintLabel = tr('sketch.summary.activeShapeConstrained');
    constraintTone = 'muted';
  }

  const hasActiveRegions = (sketch.selectedRegionIds?.length ?? 0) > 0;
  const hasDetectedRegions = closedProfiles > 0 || hasActiveRegions || hasAutoExtrudableRegion(shapes, sketch.selectedRegionIds);
  const readyToExtrude = closedProfiles > 0 || hasActiveRegions || hasDetectedRegions;
  const effectiveProfileLabel =
    hasActiveRegions && openEnds > 0
      ? tr(
          openEnds === 1 ? 'sketch.summary.regionReadyOpenGuidesOne' : 'sketch.summary.regionReadyOpenGuidesMany',
          { count: sketch.selectedRegionIds?.length ?? 1, open: openEnds },
        )
      : closedProfiles > 0 && openEnds > 0
        ? tr(
            openEnds === 1 ? 'sketch.summary.closedReadyOpenGuidesOne' : 'sketch.summary.closedReadyOpenGuidesMany',
            { count: closedProfiles, open: openEnds },
          )
        : hasDetectedRegions && openEnds > 0
          ? tr(
              openEnds === 1 ? 'sketch.summary.enclosedReadyOpenGuidesOne' : 'sketch.summary.enclosedReadyOpenGuidesMany',
              { open: openEnds },
            )
          : profileLabel;
  const effectiveProfileTone: SketchBadgeTone = readyToExtrude ? 'ok' : profileTone;

  return {
    closedProfiles,
    openEnds,
    profileLabel: effectiveProfileLabel,
    profileTone: effectiveProfileTone,
    constraintLabel,
    constraintTone,
    readyToExtrude,
  };
}

const STATUS_EMPTY = { text: '', warn: false } as const;
const STATUS_SLOT = { text: 'Slot', warn: false } as const;
const STATUS_SLOT_DRAFT = { text: 'Click or drag the second centre, then click width', warn: true } as const;
const STATUS_BEZIER_INVALID = { text: 'Invalid Bézier control points', warn: true } as const;
const STATUS_BEZIER_QUAD_ACTIVE = { text: 'Quadratic Bézier · click 4th point for cubic', warn: true } as const;
const STATUS_BEZIER_QUAD = { text: 'Quadratic Bézier', warn: false } as const;
const STATUS_BEZIER_CUBIC = { text: 'Cubic Bézier', warn: false } as const;
const STATUS_FULLY_DEFINED = { text: 'Fully defined', warn: false } as const;
const STATUS_OPEN_CONSTRUCTION = { text: 'Open construction line', warn: false } as const;
const STATUS_PENDING_ARC = { text: 'Move to bend closing arc, click to place', warn: true } as const;
const STATUS_ELLIPSE = { text: 'Ellipse', warn: false } as const;
const STATUS_OUTLINE_CLOSED = { text: 'Outline closed', warn: false } as const;

export function sketchStatus(s: SketchShape | null, solved: SolveResult | null, tool?: string, parameters: Readonly<Record<string, number>> = {}): { readonly text: string; readonly warn: boolean } {
  if (!s) return STATUS_EMPTY;
  if (s.kind === 'slot') return s.r > 0 ? STATUS_SLOT : STATUS_SLOT_DRAFT;
  if (s.kind === 'text') {
    const err = sketchTextShapeError(s);
    return err ? { text: err, warn: true } : { text: `Text "${s.text.slice(0, 18)}" · Explode text to edit curves`, warn: false };
  }
  if (s.kind === 'bezier') return !wellFormedBezier(s) ? STATUS_BEZIER_INVALID
    : s.poles.length === 3 ? (tool === 'bezier' ? STATUS_BEZIER_QUAD_ACTIVE : STATUS_BEZIER_QUAD) : STATUS_BEZIER_CUBIC;
  if (s.kind === 'equation-curve') {
    const locale = loadStudioLocale();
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
  if (s.kind !== 'polygon') return STATUS_FULLY_DEFINED;
  if (!s.closed && !s.pending && s.construction) return STATUS_OPEN_CONSTRUCTION;
  if (!s.closed) return { text: openChainGuidance(s, tool), warn: true };
  if (s.pending) return STATUS_PENDING_ARC;
  if (s.ellipse && ellipseMatches(s)) return STATUS_ELLIPSE;
  if (!solved) return STATUS_OUTLINE_CLOSED;
  if (!solved.ok) return { text: solved.reason, warn: true };
  const extra = redundancy(solved);
  if (extra > 0) return { text: `Over-defined · ${extra} redundant`, warn: true };
  return solved.dof === 0 ? STATUS_FULLY_DEFINED
    : { text: `Under-defined · ${solved.dof} DOF`, warn: true };
}
