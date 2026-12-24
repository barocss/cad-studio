import { avoidHoleTangentWallOnDrag, avoidPlanarCutCylinderTangencyOnDrag } from './holeDragTangentGuard';
import { PATTERN_MAX_SAFE_COUNT, resolveDraftMaxSafeDeg, resolveExtrudeMaxSafeDraftDeg, resolveProactiveFieldMax } from '../app/gizmoSafeLimits';
import { resolveCurvePatternGuideSpec, type CurvePatternGuideSpec } from './curvePatternGuide';
import { ownedHistoryFilletHandle, historyFilletCanPatch, type HistoryFilletReceipt } from '../state/historyFilletRadiusReceipt';
import { commandFieldLabel } from '../app/commandFieldLabel';
import { computeScaleGizmoDrag } from './scaleGizmoTransform';
import { captureScalarDraft as captureCommandScalarDraft } from './filletScalarDraft';
import { useMemo, useRef, type Dispatch, type SetStateAction, type RefObject } from 'react';
import { fmt, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult, Vec3 } from '@barocss/cad-model/engine';
import { patchValues, refOf, selectedBodies, type Ctx, type HandleSpec, type Selection, type Values } from '@barocss/cad-model/app';
import { DRAFT_EDIT, OFFSET_FACE_EDIT } from '@barocss/cad-model/app';
import { moveBodyIndex, moveVertexPair } from '@barocss/cad-model/app/moveCommand';
import { rotateBodyIndex } from '@barocss/cad-model/app/rotateCommand';
import type { Active } from '../app/commandState';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import type { FeatureHandle, MirrorGizmoPlane, ScalarHandleDraft, SplitGizmoAxis, TransformGizmo } from './gizmo';
import type { ContactStopController } from './useContactStopController';
import { alignMove, previewMatrix } from '@barocss/cad-model/assembly';

import {
  ALL_GIZMO_AXES,
  EMPTY_FIELDS,
  EMPTY_HANDLES,
  EMPTY_VALUES,
  bodyBoundsCenter,
  clampGizmoAngle,
  firstSelectedEdgeDirection,
  isFiniteVec3,
  isHandleValueSuppressed,
  localizeHandleLabel,
  parseOptionalNumber,
  resolveBodyGizmoOrigin,
  resolveBodyPivotOrigin,
  resolveSelectedEdgeAnchorFrame,
  snapHandleValue,
  targetBodyOf,
} from './gizmos/shared';
import {
  clampSplitPlaneOffset,
  resolveSplitPlaneGizmoSpec,
  rotateSplitPlaneNormal,
  splitPlaneTangentAxes,
  switchSplitPlaneAxis,
} from './gizmos/splitGizmo';
import {
  parseDraftPullDirection,
  resolveDraftEditFallbackHandle,
  resolveDraftPullArrowSpec,
  resolveDraftTiltGizmoSpec,
  resolveExtrudeDraftGizmoSpec,
  resolveOffsetFaceHandleSpec,
  resolveRibWidthHandleSpec,
  resolveThinExtrudeThicknessHandleSpec,
} from './gizmos/draftExtrudeGizmo';
import {
  resolveChamferAngleGizmoSpec,
  resolveChamferSecondaryHandleSpec,
  resolveClampedFilletHandleFrame,
  resolveFilletEndRadiusHandleSpec,
  resolveHistoryFilletEndRadiusHandleSpec,
} from './gizmos/filletChamferGizmo';
import {
  normalizeShellEditHandleSpec,
  resolveCylinderFaceLengthHandleSpec,
  resolveHoleAngleGizmoSpec,
  resolveShellPerFaceHandleSpecs,
  resolveShellThicknessHandleSpec,
} from './gizmos/shellHoleGizmo';
import {
  resolveCircularPatternRingSpec,
  resolveCurvePatternHandleSpecs,
  resolveLoftHandleSpecs,
  resolveMirrorOffsetHandleSpec,
  resolvePatternCountHandleSpec,
  resolvePipeWallHandleSpec,
  resolveSweepCurveGizmoSpecs,
  resolveSweepCurveGizmoSpecsFromNode,
} from './gizmos/sweepLoftPatternGizmo';
import {
  buildHistoryEditTransformGizmo,
  resolveIdleEditCommand,
} from './gizmos/historyEditGizmo';

export {
  snapHandleValue,
  isHandleValueSuppressed,
  resolveBodyGizmoOrigin,
  resolveBodyPivotOrigin,
  clampGizmoAngle,
  resolveSelectedEdgeAnchorFrame,
  localizeHandleLabel,
  type RotationalArcGizmoSpec,
  type DraftPullArrowSpec,
} from './gizmos/shared';
export {
  SPLIT_GIZMO_SOFT_MARGIN_MM,
  clampSplitPlaneOffset,
  resolveSplitPlaneGizmoSpec,
  splitPlaneTangentAxes,
  rotateSplitPlaneNormal,
  switchSplitPlaneAxis,
  type SplitPlaneGizmoSpec,
  type RotatedSplitPlane,
} from './gizmos/splitGizmo';
export {
  resolveExtrudeDraftGizmoSpec,
  resolveDraftPullArrowSpec,
  resolveDraftEditFallbackHandle,
  resolveDraftTiltGizmoSpec,
  resolveThinExtrudeThicknessHandleSpec,
  resolveRibWidthHandleSpec,
  resolveOffsetFaceHandleSpec,
} from './gizmos/draftExtrudeGizmo';
export {
  resolveFilletEndRadiusHandleSpec,
  resolveHistoryFilletEndRadiusHandleSpec,
  resolveChamferSecondaryHandleSpec,
  resolveChamferAngleGizmoSpec,
  resolveClampedFilletHandleFrame,
} from './gizmos/filletChamferGizmo';
export {
  resolveShellThicknessHandleSpec,
  resolveShellPerFaceHandleSpecs,
  normalizeShellEditHandleSpec,
  resolveHoleAngleGizmoSpec,
  resolveCylinderFaceLengthHandleSpec,
} from './gizmos/shellHoleGizmo';
export {
  resolveLoftHandleSpecs,
  resolveSweepCurveGizmoSpecs,
  resolvePipeWallHandleSpec,
  resolveCurvePatternHandleSpecs,
  resolveCircularPatternRingSpec,
  resolveMirrorOffsetHandleSpec,
  resolvePatternCountHandleSpec,
  type SweepCurveGizmoSpecs,
} from './gizmos/sweepLoftPatternGizmo';

