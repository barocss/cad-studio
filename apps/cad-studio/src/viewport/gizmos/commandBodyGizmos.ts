import type { Dispatch, SetStateAction, RefObject } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult, Vec3 } from '@barocss/cad-model/engine';
import { patchValues, selectedBodies, type Ctx, type Selection, type Values } from '@barocss/cad-model/app';
import { moveVertexPair } from '@barocss/cad-model/app/moveCommand';
import { alignMove, previewMatrix } from '@barocss/cad-model/assembly';
import type { Active } from '../../app/commandState';
import { loadStudioLocale, t as studioT } from '../../i18n/studioI18n';
import type { HistoryFilletReceipt } from '../../state/historyFilletRadiusReceipt';
import type { FeatureHandle, SplitGizmoAxis, TransformGizmo } from '../gizmo';
import type { ContactStopController } from '../useContactStopController';
import { computeScaleGizmoDrag } from '../scaleGizmoTransform';
import {
  ALL_GIZMO_AXES,
  bodyBoundsCenter,
  isFiniteVec3,
  resolveBodyGizmoOrigin,
  resolveBodyPivotOrigin,
} from './shared';
import {
  clampSplitPlaneOffset,
  resolveSplitPlaneGizmoSpec,
  rotateSplitPlaneNormal,
  splitPlaneTangentAxes,
  switchSplitPlaneAxis,
} from './splitGizmo';

export type BodyDrag = { matrix: Float64Array; settling: boolean } | null;

export interface CommandGizmoOptions {
  model: { doc: StudioDoc; evaluated: StudioDoc; bodies: BodyResult[]; selection: Selection; marker: number | null; editNode: number | null };
  command: { active: Active | null; readActive?(): Active | null; ctx: Ctx; setActive: Dispatch<SetStateAction<Active | null>>; handleDrag: RefObject<{ key: string; lastOk: number; hasOk?: boolean; wall: number; bad: number | null; want: number; step: number; dragging: boolean } | null>; previewFor: RefObject<string | null> };
  context: { sketch: object | null; rendering: boolean; drawing: boolean; measure: readonly unknown[] | null; assemblyDraft: object | null; instanceCount: number; snapStep: number; idleEditDisabled?: boolean };
  historyFillet?: { receipt?: HistoryFilletReceipt; eligible: boolean; pending?: Exclude<FeatureHandle['historyFilletProofPending'], true> };
  splitSource?: { evidence: Ctx['splitSourceBounds']; canStart(evidence: Ctx['splitSourceBounds']): boolean };
  drag: { bodyDrag: BodyDrag; setBodyDrag: Dispatch<SetStateAction<BodyDrag>> };
  contactStop?: ContactStopController;
  retireScalarDraft(): void;
}

export interface CommandBodyGizmoArgs {
  active: Active | null;
  bodies: BodyResult[];
  cmdBody: number | undefined;
  splitBody: number | undefined;
  sketch: object | null;
  snapStep: number;
  activeLocale: ReturnType<typeof import('../../i18n/studioI18n').loadStudioLocale>;
  setActive: Dispatch<SetStateAction<Active | null>>;
  setBodyDrag: Dispatch<SetStateAction<BodyDrag>>;
  dragFrom: RefObject<Values | null>;
  splitTiltStart: RefObject<{ normal: Vec3; axes: readonly [Vec3, Vec3]; pivot: Vec3 } | null>;
  contactStop?: ContactStopController;
}

/** Builds split-plane and body-level move/rotate/scale transform gizmos. */
export function buildCommandBodyGizmos(args: CommandBodyGizmoArgs): TransformGizmo | null {
  const {
    active,
    bodies,
    cmdBody,
    splitBody,
    sketch,
    snapStep,
    activeLocale,
    setActive,
    setBodyDrag,
    dragFrom,
    splitTiltStart,
    contactStop,
  } = args;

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

  return gizmo;
}
