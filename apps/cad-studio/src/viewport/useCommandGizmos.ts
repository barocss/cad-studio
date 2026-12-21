import { avoidHoleTangentWallOnDrag, avoidPlanarCutCylinderTangencyOnDrag } from './holeDragTangentGuard';
import { ownedHistoryFilletHandle, historyFilletCanPatch, type HistoryFilletReceipt } from '../state/historyFilletRadiusReceipt';
import { commandFieldLabel } from '../app/commandFieldLabel';
import { computeScaleGizmoDrag } from './scaleGizmoTransform';
import { captureScalarDraft as captureCommandScalarDraft } from './filletScalarDraft';
import { useMemo, useRef, type Dispatch, type SetStateAction, type RefObject } from 'react';
import { fmt, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { Vec3 } from '@barocss/cad-model/engine';
import { patchValues, refOf, selectedBodies, type Ctx, type HandleSpec, type Selection, type Values } from '@barocss/cad-model/app';
import { editCommand, featureOfPick } from '@barocss/cad-model/app';
import { OFFSET_FACE_EDIT } from '@barocss/cad-model/app';
import { moveBodyIndex, moveVertexPair } from '@barocss/cad-model/app/moveCommand';
import { rotateBodyIndex } from '@barocss/cad-model/app/rotateCommand';
import type { Active } from '../app/commandState';
import type { FeatureHandle, ScalarHandleDraft, TransformGizmo } from './gizmo';
import type { ContactStopController } from './useContactStopController';
import { alignMove, previewMatrix } from '@barocss/cad-model/assembly';
type BodyDrag = { matrix: Float64Array; settling: boolean } | null;
interface CommandGizmoOptions {
  model: { doc: StudioDoc; evaluated: StudioDoc; bodies: BodyResult[]; selection: Selection; marker: number | null; editNode: number | null };
  command: { active: Active | null; readActive?():Active|null; ctx: Ctx; setActive: Dispatch<SetStateAction<Active | null>>; handleDrag: RefObject<{ key: string; lastOk: number; hasOk?: boolean; wall: number; bad: number | null; want: number; step: number; dragging: boolean } | null>; previewFor: RefObject<string | null> };
  context: { sketch: object | null; rendering: boolean; drawing: boolean; measure: readonly unknown[] | null; assemblyDraft: object | null; instanceCount: number; snapStep: number; idleEditDisabled?: boolean };
  historyFillet?: { receipt?: HistoryFilletReceipt; eligible: boolean; pending?: Exclude<FeatureHandle['historyFilletProofPending'], true> };
  splitSource?: { evidence: Ctx['splitSourceBounds']; canStart(evidence: Ctx['splitSourceBounds']): boolean };
  drag: { bodyDrag: BodyDrag; setBodyDrag: Dispatch<SetStateAction<BodyDrag>> };
  contactStop?: ContactStopController;
  retireScalarDraft(): void;
}
/** Command gizmos and dimension handles share the original drag refs and central command store. */
/** Snap a 3D handle drag delta to its step and strip IEEE-754 float drift (e.g. 48 * 0.2 -> 9.6). */
export function snapHandleValue(
  start: number,
  mm: number,
  step: number,
  scale = 1,
  min = -Infinity,
  max = Infinity,
): number {
  const raw = Math.round((start + mm * scale) / step) * step;
  const clamped = Math.min(max, Math.max(min, raw));
  return Math.round(clamped * 1e6) / 1e6 || 0;
}

const ALL_GIZMO_AXES: (0 | 1 | 2)[] = [0, 1, 2];
const EMPTY_HANDLES: FeatureHandle[] = [];
const EMPTY_FIELDS: readonly never[] = [];
const EMPTY_VALUES: Values = {};

/** Suppresses floating handle readouts when a field is blank/empty or holds an uncommitted expression draft (#720). */
export function isHandleValueSuppressed(rawValue: unknown, hasExprDraft: boolean): boolean {
  if (hasExprDraft) return true;
  if (rawValue === '' || rawValue === null || rawValue === undefined) return true;
  if (typeof rawValue === 'string' && rawValue.trim() === '') return true;
  return !Number.isFinite(Number(rawValue));
}

function isFiniteVec3(v: readonly number[] | null | undefined): v is readonly [number, number, number] {
  return Boolean(v && v.length >= 3 && Number.isFinite(v[0]) && Number.isFinite(v[1]) && Number.isFinite(v[2]));
}

/**
 * Computes the world-space move gizmo origin anchored to the selected body's bounding-box center
 * (or explicit vertex anchor), guarding against non-finite offsets or bounds collapsing to `[0, 0, 0]`.
 */
export function resolveBodyGizmoOrigin(
  bounds: { readonly min: readonly number[]; readonly max: readonly number[] } | null | undefined,
  offset: readonly [number, number, number],
  vertexAnchor?: readonly [number, number, number] | null,
): Vec3 {
  const dx = Number.isFinite(offset[0]) ? offset[0] : 0;
  const dy = Number.isFinite(offset[1]) ? offset[1] : 0;
  const dz = Number.isFinite(offset[2]) ? offset[2] : 0;
  if (isFiniteVec3(vertexAnchor)) {
    return [vertexAnchor[0] + dx, vertexAnchor[1] + dy, vertexAnchor[2] + dz];
  }
  if (bounds && isFiniteVec3(bounds.min) && isFiniteVec3(bounds.max)) {
    return [
      (bounds.min[0] + bounds.max[0]) / 2 + dx,
      (bounds.min[1] + bounds.max[1]) / 2 + dy,
      (bounds.min[2] + bounds.max[2]) / 2 + dz,
    ];
  }
  return [dx, dy, dz];
}

/**
 * Resolves a rotate/scale pivot origin, falling back to the selected body's bounding-box center
 * whenever raw pivot fields are missing or non-finite.
 */
export function resolveBodyPivotOrigin(
  bounds: { readonly min: readonly number[]; readonly max: readonly number[] } | null | undefined,
  rawPivot: readonly [unknown, unknown, unknown],
): Vec3 {
  const px = Number(rawPivot[0]);
  const py = Number(rawPivot[1]);
  const pz = Number(rawPivot[2]);
  if (Number.isFinite(px) && Number.isFinite(py) && Number.isFinite(pz)) {
    return [px, py, pz];
  }
  return resolveBodyGizmoOrigin(bounds, [0, 0, 0]);
}

export const SPLIT_GIZMO_SOFT_MARGIN_MM = 0.25;

/**
 * Soft-clamps a dragged Split plane offset inside `[minProj + margin, maxProj - margin]`
 * so mouse-dragging never triggers empty-split boundary errors.
 */
export function clampSplitPlaneOffset(
  rawAt: number,
  minProj: number,
  maxProj: number,
  margin = SPLIT_GIZMO_SOFT_MARGIN_MM,
): number {
  const lo = minProj + margin;
  const hi = maxProj - margin;
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    return Math.round((Number.isFinite(rawAt) ? rawAt : 0) * 100) / 100 || 0;
  }
  if (lo >= hi) {
    return Math.round(((minProj + maxProj) / 2) * 100) / 100 || 0;
  }
  const safeRaw = Number.isFinite(rawAt) ? rawAt : (minProj + maxProj) / 2;
  const clamped = Math.min(hi, Math.max(lo, safeRaw));
  return Math.round(clamped * 100) / 100 || 0;
}

