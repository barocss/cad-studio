import type { Dispatch, SetStateAction, RefObject } from 'react';
import { fmt, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult, Vec3 } from '@barocss/cad-model/engine';
import { DRAFT_EDIT, OFFSET_FACE_EDIT, patchValues, refOf, type Command, type Ctx, type HandleSpec, type Values } from '@barocss/cad-model/app';
import type { Active } from '../../app/commandState';
import { commandFieldLabel } from '../../app/commandFieldLabel';
import { resolveProactiveFieldMax } from '../../app/gizmoSafeLimits';
import { loadStudioLocale, t as studioT } from '../../i18n/studioI18n';
import { ownedHistoryFilletHandle, historyFilletCanPatch, type HistoryFilletReceipt } from '../../state/historyFilletRadiusReceipt';
import { avoidHoleTangentWallOnDrag, avoidPlanarCutCylinderTangencyOnDrag } from '../holeDragTangentGuard';
import { captureScalarDraft as captureCommandScalarDraft } from '../filletScalarDraft';
import type { FeatureHandle, ScalarHandleDraft, TransformGizmo } from '../gizmo';
import type { ContactStopController } from '../useContactStopController';
import { resolveEmbossOutwardDirection } from './historyEditGizmo';
import {
  EMPTY_FIELDS,
  EMPTY_HANDLES,
  EMPTY_VALUES,
  bodyBoundsCenter,
  firstSelectedEdgeDirection,
  isHandleValueSuppressed,
  localizeHandleLabel,
  resolveBodyPivotOrigin,
  resolveSelectedEdgeAnchorFrame,
  snapHandleValue,
  targetBodyOf,
} from './shared';
import {
  parseDraftPullDirection,
  resolveDraftEditFallbackHandle,
  resolveDraftPullArrowSpec,
  resolveOffsetFaceHandleSpec,
  resolveRibWidthHandleSpec,
  resolveThinExtrudeThicknessHandleSpec,
} from './draftExtrudeGizmo';
import {
  resolveChamferSecondaryHandleSpec,
  resolveClampedFilletHandleFrame,
  resolveFilletEndRadiusHandleSpec,
  resolveHistoryFilletEndRadiusHandleSpec,
} from './filletChamferGizmo';
import {
  normalizeShellEditHandleSpec,
  resolveCylinderFaceLengthHandleSpec,
  resolveShellPerFaceHandleSpecs,
  resolveShellThicknessHandleSpec,
} from './shellHoleGizmo';
import {
  resolveCurvePatternHandleSpecs,
  resolveLoftHandleSpecs,
  resolveMirrorOffsetHandleSpec,
  resolvePatternCountHandleSpec,
  resolvePipeWallHandleSpec,
} from './sweepLoftPatternGizmo';

export interface CommandHandleBuilderArgs {
  active: Active | null;
  readActive?: () => Active | null;
  idleEdit: Command | null;
  idleCtx: Ctx;
  handleCmd: Command | null;
  handleCtx: Ctx;
  handleValues: Values;
  canUseHandle: () => boolean;
  rawCommandHandles: HandleSpec[];
  primaryCmdHandle: HandleSpec | undefined;
  chamferEdgeDir: Vec3 | null;
  draftTiltGizmo: TransformGizmo | null;
  circularPatternGizmo: TransformGizmo | null;
  linearPatternGizmo: TransformGizmo | null;
  curvePatternGuideSpec: import('../curvePatternGuide').CurvePatternGuideSpec | null;
  sweepCurveSpecs: ReturnType<typeof import('./sweepLoftPatternGizmo').resolveSweepCurveGizmoSpecs> | null;
  mirrorOffsetHandleSpec: ReturnType<typeof resolveMirrorOffsetHandleSpec>;
  effectiveGizmo: TransformGizmo | null;
  doc: StudioDoc;
  evaluated: StudioDoc;
  bodies: BodyResult[];
  editNode: number | null;
  activeLocale: ReturnType<typeof loadStudioLocale>;
  snapStep: number;
  evidence: Ctx['splitSourceBounds'] | undefined;
  historyFillet?: { receipt?: HistoryFilletReceipt; eligible: boolean; pending?: Exclude<FeatureHandle['historyFilletProofPending'], true> };
  handleDrag: RefObject<{ key: string; lastOk: number; hasOk?: boolean; wall: number; bad: number | null; want: number; step: number; dragging: boolean } | null>;
  previewFor: RefObject<string | null>;
  flipStart: RefObject<{ key: string; flip: NonNullable<HandleSpec['flipOnZero']> } | null>;
  contactStop?: ContactStopController;
  retireScalarDraft(): void;
  setActive: Dispatch<SetStateAction<Active | null>>;
}

