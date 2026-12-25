import type { Dispatch, SetStateAction, RefObject } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult, Vec3 } from '@barocss/cad-model/engine';
import { DRAFT_EDIT, patchValues, refOf, type Command, type Ctx, type HandleSpec, type Values } from '@barocss/cad-model/app';
import type { Active } from '../../app/commandState';
import { PATTERN_MAX_SAFE_COUNT, resolveDraftMaxSafeDeg, resolveExtrudeMaxSafeDraftDeg } from '../../app/gizmoSafeLimits';
import { t as studioT, type loadStudioLocale } from '../../i18n/studioI18n';
import { resolveCurvePatternGuideSpec, type CurvePatternGuideSpec } from '../curvePatternGuide';
import type { MirrorGizmoPlane, TransformGizmo } from '../gizmo';
import {
  EMPTY_VALUES,
  bodyBoundsCenter,
  clampGizmoAngle,
  isFiniteVec3,
  parseOptionalNumber,
  targetBodyOf,
} from './shared';
import {
  resolveDraftEditFallbackHandle,
  resolveDraftPullArrowSpec,
  resolveDraftTiltGizmoSpec,
  resolveExtrudeDraftGizmoSpec,
} from './draftExtrudeGizmo';
import { splitPlaneTangentAxes } from './splitGizmo';
import { resolveChamferAngleGizmoSpec } from './filletChamferGizmo';
import { resolveHoleAngleGizmoSpec } from './shellHoleGizmo';
import {
  resolveCircularPatternRingSpec,
  resolveMirrorOffsetHandleSpec,
  resolveSurfaceSweepGizmoSpecs,
  resolveSurfaceSweepGizmoSpecsFromNode,
  resolveSweepCurveGizmoSpecs,
  resolveSweepCurveGizmoSpecsFromNode,
} from './sweepLoftPatternGizmo';
import { buildHistoryEditTransformGizmo } from './historyEditGizmo';

export interface EffectiveCommandGizmoParts {
  gizmo: TransformGizmo | null;
  holeAngleGizmo: TransformGizmo | null;
  historyEditGizmo: TransformGizmo | null;
  extrudeDraftGizmo: TransformGizmo | null;
  chamferAngleGizmo: TransformGizmo | null;
  draftTiltGizmo: TransformGizmo | null;
  circularPatternGizmo: TransformGizmo | null;
  linearPatternGizmo: TransformGizmo | null;
  curvePatternGizmo: TransformGizmo | null;
  sweepTwistGizmo: TransformGizmo | null;
  mirrorGizmo: TransformGizmo | null;
}

/**
 * Resolves the highest-priority active command gizmo.
 * `holeAngleGizmo` precedes `historyEditGizmo` and draft/chamfer gizmos so it is never
 * shadowed during active hole creation or re-edit while still deferring to body/split gizmos.
 */
export function selectEffectiveCommandGizmo(parts: EffectiveCommandGizmoParts): TransformGizmo | null {
  return (
    parts.gizmo
    ?? parts.holeAngleGizmo
    ?? parts.historyEditGizmo
    ?? parts.extrudeDraftGizmo
    ?? parts.chamferAngleGizmo
    ?? parts.draftTiltGizmo
    ?? parts.circularPatternGizmo
    ?? parts.linearPatternGizmo
    ?? parts.curvePatternGizmo
    ?? parts.sweepTwistGizmo
    ?? parts.mirrorGizmo
  );
}

export interface CommandFeatureGizmoArgs {
  active: Active | null;
  idleEdit: Command | null;
  idleCtx: Ctx;
  idleEditDisabled: boolean | undefined;
  editNode: number | null;
  evaluated: StudioDoc;
  bodies: BodyResult[];
  sketch: object | null;
  rendering: boolean;
  drawing: boolean;
  measure: readonly unknown[] | null;
  assemblyDraft: object | null;
  instanceCount: number;
  activeLocale: ReturnType<typeof loadStudioLocale>;
  rawCommandHandles: HandleSpec[];
  primaryCmdHandle: HandleSpec | undefined;
  chamferEdgeDir: Vec3 | null;
  evidence: Ctx['splitSourceBounds'] | undefined;
  gizmo: TransformGizmo | null;
  dragFrom: RefObject<Values | null>;
  setActive: Dispatch<SetStateAction<Active | null>>;
}