type BodyDrag = { matrix: Float64Array; settling: boolean } | null;

interface CommandGizmoOptions {
  model: { doc: StudioDoc; evaluated: StudioDoc; bodies: BodyResult[]; selection: Selection; marker: number | null; editNode: number | null };
  command: { active: Active | null; readActive?(): Active | null; ctx: Ctx; setActive: Dispatch<SetStateAction<Active | null>>; handleDrag: RefObject<{ key: string; lastOk: number; hasOk?: boolean; wall: number; bad: number | null; want: number; step: number; dragging: boolean } | null>; previewFor: RefObject<string | null> };
  context: { sketch: object | null; rendering: boolean; drawing: boolean; measure: readonly unknown[] | null; assemblyDraft: object | null; instanceCount: number; snapStep: number; idleEditDisabled?: boolean };
  historyFillet?: { receipt?: HistoryFilletReceipt; eligible: boolean; pending?: Exclude<FeatureHandle['historyFilletProofPending'], true> };
  splitSource?: { evidence: Ctx['splitSourceBounds']; canStart(evidence: Ctx['splitSourceBounds']): boolean };
  drag: { bodyDrag: BodyDrag; setBodyDrag: Dispatch<SetStateAction<BodyDrag>> };
  contactStop?: ContactStopController;
  retireScalarDraft(): void;
}

