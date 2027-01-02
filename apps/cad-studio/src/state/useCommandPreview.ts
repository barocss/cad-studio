import { openingShellFailure } from './openingShellFailure';
import { filletInteriorProblems } from '../app/filletInteriorInput';
import { offsetCollapseFailure } from '../app/offsetCollapseFeedback';
import { closedPerimeterFilletFailure } from './closedPerimeterFilletFailure';
import { commandBuildFailure } from './commandBuildFailure';
import { resolveFeatureDiagnostic, type KernelDiagnostic } from '../app/featureDiagnostic';
import type { FeatureFailure } from '../app/failedFeature';
import { createPreviewLifetime, ownedPreview } from './previewLifetime';
import { useCallback, useRef, type Dispatch, type SetStateAction } from 'react';
import { prefixDoc, type ModelNode, type PartInstance, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult, EvalResult, ProjectedCurveResult } from '@barocss/cad-model/engine';
import { patchValues, shownFields, type Ctx, type Values } from '@barocss/cad-model/app';
import { bodyName } from '@barocss/cad-model/app';
import { refOf } from '@barocss/cad-model/app';
import { awaitingOffsetPlane } from '@barocss/cad-model/app';
import { awaitingExtrudeEndFace } from '@barocss/cad-model/app';
import { awaitingRevolveAxis } from '@barocss/cad-model/app';
import { awaitingCenterTarget } from '@barocss/cad-model/app';
import { awaitingAlignTarget, awaitingSnapTarget } from '@barocss/cad-model/app';
import { awaitingPlaceOnFaceTarget, PLACE_ON_FACE } from '@barocss/cad-model/app';
import { flattenAssembly } from '@barocss/cad-model/engine';
import { currentExtrudeJoin, prepareExtrudeJoin, resolveExtrudeJoin } from '@barocss/cad-model/app';
import { awaitingBandSurfaceSides, awaitingMirrorPlane, awaitingStudioRevolveAxis, extrudeJoinContext, historyHandleIsCurrent, historyPreviewNeedsOwner, missingCommandField, selectedExtrudeJoin, type Active, type ExtrudeJoinReceipt } from '../app/commandState';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { translateHudFieldLabel } from '../i18n/fieldsRibbonI18n';
import { commandNumberRule, featureNumberInvalid, featureNumberRange, filletSectionNumberProblem } from '../app/featureNumberInput';
import { isZeroDeltaCommandNeutral, isZeroDeltaNeutralField } from '../app/commandZeroNeutral';
import {
  computeDisplayMeshSignedVolume,
  computeShellSafeMaxThicknessMm,
  EXTEND_SURFACE_MAX_SAFE_MM,
  KNURL_MAX_SAFE_TEETH,
  KNURL_MIN_SAFE_TEETH,
  PATTERN_MAX_SAFE_COUNT,
  resolveDirectMoveEdgeSafeLimit,
  resolveDomeMaxSafeHeightMm,
  resolveDomeUiMaxSafeHeightMm,
  resolveHollowMaxSafeWallMm,
  resolvePlasticFaceBoundViolation,
  resolveRibMaxSafeHeightMm,
  resolveRibMaxSafeSpanMm,
  resolveSheetCornerReliefMaxSafeSizeMm,
  resolveSheetHemMaxSafeLengthMm,
  resolveSheetHemMaxSafeRollRadiusMm,
  resolveSplitBedMaxSafePinLengthMm,
  resolveSurfaceEmbossMaxSafeDepthMm,
  validateHollowValues,
  validateSplitBedConnectorValues,
  validateSpringValues,
  validateSubdBoxValues,
  validateSubdFromBodyValues,
} from '../app/gizmoSafeLimits';
import { edgeFinishFailure, failedFeatureText } from '../app/failedFeature';
import type { EngineClient, ProposalOverlay } from '../engine/client';
import { buildDragToolProposalOverlay, DRAG_OVERLAY_SETTLE_MS, extractDragToolPreviewSpec } from '../app/dragToolPreview';
import { pointerHeldOutsideHud } from './heldPreview';
import type { ValueStore } from './valueStore';
import { buildStudioCommandDoc } from '../app/directEditInverseBridge';
import { activeHudExpressionDrafts } from '../app/hudExpressionDraft';
function isPreviewAbortError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'CadOperationAbortError' || error.name === 'AbortError');
}
interface CommandPreviewOptions {
  command: { activeStore: ValueStore<Active | null>; bearingRootCurrent: boolean };
  /** `wholeMs`: the last whole-document evaluation's time, the cost of a whole-part preview until one of this document is measured. */
  worker: { engine: EngineClient; nextRevision(): number; currentBearingDoc(): StudioDoc; wholeMs?(): number };
  result: {
    setPreviewBodies: Dispatch<SetStateAction<BodyResult[] | null>>;
    setPreviewNodes?: Dispatch<SetStateAction<readonly ModelNode[] | null>>;
    setDragOverlay?: Dispatch<SetStateAction<ProposalOverlay | null>>;
    setPreviewInstances?: Dispatch<SetStateAction<readonly PartInstance[] | null>>;
    setPreviewProjectedCurves?: Dispatch<SetStateAction<ProjectedCurveResult[] | null>>;
    previewFor: { current: string | null };
  };
}
/** A whole-part preview slower than this (ms) makes a handle drag show only the part up to the dragged feature (roadmap 20 ①). */
export const ROLL_AFTER_MS = 120;
/** The step-snapped value halfway between the last good value and the bound, or null when they are one step apart (or the pointer is not past the bound). */
function bisectValue(hd: { lastOk: number; bad: number | null; want: number; wall: number; step: number }): number | null {
  // (Only while the pointer asks for a value at or past the bound: a pointer between them is evaluated as it is.)
  if (hd.bad === null || (hd.want - hd.bad) * hd.wall < 0) return null;
  const gap = hd.bad - hd.lastOk, step = hd.step;
  if (!(Math.abs(gap) > step * (1 + 1e-9))) return null;
  let half = Math.round(gap / 2 / step) * step;
  if (!half) half = step * Math.sign(gap);
  return Math.abs(half) < Math.abs(gap) ? Math.round((hd.lastOk + half) * 1e6) / 1e6 : null;
}
/** The HUD preview queue and drag limits retain their original per-command subscription. */
/** Compute total surface area of a tessellated mesh for trim-surface delta detection (#1439). */
function meshSurfaceArea(positions: ArrayLike<number>, indices: ArrayLike<number>): number {
  let area = 0;
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const i0 = indices[i] * 3;
    const i1 = indices[i + 1] * 3;
    const i2 = indices[i + 2] * 3;
    const ax = positions[i1] - positions[i0];
    const ay = positions[i1 + 1] - positions[i0 + 1];
    const az = positions[i1 + 2] - positions[i0 + 2];
    const bx = positions[i2] - positions[i0];
    const by = positions[i2 + 1] - positions[i0 + 1];
    const bz = positions[i2 + 2] - positions[i0 + 2];
    const cx = ay * bz - az * by;
    const cy = az * bx - ax * bz;
    const cz = ax * by - ay * bx;
    area += 0.5 * Math.hypot(cx, cy, cz);
  }
  return area;
}

/**
 * Returns true when a `trim-surface` evaluation produced zero geometric change
 * (surface area, vertex/triangle counts, and bounding box are all unchanged within epsilon),
 * meaning the cutting tool did not intersect the target sheet (#1439).
 */
export function isTrimSurfaceGeometryUnchanged(
  beforeBodies: readonly BodyResult[],
  afterBodies: readonly BodyResult[],
  parentNodeIndex: number,
  trimNodeIndex: number,
): boolean {
  const before = beforeBodies.find(b => b.ref?.node === parentNodeIndex);
  const after = afterBodies.find(b => b.ref?.node === trimNodeIndex);
  if (!before || !after) return false;
  if (
    before.mesh.positions.length !== after.mesh.positions.length
    || before.mesh.indices.length !== after.mesh.indices.length
  ) {
    return false;
  }
  const bMin = before.mesh.bounds.min;
  const bMax = before.mesh.bounds.max;
  const aMin = after.mesh.bounds.min;
  const aMax = after.mesh.bounds.max;
  const eps = 1e-3;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(bMin[k] - aMin[k]) > eps || Math.abs(bMax[k] - aMax[k]) > eps) {
      return false;
    }
  }
  const beforeArea = meshSurfaceArea(before.mesh.positions, before.mesh.indices);
  const afterArea = meshSurfaceArea(after.mesh.positions, after.mesh.indices);
  return Math.abs(beforeArea - afterArea) <= eps;
}

/**
 * Decides whether a failed command preview may hold and offer `clampedPreview` from a prior
 * valid snapshot (`#1547`).
 *
 * Refuses clamped fallback for kinematic/profile refusals such as `CAM_UNDERCUT` (and any `cam`
 * refusal without a kernel-verified safe repair) or when a stale snapshot differs in multiple
 * fields (e.g. `Lift = 20, Rise = 30°` vs default `Lift = 8, Rise = 120°`), preventing silent
 * reset-and-commit of default dimensions.
 */
export function shouldAllowClampedPreviewFallback(options: {
  readonly commandId: string;
  readonly errorCode?: string;
  readonly values: Values;
  readonly fallbackValues: Values;
  readonly probeVerifiedSafe: boolean;
}): boolean {
  const { commandId, errorCode, values, fallbackValues, probeVerifiedSafe } = options;
  if (probeVerifiedSafe) return true;
  const upperCode = (errorCode ?? '').toUpperCase();
  if (upperCode === 'CAM_UNDERCUT' || commandId === 'cam') return false;
  const changedKeys = Object.keys(values).filter(k => fallbackValues[k] !== values[k]);
  if (changedKeys.length > 1) return false;
  // Never hold a stale preview or offer "Apply valid value (normal)" when the user switched
  // a non-numeric direction/mode toggle (e.g. Thicken side normal -> reverse, #1682).
  if (changedKeys.length === 1) {
    const k = changedKeys[0]!;
    if (k === 'side' || k === 'direction' || k === 'op' || k === 'profile' || k === 'mode') return false;
    const prevVal = fallbackValues[k];
    if (typeof prevVal === 'string' && !Number.isFinite(Number(prevVal))) return false;
  }
  return true;
}