/** Augments raw command handles with feature-specific fallback handles and interactive callbacks. */
export function buildCommandHandles(args: CommandHandleBuilderArgs): FeatureHandle[] {
  const {
    active,
    readActive,
    idleEdit,
    idleCtx,
    handleCmd,
    handleCtx,
    handleValues,
    canUseHandle,
    rawCommandHandles,
    primaryCmdHandle,
    chamferEdgeDir,
    draftTiltGizmo,
    circularPatternGizmo,
    linearPatternGizmo,
    curvePatternGuideSpec,
    sweepCurveSpecs,
    mirrorOffsetHandleSpec,
    effectiveGizmo,
    doc,
    evaluated,
    bodies,
    editNode,
    activeLocale,
    snapStep,
    evidence,
    historyFillet,
    handleDrag,
    previewFor,
    flipStart,
    contactStop,
    retireScalarDraft,
    setActive,
  } = args;

  const isDraftCmd = active?.cmd.id === 'draft' || (active?.cmd.id === 'edit' && active?.cmd.icon === 'cad-draft');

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
        const normalized = rawCommandHandles.map(h => (h.key === 't' ? normalizeShellEditHandleSpec(h, shellBody, thickness) : h));
        // #1586: Also mount per-face wall handles on Shell re-edit when wall overrides are present.
        const wallFields = (handleCmd.fields?.(handleCtx, handleValues) ?? EMPTY_FIELDS).filter(f => f.key.startsWith('wall:'));
        if (wallFields.length > 0 && shellBody && !normalized.some(h => h.key.startsWith('wall:'))) {
          const perFaceAdded: HandleSpec[] = [];
          for (const wf of wallFields) {
            const faceKey = wf.key.slice('wall:'.length);
            const matched = shellBody.mesh.faces.find(f => f.name === faceKey || f.name.endsWith(`:${faceKey}`));
            if (matched) {
              perFaceAdded.push({
                key: wf.key,
                at: [matched.centroid[0], matched.centroid[1], matched.centroid[2]],
                dir: [-matched.normal[0], -matched.normal[1], -matched.normal[2]],
                min: 0.1,
                step: 0.25,
              });
            }
          }
          if (perFaceAdded.length > 0) return [...normalized, ...perFaceAdded];
        }
        return normalized;
      }
      if (editedNode?.kind === 'fillet' && editedNode.radii && editedNode.radii.length >= 2) {
        const endRadiusSpec = resolveHistoryFilletEndRadiusHandleSpec(editedNode.radii, primaryCmdHandle);
        if (endRadiusSpec && !rawCommandHandles.some(h => h.key === 'r1')) {
          return [...rawCommandHandles, endRadiusSpec];
        }
      }
      // #1586, #1682: Restore 2nd distance handle (`d2`) on Two-Distance Chamfer re-edit.
      if (
        editedNode?.kind === 'chamfer'
        && (handleValues.d2 !== undefined || editedNode.distance2 !== undefined)
        && primaryCmdHandle
        && !rawCommandHandles.some(h => h.key === 'd2')
      ) {
        const d2Val = handleValues.d2 ?? (typeof editedNode.distance2 === 'number' ? editedNode.distance2 : undefined);
        if (d2Val !== undefined) {
          const sec = resolveChamferSecondaryHandleSpec(primaryCmdHandle, chamferEdgeDir, {
            ...handleValues,
            profile: 'two-distance',
            distance2: d2Val,
          });
          if (sec) {
            return [...rawCommandHandles, { ...sec, key: 'd2' }];
          }
        }
      }
      // #1682: Restore wall-thickness drag arrow on Thin Extrude re-edit.
      if (editedNode?.kind === 'thin-extrude' && primaryCmdHandle && !rawCommandHandles.some(h => h.key === 'wallThickness')) {
        const thinSpec = resolveThinExtrudeThicknessHandleSpec(
          {
            cmd: { id: 'thin-extrude' },
            ctx: handleCtx,
            values: {
              ...handleValues,
              wallThickness: handleValues.wallThickness ?? (typeof editedNode.wallThickness === 'number' ? editedNode.wallThickness : 2),
              wallSide: handleValues.wallSide ?? editedNode.wallSide ?? 'one-side',
            },
          },
          bodies,
          primaryCmdHandle,
        );
        if (thinSpec) {
          return [...rawCommandHandles, thinSpec];
        }
      }
      // #1586: Restore axis offset handle on Revolve re-edit.
      if (editedNode?.kind === 'revolve' && handleValues.axisOffset !== undefined && !rawCommandHandles.some(h => h.key === 'axisOffset')) {
        const revBody = bodies.find(b => refOf(b).node === editNode) ?? bodies[0];
        if (revBody) {
          const c = bodyBoundsCenter(revBody);
          const offsetDir: Vec3 = editedNode.axis === 'x' ? [0, 1, 0] : [1, 0, 0];
          return [...rawCommandHandles, { key: 'axisOffset', at: c, dir: offsetDir, step: 0.5 }];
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
    // 3D pull-direction indicator arrow for Split Face (`split-face`, #1600).
    if (active?.cmd.id === 'split-face' && rawCommandHandles.length === 0 && active.values.method !== 'curve') {
      const pick = active.ctx.selection.faces[0];
      const body = pick ? (bodies[pick.body] ?? active.ctx.bodies[pick.body]) : undefined;
      const face = pick && body ? body.mesh.faces[pick.face] : undefined;
      if (face) {
        const axis = String(active.values.pullAxis ?? 'z');
        const dir: [number, number, number] =
          axis === 'x' ? [1, 0, 0]
          : axis === '-x' ? [-1, 0, 0]
          : axis === 'y' ? [0, 1, 0]
          : axis === '-y' ? [0, -1, 0]
          : axis === '-z' ? [0, 0, -1]
          : [0, 0, 1];
        return [{
          key: 'pullAxis',
          at: [face.centroid[0], face.centroid[1], face.centroid[2]],
          dir,
          step: 1,
        }];
      }
    }
    if (active?.cmd.id === 'loft' || active?.cmd.id === 'surface-loft') {
      const loftSpecs = resolveLoftHandleSpecs(active, bodies);
      return loftSpecs.length > 0 ? [...rawCommandHandles, ...loftSpecs] : rawCommandHandles;
    }
    if ((active?.cmd.id === 'sweep-curve' || active?.cmd.id === 'surface-sweep' || active?.cmd.id === 'edit') && sweepCurveSpecs) {
      if (!rawCommandHandles.some(h => h.key === sweepCurveSpecs.scaleHandle.key)) {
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
    if (active?.cmd.id === 'fillet' || active?.fillet) {
      const endRadiusSpec = resolveFilletEndRadiusHandleSpec(active, bodies, primaryCmdHandle);
      if (endRadiusSpec && !rawCommandHandles.some(h => h.key === 'endRadius')) {
        return [...rawCommandHandles, endRadiusSpec];
      }
      return rawCommandHandles;
    }
    if (active?.cmd.id === 'surface-emboss' && rawCommandHandles.length > 0) {
      const pick = active.ctx.selection.faces[0];
      const face = pick ? active.ctx.bodies[pick.body]?.mesh.faces[pick.face] : undefined;
      if (face?.exact?.kind === 'cylinder') {
        const skIdx = active.ctx.selection.sketches?.[0];
        const skNode = skIdx !== undefined ? active.ctx.doc.nodes[skIdx] : undefined;
        const skPlane = skNode?.kind === 'sketch' && skNode.plane && typeof skNode.plane === 'object'
          ? (skNode.plane as { readonly origin?: readonly [number, number, number]; readonly normal?: readonly [number, number, number] })
          : null;
        const outDir = resolveEmbossOutwardDirection(face, skPlane);
        const sign = active.values.mode === 'deboss' ? -1 : 1;
        const dir: Vec3 = [outDir[0] * sign, outDir[1] * sign, outDir[2] * sign];
        return rawCommandHandles.map(h => (
          h.key === 'depth'
            ? {
                ...h,
                at: skPlane?.origin ? [skPlane.origin[0], skPlane.origin[1], skPlane.origin[2]] : h.at,
                dir,
              }
            : h
        ));
      }
    }
    if (active?.cmd.id === 'extrude' && primaryCmdHandle && !rawCommandHandles.some(h => h.key === 'from')) {
      const extrudeFields = active.cmd.fields?.(active.ctx, active.values) ?? EMPTY_FIELDS;
      if (extrudeFields.some(f => f.key === 'from') && Number.isFinite(Number(active.values.from))) {
        const fromVal = Number(active.values.from);
        const dir = primaryCmdHandle.dir;
        const baseAt: Vec3 = [
          primaryCmdHandle.at[0] - dir[0] * Number(active.values.h ?? 0),
          primaryCmdHandle.at[1] - dir[1] * Number(active.values.h ?? 0),
          primaryCmdHandle.at[2] - dir[2] * Number(active.values.h ?? 0),
        ];
        return [
          ...rawCommandHandles,
          { key: 'from', at: [baseAt[0] + dir[0] * fromVal, baseAt[1] + dir[1] * fromVal, baseAt[2] + dir[2] * fromVal], dir, step: 0.5 },
        ];
      }
    }
    // #1586: Expose 3D X/Y/Z position move handles on placed Shape primitives (`box`, `cylinder`, `sphere`, `cone`, `torus`, etc.).
    const PRIMITIVE_MOVE_IDS = new Set(['box', 'cylinder', 'sphere', 'cone', 'torus', 'tube', 'wedge', 'prism', 'capsule', 'ellipsoid']);
    if (active && !active.placing && PRIMITIVE_MOVE_IDS.has(active.cmd.id)) {
      const primFields = active.cmd.fields?.(active.ctx, active.values) ?? EMPTY_FIELDS;
      const x = Number(active.values.x ?? 0);
      const y = Number(active.values.y ?? 0);
      const z = Number(active.values.z ?? 0);
      if ([x, y, z].every(Number.isFinite)) {
        const added: HandleSpec[] = [];
        if (primFields.some(f => f.key === 'x') && !rawCommandHandles.some(h => h.key === 'x')) {
          added.push({ key: 'x', at: [x, y, z], dir: [1, 0, 0], step: 1 });
        }
        if (primFields.some(f => f.key === 'y') && !rawCommandHandles.some(h => h.key === 'y')) {
          added.push({ key: 'y', at: [x, y, z], dir: [0, 1, 0], step: 1 });
        }
        if (primFields.some(f => f.key === 'z') && !rawCommandHandles.some(h => h.key === 'z')) {
          added.push({ key: 'z', at: [x, y, z], dir: [0, 0, 1], step: 1 });
        }
        if (active.cmd.id === 'prism' && !rawCommandHandles.some(h => h.key === 'n')) {
          const s = Number(active.values.s ?? 16);
          const h = Number(active.values.h ?? 10);
          if (Number.isFinite(s) && Number.isFinite(h)) {
            added.push({ key: 'n', at: [x - s / 2, y, z + h / 2], dir: [-1, 0, 0], min: 3, max: 36, step: 1, unit: '' });
          }
        }
        if (added.length > 0) return [...rawCommandHandles, ...added];
      }
    }
    // #1586: Expose 3D pivot drag handles (`px`, `py`, `pz`) during Rotate so users can drag the rotation pivot directly.
    if (active?.cmd.id === 'rotate' && !rawCommandHandles.some(h => h.key === 'px')) {
      const rotFields = active.cmd.fields?.(active.ctx, active.values) ?? EMPTY_FIELDS;
      const body = targetBodyOf(active, bodies) ?? bodies[0];
      if (body && rotFields.some(f => f.key === 'px')) {
        const pivot = resolveBodyPivotOrigin(body.mesh.bounds, [active.values.px, active.values.py, active.values.pz]);
        return [
          ...rawCommandHandles,
          { key: 'px', at: pivot, dir: [1, 0, 0], step: 1 },
          { key: 'py', at: pivot, dir: [0, 1, 0], step: 1 },
          { key: 'pz', at: pivot, dir: [0, 0, 1], step: 1 },
        ];
      }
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
      case 'endScale':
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
    const editedNode = editNode !== null ? doc.nodes[editNode] : undefined;
    const allowNegativeOffsetSurface =
      (handleCmd.id === 'offset-surface'
        || (handleCmd.id === 'edit' && (
          handleCmd.icon === 'cad-offset-surface'
          || editedNode?.kind === 'offset-surface'
          || /^Edit\s+(?:Offset|Copy)\s+surface\b/i.test(handleCmd.label)
        )))
      && (h.key === 'distance' || h.key === 'd');
    const effectiveMin = allowNegativeExtrudeH ? Math.min(h.min ?? -10000, -10000) : (h.min ?? -Infinity);
    const proactiveMax = active ? resolveProactiveFieldMax(active, h.key, bodies) : null;
    const effectiveMax = proactiveMax !== null ? Math.min(h.max ?? Infinity, proactiveMax) : (h.max ?? Infinity);
    // When Extrude or Offset Surface is reversed to a negative distance (`< 0`), flip the visual arrow direction AND
    // drag sign together so the orange arrow points in the actual offset/extrusion direction and dragging matches mouse motion (#1312, #1317, #1984).
    const flipNegativeDistanceArrow = (allowNegativeExtrudeH || allowNegativeOffsetSurface) && Number.isFinite(value) && value < 0;
    const effectiveScale = flipNegativeDistanceArrow ? -(h.scale ?? 1) : (h.scale ?? 1);
    const snap = (start: number, mm: number) => snapHandleValue(start, mm, step, effectiveScale, effectiveMin, effectiveMax);
    const pair = h.pair, rawValue2 = pair ? handleValues[pair.key] : undefined;
    if (pair && isHandleValueSuppressed(rawValue2, Boolean(active?.exprDrafts?.[pair.key]))) return EMPTY_HANDLES;
    const value2 = pair ? Number(rawValue2) : NaN;
    const rawFieldLabel =
      field && handleCmd.id === 'chamfer' && field.key === 'distance' && active?.values?.profile === 'distance-angle'
        ? 'Distance'
        : field?.label;
    const label = field
      ? localizeHandleLabel(commandFieldLabel(handleCmd.id, active?.fillet, field.key, rawFieldLabel ?? field.label, activeLocale), activeLocale)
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
    const frameDir: Vec3 = flipNegativeDistanceArrow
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
    const effectiveDir: Vec3 = frame.dir;
    const inferredUnit = h.arc
      ? '°'
      : h.unit !== undefined
        ? h.unit
        : field?.kind === 'number'
          ? ''
          : field?.kind === 'deg'
            ? '°'
            : 'mm';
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
        return h.arc ? `${fmt(v)}°` : `${fmt(v)}${inferredUnit ? ' ' + inferredUnit : ''}`;
      },
      unit: inferredUnit, owner: handleCmd, editing: Boolean(active) || (editNode !== null && handleCmd === idleEdit), ...(!active ? { shiftPick: true as const } : {}),
      // (A typed value, as the HUD's: no drag bound, the preview follows.)
      onType: (v: number) => { if (!canWrite()) return; handleDrag.current = null; flipStart.current = null;
        const patch = h.flipOnZero && v < 0
          ? { [h.key]: Math.max(h.flipOnZero.minAbs ?? 0.1, Math.abs(v)), [h.flipOnZero.key]: h.flipOnZero.flipped }
          : { [h.key]: v };
        setActive(a => {
          if (!canPatch(a)) return a;
          if (!a) {
            return {
              cmd: handleCmd,
              values: patchValues(handleCmd, handleCtx, handleValues, patch),
              preview: 'busy',
              ctx: history ? handleCtx : { ...handleCtx },
              ...(history ? { historyFilletRadius: true as const, ownsSource: history.isCurrent } : evidence ? { ownsSource: evidence.isCurrent } : {}),
            };
          }
          return { ...a, values: patchValues(a.cmd, a.ctx, a.values, patch), preview: 'busy' };
        });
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

  return handles;
}