/** Command gizmos and dimension handles share the original drag refs and central command store. */
export function useCommandGizmos({ model, command, context, drag, splitSource, historyFillet, contactStop, retireScalarDraft }: CommandGizmoOptions) {
  const { doc, evaluated, bodies, selection, marker, editNode } = model;
  const { active, readActive, ctx, setActive, handleDrag, previewFor } = command;
  const { sketch, rendering, drawing, measure, assemblyDraft, instanceCount, snapStep, idleEditDisabled } = context;
  const { bodyDrag, setBodyDrag } = drag;
  // Move and Rotate gizmos on the selected body: while dragged it follows at once (a renderer transform
  // of the evaluated body); let go, the kernel preview of the values runs.
  const dragFrom = useRef<Values | null>(null);
  const splitTiltStart = useRef<{ normal: Vec3; axes: readonly [Vec3, Vec3]; pivot: Vec3 } | null>(null);
  const flipStart = useRef<{ key: string; flip: NonNullable<HandleSpec['flipOnZero']> } | null>(null);
  const scaleBodies = active?.cmd.id === 'scale' ? selectedBodies(active.ctx.selection) : [];
  const splitBodies = active?.cmd.id === 'split' ? selectedBodies(active.ctx.selection) : [];
  const splitBody = splitBodies.length === 1 ? splitBodies[0] : undefined;
  const cmdBody = active?.cmd.id === 'move' ? moveBodyIndex(active.ctx) : active?.cmd.id === 'rotate' ? rotateBodyIndex(active.ctx)
    : scaleBodies.length === 1 ? scaleBodies[0] : undefined;

  const splitGizmo: TransformGizmo | null = active?.cmd.id === 'split' && (!active.values.toolKind || active.values.toolKind === 'plane') && splitBody !== undefined && bodies[splitBody]?.mesh ? (() => {
    const bodyBounds = bodies[splitBody].mesh.bounds;
    const spec = resolveSplitPlaneGizmoSpec(bodyBounds, active.values);
    if (!spec) return null;
    const begin = () => dragFrom.current ?? (dragFrom.current = active.values);
    const cancelSplitDrag = () => {
      const from = dragFrom.current;
      dragFrom.current = null;
      splitTiltStart.current = null;
      if (from) {
        setActive(a => a && { ...a, values: from, preview: 'busy' });
      }
    };
    const activeAxis: SplitGizmoAxis =
      active.values.axis === 'y' || active.values.axis === 'z' || active.values.axis === 'n'
        ? active.values.axis
        : 'x';
    const planeTangents = splitPlaneTangentAxes(spec.normal);
    const tangentAxes = spec.axisIndex === null ? planeTangents : null;
    const bx = Math.max(1, (bodyBounds.max[0] - bodyBounds.min[0]) / 2);
    const by = Math.max(1, (bodyBounds.max[1] - bodyBounds.min[1]) / 2);
    const bz = Math.max(1, (bodyBounds.max[2] - bodyBounds.min[2]) / 2);
    const halfU = (Math.abs(planeTangents[0][0]) * bx + Math.abs(planeTangents[0][1]) * by + Math.abs(planeTangents[0][2]) * bz) * 1.15;
    const halfV = (Math.abs(planeTangents[1][0]) * bx + Math.abs(planeTangents[1][1]) * by + Math.abs(planeTangents[1][2]) * bz) * 1.15;
    const locale = loadStudioLocale();
    return {
      origin: spec.origin,
      previewPlane: { u: planeTangents[0], v: planeTangents[1], halfU, halfV, color: '#38bdf8' },
      ...(spec.axisIndex !== null
        ? { move: [spec.axisIndex] as const }
        : {
            moveAlong: { direction: spec.normal, label: 'N' },
            turnRings: [
              { id: 'u', axis: tangentAxes![0], radial: spec.normal, label: studioT(locale, 'viewport.splitGizmo.tiltU'), color: '#38bdf8', snapDeg: 5 },
              { id: 'v', axis: tangentAxes![1], radial: spec.normal, label: studioT(locale, 'viewport.splitGizmo.tiltV'), color: '#a78bfa', snapDeg: 5 },
            ],
            onTurnRing: (ringIndex, degrees, done) => {
              begin();
              const start = splitTiltStart.current ?? (splitTiltStart.current = {
                normal: spec.normal,
                axes: tangentAxes!,
                pivot: spec.origin,
              });
              const rotAxis = start.axes[ringIndex] ?? start.axes[0];
              const rotated = rotateSplitPlaneNormal(start.normal, rotAxis, degrees, start.pivot, bodyBounds);
              setActive(a => {
                if (!a) return a;
                if (
                  !done &&
                  Math.abs(Number(a.values.nx) - rotated.nx) < 1e-6 &&
                  Math.abs(Number(a.values.ny) - rotated.ny) < 1e-6 &&
                  Math.abs(Number(a.values.nz) - rotated.nz) < 1e-6 &&
                  Math.abs(Number(a.values.at) - rotated.at) < 1e-6
                ) {
                  return a;
                }
                return {
                  ...a,
                  values: patchValues(a.cmd, a.ctx, a.values, {
                    axis: 'n',
                    nx: rotated.nx,
                    ny: rotated.ny,
                    nz: rotated.nz,
                    at: rotated.at,
                  }),
                  preview: 'busy',
                };
              });
              if (done) {
                dragFrom.current = null;
                splitTiltStart.current = null;
              }
            },
          }),
      axisBar: {
        activeAxis,
        onSelectAxis: (nextAxis: SplitGizmoAxis) => {
          dragFrom.current = null;
          splitTiltStart.current = null;
          const patch = switchSplitPlaneAxis(bodyBounds, active.values, nextAxis);
          setActive(a => a && { ...a, values: patchValues(a.cmd, a.ctx, a.values, patch), preview: 'busy' });
        },
      },
      cancelOnEscape: true,
      onCancel: cancelSplitDrag,
      onMove: (delta, done) => {
        const from = begin();
        const startAt = Number.isFinite(Number(from.at)) ? Number(from.at) : spec.at;
        const deltaAlong = delta[0] * spec.normal[0] + delta[1] * spec.normal[1] + delta[2] * spec.normal[2];
        const nextAt = clampSplitPlaneOffset(startAt + deltaAlong, spec.minProj, spec.maxProj);
        setActive(a => {
          if (!a) return a;
          if (!done && Math.abs(Number(a.values.at) - nextAt) < 1e-6) return a;
          return { ...a, values: patchValues(a.cmd, a.ctx, a.values, { at: nextAt }), preview: 'busy' };
        });
        if (done) dragFrom.current = null;
        const applied = nextAt - startAt;
        return [spec.normal[0] * applied, spec.normal[1] * applied, spec.normal[2] * applied];
      },
    };
  })() : null;

  const gizmo: TransformGizmo | null = splitGizmo ?? (active && cmdBody !== undefined && bodies[cmdBody]?.mesh ? (() => {
    const { min, max } = bodies[cmdBody].mesh.bounds, values = active.values;
    const begin = () => dragFrom.current ?? (dragFrom.current = values);
    const show = (next: Values, matrix: Float64Array, done: boolean) => {
      setBodyDrag({ matrix, settling: done });
      setActive(a => a && { ...a, values: patchValues(a.cmd, a.ctx, a.values, next), preview: 'busy' });
      if (done) dragFrom.current = null;
    };
    const cancelTransformDrag = () => {
      const from = dragFrom.current;
      dragFrom.current = null;
      setBodyDrag(null);
      contactStop?.clearFeedback();
      if (from) {
        setActive(a => a && { ...a, values: from, preview: 'busy' });
      }
    };
    if (active.cmd.id === 'move') {
      const v: Vec3 = [Number(values.x), Number(values.y), Number(values.z)];
      const vertexAnchor = moveVertexPair(active.ctx)?.[0].at ?? null;
      return { origin: resolveBodyGizmoOrigin({ min, max }, v, vertexAnchor), move: ALL_GIZMO_AXES,
        cancelOnEscape: true,
        onCancel: cancelTransformDrag,
        onMove: (delta, done) => {
          const from = begin();
          const startOffset: Vec3 = [Number(from.x), Number(from.y), Number(from.z)];
          const raw: Vec3 = [startOffset[0] + delta[0], startOffset[1] + delta[1], startOffset[2] + delta[2]];
          // Lined up with the other bodies' sides and middles when it comes close (2 % of its size, at least 1 mm).
          const size = Math.max(...ALL_GIZMO_AXES.map(k => max[k] - min[k]));
          const otherBodies = bodies.filter((_, i) => i !== cmdBody);
          const others = otherBodies.map(b => b.mesh.bounds);
          const aligned = alignMove({ min, max }, others, raw, delta.map(v => v !== 0), Math.max(1, size * 0.02)).move;
          const next = contactStop
            ? contactStop.resolveMove({ moving: bodies[cmdBody], obstacles: otherBodies, startOffset, targetOffset: aligned })
            : aligned;
          show({ x: next[0], y: next[1], z: next[2] }, previewMatrix({ kind: 'move', delta: next }), done);
          return [next[0] - startOffset[0], next[1] - startOffset[1], next[2] - startOffset[2]];
        } };
    }
    if (active.cmd.id === 'scale') {
      // Scale: cubes grow or shrink the body about the pivot (uniformly or per axis X/Y/Z in non-uniform mode).
      const pivot: Vec3 = resolveBodyPivotOrigin({ min, max }, [values.px, values.py, values.pz]);
      const scaleMode = values.mode === 'non-uniform' ? 'non-uniform' : 'uniform';
      return { origin: pivot, scale: true, scaleMode,
        cancelOnEscape: true,
        onCancel: cancelTransformDrag,
        onScale: (factor, done, _pointerId, axis = null) => {
          const from = begin();
          const { patch, matrix } = computeScaleGizmoDrag({
            mode: scaleMode,
            from,
            relativeFactor: factor,
            axis,
            pivot,
          });
          show(patch, matrix, done);
        } };
    }
    // Rotate: about the pivot, in 5° steps (Shift: 1°).
    const pivot: Vec3 = resolveBodyPivotOrigin({ min, max }, [values.px, values.py, values.pz]);
    return { origin: pivot, turn: ALL_GIZMO_AXES,
      turnSnap: () => 5,
      cancelOnEscape: true,
      onCancel: cancelTransformDrag,
      onTurn: (axis, degrees, done) => {
        const from = begin(), name = 'xyz'[axis], angle = from.axis === name ? Number(from.angle) + degrees : degrees;
        show({ axis: name, angle }, previewMatrix({ kind: 'turn', axis, degrees: angle, centre: pivot }), done);
      } };
  })() : null);

  // The active command's dimension handles: dragging one sets that value (the preview follows).
  // With nothing running, the selected body's feature (or the one open in the feature editor) offers its
  // dimensions as handles: dragging one starts editing that feature.
  const idleEdit = useMemo(
    () => resolveIdleEditCommand({
      active,
      sketch,
      rendering,
      drawing,
      measure,
      assemblyDraft,
      instanceCount,
      idleEditDisabled,
      selection,
      editNode,
      bodies,
      evaluated,
      doc,
      marker,
    }),
    [active, sketch, rendering, drawing, measure, assemblyDraft, instanceCount, idleEditDisabled, selection, editNode, bodies, evaluated, doc, marker],
  );

  const idleCtx = splitSource?.evidence ? { ...ctx, splitSourceBounds: splitSource.evidence } : ctx;
  const handleCmd = active?.cmd ?? idleEdit, handleValues = active ? active.values : idleEdit?.defaults?.(idleCtx) ?? EMPTY_VALUES, handleCtx = active?.ctx ?? idleCtx;
  const evidence = handleCtx.splitSourceBounds;
  const canUseHandle = () => evidence ? evidence.isCurrent() && !!splitSource?.canStart(evidence)
    : active ? active.ownsSource?.() !== false : true;
  const PRIMITIVE_ERROR_HIDE_IDS = new Set([
    'cone', 'torus', 'cylinder', 'sphere', 'box', 'prism', 'tube', 'wedge', 'capsule', 'ellipsoid',
  ]);
  const suppressPrimitiveErrorHandles = Boolean(
    active
    && PRIMITIVE_ERROR_HIDE_IDS.has(active.cmd.id)
    && (active.preview === 'error'
      || (active.cmd.id === 'cone' && (Number(active.values.r) <= 0 && Number(active.values.rt) <= 0 || Number(active.values.h) <= 0))),
  );
  const baseCommandHandles: HandleSpec[] = handleCmd?.handles && canUseHandle() && !sketch && !active?.placing && !suppressPrimitiveErrorHandles
    ? handleCmd.handles(handleCtx, handleValues)
    : [];
  // For `sheet-flat-cut`, cad-model computes the gizmo anchor on the unfolded 2D flat plane,
  // which floats in mid-air over bent flanges/jogs. Snap the anchor onto the nearest 3D sheet
  // mesh vertex while preserving relative offsets for diameter/width/length handles (#1397).
  const rawCommandHandles: HandleSpec[] = handleCmd?.id === 'sheet-flat-cut' && baseCommandHandles.length > 0
    ? (() => {
        const sheetBody = handleCtx.bodies.find(b => b.sheet !== undefined) ?? handleCtx.bodies[0];
        const pos = sheetBody?.mesh.positions;
        const primary = baseCommandHandles[0];
        if (!pos || pos.length < 3 || !primary) return baseCommandHandles;
        const [px, py, pz] = primary.at;
        let bestDistSq = Infinity;
        let bx = px, by = py, bz = pz;
        for (let i = 0; i + 2 < pos.length; i += 3) {
          const dx = pos[i] - px;
          const dy = pos[i + 1] - py;
          const dz = pos[i + 2] - pz;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < bestDistSq) {
            bestDistSq = d2;
            bx = pos[i];
            by = pos[i + 1];
            bz = pos[i + 2];
          }
        }
        if (!Number.isFinite(bestDistSq) || bestDistSq < 1e-6) return baseCommandHandles;
        const ox = bx - px, oy = by - py, oz = bz - pz;
        return baseCommandHandles.map(h => ({
          ...h,
          at: [h.at[0] + ox, h.at[1] + oy, h.at[2] + oz] as Vec3,
        }));
      })()
    : baseCommandHandles;
  const primaryCmdHandle = rawCommandHandles[0];
  const chamferEdgeDir = active?.cmd.id === 'chamfer' ? firstSelectedEdgeDirection(active.ctx.selection, bodies) : null;
  const activeLocale = loadStudioLocale();

  const extrudeDraftGizmo: TransformGizmo | null = active?.cmd.id === 'extrude' && !active.placing && !sketch ? (() => {
    const spec = resolveExtrudeDraftGizmoSpec(primaryCmdHandle, active.values);
    if (!spec) return null;
    const safeMax = Math.min(spec.max, resolveExtrudeMaxSafeDraftDeg(active) ?? spec.max);
    const begin = () => dragFrom.current ?? (dragFrom.current = active.values);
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
        if (from) setActive(a => a && { ...a, values: from, preview: 'busy' });
      },
      onTurnRing: (_ringIndex, degrees, done) => {
        const from = begin();
        const startDraft = Number.isFinite(Number(from.draft)) ? Number(from.draft) : spec.value;
        const nextDraft = clampGizmoAngle(startDraft + degrees, spec.min, safeMax, 1);
        setActive(a => {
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
    if (!spec) return null;
    const begin = () => dragFrom.current ?? (dragFrom.current = active.values);
    return {
      origin: spec.origin,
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
      cancelOnEscape: true,
      onCancel: () => {
        const from = dragFrom.current;
        dragFrom.current = null;
        if (from) setActive(a => a && { ...a, values: from, preview: 'busy' });
      },
      onTurnRing: (_ringIndex, degrees, done) => {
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
    };
  })() : null;

  const isDraftCmd = active?.cmd.id === 'draft' || active?.cmd.id === DRAFT_EDIT;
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
    !sketch && active && !active.placing && (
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

  const sweepCurveSpecs = !sketch && active && !active.placing
    ? (active.cmd.id === 'sweep-curve'
      ? resolveSweepCurveGizmoSpecs(active, bodies)
      : active.cmd.id === 'edit' && activeEditTargetNode?.kind === 'sweep-curve'
        ? resolveSweepCurveGizmoSpecsFromNode(activeEditTargetNode, bodies, active.values)
        : null)
    : null;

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
            const startTwist = Number.isFinite(Number(from.sweepTwist)) ? Number(from.sweepTwist) : spec.value;
            const nextTwist = clampGizmoAngle(startTwist + degrees, spec.min, spec.max, 1);
            setActive(a => {
              if (!a) return a;
              if (Number(a.values.sweepTwist) === nextTwist) return a;
              return { ...a, values: patchValues(a.cmd, a.ctx, a.values, { sweepTwist: nextTwist }), preview: 'busy' };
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

  const effectiveGizmo: TransformGizmo | null =
    gizmo ?? historyEditGizmo ?? extrudeDraftGizmo ?? chamferAngleGizmo ?? draftTiltGizmo ?? holeAngleGizmo ?? circularPatternGizmo ?? linearPatternGizmo ?? curvePatternGizmo ?? sweepTwistGizmo ?? mirrorGizmo;

  const augmentedHandles: HandleSpec[] = (() => {
    if (draftTiltGizmo && isDraftCmd && active) {
      const nonDeg = rawCommandHandles.filter(h => h.key !== 'deg');
      const hasNeutralField =
        active.values.neutralMode === 'fixed'
        || active.values.sides === 'symmetric'
        || active.values.sides === 'two';
      if (hasNeutralField && !nonDeg.some(h => h.key === 'neutral')) {
        const neutralVal = Number(active.values.neutral);
        const body = targetBodyOf(active, bodies) ?? bodies.find(b => b?.mesh?.bounds);
        if (Number.isFinite(neutralVal) && body) {
          const pullDir = parseDraftPullDirection(active.values.pull);
          const center = bodyBoundsCenter(body);
          const pullRaw = String(active.values.pull ?? 'z').toLowerCase();
          const axisIdx = pullRaw.endsWith('x') ? 0 : pullRaw.endsWith('y') ? 1 : 2;
          const isNegPull = pullRaw.startsWith('-');
          const at: Vec3 = [center[0], center[1], center[2]];
          at[axisIdx] = neutralVal;
          const minCoord = body.mesh.bounds.min[axisIdx];
          const maxCoord = body.mesh.bounds.max[axisIdx];
          nonDeg.push({
            key: 'neutral',
            at,
            dir: pullDir,
            scale: isNegPull ? -1 : 1,
            min: Number.isFinite(minCoord) ? minCoord : -10000,
            max: Number.isFinite(maxCoord) ? maxCoord : 10000,
            step: 0.5,
          });
        }
      }
      return nonDeg;
    }
    if (draftTiltGizmo) return [];
    if (handleCmd?.id === 'edit' && rawCommandHandles.length > 0) {
      const editedNode = editNode !== null ? evaluated.nodes[editNode] : undefined;
      if (editedNode?.kind === 'shell' || editedNode?.kind === 'shell-corner') {
        const shellBody = bodies.find(b => refOf(b).node === editNode) ?? (bodies.length === 1 ? bodies[0] : undefined);
        const thickness = Number(handleValues.t ?? editedNode.thickness ?? 2);
        return rawCommandHandles.map(h => (h.key === 't' ? normalizeShellEditHandleSpec(h, shellBody, thickness) : h));
      }
      if (editedNode?.kind === 'fillet' && editedNode.radii && editedNode.radii.length >= 2) {
        const endRadiusSpec = resolveHistoryFilletEndRadiusHandleSpec(editedNode.radii, primaryCmdHandle);
        if (endRadiusSpec && !rawCommandHandles.some(h => h.key === 'r1')) {
          return [...rawCommandHandles, endRadiusSpec];
        }
      }
    }
    if (circularPatternGizmo) {
      const filtered = rawCommandHandles.filter(h => h.key !== 'span');
      const countSpec = active ? resolvePatternCountHandleSpec(active, bodies) : null;
      if (countSpec && !filtered.some(h => h.key === 'count')) {
        return [...filtered, countSpec];
      }
      return filtered;
    }
    if (linearPatternGizmo && active) {
      const countSpec = resolvePatternCountHandleSpec(active, bodies);
      if (countSpec && !rawCommandHandles.some(h => h.key === 'count')) {
        return [...rawCommandHandles, countSpec];
      }
      return rawCommandHandles;
    }
    if (active?.cmd.id === 'offset-face' && rawCommandHandles.length === 0) {
      const offsetSpec = resolveOffsetFaceHandleSpec(active, bodies);
      return offsetSpec ? [offsetSpec] : rawCommandHandles;
    }
    if (active?.cmd.id === 'loft' || active?.cmd.id === 'surface-loft') {
      const loftSpecs = resolveLoftHandleSpecs(active, bodies);
      return loftSpecs.length > 0 ? [...rawCommandHandles, ...loftSpecs] : rawCommandHandles;
    }
    if ((active?.cmd.id === 'sweep-curve' || active?.cmd.id === 'edit') && sweepCurveSpecs) {
      if (!rawCommandHandles.some(h => h.key === 'sweepScale')) {
        return [...rawCommandHandles, sweepCurveSpecs.scaleHandle];
      }
      return rawCommandHandles;
    }
    if (active?.cmd.id === 'pipe') {
      const wallSpec = resolvePipeWallHandleSpec(active, bodies, rawCommandHandles);
      if (wallSpec && !rawCommandHandles.some(h => h.key === 'wall')) {
        return [...rawCommandHandles, wallSpec];
      }
      return rawCommandHandles;
    }
    if ((active?.cmd.id === 'curve-body-pattern' || active?.cmd.id === 'edit') && curvePatternGuideSpec) {
      const curveHandles = resolveCurvePatternHandleSpecs(active, curvePatternGuideSpec);
      const existingKeys = new Set(rawCommandHandles.map(h => h.key));
      const added = curveHandles.filter(h => !existingKeys.has(h.key));
      return added.length > 0 ? [...rawCommandHandles, ...added] : rawCommandHandles;
    }
    if (active?.cmd.id === 'mirror' && mirrorOffsetHandleSpec) {
      if (!rawCommandHandles.some(h => h.key === mirrorOffsetHandleSpec.key)) {
        return [...rawCommandHandles, mirrorOffsetHandleSpec];
      }
      return rawCommandHandles;
    }
    if (active?.cmd.id === 'shell' && rawCommandHandles.length === 0) {
      if (active.values.wallMode === 'per-face') {
        return resolveShellPerFaceHandleSpecs(active, bodies);
      }
      const shellSpec = resolveShellThicknessHandleSpec(active, bodies);
      return shellSpec ? [shellSpec] : rawCommandHandles;
    }
    if (active?.cmd.id === 'thin-extrude') {
      const thinSpec = resolveThinExtrudeThicknessHandleSpec(active, bodies, primaryCmdHandle);
      if (thinSpec && !rawCommandHandles.some(h => h.key === thinSpec.key)) {
        return [...rawCommandHandles, thinSpec];
      }
      return rawCommandHandles;
    }
    if (active?.cmd.id === 'face-thread' || active?.cmd.id === 'face-knurl') {
      const cylLenSpec = resolveCylinderFaceLengthHandleSpec(active, bodies);
      if (cylLenSpec) {
        const others = rawCommandHandles.filter(h => h.key !== 'len');
        return [cylLenSpec, ...others];
      }
      return rawCommandHandles;
    }
    if (active?.cmd.id === 'rib') {
      const ribSpec = resolveRibWidthHandleSpec(active, bodies, rawCommandHandles);
      if (ribSpec && !rawCommandHandles.some(h => h.key === ribSpec.key)) {
        return [...rawCommandHandles, ribSpec];
      }
      return rawCommandHandles;
    }
    if (active?.cmd.id === 'fillet') {
      const endRadiusSpec = resolveFilletEndRadiusHandleSpec(active, bodies, primaryCmdHandle);
      if (endRadiusSpec && !rawCommandHandles.some(h => h.key === 'endRadius')) {
        return [...rawCommandHandles, endRadiusSpec];
      }
      return rawCommandHandles;
    }
    if (active?.cmd.id === 'chamfer' && rawCommandHandles.length > 0) {
      const secondary = resolveChamferSecondaryHandleSpec(primaryCmdHandle, chamferEdgeDir, active.values);
      if (secondary && !rawCommandHandles.some(h => h.key === 'distance2')) {
        return [...rawCommandHandles, secondary];
      }
    }
    // #1395: Expose an in-canvas side-count step badge/handle for Polygon Prism.
    if (active?.cmd.id === 'prism' && rawCommandHandles.length > 0 && !rawCommandHandles.some(h => h.key === 'n')) {
      const s = Number(active.values.s ?? 16);
      const h = Number(active.values.h ?? 10);
      const x = Number(active.values.x ?? 0);
      const y = Number(active.values.y ?? 0);
      const z = Number(active.values.z ?? 0);
      if ([s, h, x, y, z].every(Number.isFinite)) {
        return [
          ...rawCommandHandles,
          { key: 'n', at: [x - s / 2, y, z + h / 2], dir: [-1, 0, 0], min: 3, max: 36, step: 1, unit: '' },
        ];
      }
    }
    return rawCommandHandles;
  })();

  const fallbackHandleMeta = (key: string): { label: string; defaultValue: number } | null => {
    switch (key) {
      case 'startMagnitude':
        return { label: studioT(activeLocale, 'viewport.gizmo.loftStartTangent'), defaultValue: 1 };
      case 'endMagnitude':
        return { label: studioT(activeLocale, 'viewport.gizmo.loftEndTangent'), defaultValue: 1 };
      case 'sweepScale':
        return { label: studioT(activeLocale, 'viewport.gizmo.sweepScale'), defaultValue: 1 };
      case 'wall':
        return { label: studioT(activeLocale, 'viewport.gizmo.pipeWall'), defaultValue: 0 };
      case 'spacing':
        return { label: studioT(activeLocale, 'viewport.gizmo.curveSpacing'), defaultValue: 15 };
      case 'count':
        return { label: studioT(activeLocale, 'viewport.gizmo.curveCount'), defaultValue: 5 };
      case 'startOffset':
        return { label: studioT(activeLocale, 'viewport.gizmo.curveStartOffset'), defaultValue: 0 };
      default:
        return null;
    }
  };

  // (None while a new shape is still being placed, or when a 3D TransformGizmo already owns split/scale.)
  const handles: FeatureHandle[] = augmentedHandles.length > 0 && handleCmd && !((active?.cmd.id === 'scale' || (editNode !== null && evaluated.nodes[editNode]?.kind === 'scale')) && effectiveGizmo?.scale) && !((active?.cmd.id === 'split' || (editNode !== null && evaluated.nodes[editNode]?.kind === 'split')) && effectiveGizmo) ? augmentedHandles.flatMap(h => {
    const fields = handleCmd.fields?.(handleCtx, handleValues) ?? EMPTY_FIELDS, field = fields.find(f => f.key === h.key);
    const fallbackMeta = !field ? fallbackHandleMeta(h.key) : null;
    const rawValue = handleValues[h.key] !== undefined ? handleValues[h.key] : fallbackMeta?.defaultValue;
    if ((!field && !fallbackMeta) || isHandleValueSuppressed(rawValue, Boolean(active?.exprDrafts?.[h.key]))) return EMPTY_HANDLES;
    const value = Number(rawValue);
    // (Lengths follow the grid step: half of it for half-step arrows; angles and counts keep their own.)
    const isFineHandle =
      h.step === undefined &&
      (['fillet', 'face-fillet', 'chamfer', 'shell', 'rib', 'web', 'thicken', 'draft', 'offset-surface'].includes(handleCmd.id) ||
        ['r', 'r1', 'radius', 'endRadius', 't', 'thickness', 'wallThickness', 'wall', 'inset', 'clearance'].includes(h.key));
    const defaultHandleStep = isFineHandle
      ? (h.arc || h.unit === '°' ? 0.5 : Number.isFinite(value) && Math.abs(value) < 3 ? 0.1 : 0.25)
      : 1;
    const step = h.arc || h.unit !== undefined
      ? h.step ?? defaultHandleStep
      : Math.max(0.001, (h.step ?? defaultHandleStep) * (isFineHandle ? Math.min(1, snapStep || 0.01) : snapStep || 0.01));
    const allowNegativeExtrudeH =
      handleCmd.id === 'extrude'
      && h.key === 'h'
      && !h.flipOnZero
      && (!handleValues.direction || handleValues.direction === 'one-side')
      && handleValues.op !== 'cut';
    const effectiveMin = allowNegativeExtrudeH ? Math.min(h.min ?? -10000, -10000) : (h.min ?? -Infinity);
    const proactiveMax = active ? resolveProactiveFieldMax(active, h.key, bodies) : null;
    const effectiveMax = proactiveMax !== null ? Math.min(h.max ?? Infinity, proactiveMax) : (h.max ?? Infinity);
    // When Extrude is reversed to a negative distance (`h < 0`), flip the visual arrow direction AND
    // drag sign together so the orange arrow points in the extrusion direction and dragging matches mouse motion (#1312, #1317).
    const flipNegativeExtrudeArrow = allowNegativeExtrudeH && Number.isFinite(value) && value < 0;
    const effectiveScale = flipNegativeExtrudeArrow ? -(h.scale ?? 1) : (h.scale ?? 1);
    const snap = (start: number, mm: number) => snapHandleValue(start, mm, step, effectiveScale, effectiveMin, effectiveMax);
    const pair = h.pair, rawValue2 = pair ? handleValues[pair.key] : undefined;
    if (pair && isHandleValueSuppressed(rawValue2, Boolean(active?.exprDrafts?.[pair.key]))) return EMPTY_HANDLES;
    const value2 = pair ? Number(rawValue2) : NaN;
    const label = field
      ? localizeHandleLabel(commandFieldLabel(handleCmd.id, active?.fillet, field.key, field.label), activeLocale)
      : fallbackMeta!.label;
    const savedOffset = handleCmd.id === OFFSET_FACE_EDIT;
    if (savedOffset && (!active?.historyOffsetDistance || !readActive)) return EMPTY_HANDLES;
    const history = readActive ? ownedHistoryFilletHandle(historyFillet?.receipt, handleCmd, handleCtx, h, active) : undefined;
    if (active?.historyFilletRadius && !history) return EMPTY_HANDLES;
    const newFilletRadius = active && handleCmd.id === 'fillet' && h.key === 'radius' && !h.arc && !pair;
    const worldAngle = !!h.arc?.worldPlane && !!active && !!readActive;
    const waitForHistoryProof = !active && historyFillet?.eligible && !history && handleCmd.id === 'edit' && h.key === 'r' && !h.arc && !h.pair;
    const canPatch = (now: Active | null) => {
      if (history) return historyFilletCanPatch(history, handleCmd, handleCtx, now, active);
      if (savedOffset) return now?.cmd === handleCmd && now.ctx === handleCtx && now.historyOffsetDistance === true &&
        now.ownsSource === active?.ownsSource && now.ownsSource?.() === true && now.values.offsetMode !== 'to-plane';
      if (worldAngle) return now?.cmd === handleCmd && now.ctx === handleCtx && now.ownsSource?.() !== false;
      return true;
    };
    const canWrite = () => canUseHandle() && (!(history || savedOffset || worldAngle) || (!!readActive && canPatch(readActive())));
    if (pair && !Number.isFinite(value2)) return EMPTY_HANDLES;
    const rawFrame = history?.frame ?? h;
    // Adjust visual handle anchor & orientation for boundary/negative states (#1317, #1344):
    // 1. Extrude negative distance: flip arrow direction along -normal so it points outward along the extrusion.
    // 2. Offset Face: translate anchor by `dir * d` so the arrow stays attached to the offset face (e.g. +500 mm).
    // 3. Fillet/Chamfer: anchor directly on the active selected edge's 3D midpoint so the arrow and inline
    //    badge never float in empty space on back edges or oversized radii (#1344).
    const anchoredEdgeFrame =
      !history && active && (handleCmd.id === 'fillet' || handleCmd.id === 'chamfer') && (h.key === 'radius' || h.key === 'distance')
        ? resolveSelectedEdgeAnchorFrame(active, bodies, rawFrame)
        : rawFrame;
    const clampedPreviewNum =
      active?.preview === 'error' && active.clampedPreview?.value !== undefined
        ? Number(active.clampedPreview.value)
        : null;
    const filletClampedLimit =
      clampedPreviewNum !== null && Number.isFinite(clampedPreviewNum) && clampedPreviewNum > 0
        ? clampedPreviewNum
        : Number.isFinite(effectiveMax) && effectiveMax > 0
          ? effectiveMax
          : null;
    const finalEdgeFrame =
      !history
      && active
      && (handleCmd.id === 'fillet' || handleCmd.id === 'chamfer')
      && (h.key === 'radius' || h.key === 'distance')
      && anchoredEdgeFrame === rawFrame
        ? resolveClampedFilletHandleFrame(rawFrame, value, filletClampedLimit)
        : anchoredEdgeFrame;
    const frameDir: Vec3 = flipNegativeExtrudeArrow
      ? [-finalEdgeFrame.dir[0], -finalEdgeFrame.dir[1], -finalEdgeFrame.dir[2]]
      : finalEdgeFrame.dir;
    let frameAt: Vec3 = finalEdgeFrame.at;
    if (handleCmd.id === 'offset-face' && h.key === 'd' && Number.isFinite(value) && active?.preview !== 'error') {
      frameAt = [
        rawFrame.at[0] + rawFrame.dir[0] * value,
        rawFrame.at[1] + rawFrame.dir[1] * value,
        rawFrame.at[2] + rawFrame.dir[2] * value,
      ];
    } else if (handleCmd.id === 'vent' && h.key === 'x' && pair?.key === 'y') {
      // Offset the Vent 2D move-cross puck just outside the lower vent rim so it never
      // occludes the 2 mm central spar between linear/honeycomb slots during preview (#1429).
      const wVal = Number(handleValues.width);
      const hVal = handleValues.boundary === 'circle' ? wVal : Number(handleValues.height);
      const halfSpanV = Number.isFinite(hVal) && hVal > 0 ? hVal / 2 : 4;
      const offsetMm = halfSpanV + 3.5;
      frameAt = [
        rawFrame.at[0] - pair.dir[0] * offsetMm,
        rawFrame.at[1] - pair.dir[1] * offsetMm,
        rawFrame.at[2] - pair.dir[2] * offsetMm,
      ];
    }
    const frame = { at: frameAt, dir: frameDir };
    const captureScalarDraft = (history || newFilletRadius || worldAngle) && readActive ? () => {
      if (!canWrite()) return;
      return captureCommandScalarDraft({
        before: readActive(), read: readActive, readWall: () => handleDrag.current, retire: retireScalarDraft,
        owns: current => canPatch(current) && current.cmd === handleCmd && current.ctx === handleCtx,
        restore: (current, next) => setActive(running => running === current ? next : running),
      });
    } : undefined;
    const effectiveDir: Vec3 = flipNegativeExtrudeArrow
      ? [-frame.dir[0], -frame.dir[1], -frame.dir[2]]
      : frame.dir;
    return [{ id: pair ? `${h.key}+${pair.key}` : h.key, at: frame.at, dir: effectiveDir, label: pair ? label.replace(/ \w$/, '') : label, value, screenOffset: h.screenOffset, ...(h.arc ? { arc: h.arc } : {}),
      ...(pair ? { plane: { dir2: pair.dir, value2, toValue2: snap } } : {}),
      ...(history ? { scalarDragSession: history } :
        active && (savedOffset || newFilletRadius || worldAngle) ? { scalarDragSession: active.ctx } : {}),
      ...(captureScalarDraft ? { captureScalarDraft } : {}),
      ...(waitForHistoryProof ? { historyFilletProofPending: historyFillet?.pending ?? true as const } : {}),
      toValue: snap,
      format: (v: number) => {
        const activeFlip = flipStart.current?.key === h.key ? flipStart.current.flip : h.flipOnZero;
        if (activeFlip && v < 0) {
          const mag = Math.max(activeFlip.minAbs ?? 0.1, Math.abs(v));
          const flipLabel = activeFlip.flipped === 'cut' ? 'Cut' : activeFlip.flipped === 'join' ? 'Join' : activeFlip.flipped;
          return `${flipLabel} ${fmt(mag)} mm`;
        }
        return h.arc ? `${fmt(v)}°` : h.unit !== undefined ? `${fmt(v)}${h.unit ? ' ' + h.unit : ''}` : `${fmt(v)} mm`;
      },
      unit: h.arc ? '°' : h.unit ?? 'mm', owner: handleCmd, editing: !!active, ...(!active ? { shiftPick: true as const } : {}),
      // (A typed value, as the HUD's: no drag bound, the preview follows.)
      onType: (v: number) => { if (!canWrite()) return; handleDrag.current = null; flipStart.current = null;
        const patch = h.flipOnZero && v < 0
          ? { [h.key]: Math.max(h.flipOnZero.minAbs ?? 0.1, Math.abs(v)), [h.flipOnZero.key]: h.flipOnZero.flipped }
          : { [h.key]: v };
        setActive(a => a && canPatch(a)
          ? { ...a, values: patchValues(a.cmd, a.ctx, a.values, patch), preview: 'busy' } : a);
      },
      onDrag: (v: number, done: boolean, v2?: number, draft?: ScalarHandleDraft) => {
        if (!canWrite()) return;
        if (worldAngle) {
          handleDrag.current = null;
          setActive(a => {
            if (!a || !canPatch(a) || a.values[h.key] === v) return a;
            const values = patchValues(a.cmd, a.ctx, a.values, { [h.key]: v });
            if (!done && typeof draft === 'object') draft?.remember(values);
            return { ...a, values, preview: 'busy' };
          });
          return;
        }
        if (pair) {
          // (Both coordinates at once; guard Hole 2D centre puck drags against exact zero-thickness wall tangency.)
          handleDrag.current = null;
          const rawV2 = v2 ?? value2;
          const curValues = active ? active.values : handleValues;
          const curCtx = active ? active.ctx : handleCtx;
          const curCmd = active ? active.cmd : handleCmd;
          const prevU = Number(curValues[h.key]);
          const prevV = Number(curValues[pair.key]);
          const safe = avoidHoleTangentWallOnDrag({
            cmd: curCmd,
            ctx: curCtx,
            values: curValues,
            key1: h.key,
            key2: pair.key,
            dir1: frame.dir,
            dir2: pair.dir,
            prevU: Number.isFinite(prevU) ? prevU : value,
            prevV: Number.isFinite(prevV) ? prevV : value2,
            nextU: v,
            nextV: rawV2,
          });
          const patch = { [h.key]: safe.u, [pair.key]: safe.v };
          setActive(a => a ? (a.values[h.key] === patch[h.key] && a.values[pair.key] === patch[pair.key] ? a : { ...a, values: patchValues(a.cmd, a.ctx, a.values, patch), preview: 'busy' }) : { cmd: handleCmd, values: patchValues(handleCmd, handleCtx, handleValues, patch), preview: 'busy', ctx: { ...handleCtx }, ...(evidence ? { ownsSource: evidence.isCurrent } : {}) });
          return;
        }
        if (h.flipOnZero || flipStart.current?.key === h.key) {
          const flip = flipStart.current?.key === h.key
            ? flipStart.current.flip
            : (flipStart.current = { key: h.key, flip: h.flipOnZero! }).flip;
          const minAbs = flip.minAbs ?? 0.1;
          const nextOp = v < 0 ? flip.flipped : flip.normal;
          let mag = Math.max(minAbs, Math.abs(v));
          const curValues = active ? active.values : handleValues;
          const curCtx = active ? active.ctx : handleCtx;
          if (handleCmd.id === 'extrude' && nextOp === 'cut' && h.key === 'h') {
            const prevDepth = curValues[flip.key] === 'cut' ? Number(curValues[h.key]) : 0;
            mag = avoidPlanarCutCylinderTangencyOnDrag({
              cmd: handleCmd,
              ctx: curCtx,
              prevDepth,
              nextDepth: mag,
            }).depth;
          }
          handleDrag.current = null;
          if (done) flipStart.current = null;
          const patch = { [h.key]: mag, [flip.key]: nextOp };
          setActive(a => {
            if (!canPatch(a)) return a;
            if (!a) return { cmd: handleCmd, values: patchValues(handleCmd, handleCtx, handleValues, patch), preview: 'busy', ctx: { ...handleCtx } };
            if (a.values[h.key] === mag && a.values[flip.key] === nextOp) return a;
            return { ...a, values: patchValues(a.cmd, a.ctx, a.values, patch), preview: 'busy' };
          });
          return;
        }
        if (handleCmd.id === 'extrude' && h.key === 'h') {
          const curValues = active ? active.values : handleValues;
          const curCtx = active ? active.ctx : handleCtx;
          if (curValues.op === 'cut') {
            v = avoidPlanarCutCylinderTangencyOnDrag({
              cmd: handleCmd,
              ctx: curCtx,
              prevDepth: Number(curValues.h),
              nextDepth: v,
            }).depth;
          } else if (Math.abs(v) < 1e-6) {
            const prevH = Number(curValues.h);
            const minStep = Math.max(0.1, step);
            v = Number.isFinite(prevH) && prevH > 0 ? -minStep : minStep;
          }
        }
        let hd = handleDrag.current;
        if (!hd || hd.key !== h.key || !hd.dragging) {
          hd = handleDrag.current = {
            key: h.key,
            lastOk: value,
            hasOk: active ? active.preview === 'ok' : true,
            wall: 0,
            bad: null,
            want: v,
            step,
            dragging: true,
          };
        }
        hd.want = v;
        // Let dragged values follow the pointer directly up to and past any geometry limit so
        // the user immediately sees where and why a refusal occurs (no silent mid-drag wall).
        if (done) hd.dragging = false;
        // An idle handle opens its feature's edit as the drag starts.
        setActive(a => {
          if (!canPatch(a)) return a;
          const next: Active = a ? (a.values[h.key] !== v ? { ...a, values: patchValues(a.cmd, a.ctx, a.values, { [h.key]: v }), preview: 'busy' } : a)
            : { cmd: handleCmd, values: patchValues(handleCmd, handleCtx, handleValues, { [h.key]: v }), preview: 'busy',
              ctx: history ? handleCtx : { ...handleCtx }, ...(history ? { historyFilletRadius: true as const, ownsSource: history.isCurrent } : evidence ? { ownsSource: evidence.isCurrent } : {}) };
          if (next.values !== a?.values && !done && typeof draft === 'object') draft?.remember(next.values, hd);
          return next;
        });
      } }];
  }) : [];
  const settleDrag = () => { if (bodyDrag?.settling && active && previewFor.current === JSON.stringify(active.values)) setBodyDrag(null); };
  const resetDrag = () => { setBodyDrag(null); dragFrom.current = null; splitTiltStart.current = null; handleDrag.current = null; flipStart.current = null; contactStop?.clearFeedback(); };
  return { gizmo: effectiveGizmo, handles, cmdBody, settleDrag, resetDrag };
}