export function useCommandPreview({ command, worker, result }: CommandPreviewOptions) {
  const { activeStore, bearingRootCurrent } = command, setActive = activeStore.set;
  const { engine, nextRevision, currentBearingDoc, wholeMs } = worker;
  const { setPreviewBodies, setPreviewNodes, setDragOverlay, setPreviewInstances, setPreviewProjectedCurves, previewFor } = result;
  // Live preview: re-evaluate the candidate whenever HUD values change. One evaluation at a time, the
  // newest values next (a drag sends many): the preview keeps up as fast as the kernel does, with no
  // wait before it starts; values typed into a box wait a moment so each keystroke is not evaluated.
  const previewRun = useRef<{ busy: boolean; next: (() => Promise<void>) | null }>({ busy: false, next: null });
  /**
   * A dimension handle being dragged: its last value the kernel accepted, and once a value fails, the side
   * it failed on (`wall`) and the nearest failing value on that side (`bad`). The value at or past `bad` is
   * held at the last good one (no flicking between a broken and a good preview); the values between the two
   * are still tried, and the preview bisects toward the real limit (`step` apart at the end).
   */
  const handleDrag = useRef<{ key: string; lastOk: number; hasOk?: boolean; wall: number; bad: number | null; want: number; step: number; dragging: boolean } | null>(null);
  const lastTyped = useRef(0);
  /**
   * While a handle is dragged on a feature that later ones build on (a box under fillets), the preview is the
   * whole part as long as it keeps up: once a whole-part preview on this document took longer than ROLL_AFTER_MS
   * (`wholeCost`, else the document's own evaluation time), it is the part up to that feature — quick, so the body
   * keeps up with the pointer — and the whole part follows when the drag pauses or ends (`fullTimer`), which also
   * measures it again. (Keyed by the document, not the command: an idle handle's edit is a new command each time.)
   */
  const fullTimer = useRef(0), lifetime = useRef(createPreviewLifetime()), stopCurrent = useRef<(() => void) | undefined>(undefined);
  const previewAbortRef = useRef<AbortController | null>(null);
  const abortInFlightPreview = useCallback(() => {
    const controller = previewAbortRef.current;
    if (controller) {
      previewAbortRef.current = null;
      controller.abort();
    }
  }, []);
  const lastGoodPreviewRef = useRef<{
    cmd: Active['cmd'];
    ctx: Active['ctx'];
    values: Values;
    bodies: BodyResult[];
    nodes: readonly ModelNode[];
    projectedCurves: ProjectedCurveResult[] | null;
  } | null>(null);
  const hemAutoFlippedEdgeRef = useRef<string | null>(null);
  const lastGoodValue = useCallback((cmd: Active['cmd'], ctx: Active['ctx'], key: string): number | null => {
    const good = lastGoodPreviewRef.current;
    if (!good || good.cmd !== cmd || good.ctx !== ctx) return null;
    const num = Number(good.values[key]);
    return Number.isFinite(num) ? num : null;
  }, []);
  const retire = useCallback(() => { lifetime.current.retire(); abortInFlightPreview(); stopCurrent.current?.(); previewRun.current.next = null; window.clearTimeout(fullTimer.current); handleDrag.current = null; lastGoodPreviewRef.current = null; lastTyped.current = 0; previewFor.current = null; setPreviewBodies(null); setPreviewNodes?.(null); setDragOverlay?.(null); setPreviewInstances?.(null); setPreviewProjectedCurves?.(null); }, [abortInFlightPreview, setPreviewBodies, setPreviewNodes, setDragOverlay, setPreviewInstances, setPreviewProjectedCurves, previewFor]);
  const wholeCost = useRef<{ doc: StudioDoc; ms: number } | null>(null);
  const watch = () => {
    // (R1d: run on each change of the command's values, followed in the store — the App does not render for a value typed
    // into the HUD or placed by the pointer.)
    let seen: Values | undefined, seenDrafts: Active['exprDrafts'], seenCmd: Active['cmd'] | undefined, seenCtx: Active['ctx'] | undefined, stop: (() => void) | undefined;
    const evaluate = (active: Active | null): (() => void) | undefined => {
      if (!active?.cmd.build || active.upload || !historyHandleIsCurrent(active)) return;
      if (!bearingRootCurrent) {
        setPreviewBodies(null);
        setPreviewNodes?.(null);
        setDragOverlay?.(null);
        setActive(a => a && { ...a, preview: 'error', error: { title: 'Assembly changed', hint: 'Start Bearing again to use the current housing geometry.', detail: '' } });
        return;
      }
      const joining = selectedExtrudeJoin(active);
      if ((awaitingExtrudeEndFace(active.cmd.id, active.values) && !joining) || awaitingOffsetPlane(active.cmd.id, active.values) || awaitingRevolveAxis(active.cmd.id, active.values) || awaitingStudioRevolveAxis(active.cmd.id, active.values)
        || awaitingMirrorPlane(active.cmd.id, active.values) || (active.cmd.id === 'align' && awaitingAlignTarget(active.values))
        || (active.cmd.id === 'center-between-faces' && awaitingCenterTarget(active.values))
        || (active.cmd.id === 'snap-move' && awaitingSnapTarget(active.values))
        || (active.cmd.id === PLACE_ON_FACE && awaitingPlaceOnFaceTarget(active.values))
        || awaitingBandSurfaceSides(active.cmd.id, active.values)) {
        previewFor.current = null;
        setPreviewBodies(null);
        setPreviewNodes?.(null);
        setDragOverlay?.(null);
        setActive(a => a === active ? { ...a, preview: 'input', error: undefined } : a);
        return;
      }
      if (active.cmd.id === PLACE_ON_FACE && active.ctx.selectedInstance) {
        try {
          active.cmd.build!({ ...active.ctx, preview: true } as Ctx, active.values);
        } catch (e) {
          previewFor.current = null;
          setPreviewBodies(null);
          setPreviewNodes?.(null);
          setDragOverlay?.(null);
          setPreviewInstances?.(null);
          setActive(a => a === active ? { ...a, preview: 'error', error: commandBuildFailure(active.cmd.id, e, active.ctx) } : a);
          return;
        }
        previewFor.current = JSON.stringify(active.values);
        setPreviewBodies(null);
        setPreviewNodes?.(null);
        setDragOverlay?.(null);
        setActive(a => a === active ? { ...a, preview: 'ok', error: undefined } : a);
        return;
      }
      let live = true; const ticket = lifetime.current.capture();
      const fields = shownFields(active.cmd.fields?.(extrudeJoinContext(active), active.values) ?? [], active.values);
      const invalidDraft = Object.values(activeHudExpressionDrafts(active)).find(d => !d.ok && Boolean(d.error));
      if (invalidDraft) {
        previewFor.current = null;
        setPreviewBodies(null);
        setPreviewInstances?.(null);
        setPreviewProjectedCurves?.(null);
        setActive(a => a === active ? { ...a, preview: 'error', error: { title: 'Enter a valid expression', hint: invalidDraft.error ?? '', detail: '' } } : a);
        return;
      }
      const interiorProblem = Object.entries(filletInteriorProblems(active))[0];
      if (interiorProblem) {
        previewFor.current = null; setPreviewBodies(null);
        setActive(a => a === active ? { ...a, preview: 'error', error: { title: 'Enter a valid interior position', hint: interiorProblem[1], detail: '', historyField: interiorProblem[0] } } : a);
        return;
      }
      const sectionProblem = filletSectionNumberProblem(active);
      if (sectionProblem) {
        previewFor.current = null; setPreviewBodies(null);
        setActive(a => a === active ? { ...a, preview: 'error', error: { title: 'Enter a valid section shape', hint: sectionProblem.text, detail: '', historyField: sectionProblem.key } } : a);
        return;
      }
      if (active.cmd.id === 'decimate') {
        const locale = loadStudioLocale();
        if (active.values.target === 'triangles') {
          const rawTri = active.values.triangles;
          if (rawTri !== undefined && rawTri !== '') {
            const triNum = Math.round(Number(rawTri));
            if (!Number.isFinite(triNum) || triNum < 4) {
              lifetime.current.retire();
              previewRun.current.next = null;
              previewFor.current = null;
              setPreviewBodies(null);
              setActive(a => a === active ? {
                ...a,
                preview: 'error',
                error: {
                  title: studioT(locale, 'decimate.validation.keepTitle'),
                  hint: studioT(locale, 'decimate.validation.trianglesMin'),
                  detail: '',
                },
              } : a);
              return;
            }
          }
        } else {
          const rawKeep = active.values.keep;
          if (rawKeep !== undefined && rawKeep !== '') {
            const keepNum = Math.round(Number(rawKeep));
            if (!Number.isFinite(keepNum) || keepNum < 1 || keepNum > 99) {
              lifetime.current.retire();
              previewRun.current.next = null;
              previewFor.current = null;
              setPreviewBodies(null);
              setActive(a => a === active ? {
                ...a,
                preview: 'error',
                error: {
                  title: studioT(locale, 'decimate.validation.keepTitle'),
                  hint: studioT(locale, 'decimate.validation.keepRange'),
                  detail: '',
                },
              } : a);
              return;
            }
          }
        }
      }
      const missing = missingCommandField(fields, active.values);
      if (missing) {
        lifetime.current.retire();
        previewRun.current.next = null;
        previewFor.current = null;
        setPreviewBodies(null);
        setPreviewInstances?.(null);
        setPreviewProjectedCurves?.(null);
        if (active.cmd.id === 'split' && (missing.key === 'toolSketch' || missing.key === 'toolSurface')) {
          setActive(a => a === active ? { ...a, preview: 'input', error: undefined } : a);
          return;
        }
        setActive(a => a === active ? { ...a, preview: 'error', error: { title: 'Enter a value', hint: `${missing.label} is empty.`, detail: '' } } : a);
        return;
      }
      const moveEdgeViolation = resolveDirectMoveEdgeSafeLimit(active, active.ctx.bodies);
      if (moveEdgeViolation) {
        lifetime.current.retire();
        previewRun.current.next = null;
        previewFor.current = null;
        setPreviewBodies(null);
        const locale = loadStudioLocale();
        const violatedField = fields.find(f => f.key === moveEdgeViolation.fieldKey);
        const localizedField = translateHudFieldLabel(locale, violatedField?.label ?? moveEdgeViolation.fieldKey);
        const hint = studioT(locale, 'hud.directMoveEdge.offsetLimitHint', {
          value: String(moveEdgeViolation.value),
          max: String(moveEdgeViolation.maxAbs),
        });
        setActive(a => a === active ? {
          ...a,
          preview: 'error',
          error: {
            title: studioT(locale, 'command.validation.invalidField', { field: localizedField }),
            hint,
            detail: '',
            diagnostic: {
              diagnosticCode: 'DIRECT_MOVE_EDGE_LIMIT',
              measured: moveEdgeViolation.value,
              limit: moveEdgeViolation.safeValue,
              unit: moveEdgeViolation.unit,
              recoveryHint: hint,
              context: { fieldKey: moveEdgeViolation.fieldKey },
            },
          },
        } : a);
        return;
      }
      if (active.cmd.id === 'subd-box' || (active.cmd.id === 'edit' && (active.cmd.icon === 'cad-subd-box' || /^Edit\s+SubD\s+box\b/i.test(active.cmd.label)))) {
        const subdIssue = validateSubdBoxValues(active.values);
        if (subdIssue) {
          lifetime.current.retire();
          previewRun.current.next = null;
          previewFor.current = null;
          setPreviewBodies(null);
          const locale = loadStudioLocale();
          const badField = fields.find(f => f.key === subdIssue.fieldKey);
          const localizedField = translateHudFieldLabel(locale, badField?.label ?? subdIssue.fieldKey);
          const hint = subdIssue.kind === 'dimensions'
            ? studioT(locale, 'subd.validation.positiveDimensions')
            : subdIssue.kind === 'dimensionsMax'
              ? studioT(locale, 'subd.validation.dimensionsMax', { max: String(subdIssue.max) })
              : studioT(locale, 'subd.validation.quadsRange', { min: subdIssue.min, max: subdIssue.max });
          setActive(a => a === active ? {
            ...a,
            preview: 'error',
            error: {
              title: studioT(locale, 'command.validation.invalidField', { field: localizedField }),
              hint,
              detail: '',
              diagnostic: {
                diagnosticCode: 'PRIMITIVE_SIZE',
                measured: subdIssue.value,
                limit: subdIssue.kind === 'quads' ? subdIssue.max : subdIssue.kind === 'dimensionsMax' ? subdIssue.max : 1,
                ...(subdIssue.kind === 'quads' ? {} : { unit: 'mm' as const }),
                recoveryHint: hint,
                context: { fieldKey: subdIssue.fieldKey },
              },
            },
          } : a);
          return;
        }
      }
      if (active.cmd.id === 'subd-from-body') {
        const sfbIssue = validateSubdFromBodyValues(active.values);
        if (sfbIssue) {
          lifetime.current.retire();
          previewRun.current.next = null;
          previewFor.current = null;
          setPreviewBodies(null);
          const locale = loadStudioLocale();
          const badField = fields.find(f => f.key === sfbIssue.fieldKey);
          const localizedField = translateHudFieldLabel(locale, badField?.label ?? sfbIssue.fieldKey);
          const hint = sfbIssue.kind === 'spansPerFace'
            ? studioT(locale, 'subd.validation.spansPerFaceRange', { min: sfbIssue.min, max: sfbIssue.max })
            : studioT(locale, 'subd.validation.creaseAngleRange', { min: sfbIssue.min, max: sfbIssue.max });
          setActive(a => a === active ? {
            ...a,
            preview: 'error',
            error: {
              title: studioT(locale, 'command.validation.invalidField', { field: localizedField }),
              hint,
              detail: '',
              diagnostic: {
                diagnosticCode: 'PARAMETER',
                measured: sfbIssue.value,
                limit: sfbIssue.value > sfbIssue.max ? sfbIssue.max : sfbIssue.min,
                recoveryHint: hint,
                context: { fieldKey: sfbIssue.fieldKey },
              },
            },
          } : a);
          return;
        }
      }
      if (active.cmd.id === 'hollow' || active.cmd.id === 'mesh-hollow') {
        const maxSafeWallMm = resolveHollowMaxSafeWallMm(active.ctx.selection, active.ctx.bodies);
        const hollowIssue = validateHollowValues(active.values, maxSafeWallMm);
        if (hollowIssue) {
          lifetime.current.retire();
          previewRun.current.next = null;
          previewFor.current = null;
          setPreviewBodies(null);
          const locale = loadStudioLocale();
          const badField = fields.find(f => f.key === hollowIssue.fieldKey);
          const localizedField = translateHudFieldLabel(locale, badField?.label ?? hollowIssue.fieldKey);
          const hint = hollowIssue.kind === 'wallNonPositive'
            ? studioT(locale, 'mesh.guard.hollowWallNonPositive')
            : hollowIssue.kind === 'wallTooThick'
              ? studioT(locale, 'diagnostic.print.hollowTooThick', {
                  wall: String(Math.round(hollowIssue.value * 1000) / 1000),
                  twice: String(Math.round((hollowIssue.limit ?? 0) * 2 * 1000) / 1000),
                })
              : studioT(locale, 'diagnostic.print.hollowParamsInvalid');
          setActive(a => a === active ? {
            ...a,
            preview: 'error',
            error: {
              title: studioT(locale, 'command.validation.invalidField', { field: localizedField }),
              hint,
              detail: '',
              diagnostic: {
                diagnosticCode: hollowIssue.kind === 'wallTooThick' ? 'NOTHING_TO_HOLLOW' : 'BAD_VALUES',
                measured: hollowIssue.value,
                limit: hollowIssue.limit ?? 1,
                unit: 'mm',
                recoveryHint: hint,
                context: { fieldKey: hollowIssue.fieldKey },
              },
            },
          } : a);
          return;
        }
      }
      if (active.cmd.id === 'split-bed' || (active.cmd.id === 'edit' && active.cmd.label === 'Split to fit the bed')) {
        const connIssue = validateSplitBedConnectorValues(active.values);
        if (connIssue) {
          lifetime.current.retire();
          previewRun.current.next = null;
          previewFor.current = null;
          setPreviewBodies(null);
          const locale = loadStudioLocale();
          const badField = fields.find(f => f.key === connIssue.fieldKey);
          const localizedField = translateHudFieldLabel(locale, badField?.label ?? connIssue.fieldKey);
          const hint = connIssue.fieldKey === 'length'
            ? studioT(locale, 'hud.splitBed.pinLengthPositiveHint')
            : studioT(locale, 'diagnostic.print.bedSplitConnectorInvalid');
          setActive(a => a === active ? {
            ...a,
            preview: 'error',
            error: {
              title: studioT(locale, 'command.validation.invalidField', { field: localizedField }),
              hint,
              detail: '',
              diagnostic: {
                diagnosticCode: 'BAD_VALUES',
                measured: connIssue.value,
                limit: connIssue.fieldKey === 'count' ? 1 : connIssue.fieldKey === 'wall' ? 0 : 1,
                ...(connIssue.fieldKey === 'count' ? {} : { unit: 'mm' as const }),
                recoveryHint: hint,
                context: { fieldKey: connIssue.fieldKey },
              },
            },
          } : a);
          return;
        }
      }
      if (
        active.cmd.id === 'sheet-corner-relief'
        || (active.cmd.id === 'edit' && active.cmd.icon === 'cad-sheet-corner')
      ) {
        const rawSize = Number(active.values.size);
        const maxSafeSize = resolveSheetCornerReliefMaxSafeSizeMm(active, active.ctx.bodies);
        if (maxSafeSize !== null && Number.isFinite(rawSize) && rawSize > maxSafeSize + 1e-6) {
          lifetime.current.retire();
          previewRun.current.next = null;
          previewFor.current = null;
          setPreviewBodies(null);
          const locale = loadStudioLocale();
          const sizeField = fields.find(f => f.key === 'size');
          const localizedField = translateHudFieldLabel(locale, sizeField?.label ?? 'Size (default R + T)');
          const hint = studioT(locale, 'hud.cornerRelief.sizeLimitHint', {
            value: String(Math.round(rawSize * 100) / 100),
            max: String(maxSafeSize),
          });
          setActive(a => a === active ? {
            ...a,
            preview: 'error',
            error: {
              title: studioT(locale, 'command.validation.invalidField', { field: localizedField }),
              hint,
              detail: '',
              diagnostic: {
                diagnosticCode: 'SHEET_CORNER_RELIEF_SIZE_LIMIT',
                measured: rawSize,
                limit: maxSafeSize,
                unit: 'mm',
                recoveryHint: hint,
                context: { fieldKey: 'size' },
              },
            },
          } : a);
          return;
        }
      }
      for (const field of fields) {
        if (
          (active.cmd.id === 'surface-emboss' || (active.cmd.id === 'edit' && active.cmd.icon === 'cad-surface-emboss'))
          && active.values.mode !== 'split-face'
          && field.key === 'depth'
        ) {
          const rawDepth = Number(active.values[field.key]);
          const safeLimit = resolveSurfaceEmbossMaxSafeDepthMm(active, active.ctx.bodies);
          if (!Number.isFinite(rawDepth) || rawDepth <= 0 || (safeLimit && rawDepth > safeLimit.maxMm + 1e-6)) {
            lifetime.current.retire();
            previewRun.current.next = null;
            previewFor.current = null;
            setPreviewBodies(null);
            const locale = loadStudioLocale();
            const localizedField = translateHudFieldLabel(locale, field.label);
            const roundedDepth = Number.isFinite(rawDepth) ? Math.round(rawDepth * 100) / 100 : 0;
            const limitMm = safeLimit?.maxMm ?? 200;
            const hint = !Number.isFinite(rawDepth) || rawDepth <= 0
              ? studioT(locale, 'emboss.validation.positiveDepth')
              : safeLimit?.isDeboss && safeLimit.bodyThicknessMm !== null
                ? studioT(locale, 'emboss.validation.debossExceedsThickness', {
                    depth: roundedDepth,
                    thickness: safeLimit.bodyThicknessMm,
                    limit: limitMm,
                  })
                : studioT(locale, 'emboss.validation.depthExceedsSafeLimit', {
                    depth: roundedDepth,
                    limit: limitMm,
                  });
            setActive(a => a === active ? {
              ...a,
              preview: 'error',
              error: {
                title: studioT(locale, 'command.validation.invalidField', { field: localizedField }),
                hint,
                detail: '',
                diagnostic: {
                  diagnosticCode: 'SURFACE_EMBOSS_DEPTH_LIMIT',
                  measured: Number.isFinite(rawDepth) ? rawDepth : 0,
                  limit: limitMm,
                  unit: 'mm',
                  recoveryHint: hint,
                  context: { fieldKey: 'depth' },
                },
              },
            } : a);
            return;
          }
        }
        if (
          (active.cmd.id === 'split-bed' || (active.cmd.id === 'edit' && active.cmd.label === 'Split to fit the bed'))
          && field.key === 'length'
        ) {
          const rawPinLen = Number(active.values[field.key]);
          const maxPinLen = resolveSplitBedMaxSafePinLengthMm(active, active.ctx.bodies);
          if (!Number.isFinite(rawPinLen) || rawPinLen <= 0 || (maxPinLen !== null && rawPinLen > maxPinLen + 1e-6)) {
            lifetime.current.retire();
            previewRun.current.next = null;
            previewFor.current = null;
            setPreviewBodies(null);
            const locale = loadStudioLocale();
            const localizedField = translateHudFieldLabel(locale, field.label);
            const safeLimit = maxPinLen ?? 20;
            const hint = !Number.isFinite(rawPinLen) || rawPinLen <= 0
              ? studioT(locale, 'hud.splitBed.pinLengthPositiveHint')
              : studioT(locale, 'hud.splitBed.pinLengthLimitHint', {
                  value: String(Math.round(rawPinLen * 100) / 100),
                  max: String(safeLimit),
                });
            setActive(a => a === active ? {
              ...a,
              preview: 'error',
              error: {
                title: studioT(locale, 'command.validation.invalidField', { field: localizedField }),
                hint,
                detail: '',
                diagnostic: {
                  diagnosticCode: 'SPLIT_BED_PIN_LENGTH_LIMIT',
                  measured: Number.isFinite(rawPinLen) ? rawPinLen : 0,
                  limit: safeLimit,
                  unit: 'mm',
                  recoveryHint: hint,
                  context: { fieldKey: 'length' },
                },
              },
            } : a);
            return;
          }
        }
        if (
          (active.cmd.id === 'sheet-flange' || (active.cmd.id === 'edit' && active.cmd.icon === 'cad-sheet-flange'))
          && field.key === 'angle'
        ) {
          const rawAngle = Number(active.values[field.key]);
          if (!Number.isFinite(rawAngle) || rawAngle < 1 || rawAngle > 179) {
            lifetime.current.retire();
            previewRun.current.next = null;
            previewFor.current = null;
            setPreviewBodies(null);
            const locale = loadStudioLocale();
            const safeAngle = !Number.isFinite(rawAngle) ? 90 : rawAngle < 1 ? 1 : 179;
            const hint = studioT(locale, 'hud.flange.angleRangeHint', { min: '1', max: '179' });
            setActive(a => a === active ? {
              ...a,
              preview: 'error',
              error: {
                title: studioT(locale, 'command.validation.invalidField', { field: translateHudFieldLabel(locale, field.label) }),
                hint,
                detail: '',
                diagnostic: {
                  diagnosticCode: 'FLANGE_ANGLE_RANGE',
                  measured: Number.isFinite(rawAngle) ? rawAngle : 180,
                  limit: safeAngle,
                  unit: 'deg',
                  recoveryHint: hint,
                  context: { fieldKey: 'angle' },
                },
              },
            } : a);
            return;
          }
        }
        if (
          (active.cmd.id === 'sheet-hem' || (active.cmd.id === 'edit' && active.cmd.icon === 'cad-sheet-hem'))
          && field.key === 'radius'
          && (active.values.hemType === 'rolled' || active.values.hemType === 'teardrop')
        ) {
          const rawRadius = Number(active.values[field.key]);
          const maxRollRadius = resolveSheetHemMaxSafeRollRadiusMm(active, active.ctx.bodies);
          if (maxRollRadius !== null && Number.isFinite(rawRadius) && rawRadius > maxRollRadius + 1e-6) {
            lifetime.current.retire();
            previewRun.current.next = null;
            previewFor.current = null;
            setPreviewBodies(null);
            const locale = loadStudioLocale();
            const hint = studioT(locale, 'hud.hem.rollRadiusLimitHint', {
              value: String(Math.round(rawRadius * 100) / 100),
              max: String(maxRollRadius),
            });
            setActive(a => a === active ? {
              ...a,
              preview: 'error',
              error: {
                title: studioT(locale, 'command.validation.invalidField', { field: translateHudFieldLabel(locale, field.label) }),
                hint,
                detail: '',
                diagnostic: {
                  diagnosticCode: 'HEM_ROLL_RADIUS_LIMIT',
                  measured: rawRadius,
                  limit: maxRollRadius,
                  unit: 'mm',
                  recoveryHint: hint,
                  context: { fieldKey: 'radius' },
                },
              },
            } : a);
            return;
          }
        }
        if (
          (active.cmd.id === 'sheet-hem' || (active.cmd.id === 'edit' && active.cmd.icon === 'cad-sheet-hem'))
          && field.key === 'length'
          && active.values.hemType !== 'rolled'
        ) {
          const rawLen = Number(active.values[field.key]);
          const maxHemLen = resolveSheetHemMaxSafeLengthMm(active, active.ctx.bodies);
          if (maxHemLen !== null && Number.isFinite(rawLen) && rawLen > maxHemLen + 1e-6) {
            lifetime.current.retire();
            previewRun.current.next = null;
            previewFor.current = null;
            setPreviewBodies(null);
            const locale = loadStudioLocale();
            const hint = studioT(locale, 'hud.hem.lengthLimitHint', {
              value: String(Math.round(rawLen * 100) / 100),
              max: String(maxHemLen),
            });
            setActive(a => a === active ? {
              ...a,
              preview: 'error',
              error: {
                title: studioT(locale, 'command.validation.invalidField', { field: translateHudFieldLabel(locale, field.label) }),
                hint,
                detail: '',
                diagnostic: {
                  diagnosticCode: 'HEM_LENGTH_SELF_INTERSECT',
                  measured: rawLen,
                  limit: maxHemLen,
                  unit: 'mm',
                  recoveryHint: hint,
                  context: { fieldKey: 'length' },
                },
              },
            } : a);
            return;
          }
        }
        if (
          (active.cmd.id === 'extend-surface' || (active.cmd.id === 'edit' && active.cmd.icon === 'cad-extend-surface'))
          && field.key === 'distance'
        ) {
          const rawDist = Number(active.values[field.key]);
          if (Number.isFinite(rawDist) && rawDist > EXTEND_SURFACE_MAX_SAFE_MM) {
            lifetime.current.retire();
            previewRun.current.next = null;
            previewFor.current = null;
            setPreviewBodies(null);
            const locale = loadStudioLocale();
            const hint = studioT(locale, 'surface.error.extendDistanceTooLarge', {
              value: String(Math.round(rawDist * 100) / 100),
              max: String(EXTEND_SURFACE_MAX_SAFE_MM),
            });
            setActive(a => a === active ? {
              ...a,
              preview: 'error',
              error: {
                title: studioT(locale, 'command.validation.invalidField', { field: translateHudFieldLabel(locale, field.label) }),
                hint,
                detail: '',
                diagnostic: {
                  diagnosticCode: 'EXTEND_SURFACE_MAX_LIMIT',
                  measured: rawDist,
                  limit: EXTEND_SURFACE_MAX_SAFE_MM,
                  unit: 'mm',
                  recoveryHint: hint,
                  context: { fieldKey: 'distance' },
                },
              },
            } : a);
            return;
          }
        }
        if (
          active.cmd.id === 'spring'
          && (field.key === 'd' || field.key === 'D' || field.key === 'n')
        ) {
          const springViolation = validateSpringValues(active.values);
          if (springViolation) {
            lifetime.current.retire();
            abortInFlightPreview();
            previewRun.current.next = null;
            previewFor.current = null;
            setPreviewBodies(null);
            const locale = loadStudioLocale();
            const hint = springViolation.diagnosticCode === 'SPRING_WIRE_POSITIVE'
              ? studioT(locale, 'hud.spring.wireDiaPositive')
              : springViolation.diagnosticCode === 'SPRING_COIL_POSITIVE'
                ? studioT(locale, 'hud.spring.meanCoilDiaPositive')
                : springViolation.diagnosticCode === 'SPRING_COILS_RANGE'
                  ? studioT(locale, 'hud.spring.activeCoilsRange')
                  : studioT(locale, 'hud.spring.wireExceedsCoil', {
                      wire: String(springViolation.measured),
                      coil: String(active.values.D),
                    });
            setActive(a => a === active ? {
              ...a,
              preview: 'error',
              error: {
                title: studioT(locale, 'command.validation.invalidField', { field: translateHudFieldLabel(locale, field.label) }),
                hint,
                detail: '',
                diagnostic: {
                  diagnosticCode: springViolation.diagnosticCode,
                  measured: springViolation.measured,
                  limit: springViolation.limit,
                  unit: 'mm',
                  recoveryHint: hint,
                  context: { fieldKey: springViolation.fieldKey },
                },
              },
            } : a);
            return;
          }
        }
        if (
          field.kind === 'count'
          && (active.cmd.id === 'gear' || active.cmd.id === 'internal-gear' || active.cmd.id === 'bevel-gear' || active.cmd.id === 'worm-wheel')
          && field.key === 'teeth'
        ) {
          const rawTeeth = Number(active.values[field.key]);
          const minTeeth = field.min ?? 6;
          const maxTeeth = field.max ?? 200;
          if (!Number.isInteger(rawTeeth) || rawTeeth < minTeeth || rawTeeth > maxTeeth) {
            lifetime.current.retire();
            abortInFlightPreview();
            previewRun.current.next = null;
            previewFor.current = null;
            setPreviewBodies(null);
            const locale = loadStudioLocale();
            const safeVal = Math.min(maxTeeth, Math.max(minTeeth, Number.isFinite(rawTeeth) ? Math.round(rawTeeth) : 20));
            const hint = studioT(locale, 'hud.gear.teethRangeHint', { min: String(minTeeth), max: String(maxTeeth) });
            setActive(a => a === active ? {
              ...a,
              preview: 'error',
              error: {
                title: studioT(locale, 'command.validation.invalidField', { field: translateHudFieldLabel(locale, field.label) }),
                hint,
                detail: '',
                diagnostic: {
                  diagnosticCode: 'GEAR_TEETH_RANGE',
                  measured: Number.isFinite(rawTeeth) ? rawTeeth : 0,
                  limit: safeVal,
                  unit: 'count',
                  recoveryHint: hint,
                  context: { fieldKey: 'teeth' },
                },
              },
            } : a);
            return;
          }
        }
        if (field.kind === 'count' && active.cmd.id === 'face-knurl' && field.key === 'count') {
          const rawCount = Number(active.values[field.key]);
          const minCount = Math.max(KNURL_MIN_SAFE_TEETH, field.min ?? KNURL_MIN_SAFE_TEETH);
          const maxCount = Math.min(KNURL_MAX_SAFE_TEETH, field.max ?? KNURL_MAX_SAFE_TEETH);
          if (!Number.isInteger(rawCount) || rawCount < minCount || rawCount > maxCount) {
            lifetime.current.retire();
            abortInFlightPreview();
            previewRun.current.next = null;
            previewFor.current = null;
            setPreviewBodies(null);
            const locale = loadStudioLocale();
            const safeVal = Math.min(maxCount, Math.max(minCount, Number.isFinite(rawCount) ? Math.round(rawCount) : 24));
            const hint = studioT(locale, 'hud.knurl.teethRangeHint', { min: String(minCount), max: String(maxCount) });
            setActive(a => a === active ? {
              ...a,
              preview: 'error',
              error: {
                title: studioT(locale, 'command.validation.invalidField', { field: translateHudFieldLabel(locale, field.label) }),
                hint,
                detail: '',
                diagnostic: {
                  diagnosticCode: 'KNURL_TEETH_RANGE',
                  measured: Number.isFinite(rawCount) ? rawCount : maxCount + 1,
                  limit: safeVal,
                  unit: 'count',
                  recoveryHint: hint,
                  context: { fieldKey: 'count' },
                },
              },
            } : a);
            return;
          }
        }
        if (active.cmd.id === 'face-dome' && field.key === 'height') {
          const rawHeight = Number(active.values[field.key]);
          const maxHeight = resolveDomeUiMaxSafeHeightMm(active, active.ctx.bodies)
            ?? resolveDomeMaxSafeHeightMm(active, active.ctx.bodies);
          if (maxHeight !== null && Number.isFinite(rawHeight) && rawHeight > maxHeight) {
            lifetime.current.retire();
            previewRun.current.next = null;
            previewFor.current = null;
            setPreviewBodies(null);
            const locale = loadStudioLocale();
            const hint = studioT(locale, 'hud.dome.heightLimitHint', { max: String(maxHeight) });
            setActive(a => a === active ? {
              ...a,
              preview: 'error',
              error: {
                title: studioT(locale, 'command.validation.invalidField', { field: translateHudFieldLabel(locale, field.label) }),
                hint,
                detail: '',
                diagnostic: {
                  diagnosticCode: 'DOME_HEIGHT_LIMIT',
                  measured: rawHeight,
                  limit: maxHeight,
                  unit: 'mm',
                  recoveryHint: hint,
                  context: { fieldKey: 'height' },
                },
              },
            } : a);
            return;
          }
        }
        if (active.cmd.id === 'rib' && (field.key === 'width' || field.key === 'length' || field.key === 'height')) {
          const rawSpan = Number(active.values[field.key]);
          const maxSpan = field.key === 'height'
            ? resolveRibMaxSafeHeightMm(active, active.ctx.bodies)
            : resolveRibMaxSafeSpanMm(active, active.ctx.bodies, field.key === 'length' ? 'x' : 'y');
          if (maxSpan !== null && Number.isFinite(rawSpan) && rawSpan > maxSpan) {
            lifetime.current.retire();
            previewRun.current.next = null;
            previewFor.current = null;
            setPreviewBodies(null);
            const locale = loadStudioLocale();
            const localizedField = translateHudFieldLabel(locale, field.label);
            const hint = studioT(locale, 'hud.rib.boundsLimitHint', { field: localizedField, max: String(maxSpan) });
            setActive(a => a === active ? {
              ...a,
              preview: 'error',
              error: {
                title: studioT(locale, 'command.validation.invalidField', { field: localizedField }),
                hint,
                detail: '',
                diagnostic: {
                  diagnosticCode: 'RIB_BOUNDS_LIMIT',
                  measured: rawSpan,
                  limit: maxSpan,
                  unit: 'mm',
                  recoveryHint: hint,
                  context: { fieldKey: field.key },
                },
              },
            } : a);
            return;
          }
        }
        if (
          field.kind === 'count'
          && (active.cmd.id === 'linear-pattern'
            || active.cmd.id === 'linear-feature-pattern'
            || active.cmd.id === 'curve-body-pattern')
        ) {
          const rawCount = Number(active.values[field.key]);
          const minCount = field.min ?? (field.key === 'count2' ? 1 : 2);
          const maxCount = Math.min(field.max ?? PATTERN_MAX_SAFE_COUNT, PATTERN_MAX_SAFE_COUNT);
          if (!Number.isInteger(rawCount) || rawCount < minCount || rawCount > maxCount) {
            lifetime.current.retire();
            previewRun.current.next = null;
            previewFor.current = null;
            setPreviewBodies(null);
            const locale = loadStudioLocale();
            setActive(a => a === active ? {
              ...a,
              preview: 'error',
              error: {
                title: studioT(locale, 'command.validation.invalidField', { field: translateHudFieldLabel(locale, field.label) }),
                hint: studioT(locale, 'hud.pattern.countMaxHint', { min: String(minCount), max: String(maxCount) }),
                detail: '',
              },
            } : a);
            return;
          }
        }
        const effectiveRuleCmdId =
          active.cmd.id === 'edit' && active.cmd.icon === 'cad-sphere'
            ? 'sphere'
            : active.cmd.id === 'edit' && active.cmd.icon === 'cad-cone'
              ? 'cone'
              : active.cmd.id === 'edit' && active.cmd.icon === 'cad-torus'
                ? 'torus'
                : active.cmd.id === 'edit' && (active.cmd.icon === 'cad-thicken' || /^Edit\s+Thicken\b/i.test(active.cmd.label))
                  ? 'thicken'
                  : active.cmd.id === 'edit' && (active.cmd.icon === 'cad-subd-box' || /^Edit\s+SubD\s+box\b/i.test(active.cmd.label))
                    ? 'subd-box'
                    : active.cmd.id;
        const rule = commandNumberRule(effectiveRuleCmdId, field.key, active.values.op, field);
        if (!rule || !featureNumberInvalid(active.values[field.key], rule)) continue;
        if (isZeroDeltaNeutralField(effectiveRuleCmdId, field.key, active.values, active.ctx, active.fillet)) {
          continue;
        }
        lifetime.current.retire();
        abortInFlightPreview();
        previewRun.current.next = null;
        previewFor.current = null;
        setPreviewBodies(null);
        const locale = loadStudioLocale();
        const isSphereRadius = (effectiveRuleCmdId === 'sphere' || effectiveRuleCmdId === 'subd-sphere') && field.key === 'r';
        const title = isSphereRadius
          ? studioT(locale, 'sphere.validation.positiveRadiusTitle')
          : studioT(locale, 'command.validation.invalidField', { field: translateHudFieldLabel(locale, field.label) });
        const hint = isSphereRadius
          ? studioT(locale, 'sphere.validation.positiveRadiusHint')
          : rule === 'align-gap'
            ? ''
            : `${featureNumberRange(rule, locale)}.`;
        const measuredNum = Number(active.values[field.key]);
        const rangeDiag = typeof rule === 'object' && 'rangeMin' in rule && Number.isFinite(measuredNum)
          ? {
              diagnosticCode: rule.unit === 'unitless' ? 'PARAMETER' : 'REVOLVE_ANGLE_RANGE',
              measured: measuredNum,
              limit: Math.min(rule.rangeMax, Math.max(rule.rangeMin, measuredNum)),
              unit: rule.unit === 'unitless' ? ('ratio' as const) : rule.unit,
              recoveryHint: hint,
              context: { fieldKey: field.key, ...(rule.unit === 'unitless' ? { unitless: true } : {}) },
            }
          : undefined;
        setActive(a => a === active ? { ...a, preview: 'error', clampedPreview: undefined, error: { title, hint, detail: '', ...(rangeDiag ? { diagnostic: rangeDiag } : {}) } } : a);
        return;
      }
      const plasticBoundViolation = resolvePlasticFaceBoundViolation(active, active.ctx.bodies);
      if (plasticBoundViolation) {
        lifetime.current.retire();
        abortInFlightPreview();
        previewRun.current.next = null;
        previewFor.current = null;
        setPreviewBodies(null);
        const locale = loadStudioLocale();
        const localizedField = translateHudFieldLabel(locale, plasticBoundViolation.fieldLabel);
        const hint = plasticBoundViolation.diagnosticCode === 'BOSS_BOUNDS_LIMIT'
          ? studioT(locale, 'boss.validation.oversizedOuterDiameter', {
              dia: plasticBoundViolation.measured,
              span: plasticBoundViolation.faceSpanMm ?? plasticBoundViolation.limit,
            })
          : plasticBoundViolation.kind === 'snap-fit-length'
            ? studioT(locale, 'hud.plastic.snapFitLengthLimit', {
                value: String(plasticBoundViolation.measured),
                max: String(plasticBoundViolation.limit),
              })
            : plasticBoundViolation.kind === 'size'
              ? studioT(locale, 'hud.plastic.faceBoundsSizeLimit', {
                  field: localizedField,
                  value: String(plasticBoundViolation.measured),
                  span: String(plasticBoundViolation.faceSpanMm ?? plasticBoundViolation.limit),
                  max: String(plasticBoundViolation.limit),
                })
              : studioT(locale, 'hud.plastic.faceBoundsPositionLimit', {
                  field: localizedField,
                  value: String(plasticBoundViolation.measured),
                  safe: String(plasticBoundViolation.limit),
                });
        setActive(a => a === active ? {
          ...a,
          preview: 'error',
          clampedPreview: undefined,
          error: {
            title: studioT(locale, 'command.validation.invalidField', { field: localizedField }),
            hint,
            detail: '',
            diagnostic: {
              diagnosticCode: plasticBoundViolation.diagnosticCode,
              measured: plasticBoundViolation.measured,
              limit: plasticBoundViolation.limit,
              unit: 'mm',
              recoveryHint: hint,
              context: { fieldKey: plasticBoundViolation.fieldKey },
            },
          },
        } : a);
        return;
      }
      if (active.cmd.id === 'lip-groove') {
        const pickedFaceRef = active.ctx.selection.faces[0];
        const targetBody = pickedFaceRef ? active.ctx.bodies[pickedFaceRef.body] : undefined;
        const targetFace = pickedFaceRef && targetBody ? targetBody.mesh.faces[pickedFaceRef.face] : undefined;
        if (targetFace) {
          const n = targetFace.normal;
          const shellNode = [...active.ctx.doc.nodes].reverse().find(nd => nd.kind === 'shell' && !nd.suppressed);
          let expectedAxis: [number, number, number] | null = null;
          if (shellNode && shellNode.kind === 'shell' && Array.isArray(shellNode.open) && shellNode.open.length > 0) {
            const openName = String(shellNode.open[0] ?? '').toLowerCase();
            if (openName.includes('top') || openName.includes('bottom') || openName.includes('z')) expectedAxis = [0, 0, 1];
            else if (openName.includes('front') || openName.includes('back') || openName.includes('y')) expectedAxis = [0, 1, 0];
            else if (openName.includes('left') || openName.includes('right') || openName.includes('x')) expectedAxis = [1, 0, 0];
          }
          const isVerticalWallBlocked = expectedAxis
            ? Math.abs(n[0] * expectedAxis[0] + n[1] * expectedAxis[1] + n[2] * expectedAxis[2]) < 0.7
            : Math.abs(n[2]) < 0.5;
          if (isVerticalWallBlocked) {
            lifetime.current.retire();
            abortInFlightPreview();
            previewRun.current.next = null;
            previewFor.current = null;
            setPreviewBodies(null);
            const locale = loadStudioLocale();
            const hint = studioT(locale, 'hud.lipGroove.verticalWallBlocked');
            setActive(a => a === active ? {
              ...a,
              preview: 'error',
              clampedPreview: undefined,
              error: {
                title: studioT(locale, 'hud.lipGroove.rimFace'),
                hint,
                detail: '',
              },
            } : a);
            return;
          }
        }
      }
      if (isZeroDeltaCommandNeutral(active)) {
        lifetime.current.retire();
        previewRun.current.next = null;
        previewFor.current = null;
        setPreviewBodies(null);
        setPreviewNodes?.(null);
        setDragOverlay?.(null);
        setPreviewInstances?.(null);
        setPreviewProjectedCurves?.(null);
        setActive(a => a === active ? { ...a, preview: 'input', error: undefined, clampedPreview: undefined } : a);
        return;
      }
      const values = active.values, cmd = active.cmd, ctx = active.ctx;
      const independent = active.independentExtrude;
      const joinScope = independent?.joinScope();
      const ownsInputs = () => {
        const now = activeStore.get();
        return live && lifetime.current.current(ticket) && now?.cmd === cmd && now.ctx === ctx && now.values === values;
      };
      const ownsJoin = () => ownsInputs() && independent?.ownsModel() && independent.joinScope() === joinScope;
      const refuseJoin = (title: string, hint: string) => {
        if (!ownsInputs()) return;
        previewFor.current = null;
        if (!previewRun.current.next) setPreviewBodies(null);
        setActive(a => a && { ...a, preview: 'error', extrudeJoinReceipt: undefined, independentExtrudePreview: undefined, error: { title, hint, detail: '' } });
      };
      if (independent && !independent.ownsModel()) {
        refuseJoin('Source changed', 'Start Extrude again on the current model.');
        return;
      }
      let joinReceipt: ExtrudeJoinReceipt | undefined;
      const checkJoin = async () => {
        if (!joinScope || !ownsJoin()) return undefined;
        const receipt = active.extrudeJoinReceipt;
        if (receipt?.scope === joinScope && currentExtrudeJoin(extrudeJoinContext(active), values) === receipt.evidence) return receipt;
        const probe = prepareExtrudeJoin(ctx, values);
        if (!probe) return undefined;
        const reply = await engine.volumes(probe.doc).catch(() => ({ ok: false as const }));
        if (!ownsJoin()) return undefined;
        const evidence = resolveExtrudeJoin(probe, reply);
        return evidence ? { scope: joinScope, evidence } : undefined;
      };
      const job = async (full = false) => {
        if (!live || !historyHandleIsCurrent(active) || (independent && !ownsJoin())) return;
        const buildContext = { ...(joinReceipt ? { ...ctx, extrudeJoin: joinReceipt.evidence } : ctx), preview: true } as Ctx;
        let candidate: StudioDoc;
        try { candidate = buildStudioCommandDoc(active, buildContext, values).doc; } catch (e) {
          const current = activeStore.get();
          if (live && current?.cmd === cmd && current.values === values) {
            previewFor.current = null;
            if (!previewRun.current.next) {
              setPreviewBodies(null);
              setPreviewNodes?.(null);
              setDragOverlay?.(null);
            }
            setPreviewInstances?.(null);
            setPreviewProjectedCurves?.(null);
            setActive(a => a && a.cmd === cmd && a.values === values ? { ...a, preview: 'error', error: commandBuildFailure(cmd.id, e, ctx) } : a);
          }
          return;
        }
        // Pure instance-placement commands (multi-instance Align / Distribute) preview directly via instance poses.
        if (candidate.nodes === ctx.doc.nodes && candidate.instances !== ctx.doc.instances && (candidate.instances?.length ?? 0) === (ctx.doc.instances?.length ?? 0)) {
          previewFor.current = JSON.stringify(values);
          setPreviewBodies(null);
          setPreviewNodes?.(null);
          setDragOverlay?.(null);
          setPreviewInstances?.(candidate.instances ?? null);
          setActive(a => a && a.cmd === cmd && a.ctx === ctx ? { ...a, preview: JSON.stringify(a.values) === JSON.stringify(values) ? 'ok' : 'busy', error: undefined } : a);
          return;
        }
        setPreviewInstances?.(null);
        // 60 FPS drag-phase diff overlay: while dragging a boolean tool handle (`extrude`/`revolve`/`sweep`/`pipe`),
        // evaluate only the standalone tool feature (prefix-cached, ~1-2 ms) and render it as a ProposalOverlay decal
        // over the base solid, then run the exact B-Rep boolean settle pass after drag pauses or ends.
        const dragSpec = !full && handleDrag.current?.dragging && !joining
          ? extractDragToolPreviewSpec(cmd.id, values, ctx.doc, candidate)
          : null;
        if (dragSpec) {
          window.clearTimeout(fullTimer.current);
          abortInFlightPreview();
          const dragController = new AbortController();
          previewAbortRef.current = dragController;
          const revision = nextRevision();
          let dragReply: Awaited<ReturnType<typeof ownedPreview<EvalResult>>>;
          try {
            dragReply = await ownedPreview(lifetime.current, ticket, () =>
              engine.preview(dragSpec.toolDoc, revision, undefined, undefined, { signal: dragController.signal }),
            );
          } catch (error) {
            if (dragController.signal.aborted || isPreviewAbortError(error)) return;
            throw error;
          } finally {
            if (previewAbortRef.current === dragController) previewAbortRef.current = null;
          }
          if (dragReply.stale || dragController.signal.aborted || !historyHandleIsCurrent(active) || (independent && !ownsJoin())) return;
          if (dragReply.result.ok) {
            const overlay = buildDragToolProposalOverlay(dragSpec, dragReply.result.bodies);
            if (overlay) {
              setDragOverlay?.(overlay);
              setPreviewBodies(prev => (prev === null ? prev : null));
              setPreviewNodes?.(null);
              previewFor.current = '';
              if (live) {
                fullTimer.current = window.setTimeout(() => {
                  if (!live) return;
                  run.next = () => job(true);
                  if (!run.busy) void pump();
                }, DRAG_OVERLAY_SETTLE_MS);
              }
              setActive(a => (a && a.cmd === cmd && a.ctx === ctx ? { ...a, preview: 'busy', error: undefined } : a));
              return;
            }
          }
        }
        let shown = candidate, rolled = false;
        // A part it places as an instance (a fastener inserted as its own part) shows folded in as features.
        const placed = (candidate.instances ?? []).filter(i => !(ctx.doc.instances ?? []).some(j => j.id === i.id));
        if (placed.length) shown = flattenAssembly({ ...candidate, instances: placed });
        const slow = (wholeCost.current?.doc === ctx.doc ? wholeCost.current.ms : wholeMs?.() ?? 0) > ROLL_AFTER_MS;
        if (!full && slow && handleDrag.current?.dragging && candidate.nodes.length === ctx.doc.nodes.length) {
          // (The last node the drag changed: nodes it left are the same objects, compared by content only if not.)
          let k = -1; for (let i = 0; i < candidate.nodes.length; i++) { const n = candidate.nodes[i], o = ctx.doc.nodes[i]; if (n !== o && JSON.stringify(n) !== JSON.stringify(o)) k = i; }
          if (k >= 0 && k < candidate.nodes.length - 1) { shown = prefixDoc(candidate, k + 1); rolled = true; }
        }
        window.clearTimeout(fullTimer.current);
        const t0 = performance.now(), revision = nextRevision();
        const terminal = candidate.nodes.at(-1);
        const cutFeature = shown === candidate && cmd.id === 'extrude' && values.op === 'cut'
          && candidate.nodes.length > ctx.doc.nodes.length && terminal?.kind === 'difference' ? terminal.id : undefined;
        const flangeFeature = shown === candidate && !rolled && cmd.id === 'sheet-flange'
          && candidate.nodes.length === ctx.doc.nodes.length + 1 && terminal?.kind === 'sheet-flange' ? terminal.id : undefined;
        abortInFlightPreview();
        const controller = new AbortController();
        previewAbortRef.current = controller;
        let reply: Awaited<ReturnType<typeof ownedPreview<EvalResult>>>;
        try {
          reply = await ownedPreview(lifetime.current, ticket, () =>
            engine.preview(shown, revision, cutFeature, flangeFeature, { signal: controller.signal }),
          );
        } catch (error) {
          if (controller.signal.aborted || isPreviewAbortError(error)) return;
          const currentOnErr = activeStore.get();
          if (live && currentOnErr?.cmd === cmd && currentOnErr.ctx === ctx && currentOnErr.values === values) {
            previewFor.current = null;
            setPreviewBodies(null);
            setPreviewNodes?.(null);
            setDragOverlay?.(null);
            setPreviewInstances?.(null);
            setPreviewProjectedCurves?.(null);
            setActive(a => a && a.cmd === cmd && a.ctx === ctx && a.values === values
              ? { ...a, preview: 'error', clampedPreview: undefined, error: commandBuildFailure(cmd.id, error, ctx) }
              : a);
          }
          return;
        } finally {
          if (previewAbortRef.current === controller) previewAbortRef.current = null;
        }
        if (reply.stale || controller.signal.aborted || !historyHandleIsCurrent(active) || (independent && !ownsJoin())) return;
        if (historyPreviewNeedsOwner(active)) {
          const now=activeStore.get();
          if (!now || now.cmd!==cmd || now.ctx!==ctx || now.ownsSource!==active.ownsSource || !historyHandleIsCurrent(now)) return;
        }
        const result = reply.result;
        if (!rolled) wholeCost.current = { doc: ctx.doc, ms: performance.now() - t0 };
        if (cmd.id === 'bearing' && ctx.bearingAssembly?.root !== currentBearingDoc()) return;
        if (rolled && live) fullTimer.current = window.setTimeout(() => { if (!live) return; run.next = () => job(true); if (!run.busy) void pump(); }, 220);
        // A queued update can use an intermediate result, unless this command was replaced or refused.
        const current = activeStore.get();
        // A replaced font invalidates every old ghost, including after the new upload finishes.
        if (current?.upload || current?.values.font !== values.font) return;
        if (!live && (!previewRun.current.next || !current || current.cmd !== cmd || current.ctx !== ctx || current.preview === 'error')) return;
        const hd = handleDrag.current, hv = hd ? Number(values[hd.key]) : NaN;
        if (hd && Number.isFinite(hv) && !joining) {
          if (result.ok && !rolled) {
            hd.lastOk = hv;
            hd.hasOk = true;
            hd.bad = null;
            hd.wall = 0;
          }
        }
        if (result.ok) {
          if (cmd.id === 'direct-move-edge' || (cmd.id === 'edit' && cmd.label === 'Move edge')) {
            const hasInvertedBody = result.bodies.some(b => {
              if (b.family === 'sheet' || b.family === 'surface' || b.family === 'point-cloud') return false;
              const signedVol = computeDisplayMeshSignedVolume(b.mesh);
              return signedVol !== null && signedVol <= -1e-3;
            });
            if (hasInvertedBody) {
              const locale = loadStudioLocale();
              const hint = studioT(locale, 'hud.directMoveEdge.invertedHint');
              previewFor.current = null;
              setPreviewBodies(null);
              setPreviewNodes?.(null);
              setActive(a => (a && a.cmd === cmd && a.ctx === ctx ? {
                ...a,
                preview: 'error',
                error: {
                  title: studioT(locale, 'command.validation.invalidField', { field: translateHudFieldLabel(locale, 'Move edge') }),
                  hint,
                  detail: '',
                  diagnostic: {
                    diagnosticCode: 'DIRECT_MOVE_EDGE_INVERTED',
                    recoveryHint: hint,
                  },
                },
              } : a));
              return;
            }
          }
          let extrudeResult: Active['extrudeResult'];
          let filletScope: Active['filletScope'];
          let chamferScope: Active['chamferScope'];
          if (shown === candidate && (terminal?.kind === 'fillet' || terminal?.kind === 'chamfer') && cmd.id === terminal.kind
            && candidate.nodes.length === ctx.doc.nodes.length + 1 && result.revision === revision) {
            const body = result.bodies.find(body => body.ref?.node === candidate.nodes.length - 1 && body.ref.side === 'solid');
            const targets = terminal.kind === 'chamfer' ? body?.chamferTargets : body?.filletTargets;
            const picked = [...new Set(terminal.edges)];
            if (terminal.kind === 'chamfer' && body && targets === undefined) {
              chamferScope = { picked };
            } else if (targets && picked.every(edge => targets.includes(edge))) {
              const added = targets.filter(edge => !picked.includes(edge));
              if (terminal.kind === 'chamfer') chamferScope = { picked, added };
              else if (typeof terminal.radius === 'number' && !terminal.section) {
                const [start, end] = terminal.radii ?? [];
                if (!terminal.radii) filletScope = { picked, added, radius: terminal.radius };
                else if (terminal.radii.length === 2 && start.atEnd && end.atEnd
                  && typeof start.radius === 'number' && typeof end.radius === 'number')
                  filletScope = { picked, added, pickedRadii: [start.radius, end.radius] };
              }
            }
          }
          if (shown === candidate && cmd.id === 'extrude' && candidate.nodes.length > ctx.doc.nodes.length
            && (((values.op === 'join' || joining) && terminal?.kind === 'union') || (values.op === 'cut' && terminal?.kind === 'difference'))) {
            const ref = terminal.kind === 'union' ? terminal.left : terminal.parent;
            const target = ctx.bodies.find(body => {
              const source = refOf(body);
              return ref.node === source.node && ref.side === source.side;
            });
            const outputs = result.bodies.filter(body => body.ref?.node === candidate.nodes.length - 1);
            const pieces = outputs.reduce((total, body) => total + (body.pieces ?? 1), 0);
            if (target) extrudeResult = { target: joining && ctx.extrudeJoinLooks?.nameOf ? ctx.extrudeJoinLooks.nameOf(target) : bodyName(ctx.doc, target), pieces,
              solid: outputs.length > 0 && outputs.every(body => body.ref?.side === 'solid' && body.family !== 'surface' && body.family !== 'point-cloud') };
          }
          if (joining && (!joinReceipt || result.revision !== revision || !extrudeResult?.solid || extrudeResult.pieces !== 1)) {
            refuseJoin('Join target unavailable', 'Choose New body or change the distance.');
            return;
          }
          if (cmd.id === 'trim-surface' && !rolled && result.revision === revision) {
            const trimNodeIdx = candidate.nodes.length - 1;
            const trimNode = candidate.nodes[trimNodeIdx];
            const parentNodeIdx = trimNode && trimNode.kind === 'trim-surface' ? trimNode.parent.node : -1;
            if (parentNodeIdx >= 0 && isTrimSurfaceGeometryUnchanged(ctx.bodies, result.bodies, parentNodeIdx, trimNodeIdx)) {
              const locale = loadStudioLocale();
              previewFor.current = null;
              setPreviewBodies(null);
              setPreviewNodes?.(null);
              setDragOverlay?.(null);
              setActive(a => (a && a.cmd === cmd && a.ctx === ctx ? {
                ...a,
                preview: 'error',
                error: {
                  title: studioT(locale, 'trimSurface.noIntersectionTitle'),
                  hint: studioT(locale, 'trimSurface.noIntersectionHint'),
                  detail: '',
                },
              } : a));
              return;
            }
          }
          const flangeBodies = live && flangeFeature && result.revision === revision
            ? result.bodies.filter(body => body.ref?.node === candidate.nodes.length - 1) : [];
          const flangeFlat = flangeBodies.length === 1 && flangeBodies[0].ref?.side === 'solid'
            ? flangeBodies[0].flangePreviewFlat : undefined;
          const previewVisibleBodies = shown.bodies
            ? result.bodies.filter(body => {
                const hiddenInShown = Boolean(shown.bodies?.[body.key]?.hidden);
                const hiddenInDoc = Boolean(ctx.doc.bodies?.[body.key]?.hidden);
                return !(hiddenInShown && !hiddenInDoc);
              })
            : result.bodies;
          previewFor.current = rolled ? '' : JSON.stringify(values);
          if (!rolled) {
            lastGoodPreviewRef.current = {
              cmd,
              ctx,
              values,
              bodies: previewVisibleBodies,
              nodes: shown.nodes,
              projectedCurves: result.projectedCurves ?? null,
            };
          }
          setDragOverlay?.(null);
          setPreviewBodies(previewVisibleBodies);
          setPreviewNodes?.(shown.nodes);
          setPreviewProjectedCurves?.(result.projectedCurves ?? null);
          setActive(a => {
            if (!a || a.cmd !== cmd || a.ctx !== ctx) return a;
            const ready = !rolled && JSON.stringify(a.values) === JSON.stringify(values);
            const draggingNow = !ready && Boolean(handleDrag.current?.dragging || pointerHeldOutsideHud());
            return { ...a, preview: ready ? 'ok' : 'busy', error: undefined, clampedPreview: undefined,
              extrudeResult: ready && a.values === values ? extrudeResult : draggingNow ? (extrudeResult ?? a.extrudeResult) : undefined,
              ...(joining && ready ? { extrudeJoinReceipt: joinReceipt } : {}),
              ...(independent && ready && a.values === values
                ? { independentExtrudePreview: { receipt: joinReceipt, values, doc: candidate, bodies: result.bodies } }
                : {}),
              filletScope: ready && a.values === values ? filletScope : draggingNow ? (filletScope ?? a.filletScope) : undefined,
              chamferScope: ready && a.values === values ? chamferScope : draggingNow ? (chamferScope ?? a.chamferScope) : undefined,
              flangeFlatWarning: ready && a.values === values && flangeFlat?.status === 'refused'
                ? { ctx, values, reason: flangeFlat.reason }
                : draggingNow ? a.flangeFlatWarning : undefined };
          });
        }
        else if (live && current?.cmd === cmd && current.ctx === ctx && current.values === values) {
          const failedFeature = result.revision === revision ? failedFeatureText(result.error.feature, shown.nodes, ctx.doc.nodes) : undefined;
          const ownedFinish = shown === candidate && result.revision === revision && terminal?.kind === cmd.id;
          const finishError = ownedFinish ? edgeFinishFailure(result.error, terminal) : result.error;
          const error = ownedFinish && cmd.id === 'fillet'
            ? closedPerimeterFilletFailure(finishError, ctx, candidate) ?? finishError
            : ownedFinish && cmd.id === 'shell' ? openingShellFailure(finishError, ctx, candidate) ?? finishError : finishError;
          const recovery = shown === candidate && result.revision === revision
            ? offsetCollapseFailure(cmd.id, ctx.doc, candidate, { ...error, failedFeature }) : undefined;
          let finalError: FeatureFailure = recovery ?? { ...error, failedFeature };

          // Auto-flip initial `sheet-hem` direction from `up` to `down` when the default normal
          // side immediately overlaps the parent sheet body (#1550).
          const hemEdgePick = cmd.id === 'sheet-hem' ? ctx.selection.edges[0] : undefined;
          const hemEdgeKey = hemEdgePick ? `${hemEdgePick.body}:${hemEdgePick.edge}` : null;
          const hemErrText = `${finalError.title} ${finalError.detail} ${finalError.hint}`;
          if (
            cmd.id === 'sheet-hem'
            && hemEdgeKey
            && hemAutoFlippedEdgeRef.current !== hemEdgeKey
            && (values.direction === undefined || values.direction === 'up')
            && /overlaps?\s+the\s+sheet|self[- ]?intersect|interfer/i.test(hemErrText)
          ) {
            const flippedValues = patchValues(cmd, ctx, values, { direction: 'down' });
            try {
              const flippedCandidate = buildStudioCommandDoc(active, buildContext, flippedValues).doc;
              const flipController = new AbortController();
              previewAbortRef.current = flipController;
              let flipReply: Awaited<ReturnType<typeof ownedPreview<EvalResult>>>;
              try {
                flipReply = await ownedPreview(lifetime.current, ticket, () =>
                  engine.preview(flippedCandidate, nextRevision(), cutFeature, flangeFeature, { signal: flipController.signal }),
                );
              } finally {
                if (previewAbortRef.current === flipController) previewAbortRef.current = null;
              }
              if (!flipReply.stale && !flipController.signal.aborted && flipReply.result.ok) {
                hemAutoFlippedEdgeRef.current = hemEdgeKey;
                lastGoodPreviewRef.current = {
                  cmd,
                  ctx,
                  values: flippedValues,
                  bodies: flipReply.result.bodies,
                  nodes: flippedCandidate.nodes,
                  projectedCurves: flipReply.result.projectedCurves ?? null,
                };
                setDragOverlay?.(null);
                setPreviewBodies(flipReply.result.bodies);
                setPreviewNodes?.(flippedCandidate.nodes);
                setPreviewProjectedCurves?.(flipReply.result.projectedCurves ?? null);
                setActive(a => a && a.cmd === cmd && a.ctx === ctx && a.values === values ? {
                  ...a,
                  values: flippedValues,
                  preview: 'ok',
                  error: undefined,
                  clampedPreview: undefined,
                } : a);
                return;
              }
            } catch {
              // Fall through to normal error reporting when flipped direction also fails.
            }
          }

          let fallback =
            lastGoodPreviewRef.current &&
            lastGoodPreviewRef.current.cmd === cmd &&
            lastGoodPreviewRef.current.ctx === ctx
              ? lastGoodPreviewRef.current
              : null;

          const resolvedDiag = resolveFeatureDiagnostic({
            error: finalError,
            bodies: ctx.bodies,
            doc: ctx.doc,
            selection: ctx.selection,
            commandId: cmd.id,
            values,
            origin: 'hud',
          });
          const safeRepair = resolvedDiag?.safeRepair ?? null;
          // Discard a stale Shell fallback whose thickness exceeds the single-source safe cavity max
          // (e.g. 8 mm on an 8 mm tall open-top body where the floor collapses to 0 mm, #1344).
          if (fallback && cmd.id === 'shell') {
            const shellBody = ctx.bodies[ctx.selection.bodies[0] ?? ctx.selection.faces[0]?.body ?? 0];
            const openNormals: (readonly [number, number, number])[] = [];
            for (const fSel of ctx.selection.faces) {
              const face = ctx.bodies[fSel.body]?.mesh.faces[fSel.face];
              if (face?.normal) openNormals.push(face.normal);
            }
            const shellSafeMax = computeShellSafeMaxThicknessMm(shellBody?.mesh.bounds, openNormals);
            const fallbackT = Number(fallback.values.t ?? fallback.values.thickness);
            if (shellSafeMax !== null && Number.isFinite(fallbackT) && fallbackT > shellSafeMax + 1e-6) {
              fallback = null;
            }
          }
          if (fallback && cmd.id === 'offset-surface') {
            const fallbackDist = Number(fallback.values.distance);
            if (!Number.isFinite(fallbackDist) || Math.abs(fallbackDist) < 1e-6) {
              fallback = null;
            }
          }
          let probeVerifiedSafe = false;
          if (
            safeRepair &&
            safeRepair.fieldKey in values &&
            Number.isFinite(safeRepair.value) &&
            Number(values[safeRepair.fieldKey]) !== safeRepair.value
          ) {
            const wantNum = Number(values[safeRepair.fieldKey]);
            const fallbackNum = fallback ? Number(fallback.values[safeRepair.fieldKey]) : NaN;
            const isLowerBoundViolation =
              (cmd.id === 'shell' || cmd.id === 'thicken' || cmd.id === 'fillet' || cmd.id === 'chamfer')
              && Number.isFinite(wantNum)
              && wantNum <= 0;
            const repairIsCloser =
              isLowerBoundViolation ||
              !fallback ||
              !Number.isFinite(fallbackNum) ||
              (Number.isFinite(wantNum) && Math.abs(safeRepair.value - wantNum) < Math.abs(fallbackNum - wantNum) - 1e-6);
            if (repairIsCloser) {
              const safeValues = patchValues(cmd, ctx, values, { [safeRepair.fieldKey]: safeRepair.value });
              try {
                const safeCandidate = buildStudioCommandDoc(active, buildContext, safeValues).doc;
                const safeController = new AbortController();
                previewAbortRef.current = safeController;
                let safeReply: Awaited<ReturnType<typeof ownedPreview<EvalResult>>>;
                try {
                  safeReply = await ownedPreview(lifetime.current, ticket, () =>
                    engine.preview(safeCandidate, nextRevision(), cutFeature, flangeFeature, { signal: safeController.signal }),
                  );
                } finally {
                  if (previewAbortRef.current === safeController) previewAbortRef.current = null;
                }
                if (!safeReply.stale && !safeController.signal.aborted && safeReply.result.ok) {
                  probeVerifiedSafe = true;
                  fallback = lastGoodPreviewRef.current = {
                    cmd,
                    ctx,
                    values: safeValues,
                    bodies: safeReply.result.bodies,
                    nodes: safeCandidate.nodes,
                    projectedCurves: safeReply.result.projectedCurves ?? null,
                  };
                }
              } catch {
                // Keep prior lastGoodPreview fallback if safeValues build throws or is aborted.
              }
            }
          }

          // #1523: When Fillet/Chamfer fails a radius/distance refusal without a kernel-verified
          // safe value (e.g. angled elliptical bore where AABB heuristic is too loose and R0.3 succeeds),
          // run a short abortable binary search (max 4 probes) so only a kernel-certified feasible
          // radius is ever presented as safe max — never an unverified `input * 0.5` guess.
          const filletDimKey = cmd.id === 'fillet'
            ? ('radius' in values ? 'radius' : 'r' in values ? 'r' : null)
            : cmd.id === 'chamfer'
              ? ('distance' in values ? 'distance' : 'd' in values ? 'd' : null)
              : null;
          const diagCodeUpper = (resolvedDiag?.diagnostic.diagnosticCode ?? finalError.code ?? '').toUpperCase();
          const isTopologicalRefusal =
            diagCodeUpper === 'FILLET_CHAIN'
            || diagCodeUpper === 'TANGENT_FACES'
            || diagCodeUpper === 'VERTEX_BLEND_UNSUPPORTED'
            || diagCodeUpper === 'CAPABILITY'
            || diagCodeUpper === 'SELECTION'
            || diagCodeUpper === 'INPUT';
          if (
            !probeVerifiedSafe &&
            filletDimKey &&
            !isTopologicalRefusal &&
            !previewRun.current.next
          ) {
            const wantNum = Number(values[filletDimKey]);
            if (Number.isFinite(wantNum) && wantNum > 0.05) {
              let hi = safeRepair && safeRepair.fieldKey === filletDimKey && safeRepair.value < wantNum
                ? safeRepair.value
                : wantNum;
              let lo = 0;
              let bestVal: number | null = null;
              let bestFallback: typeof fallback = null;
              const roundProbe = (v: number) => {
                const dec = v >= 10 ? 1 : v >= 1 ? 2 : 3;
                const sc = 10 ** dec;
                return Math.floor(v * sc) / sc;
              };
              const initialProbes = [roundProbe(hi * 0.25)];
              for (let step = 0; step < 4; step++) {
                if (previewRun.current.next) break;
                const candidateVal = step === 0
                  ? initialProbes[0]
                  : roundProbe(lo > 0 ? (lo + hi) * 0.5 : hi * 0.25);
                if (!(candidateVal >= 0.05) || candidateVal >= hi - 1e-4 || (lo > 0 && candidateVal <= lo + 1e-4)) {
                  break;
                }
                const probeValues = patchValues(cmd, ctx, values, { [filletDimKey]: candidateVal });
                try {
                  const probeCandidate = buildStudioCommandDoc(active, buildContext, probeValues).doc;
                  const probeController = new AbortController();
                  previewAbortRef.current = probeController;
                  let probeReply: Awaited<ReturnType<typeof ownedPreview<EvalResult>>>;
                  try {
                    probeReply = await ownedPreview(lifetime.current, ticket, () =>
                      engine.preview(probeCandidate, nextRevision(), cutFeature, flangeFeature, { signal: probeController.signal }),
                    );
                  } finally {
                    if (previewAbortRef.current === probeController) previewAbortRef.current = null;
                  }
                  if (probeReply.stale || probeController.signal.aborted) break;
                  if (probeReply.result.ok) {
                    lo = candidateVal;
                    bestVal = candidateVal;
                    bestFallback = {
                      cmd,
                      ctx,
                      values: probeValues,
                      bodies: probeReply.result.bodies,
                      nodes: probeCandidate.nodes,
                      projectedCurves: probeReply.result.projectedCurves ?? null,
                    };
                  } else {
                    hi = candidateVal;
                  }
                } catch {
                  hi = candidateVal;
                }
              }
              if (bestVal !== null && bestFallback) {
                fallback = lastGoodPreviewRef.current = bestFallback;
                const existingDiag = (finalError as FeatureFailure & { diagnostic?: KernelDiagnostic }).diagnostic;
                finalError = {
                  ...finalError,
                  diagnostic: {
                    ...(existingDiag ?? resolvedDiag.diagnostic),
                    measured: wantNum,
                    limit: bestVal,
                    unit: 'mm',
                  },
                } as FeatureFailure;
              }
            }
          }

          const latest = activeStore.get();
          if (!live || latest?.cmd !== cmd || latest.ctx !== ctx || latest.values !== values) return;

          if (
            fallback
            && !shouldAllowClampedPreviewFallback({
              commandId: cmd.id,
              errorCode: resolvedDiag?.diagnostic.diagnosticCode ?? finalError.code,
              values,
              fallbackValues: fallback.values,
              probeVerifiedSafe,
            })
          ) {
            fallback = null;
          }

          if (fallback) {
            const changedKey = Object.keys(values).find(k => fallback!.values[k] !== values[k]);
            setDragOverlay?.(null);
            setPreviewBodies(fallback.bodies);
            setPreviewNodes?.(fallback.nodes);
            setPreviewProjectedCurves?.(fallback.projectedCurves);
            setActive(a => a && a.cmd === cmd && a.ctx === ctx && a.values === values ? {
              ...a,
              preview: 'error',
              error: finalError,
              clampedPreview: {
                values: fallback.values,
                ...(changedKey ? { key: changedKey, value: fallback.values[changedKey] } : {}),
              },
              offsetCollapse: recovery ? { cmd, ctx, values, error: finalError } : undefined,
            } : a);
          } else {
            if (!previewRun.current.next) {
              setDragOverlay?.(null);
              setPreviewBodies(null);
              setPreviewNodes?.(null);
              setPreviewProjectedCurves?.(null);
            }
            setActive(a => a && a.cmd === cmd && a.ctx === ctx && a.values === values ? {
              ...a,
              preview: 'error',
              error: finalError,
              clampedPreview: undefined,
              offsetCollapse: recovery ? { cmd, ctx, values, error: finalError } : undefined,
            } : a);
          }
        }
      };
      const run = previewRun.current;
      const pump = async () => { while (run.next) { const j = run.next; run.next = null; run.busy = true; try { await j(); } finally { run.busy = false; } } };
      const queue = () => { run.next = job; if (!run.busy) void pump(); };
      const typed = Date.now() - lastTyped.current < 50;
      const runScheduled = () => {
        if (joining) {
          void checkJoin().then(receipt => {
            if (!ownsInputs() || independent && !ownsJoin()) return;
            if (!receipt || values.op !== `join:${receipt.evidence.targetKey}`) {
              refuseJoin('Join target unavailable', 'Choose New body or change the distance.');
              return;
            }
            joinReceipt = receipt;
            queue();
          });
        } else {
          queue();
          if (independent && joinScope) void checkJoin().then(receipt => {
            if (!ownsJoin()) return;
            setActive(a => a && a.extrudeJoinReceipt !== receipt ? { ...a, extrudeJoinReceipt: receipt } : a);
          });
        }
      };
      const t = setTimeout(runScheduled, typed ? 140 : 0);
      // Do NOT abort the in-flight worker preview on value updates of the SAME active command:
      // `previewRun` coalesces newer drag frames into `run.next` while allowing the current
      // worker evaluation to finish and paint intermediate 3D frames smoothly during drags.
      return () => { live = false; clearTimeout(t); };
    };
    const follow = () => {
      const a = activeStore.get();
      if (a?.values === seen && a?.exprDrafts === seenDrafts && a?.cmd === seenCmd && a?.ctx === seenCtx) return;
      const commandSwitched = !a || a.cmd !== seenCmd || a.ctx !== seenCtx;
      seen = a?.values;
      seenDrafts = a?.exprDrafts;
      seenCmd = a?.cmd;
      seenCtx = a?.ctx;
      stop?.();
      if (commandSwitched) abortInFlightPreview();
      stop = evaluate(a);
      stopCurrent.current = stop;
    };
    follow();
    const unsubscribe = activeStore.subscribe(follow);
    return () => { unsubscribe(); stop?.(); abortInFlightPreview(); };
  };

  return { handleDrag, lastTyped, lastGoodValue, watch, retire };
}