/** Builds feature-level command gizmos and selects the effective gizmo. */
export function buildCommandFeatureGizmos(args: CommandFeatureGizmoArgs): {
  draftTiltGizmo: TransformGizmo | null;
  circularPatternGizmo: TransformGizmo | null;
  linearPatternGizmo: TransformGizmo | null;
  curvePatternGuideSpec: CurvePatternGuideSpec | null;
  sweepCurveSpecs: ReturnType<typeof resolveSweepCurveGizmoSpecs> | null;
  mirrorOffsetHandleSpec: ReturnType<typeof resolveMirrorOffsetHandleSpec>;
  effectiveGizmo: TransformGizmo | null;
} {
  const {
    active,
    idleEdit,
    idleCtx,
    idleEditDisabled,
    editNode,
    evaluated,
    bodies,
    sketch,
    rendering,
    drawing,
    measure,
    assemblyDraft,
    instanceCount,
    activeLocale,
    rawCommandHandles,
    primaryCmdHandle,
    chamferEdgeDir,
    evidence,
    gizmo,
    dragFrom,
    setActive,
  } = args;

  const isDraftCmd = active?.cmd.id === 'draft' || active?.cmd.id === DRAFT_EDIT;
  const isExtrudeEditIdle = Boolean(
    !active && !sketch && editNode !== null && idleEdit?.id === 'edit' && evaluated.nodes[editNode]?.kind === 'extrude',
  );
  const extrudeDraftGizmo: TransformGizmo | null = ((active?.cmd.id === 'extrude' && !active.placing) || isExtrudeEditIdle) && !sketch ? (() => {
    const extValues = active ? active.values : (idleEdit?.defaults?.(idleCtx) ?? EMPTY_VALUES);
    const spec = resolveExtrudeDraftGizmoSpec(primaryCmdHandle, extValues);
    if (!spec) return null;
    const safeMax = active ? Math.min(spec.max, resolveExtrudeMaxSafeDraftDeg(active) ?? spec.max) : spec.max;
    const begin = () => dragFrom.current ?? (dragFrom.current = extValues);
    return {
      origin: spec.origin,
      turnRings: [{
        id: 'extrude-draft',
        axis: spec.axis,
        radial: spec.radial,
        label: studioT(activeLocale, 'viewport.gizmo.extrudeDraft'),
        color: '#f59e0b',
        snapDeg: 1,
        valueDeg: spec.value,
        radiusScale: 0.56,
        rangeDeg: [spec.min, safeMax],
        style: 'draft-knob',
      }],
      cancelOnEscape: true,
      onCancel: () => {
        const from = dragFrom.current;
        dragFrom.current = null;
        if (from && active) setActive(a => a && { ...a, values: from, preview: 'busy' });
      },
      onTurnRing: (_ringIndex, degrees, done) => {
        const from = begin();
        const startDraft = Number.isFinite(Number(from.draft)) ? Number(from.draft) : spec.value;
        const nextDraft = clampGizmoAngle(startDraft + degrees, spec.min, safeMax, 1);
        setActive(a => {
          if (!a && idleEdit) {
            return {
              cmd: idleEdit,
              ctx: { ...idleCtx },
              values: patchValues(idleEdit, idleCtx, extValues, { draft: nextDraft }),
              preview: 'busy',
            };
          }
          if (!a) return a;
          if (Number(a.values.draft) === nextDraft) return a;
          return { ...a, values: patchValues(a.cmd, a.ctx, a.values, { draft: nextDraft }), preview: 'busy' };
        });
        if (done) dragFrom.current = null;
      },
    };
  })() : null;

  const chamferAngleGizmo: TransformGizmo | null = active?.cmd.id === 'chamfer' && !active.placing && !sketch ? (() => {
    const spec = resolveChamferAngleGizmoSpec(primaryCmdHandle, chamferEdgeDir, active.values);
    const isAsymmetric = active.values.mode === 'two-distance' || active.values.mode === 'distance-angle';
    const hasFlip = isAsymmetric && (active.cmd.fields?.(active.ctx, active.values)?.some(f => f.key === 'flip') ?? false);
    if (!spec && !(hasFlip && primaryCmdHandle)) return null;
    const begin = () => dragFrom.current ?? (dragFrom.current = active.values);
    const flipChamfer = () => {
      setActive(a => {
        if (!a || a.cmd.id !== 'chamfer') return a;
        const cur = a.values.flip;
        const nextFlip = cur === 'yes' ? 'no' : 'yes';
        return { ...a, values: patchValues(a.cmd, a.ctx, a.values, { flip: nextFlip }), preview: 'busy' };
      });
    };
    return {
      origin: spec ? spec.origin : primaryCmdHandle!.at,
      ...(hasFlip && primaryCmdHandle
        ? {
            moveAlong: {
              direction: primaryCmdHandle.dir,
              label: '⇄',
              color: '#38bdf8',
              onClick: flipChamfer,
            },
          }
        : {}),
      ...(spec
        ? {
            turnRings: [{
              id: 'chamfer-angle',
              axis: spec.axis,
              radial: spec.radial,
              label: studioT(activeLocale, 'viewport.gizmo.chamferAngle'),
              color: '#38bdf8',
              snapDeg: 1,
              valueDeg: spec.value,
              rangeDeg: [spec.min, spec.max],
            }],
            onTurnRing: (_ringIndex: number, degrees: number, done: boolean) => {
              const from = begin();
              const startAngle = Number.isFinite(Number(from.angle)) ? Number(from.angle) : spec.value;
              const nextAngle = clampGizmoAngle(startAngle + degrees, spec.min, spec.max, 1);
              setActive(a => {
                if (!a) return a;
                if (Number(a.values.angle) === nextAngle) return a;
                return { ...a, values: patchValues(a.cmd, a.ctx, a.values, { angle: nextAngle }), preview: 'busy' };
              });
              if (done) dragFrom.current = null;
            },
          }
        : {}),
      cancelOnEscape: true,
      onCancel: () => {
        const from = dragFrom.current;
        dragFrom.current = null;
        if (from) setActive(a => a && { ...a, values: from, preview: 'busy' });
      },
    };
  })() : null;

  const draftTiltGizmo: TransformGizmo | null = isDraftCmd && !active?.placing && !sketch ? (() => {
    const faceHandle = primaryCmdHandle ?? (active.cmd.id === DRAFT_EDIT ? resolveDraftEditFallbackHandle(active, bodies) : null);
    const spec = resolveDraftTiltGizmoSpec(faceHandle, active.values);
    if (!spec) return null;
    const safeMaxDeg = Math.min(spec.max, resolveDraftMaxSafeDeg(active, bodies, 'deg') ?? spec.max);
    const safeMaxDeg2 = Math.min(spec.max, resolveDraftMaxSafeDeg(active, bodies, 'deg2') ?? spec.max);
    const begin = () => dragFrom.current ?? (dragFrom.current = active.values);
    const isTwoSided = active.values.sides === 'two';
    const deg2Val = Number.isFinite(Number(active.values.deg2)) ? Number(active.values.deg2) : 5;
    const turnRings: NonNullable<TransformGizmo['turnRings']>[number][] = [{
      id: 'draft-tilt',
      axis: spec.axis,
      radial: spec.radial,
      label: studioT(activeLocale, 'viewport.gizmo.draftTilt'),
      color: '#f59e0b',
      snapDeg: 1,
      valueDeg: spec.value,
      rangeDeg: [spec.min, safeMaxDeg],
    }];
    if (isTwoSided) {
      turnRings.push({
        id: 'draft-tilt-2',
        axis: spec.axis,
        radial: [-spec.radial[0], -spec.radial[1], -spec.radial[2]],
        label: studioT(activeLocale, 'hud.field.angle2'),
        color: '#38bdf8',
        snapDeg: 1,
        radiusScale: 1.35,
        valueDeg: deg2Val,
        rangeDeg: [spec.min, safeMaxDeg2],
      });
    }
    const pullArrow = resolveDraftPullArrowSpec(active.values);
    const flipDraftPull = () => {
      setActive(a => {
        if (!a || a.cmd.id !== 'draft') return a;
        const cur = String(a.values.pull ?? 'z');
        if (!/^-?[xyz]$/i.test(cur)) return a;
        const nextPull = cur.startsWith('-') ? cur.slice(1) : `-${cur}`;
        return { ...a, values: patchValues(a.cmd, a.ctx, a.values, { pull: nextPull }), preview: 'busy' };
      });
    };
    return {
      origin: spec.origin,
      moveAlong: {
        direction: pullArrow.direction,
        label: pullArrow.label,
        color: '#f59e0b',
        onClick: flipDraftPull,
      },
      onMove: (delta, done) => {
        if (!done) return;
        const proj = delta[0] * pullArrow.direction[0] + delta[1] * pullArrow.direction[1] + delta[2] * pullArrow.direction[2];
        if (proj < -2) flipDraftPull();
      },
      turnRings,
      cancelOnEscape: true,
      onCancel: () => {
        const from = dragFrom.current;
        dragFrom.current = null;
        if (from) setActive(a => a && { ...a, values: from, preview: 'busy' });
      },
      onTurnRing: (ringIndex, degrees, done) => {
        const from = begin();
        const key = ringIndex === 1 && isTwoSided ? 'deg2' : 'deg';
        const ringSafeMax = key === 'deg2' ? safeMaxDeg2 : safeMaxDeg;
        const fallbackVal = key === 'deg2' ? deg2Val : spec.value;
        const startDeg = Number.isFinite(Number(from[key])) ? Number(from[key]) : fallbackVal;
        let nextDeg = clampGizmoAngle(startDeg + degrees, spec.min, ringSafeMax, 1);
        if (nextDeg === 0) nextDeg = degrees >= 0 ? 1 : -1;
        setActive(a => {
          if (!a) return a;
          if (Number(a.values[key]) === nextDeg) return a;
          return { ...a, values: patchValues(a.cmd, a.ctx, a.values, { [key]: nextDeg }), preview: 'busy' };
        });
        if (done) dragFrom.current = null;
      },
    };
  })() : null;

  const circularPatternGizmo: TransformGizmo | null =
    (active?.cmd.id === 'circular-pattern'
      || active?.cmd.id === 'circular-feature-pattern'
      || (active?.cmd.id === 'edit' && active?.cmd.icon === 'cad-pattern-circular')) && !active.placing && !sketch
      ? (() => {
          const spec = resolveCircularPatternRingSpec(active, bodies);
          if (!spec) return null;
          const begin = () => dragFrom.current ?? (dragFrom.current = active.values);
          return {
            origin: spec.origin,
            patternGuide: {
              axis: spec.axis,
              radial: spec.radial,
              radius: spec.orbitRadius,
              spanDeg: spec.value,
              count: spec.count,
              color: '#38bdf8',
            },
            turnRings: [{
              id: 'circular-pattern-span',
              axis: spec.axis,
              radial: spec.radial,
              label: studioT(activeLocale, 'viewport.gizmo.circularSpan'),
              color: '#38bdf8',
              snapDeg: 5,
              radiusScale: 1.25,
              valueDeg: spec.value,
              rangeDeg: [spec.min, spec.max],
            }],
            cancelOnEscape: true,
            onCancel: () => {
              const from = dragFrom.current;
              dragFrom.current = null;
              if (from) setActive(a => a && { ...a, values: from, preview: 'busy' });
            },
            onTurnRing: (_ringIndex, degrees, done) => {
              const from = begin();
              const startSpan = Number.isFinite(Number(from.span)) ? Number(from.span) : spec.value;
              const nextSpan = clampGizmoAngle(startSpan + degrees, spec.min, spec.max, 1);
              setActive(a => {
                if (!a) return a;
                if (Number(a.values.span) === nextSpan) return a;
                return { ...a, values: patchValues(a.cmd, a.ctx, a.values, { span: nextSpan }), preview: 'busy' };
              });
              if (done) dragFrom.current = null;
            },
          };
        })()
      : null;

  const mirrorOffsetHandleSpec = active?.cmd.id === 'mirror' && !active.placing && !sketch
    ? resolveMirrorOffsetHandleSpec(active, bodies)
    : null;

  const mirrorGizmo: TransformGizmo | null = active?.cmd.id === 'mirror' && !active.placing && !sketch ? (() => {
    const body = targetBodyOf(active, bodies);
    const origin = mirrorOffsetHandleSpec?.at ?? bodyBoundsCenter(body);
    const rawPlane = String(active.values.plane ?? 'yz');
    const activePlane: MirrorGizmoPlane | null =
      rawPlane === 'yz' || rawPlane === 'xz' || rawPlane === 'xy' ? rawPlane : null;
    const planeNormal: Vec3 = activePlane === 'yz' ? [1, 0, 0] : activePlane === 'xz' ? [0, 1, 0] : [0, 0, 1];
    const [pu, pv] = splitPlaneTangentAxes(planeNormal);
    const bMin = body?.mesh?.bounds?.min ?? [-15, -15, -15];
    const bMax = body?.mesh?.bounds?.max ?? [15, 15, 15];
    const bx = Math.max(8, (bMax[0] - bMin[0]) / 2);
    const by = Math.max(8, (bMax[1] - bMin[1]) / 2);
    const bz = Math.max(8, (bMax[2] - bMin[2]) / 2);
    const halfU = (Math.abs(pu[0]) * bx + Math.abs(pu[1]) * by + Math.abs(pu[2]) * bz) * 1.2;
    const halfV = (Math.abs(pv[0]) * bx + Math.abs(pv[1]) * by + Math.abs(pv[2]) * bz) * 1.2;
    return {
      origin,
      previewPlane: activePlane ? { u: pu, v: pv, halfU, halfV, color: '#818cf8' } : undefined,
      mirrorPlaneBar: {
        activePlane,
        onSelectPlane: (nextPlane: MirrorGizmoPlane) => {
          dragFrom.current = null;
          const axisIdx = nextPlane === 'yz' ? 0 : nextPlane === 'xz' ? 1 : 2;
          const nextAt = body?.mesh?.bounds && isFiniteVec3(body.mesh.bounds.max)
            ? Math.round(body.mesh.bounds.max[axisIdx] * 10) / 10
            : Number(active.values.at ?? 0);
          setActive(a => a && {
            ...a,
            values: patchValues(a.cmd, a.ctx, a.values, { plane: nextPlane, at: nextAt }),
            preview: 'busy',
          });
        },
      },
    };
  })() : null;

  const holeAngleGizmo: TransformGizmo | null = (active?.cmd.id === 'hole' || active?.cmd.id === 'edit') && !active.placing && !sketch ? (() => {
    const spec = resolveHoleAngleGizmoSpec(rawCommandHandles, active.values);
    if (!spec) return null;
    const begin = () => dragFrom.current ?? (dragFrom.current = active.values);
    return {
      origin: spec.origin,
      turnRings: [{
        id: spec.key === 'angleDeg' ? 'hole-angle' : 'hole-csa',
        axis: spec.axis,
        radial: spec.radial,
        label: studioT(activeLocale, spec.key === 'angleDeg' ? 'viewport.gizmo.holeAngle' : 'viewport.gizmo.holeCsa'),
        color: '#38bdf8',
        snapDeg: spec.snapDeg,
        radiusScale: 1.2,
        valueDeg: spec.value,
        rangeDeg: [spec.min, spec.max],
      }],
      cancelOnEscape: true,
      onCancel: () => {
        const from = dragFrom.current;
        dragFrom.current = null;
        if (from) setActive(a => a && { ...a, values: from, preview: 'busy' });
      },
      onTurnRing: (_ringIndex, degrees, done) => {
        const from = begin();
        const startVal = Number.isFinite(Number(from[spec.key])) ? Number(from[spec.key]) : spec.value;
        const nextVal = clampGizmoAngle(startVal + degrees, spec.min, spec.max, 1);
        setActive(a => {
          if (!a) return a;
          if (Number(a.values[spec.key]) === nextVal) return a;
          return { ...a, values: patchValues(a.cmd, a.ctx, a.values, { [spec.key]: nextVal }), preview: 'busy' };
        });
        if (done) dragFrom.current = null;
      },
    };
  })() : null;

  const linearPatternGizmo: TransformGizmo | null =
    (active?.cmd.id === 'linear-pattern'
      || active?.cmd.id === 'linear-feature-pattern'
      || (active?.cmd.id === 'edit' && active?.cmd.icon === 'cad-pattern-linear')) && !active.placing && !sketch
      ? (() => {
          const body = targetBodyOf(active, bodies);
          const origin = bodyBoundsCenter(body);
          const axisRaw = String(active.values.axis ?? 'x');
          const rawDir: Vec3 = axisRaw === 'y' ? [0, 1, 0] : axisRaw === 'z' ? [0, 0, 1] : [1, 0, 0];
          const reversed = active.values.reverseDir === 'yes';
          const dir: Vec3 = reversed ? [-rawDir[0], -rawDir[1], -rawDir[2]] : rawDir;
          const spacing = parseOptionalNumber(active.values.step ?? active.values.spacing) ?? 20;
          const rawCount = parseOptionalNumber(active.values.count);
          if (rawCount !== null && (!Number.isInteger(rawCount) || rawCount < 2 || rawCount > PATTERN_MAX_SAFE_COUNT)) {
            return null;
          }
          const count = Math.max(2, Math.min(PATTERN_MAX_SAFE_COUNT, Math.round(rawCount ?? 3)));
          if (!Number.isFinite(spacing) || Math.abs(spacing) < 1e-4) return null;
          const rawCount2 = parseOptionalNumber(active.values.count2);
          const count2 = rawCount2 !== null && Number.isInteger(rawCount2) && rawCount2 >= 2 && rawCount2 <= PATTERN_MAX_SAFE_COUNT ? rawCount2 : undefined;
          const axis2Raw = String(active.values.axis2 ?? (axisRaw === 'y' ? 'x' : 'y'));
          const dir2: Vec3 | undefined = count2 ? (axis2Raw === 'x' ? [1, 0, 0] : axis2Raw === 'z' ? [0, 0, 1] : [0, 1, 0]) : undefined;
          const spacing2 = count2 ? (parseOptionalNumber(active.values.spacing2) ?? spacing) : undefined;
          return {
            origin,
            linearPatternGuide: {
              dir,
              spacing,
              count,
              ...(dir2 && count2 && spacing2 && Math.abs(spacing2) >= 1e-4 ? { dir2, spacing2, count2 } : {}),
              color: '#38bdf8',
            },
          };
        })()
      : null;

  const activeEditTargetNode =
    active?.cmd.id === 'edit' && editNode !== null ? evaluated.nodes[editNode] : undefined;

  const curvePatternGuideSpec: CurvePatternGuideSpec | null =
    !sketch && active && !active.placing && active.preview !== 'error' && (
      active.cmd.id === 'curve-body-pattern'
      || (active.cmd.id === 'edit' && (active.cmd.icon === 'cad-pattern-curve' || activeEditTargetNode?.kind === 'curve-body-pattern'))
    )
      ? resolveCurvePatternGuideSpec(active.ctx.doc, bodies, active.values, activeEditTargetNode)
      : null;

  const curvePatternGizmo: TransformGizmo | null = curvePatternGuideSpec
    ? {
        origin: curvePatternGuideSpec.stationPoints[0] ?? curvePatternGuideSpec.pathPoints[0]!,
        curvePatternGuide: curvePatternGuideSpec,
      }
    : null;

  const isSurfaceSweepActive = Boolean(
    !sketch && active && !active.placing && (
      active.cmd.id === 'surface-sweep'
      || (active.cmd.id === 'edit' && activeEditTargetNode?.kind === 'surface-sweep')
    ),
  );
  const sweepCurveSpecs = !sketch && active && !active.placing
    ? (active.cmd.id === 'sweep-curve'
      ? resolveSweepCurveGizmoSpecs(active, bodies)
      : active.cmd.id === 'surface-sweep'
        ? resolveSurfaceSweepGizmoSpecs(active, bodies)
        : active.cmd.id === 'edit' && activeEditTargetNode?.kind === 'sweep-curve'
          ? resolveSweepCurveGizmoSpecsFromNode(activeEditTargetNode, bodies, active.values)
          : active.cmd.id === 'edit' && activeEditTargetNode?.kind === 'surface-sweep'
            ? resolveSurfaceSweepGizmoSpecsFromNode(activeEditTargetNode, evaluated, bodies, active.values)
            : null)
    : null;

  const sweepTwistKey = isSurfaceSweepActive ? 'twistAngle' : 'sweepTwist';
  const sweepTwistGizmo: TransformGizmo | null = sweepCurveSpecs
    ? (() => {
        const spec = sweepCurveSpecs.twistRing;
        const begin = () => dragFrom.current ?? (dragFrom.current = active!.values);
        return {
          origin: spec.origin,
          turnRings: [{
            id: 'sweep-twist',
            axis: spec.axis,
            radial: spec.radial,
            label: studioT(activeLocale, 'viewport.gizmo.sweepTwist'),
            color: '#38bdf8',
            snapDeg: 5,
            radiusScale: 1.1,
            valueDeg: spec.value,
            rangeDeg: [spec.min, spec.max],
          }],
          cancelOnEscape: true,
          onCancel: () => {
            const from = dragFrom.current;
            dragFrom.current = null;
            if (from) setActive(a => a && { ...a, values: from, preview: 'busy' });
          },
          onTurnRing: (_ringIndex, degrees, done) => {
            const from = begin();
            const startTwist = Number.isFinite(Number(from[sweepTwistKey])) ? Number(from[sweepTwistKey]) : spec.value;
            const nextTwist = clampGizmoAngle(startTwist + degrees, spec.min, spec.max, 1);
            setActive(a => {
              if (!a) return a;
              if (Number(a.values[sweepTwistKey]) === nextTwist) return a;
              return { ...a, values: patchValues(a.cmd, a.ctx, a.values, { [sweepTwistKey]: nextTwist }), preview: 'busy' };
            });
            if (done) dragFrom.current = null;
          },
        };
      })()
    : null;

  // History re-edit 3D gizmos for split, translate (move), rotate, and scale (#1314)
  const historyEditGizmo: TransformGizmo | null = (() => {
    if (active || !idleEdit || editNode === null || sketch || rendering || drawing || measure || assemblyDraft || instanceCount || idleEditDisabled) {
      return null;
    }
    const targetNode = evaluated.nodes[editNode];
    if (!targetNode) return null;
    const editBody = bodies.find(b => refOf(b).node === editNode) ?? (bodies.length === 1 ? bodies[0] : undefined);
    if (!editBody) return null;
    const idleDefaults = idleEdit.defaults?.(idleCtx) ?? EMPTY_VALUES;
    const startHistoryEdit = (patch: Values) => {
      setActive(a => {
        if (a) return { ...a, values: patchValues(a.cmd, a.ctx, a.values, patch), preview: 'busy' };
        return {
          cmd: idleEdit,
          ctx: { ...idleCtx },
          values: patchValues(idleEdit, idleCtx, idleDefaults, patch),
          preview: 'busy',
          ...(evidence ? { ownsSource: evidence.isCurrent } : {}),
        };
      });
    };
    return buildHistoryEditTransformGizmo({
      targetNode,
      editBody,
      idleDefaults,
      dragFrom,
      startHistoryEdit,
      doc: evaluated,
      bodies,
      locale: activeLocale,
    });
  })();


  const effectiveGizmo = selectEffectiveCommandGizmo({
    gizmo,
    holeAngleGizmo,
    historyEditGizmo,
    extrudeDraftGizmo,
    chamferAngleGizmo,
    draftTiltGizmo,
    circularPatternGizmo,
    linearPatternGizmo,
    curvePatternGizmo,
    sweepTwistGizmo,
    mirrorGizmo,
  });

  return {
    draftTiltGizmo,
    circularPatternGizmo,
    linearPatternGizmo,
    curvePatternGuideSpec,
    sweepCurveSpecs,
    mirrorOffsetHandleSpec,
    effectiveGizmo,
  };
}
