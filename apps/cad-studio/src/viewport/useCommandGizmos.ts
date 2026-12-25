import { useMemo, useRef } from 'react';
import { selectedBodies, type HandleSpec, type Values } from '@barocss/cad-model/app';
import { moveBodyIndex } from '@barocss/cad-model/app/moveCommand';
import { rotateBodyIndex } from '@barocss/cad-model/app/rotateCommand';
import type { Vec3 } from '@barocss/cad-model/engine';
import { loadStudioLocale } from '../i18n/studioI18n';
import { EMPTY_HANDLES, EMPTY_VALUES, firstSelectedEdgeDirection } from './gizmos/shared';
import { resolveIdleEditCommand, resolveRimFaceAnchor } from './gizmos/historyEditGizmo';
import { buildCommandBodyGizmos, type BodyDrag, type CommandGizmoOptions } from './gizmos/commandBodyGizmos';
import { buildCommandFeatureGizmos, selectEffectiveCommandGizmo } from './gizmos/commandFeatureGizmos';
import { buildCommandHandles } from './gizmos/commandHandleBuilder';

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
export { selectEffectiveCommandGizmo, type EffectiveCommandGizmoParts } from './gizmos/commandFeatureGizmos';
export type { BodyDrag, CommandGizmoOptions };

/** Command gizmos and dimension handles share the original drag refs and central command store. */
export function useCommandGizmos({ model, command, context, drag, splitSource, historyFillet, contactStop, retireScalarDraft }: CommandGizmoOptions) {
  const { doc, evaluated, bodies, selection, marker, editNode } = model;
  const { active, readActive, ctx, setActive, handleDrag, previewFor } = command;
  const { sketch, rendering, drawing, measure, assemblyDraft, instanceCount, snapStep, idleEditDisabled } = context;
  const { bodyDrag, setBodyDrag } = drag;
  const dragFrom = useRef<Values | null>(null);
  const splitTiltStart = useRef<{ normal: Vec3; axes: readonly [Vec3, Vec3]; pivot: Vec3 } | null>(null);
  const flipStart = useRef<{ key: string; flip: NonNullable<HandleSpec['flipOnZero']> } | null>(null);
  const scaleBodies = active?.cmd.id === 'scale' ? selectedBodies(active.ctx.selection) : [];
  const splitBodies = active?.cmd.id === 'split' ? selectedBodies(active.ctx.selection) : [];
  const splitBody = splitBodies.length === 1 ? splitBodies[0] : undefined;
  const cmdBody = active?.cmd.id === 'move' ? moveBodyIndex(active.ctx) : active?.cmd.id === 'rotate' ? rotateBodyIndex(active.ctx)
    : scaleBodies.length === 1 ? scaleBodies[0] : undefined;
  const activeLocale = loadStudioLocale();
  const gizmo = buildCommandBodyGizmos({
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
  });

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

  const idleCtx = splitSource?.evidence
    ? { ...ctx, doc, bodies, splitSourceBounds: splitSource.evidence }
    : { ...ctx, doc, bodies };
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
  // For `lip-groove`, cad-model places the gizmo at `face.centroid`, which falls in the hollow
  // center of a shelled enclosure (right on top of any mounting boss). Shift to an actual rim point (#1885).
  const rawCommandHandles: HandleSpec[] = handleCmd?.id === 'lip-groove' && baseCommandHandles.length > 0
    ? (() => {
        const picked = handleCtx.selection.faces[0];
        const targetBody = picked ? handleCtx.bodies[picked.body] : undefined;
        const targetFace = picked && targetBody ? targetBody.mesh.faces[picked.face] : undefined;
        if (!targetBody || !targetFace) return baseCommandHandles;
        const c = targetFace.centroid;
        const rimAnchor = resolveRimFaceAnchor(targetBody.mesh, picked.face, [c[0], c[1], c[2]]);
        const ox = rimAnchor[0] - c[0], oy = rimAnchor[1] - c[1], oz = rimAnchor[2] - c[2];
        if (Math.hypot(ox, oy, oz) < 1e-6) return baseCommandHandles;
        return baseCommandHandles.map(h => ({
          ...h,
          at: [h.at[0] + ox, h.at[1] + oy, h.at[2] + oz] as Vec3,
        }));
      })()
    : handleCmd?.id === 'sheet-flat-cut' && baseCommandHandles.length > 0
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


  const {
    draftTiltGizmo,
    circularPatternGizmo,
    linearPatternGizmo,
    curvePatternGuideSpec,
    sweepCurveSpecs,
    mirrorOffsetHandleSpec,
    effectiveGizmo,
  } = buildCommandFeatureGizmos({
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
  });

  const handles = buildCommandHandles({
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
  });

  const settleDrag = () => setBodyDrag(d => d && { ...d, settling: true });
  const resetDrag = () => { dragFrom.current = null; splitTiltStart.current = null; flipStart.current = null; };
  return { gizmo: effectiveGizmo, handles, cmdBody, settleDrag, resetDrag };
}