export interface SplitPlaneGizmoSpec {
  readonly origin: Vec3;
  readonly normal: Vec3;
  readonly axisIndex: 0 | 1 | 2 | null;
  readonly minProj: number;
  readonly maxProj: number;
  readonly at: number;
}

/**
 * Computes the 3D normal-axis drag arrow gizmo geometry for the `split` command,
 * positioned at the split plane center on the target body and oriented along `X`/`Y`/`Z` or custom normal.
 */
export function resolveSplitPlaneGizmoSpec(
  bounds: { readonly min: readonly number[]; readonly max: readonly number[] } | null | undefined,
  values: Values,
): SplitPlaneGizmoSpec | null {
  if (!bounds || !isFiniteVec3(bounds.min) || !isFiniteVec3(bounds.max)) return null;
  const { min, max } = bounds;
  const cx = (min[0] + max[0]) / 2;
  const cy = (min[1] + max[1]) / 2;
  const cz = (min[2] + max[2]) / 2;
  if (values.axis === 'n') {
    const nx = Number(values.nx);
    const ny = Number(values.ny);
    const nz = Number(values.nz);
    const len = Math.hypot(nx, ny, nz);
    if (!Number.isFinite(len) || len <= 1e-6) return null;
    const normal: Vec3 = [nx / len, ny / len, nz / len];
    let minProj = Infinity;
    let maxProj = -Infinity;
    for (const x of [min[0], max[0]]) {
      for (const y of [min[1], max[1]]) {
        for (const z of [min[2], max[2]]) {
          const p = x * normal[0] + y * normal[1] + z * normal[2];
          if (p < minProj) minProj = p;
          if (p > maxProj) maxProj = p;
        }
      }
    }
    const centerProj = cx * normal[0] + cy * normal[1] + cz * normal[2];
    const rawAt = Number(values.at);
    const at = Number.isFinite(rawAt) ? rawAt : centerProj;
    const shift = at - centerProj;
    return {
      origin: [cx + normal[0] * shift, cy + normal[1] * shift, cz + normal[2] * shift],
      normal,
      axisIndex: null,
      minProj,
      maxProj,
      at,
    };
  }
  const axisIndex: 0 | 1 | 2 = values.axis === 'y' ? 1 : values.axis === 'z' ? 2 : 0;
  const normal: Vec3 = [0, 0, 0];
  normal[axisIndex] = 1;
  const minProj = min[axisIndex];
  const maxProj = max[axisIndex];
  const rawAt = Number(values.at);
  const at = Number.isFinite(rawAt) ? rawAt : (minProj + maxProj) / 2;
  const origin: Vec3 = [cx, cy, cz];
  origin[axisIndex] = at;
  return { origin, normal, axisIndex, minProj, maxProj, at };
}

