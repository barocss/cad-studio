import {
  awaitingAlignTarget,
  awaitingCenterTarget,
  awaitingExtrudeEndFace,
  awaitingOffsetPlane,
  awaitingPlaceOnFaceTarget,
  awaitingRevolveAxis,
  awaitingSnapTarget,
  DRAFT_EDIT,
  EXTRUDE_END_FACE_EDIT,
  isExtrudeToFace,
  isReferencePlaneEdit,
  OFFSET_FACE_EDIT,
  PIVOT_FACE,
  PLACE_ON_FACE,
  REVOLVE_AXIS_EDIT,
  SWEEP_CURVE,
  type Command,
  type Ctx,
  type Values,
} from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { awaitingMirrorPlane, awaitingStudioRevolveAxis, currentIndependentExtrudePreview, selectedExtrudeJoin, type Active } from '../app/commandState';
import { filletSectionNumberProblem } from '../app/featureNumberInput';
import {
  resolveHollowMaxSafeWallMm,
  resolveSheetCornerReliefMaxSafeSizeMm,
  resolveSurfaceEmbossMaxSafeDepthMm,
  validateHollowValues,
  validateSplitBedConnectorValues,
  validateSpringValues,
  validateSubdBoxValues,
  validateSubdFromBodyValues,
} from '../app/gizmoSafeLimits';
import { hasFilletInteriorProblem } from '../app/filletInteriorInput';
import { hasActiveHudExpressionDraft } from '../app/hudExpressionDraft';
import { SHARED_HOLE_LAYOUT_EDIT } from '../app/sharedHoleLayout';
import type { ValueStore } from './valueStore';

interface ModelScope {
  commandDoc: StudioDoc;
  modelCurrent: boolean;
  bearingRootCurrent: boolean;
  canChangeDocument(): boolean;
}

type ApplyReadiness =
  | { kind: 'skip' }
  | { kind: 'wait' }
  | { kind: 'blocked'; clearRepeat: boolean }
  | { kind: 'retire'; clearRepeat: boolean }
  | { kind: 'source-changed'; hint: string }
  | { kind: 'ready'; preview: Active['independentExtrudePreview'] };

const SKIP_READINESS: ApplyReadiness = { kind: 'skip' };
const WAIT_READINESS: ApplyReadiness = { kind: 'wait' };
const BLOCKED_CLEAR_READINESS: ApplyReadiness = { kind: 'blocked', clearRepeat: true };
const BLOCKED_KEEP_READINESS: ApplyReadiness = { kind: 'blocked', clearRepeat: false };
const RETIRE_CLEAR_READINESS: ApplyReadiness = { kind: 'retire', clearRepeat: true };
const RETIRE_KEEP_READINESS: ApplyReadiness = { kind: 'retire', clearRepeat: false };

const NEEDS_CURRENT_MODEL_IDS: readonly string[] = [
  'split', 'align', 'distribute', 'center-between-faces', 'snap-move',
  PLACE_ON_FACE, 'mirror', 'delete-face', OFFSET_FACE_EDIT, DRAFT_EDIT, PIVOT_FACE,
];
const SOURCE_CHANGED_IDS: readonly string[] = ['thicken', 'sew', 'offset-face'];
const NON_REPEAT_IDS: readonly string[] = [
  'edit', 'replace-face-edit', EXTRUDE_END_FACE_EDIT, REVOLVE_AXIS_EDIT,
  OFFSET_FACE_EDIT, DRAFT_EDIT, SHARED_HOLE_LAYOUT_EDIT,
];