export function useCommandGizmos({ model, command, context, drag, splitSource, historyFillet, contactStop, retireScalarDraft }: CommandGizmoOptions) {
  const { doc, evaluated, bodies, selection, marker, editNode } = model;
  const { active, readActive, ctx, setActive, handleDrag, previewFor } = command;
  const { sketch, rendering, drawing, measure, assemblyDraft, instanceCount, snapStep, idleEditDisabled } = context;
  const { bodyDrag, setBodyDrag } = drag;
  // Move and Rotate gizmos on the selected body: while dragged it follows at once (a renderer transform
  // of the evaluated body); let go, the kernel preview of the values runs.
  const dragFrom = useRef<Values | null>(null);
  const flipStart = useRef<{ key: string; flip: NonNullable<HandleSpec['flipOnZero']> } | null>(null);
  const scaleBodies = active?.cmd.id === 'scale' ? selectedBodies(active.ctx.selection) : [];
  const splitBodies = active?.cmd.id === 'split' ? selectedBodies(active.ctx.selection) : [];
  const splitBody = splitBodies.length === 1 ? splitBodies[0] : undefined;
  const cmdBody = active?.cmd.id === 'move' ? moveBodyIndex(active.ctx) : active?.cmd.id === 'rotate' ? rotateBodyIndex(active.ctx)
    : scaleBodies.length === 1 ? scaleBodies[0] : undefined;
  const splitGizmo: TransformGizmo | null = active?.cmd.id === 'split' && splitBody !== undefined && bodies[splitBody] ? (() => {
    const spec = resolveSplitPlaneGizmoSpec(bodies[splitBody].mesh.bounds, active.values);
    if (!spec) return null;
    const begin = () => dragFrom.current ?? (dragFrom.current = active.values);
    const cancelSplitDrag = () => {
      const from = dragFrom.current;
      dragFrom.current = null;
      if (from) {
        setActive(a => a && { ...a, values: from, preview: 'busy' });
      }
    };
    return {
      origin: spec.origin,
      ...(spec.axisIndex !== null ? { move: [spec.axisIndex] as const } : { moveAlong: { direction: spec.normal, label: 'N' } }),
      cancelOnEscape: true,
      onCancel: cancelSplitDrag,
      onMove: (delta, done) => {
        const from = begin();
        const startAt = Number.isFinite(Number(from.at)) ? Number(from.at) : spec.at;
        const deltaAlong = delta[0] * spec.normal[0] + delta[1] * spec.normal[1] + delta[2] * spec.normal[2];
        const nextAt = clampSplitPlaneOffset(startAt + deltaAlong, spec.minProj, spec.maxProj);
        setActive(a => a && { ...a, values: patchValues(a.cmd, a.ctx, a.values, { at: nextAt }), preview: 'busy' });
        if (done) dragFrom.current = null;
        const applied = nextAt - startAt;
        return [spec.normal[0] * applied, spec.normal[1] * applied, spec.normal[2] * applied];
      },
    };
  })() : null;
  const gizmo: TransformGizmo | null = splitGizmo ?? (active && cmdBody !== undefined && bodies[cmdBody] ? (() => {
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
    // Rotate: about the pivot, in 15° steps (Shift: 1°).
    const pivot: Vec3 = resolveBodyPivotOrigin({ min, max }, [values.px, values.py, values.pz]);
    return { origin: pivot, turn: ALL_GIZMO_AXES,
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
  const idleEdit = useMemo(() => {
    if (active || sketch || rendering || drawing || measure || assemblyDraft || instanceCount || idleEditDisabled) return null;
    // The feature open in the editor, else the one the picked face or edge comes from, else the body's last.
    const one = selectedBodies(selection), index = editNode ?? featureOfPick(selection, bodies, evaluated.nodes) ?? (one.length === 1 && bodies[one[0]] ? refOf(bodies[one[0]]).node : null);
    return index === null || (marker !== null && index >= marker) ? null : editCommand(index, evaluated.nodes, doc);
  }, [active, sketch, rendering, drawing, measure, assemblyDraft, instanceCount, idleEditDisabled, selection, editNode, bodies, evaluated.nodes, doc, marker]);
  const idleCtx = splitSource?.evidence ? { ...ctx, splitSourceBounds: splitSource.evidence } : ctx;
  const handleCmd = active?.cmd ?? idleEdit, handleValues = active ? active.values : idleEdit?.defaults?.(idleCtx) ?? EMPTY_VALUES, handleCtx = active?.ctx ?? idleCtx;
  const evidence = handleCtx.splitSourceBounds;
  const canUseHandle = () => evidence ? evidence.isCurrent() && !!splitSource?.canStart(evidence)
    : active ? active.ownsSource?.() !== false : true;
  // (None while a new shape is still being placed, or when the 3D Scale cube gizmo already owns X/Y/Z axis scaling.)
  const handles: FeatureHandle[] = handleCmd?.handles && canUseHandle() && !sketch && !active?.placing && !(active?.cmd.id === 'scale' && gizmo?.scale) && !(active?.cmd.id === 'split' && gizmo) ? handleCmd.handles(handleCtx, handleValues).flatMap(h => {
    const fields = handleCmd.fields?.(handleCtx, handleValues) ?? EMPTY_FIELDS, field = fields.find(f => f.key === h.key);
    const rawValue = handleValues[h.key];
    if (!field || isHandleValueSuppressed(rawValue, Boolean(active?.exprDrafts?.[h.key]))) return EMPTY_HANDLES;
    const value = Number(rawValue);
    // (Lengths follow the grid step: half of it for half-step arrows; angles and counts keep their own.)
    const isFineHandle =
      h.step === undefined &&
      (['fillet', 'face-fillet', 'chamfer', 'shell', 'rib', 'web', 'thicken', 'draft', 'offset-surface'].includes(handleCmd.id) ||
        ['r', 'radius', 'endRadius', 't', 'thickness', 'wallThickness', 'inset', 'clearance'].includes(h.key));
    const defaultHandleStep = isFineHandle
      ? (h.arc || h.unit === '°' ? 0.5 : Number.isFinite(value) && Math.abs(value) < 3 ? 0.1 : 0.25)
      : 1;
    const step = h.arc || h.unit !== undefined
      ? h.step ?? defaultHandleStep
      : Math.max(0.001, (h.step ?? defaultHandleStep) * (isFineHandle ? Math.min(1, snapStep || 0.01) : snapStep || 0.01));
    const snap = (start: number, mm: number) => snapHandleValue(start, mm, step, h.scale ?? 1, h.min ?? -Infinity, h.max ?? Infinity);
    const pair = h.pair, rawValue2 = pair ? handleValues[pair.key] : undefined;
    if (pair && isHandleValueSuppressed(rawValue2, Boolean(active?.exprDrafts?.[pair.key]))) return EMPTY_HANDLES;
    const value2 = pair ? Number(rawValue2) : NaN;
    const label = commandFieldLabel(handleCmd.id, active?.fillet, field.key, field.label);
    const savedOffset = handleCmd.id === OFFSET_FACE_EDIT;
    if (savedOffset && (!active?.historyOffsetDistance || !readActive)) return EMPTY_HANDLES;
    const history = readActive ? ownedHistoryFilletHandle(historyFillet?.receipt, handleCmd, handleCtx, h, active) : undefined;
    if (active?.historyFilletRadius && !history) return EMPTY_HANDLES;
    const newFilletRadius = active && handleCmd.id === 'fillet' && h.key === 'radius' && !h.arc && !pair;
    const worldAngle = !!h.arc?.worldPlane && !!active && !!readActive;
    const waitForHistoryProof = !active && historyFillet?.eligible && !history && handleCmd.id==='edit' && h.key==='r' && !h.arc && !h.pair;
    const canPatch = (now: Active | null) => {
      if (history) return historyFilletCanPatch(history, handleCmd, handleCtx, now, active);
      if (savedOffset) return now?.cmd === handleCmd && now.ctx === handleCtx && now.historyOffsetDistance === true &&
        now.ownsSource === active?.ownsSource && now.ownsSource?.() === true && now.values.offsetMode !== 'to-plane';
      if (worldAngle) return now?.cmd === handleCmd && now.ctx === handleCtx && now.ownsSource?.() !== false;
      return true;
    };
    const canWrite = () => canUseHandle() && (!(history || savedOffset || worldAngle) || (!!readActive && canPatch(readActive())));
    if (pair && !Number.isFinite(value2)) return EMPTY_HANDLES;
    const frame = history?.frame ?? h;
    const captureScalarDraft = (history || newFilletRadius || worldAngle) && readActive ? () => {
      if (!canWrite()) return;
      return captureCommandScalarDraft({
        before: readActive(), read: readActive, readWall: () => handleDrag.current, retire: retireScalarDraft,
        owns: current => canPatch(current) && current.cmd === handleCmd && current.ctx === handleCtx,
        restore: (current, next) => setActive(running => running === current ? next : running),
      });
    } : undefined;
    return [{ id: pair ? `${h.key}+${pair.key}` : h.key, at: frame.at, dir: frame.dir, label: pair ? label.replace(/ \w$/, '') : label, value, screenOffset: h.screenOffset, ...(h.arc ? { arc: h.arc } : {}),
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
          const label = activeFlip.flipped === 'cut' ? 'Cut' : activeFlip.flipped === 'join' ? 'Join' : activeFlip.flipped;
          return `${label} ${fmt(mag)} mm`;
        }
        return h.arc ? `${fmt(v)}°` : h.unit !== undefined ? `${fmt(v)}${h.unit ? ' ' + h.unit : ''}` : `${fmt(v)} mm`;
      },
      unit: h.arc ? '°' : h.unit ?? 'mm', owner: handleCmd, editing: !!active, ...(!active ? { shiftPick: true as const } : {}),
      // (A typed value, as the HUD's: no drag bound, the preview follows.)
      onType: (v: number) => { if (!canWrite()) return; handleDrag.current = null; flipStart.current = null;
        const patch = h.flipOnZero && v < 0
          ? { [h.key]: Math.max(h.flipOnZero.minAbs ?? 0.1, Math.abs(v)), [h.flipOnZero.key]: h.flipOnZero.flipped }
          : { [h.key]: h.flipOnZero ? Math.max(h.flipOnZero.minAbs ?? 0.1, v) : v };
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
        // At or past the nearest value that failed: held at the last good one (those between are still tried).
        // A value strictly between them is a bisect step in flight: it stays shown until its answer arrives.
        // Only engage the wall once a real verified good value exists (never snap back to a failed starting preview).
        if (hd.hasOk !== false && hd.bad !== null && (v - hd.bad) * hd.wall >= 0) {
          const cur = Number(active?.values[h.key]);
          v = Number.isFinite(cur) && (cur - hd.lastOk) * hd.wall > 0 && (hd.bad - cur) * hd.wall > 0 ? cur : hd.lastOk;
        }
        if (done) hd.dragging = false;
        // An idle handle opens its feature's edit as the drag starts.
        setActive(a => {
          if (!canPatch(a)) return a;
          const next: Active = a ? (a.values[h.key] !== v ? { ...a, values: patchValues(a.cmd, a.ctx, a.values, { [h.key]: v }), preview: 'busy' } : a)
            : { cmd: handleCmd, values: patchValues(handleCmd, handleCtx, handleValues, { [h.key]: v }), preview: 'busy',
              ctx: history ? handleCtx : { ...handleCtx }, ...(history ? {historyFilletRadius:true as const,ownsSource:history.isCurrent} : evidence ? { ownsSource: evidence.isCurrent } : {}) };
          if (next.values !== a?.values && !done && typeof draft === 'object') draft?.remember(next.values, hd);
          return next;
        });
      } }];
  }) : [];
  const settleDrag = () => { if (bodyDrag?.settling && active && previewFor.current === JSON.stringify(active.values)) setBodyDrag(null); };
  const resetDrag = () => { setBodyDrag(null); dragFrom.current = null; handleDrag.current = null; flipStart.current = null; contactStop?.clearFeedback(); };
  return { gizmo, handles, cmdBody, settleDrag, resetDrag };
}