/** Confirm that the current values and model still own the result shown in preview. */
export function commandApplyReadiness(active: Active, scope: ModelScope): ApplyReadiness {
  const { cmd, values, ctx, independentExtrude } = active;
  const { id } = cmd;
  const joining = selectedExtrudeJoin(active);
  if ((independentExtrude && !independentExtrude.ownsModel()) || (joining && !independentExtrude?.joinScope())) {
    return BLOCKED_CLEAR_READINESS;
  }
  if (!scope.canChangeDocument()) return independentExtrude ? BLOCKED_CLEAR_READINESS : SKIP_READINESS;
  if ((active.ownsSource && !active.ownsSource()) || (id === SHARED_HOLE_LAYOUT_EDIT && !cmd.available(ctx).ok)) {
    return RETIRE_CLEAR_READINESS;
  }
  const toFace = isExtrudeToFace(id, values) || isReferencePlaneEdit(id, values);
  const region = id === 'extrude' && values.region !== undefined && values.region !== 'all';
  const replaceAxis = id === REVOLVE_AXIS_EDIT;
  const sweep = id === SWEEP_CURVE;
  const needsCurrentModel = active.fillet || toFace || region || replaceAxis || sweep
    || NEEDS_CURRENT_MODEL_IDS.includes(id);
  const staleDoc = (id === 'align' || id === 'distribute' || id === 'center-between-faces' || id === PLACE_ON_FACE) && (ctx.instanceSelection?.length || ctx.selectedInstance)
    ? ctx.doc.nodes !== scope.commandDoc.nodes
    : ctx.doc !== scope.commandDoc;
  if (needsCurrentModel && (staleDoc || !scope.modelCurrent)) {
    return RETIRE_KEEP_READINESS;
  }
  if (SOURCE_CHANGED_IDS.includes(id) && ctx.doc !== scope.commandDoc) {
    return { kind: 'source-changed', hint: id === 'offset-face' ? 'Start Offset face again on the current body and face.' : `Start ${cmd.label} again to copy the current surfaces.` };
  }
  if (active.upload || !scope.bearingRootCurrent) return BLOCKED_KEEP_READINESS;
  if (awaitingExtrudeEndFace(id, values) || awaitingOffsetPlane(id, values) || awaitingRevolveAxis(id, values) || awaitingStudioRevolveAxis(id, values) || awaitingMirrorPlane(id, values)
    || (id === PLACE_ON_FACE && awaitingPlaceOnFaceTarget(values))
    || (id === 'align' && awaitingAlignTarget(values))
    || (id === 'center-between-faces' && awaitingCenterTarget(values))
    || (id === 'snap-move' && awaitingSnapTarget(values))
    || hasFilletInteriorProblem(active) || filletSectionNumberProblem(active) || hasActiveHudExpressionDraft(active)) return BLOCKED_CLEAR_READINESS;
  if ((id === 'surface-emboss' || (id === 'edit' && cmd.icon === 'cad-surface-emboss')) && values.mode !== 'split-face') {
    const depthNum = Number(values.depth);
    if (!Number.isFinite(depthNum) || depthNum <= 0) return BLOCKED_CLEAR_READINESS;
    const safeLimit = resolveSurfaceEmbossMaxSafeDepthMm(active, ctx.bodies);
    if (safeLimit && depthNum > safeLimit.maxMm + 1e-6) return BLOCKED_CLEAR_READINESS;
  }
  if (id === 'sheet-corner-relief' || (id === 'edit' && cmd.icon === 'cad-sheet-corner')) {
    const sizeNum = Number(values.size);
    const maxSafeSize = resolveSheetCornerReliefMaxSafeSizeMm(active, ctx.bodies);
    if (!Number.isFinite(sizeNum) || sizeNum <= 0 || (maxSafeSize !== null && sizeNum > maxSafeSize + 1e-6)) {
      return BLOCKED_CLEAR_READINESS;
    }
  }
  const isSubdBoxEdit = id === 'edit' && (
    cmd.icon === 'cad-subd-box'
    || /^Edit\s+SubD\s+box\b/i.test(cmd.label)
  );
  if ((id === 'subd-box' || isSubdBoxEdit) && validateSubdBoxValues(values) !== null) {
    return BLOCKED_CLEAR_READINESS;
  }
  const isThickenEdit = id === 'edit' && (
    cmd.icon === 'cad-thicken'
    || /^Edit\s+Thicken\b/i.test(cmd.label)
  );
  if (id === 'thicken' || isThickenEdit) {
    const rawT = values.t ?? values.thickness;
    if (rawT !== undefined && rawT !== '') {
      const tNum = Number(rawT);
      if (!Number.isFinite(tNum) || tNum < 0.1 || tNum > 500) {
        return BLOCKED_CLEAR_READINESS;
      }
    }
  }
  if (id === 'subd-from-body' && validateSubdFromBodyValues(values) !== null) {
    return BLOCKED_CLEAR_READINESS;
  }
  if (id === 'spring' && validateSpringValues(values) !== null) {
    return BLOCKED_CLEAR_READINESS;
  }
  if (id === 'hollow' || id === 'mesh-hollow') {
    const maxSafeWallMm = resolveHollowMaxSafeWallMm(ctx.selection, ctx.bodies);
    if (validateHollowValues(values, maxSafeWallMm) !== null) {
      return BLOCKED_CLEAR_READINESS;
    }
  }
  if ((id === 'split-bed' || (id === 'edit' && cmd.label === 'Split to fit the bed')) && validateSplitBedConnectorValues(values) !== null) {
    return BLOCKED_CLEAR_READINESS;
  }
  if (active.preview === 'busy') return WAIT_READINESS;
  const preview = currentIndependentExtrudePreview(active);
  if (active.preview !== 'ok' || ((independentExtrude || joining) && !preview)) {
    return (!!independentExtrude || toFace || replaceAxis || sweep) ? BLOCKED_CLEAR_READINESS : BLOCKED_KEEP_READINESS;
  }
  return { kind: 'ready', preview };
}

export function createCommandApplyQueue() {
  let pending: { cmd: Command; ctx: Ctx; values?: Values } | null = null;
  // Shift-Enter restarts after the accepted result reaches the model.
  let repeat: Command | null = null;
  const clearApply = () => { pending = null; };
  const clearRepeat = () => { repeat = null; };
  return {
    requestApply(active: Active) {
      pending = { cmd: active.cmd, ctx: active.ctx, ...(active.independentExtrude ? { values: active.values } : {}) };
    },
    requestRepeat(cmd: Command) {
      if (!NON_REPEAT_IDS.includes(cmd.id)) repeat = cmd;
    },
    takeRepeat() { const cmd = repeat; clearRepeat(); return cmd; },
    clearApply,
    clearRepeat,
    clear() { clearApply(); clearRepeat(); },
    watch(activeStore: ValueStore<Active | null>, apply: () => void) {
      const check = () => {
        const active = activeStore.get();
        if (!pending) return;
        if (pending.cmd !== active?.cmd || hasActiveHudExpressionDraft(active) || (pending.values && (pending.ctx !== active.ctx || pending.values !== active.values))) {
          if (pending.values || (active && hasActiveHudExpressionDraft(active))) clearRepeat();
          clearApply();
        } else if (active.preview === 'error') apply();
      };
      check();
      // An accepted preview is read after its bodies have rendered.
      if (pending && activeStore.get()?.preview === 'ok') apply();
      return activeStore.subscribe(check);
    },
  };
}
