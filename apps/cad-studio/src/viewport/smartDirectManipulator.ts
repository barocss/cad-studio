import type { Vec3 } from '@barocss/cad-model/engine';
import { commands, refOf, type Command, type Ctx, type Selection } from '@barocss/cad-model/app';
import { isStudioCommandQualified } from '../app/studioCapabilityGate';
import { probeClass1ParametricInverse } from '../app/directEditInverseBridge';
import { loadStudioLocale, t as studioT, type StudioLocale, type StudioMessageKey } from '../i18n/studioI18n';

export type SmartDirectActionKind =
  | 'face-push-pull'
  | 'face-extrude'
  | 'cylinder-resize'
  | 'fillet-radius'
  | 'revolve-angle'
  | 'sweep-resize'
  | 'edge-fillet'
  | 'edge-chamfer'
  | 'edge-slide-face';

export type SmartDirectCommandId =
  | 'offset-face'
  | 'extrude'
  | 'transform-face'
  | 'fillet'
  | 'chamfer';

export type SmartEdgePrimaryMode = 'fillet' | 'chamfer';
export type SmartFacePrimaryMode = 'extrude' | 'offset';

export type SmartDirectValueKey = 'd' | 'h' | 'radius' | 'distance';

export interface SmartDirectHandleSpec {
  readonly id: string;
  readonly kind: SmartDirectActionKind;
  readonly commandId: SmartDirectCommandId;
  readonly shiftCommandId?: 'extrude' | 'offset-face' | 'chamfer';
  readonly valueKey: SmartDirectValueKey;
  readonly at: Vec3;
  readonly dir: Vec3;
  readonly label: string;
  readonly initialValue: number;
  readonly baseRadius?: number;
  readonly isBore?: boolean;
  readonly min?: number;
  readonly max?: number;
  readonly step: number;
  readonly scale?: number;
  readonly unit: string;
  readonly accent: 'direct' | 'fillet' | 'slide';
  readonly targetSelection: Selection;
  readonly hint: string;
}

export interface DirectManipulationCommandPatch {
  readonly commandId: SmartDirectCommandId;
  readonly targetSelection: Selection;
  readonly valueKey: SmartDirectValueKey;
  readonly value: number;
  readonly valuesPatch: Readonly<Record<string, number | string>>;
  readonly isNoOp: boolean;
}

/**
 * Thin driver boundary separating 3D gizmo interaction from the underlying SDK direct-modeling
 * operations. Swapping in `@barocss/cad-model` Layer-2 `directMoveEdges` / `classifyEdgeDrag`
 * requires replacing only this driver implementation.
 */
export interface DirectManipulationDriver {
  readonly id: string;
  resolveHandles(
    ctx: Ctx,
    edgePrimaryMode?: SmartEdgePrimaryMode,
    facePrimaryMode?: SmartFacePrimaryMode,
  ): readonly SmartDirectHandleSpec[];
  resolveCommandPatch(
    spec: SmartDirectHandleSpec,
    dragValue: number,
    options?: { readonly shiftKey?: boolean; readonly done?: boolean },
  ): DirectManipulationCommandPatch;
}

const EMPTY_SPECS: readonly SmartDirectHandleSpec[] = Object.freeze([]);
const PLANAR_DOT_LIMIT = 0.96; // Ignore coplanar/tangent faces when picking bisector / slide face
const MIN_POSITIVE_MM = 0.25;
const OFFSET_FACE_PROBE_OVERRIDES = Object.freeze({ d: 1.5 });
const OFFSET_BORE_PROBE_OVERRIDES = Object.freeze({ d: -1 });
const FILLET_PROBE_OVERRIDES = Object.freeze({ radius: 1 });
const CHAMFER_PROBE_OVERRIDES = Object.freeze({ distance: 1 });

const OFFSET_FACE_CMD: Command | undefined = commands.find(c => c.id === 'offset-face');
const EXTRUDE_CMD: Command | undefined = commands.find(c => c.id === 'extrude');
const TRANSFORM_FACE_CMD: Command | undefined = commands.find(c => c.id === 'transform-face');
const FILLET_CMD: Command | undefined = commands.find(c => c.id === 'fillet');
const CHAMFER_CMD: Command | undefined = commands.find(c => c.id === 'chamfer');

/** Default v0.2.0 driver mapping Face/Cylinder/Edge handles onto built-in CAD Studio commands. */
export const V02_DIRECT_MANIPULATION_DRIVER: DirectManipulationDriver = Object.freeze({
  id: 'barocss-v0.2.0-command-driver',
  resolveHandles: resolveSmartDirectHandles,
  resolveCommandPatch(
    spec: SmartDirectHandleSpec,
    dragValue: number,
    options?: { readonly shiftKey?: boolean; readonly done?: boolean },
  ): DirectManipulationCommandPatch {
    const commandId: SmartDirectCommandId = options?.shiftKey && spec.shiftCommandId
      ? spec.shiftCommandId
      : spec.commandId;
    const valueKey: SmartDirectValueKey = commandId === 'chamfer'
      ? 'distance'
      : commandId === 'extrude'
        ? 'h'
        : commandId === 'offset-face'
          ? 'd'
          : spec.valueKey;

    if (commandId === 'extrude') {
      const mag = Math.abs(dragValue);
      const isNoOp = mag < 1e-4;
      const h = isNoOp ? 0 : Math.max(MIN_POSITIVE_MM, mag);
      const op = dragValue < 0 ? 'cut' : 'join';
      return Object.freeze({
        commandId,
        targetSelection: spec.targetSelection,
        valueKey: 'h',
        value: h,
        valuesPatch: Object.freeze({ h, op }),
        isNoOp,
      });
    }

    const isPositiveEdge = commandId === 'fillet' || commandId === 'chamfer';
    if (isPositiveEdge) {
      const isNoOp = dragValue < MIN_POSITIVE_MM;
      const value = isNoOp ? 0 : dragValue;
      return Object.freeze({
        commandId,
        targetSelection: spec.targetSelection,
        valueKey,
        value,
        valuesPatch: Object.freeze({ [valueKey]: value }),
        isNoOp,
      });
    }

    if (commandId === 'transform-face') {
      const value = Math.max(spec.min ?? MIN_POSITIVE_MM, dragValue);
      const isNoOp = Math.abs(value - spec.initialValue) < 1e-6;
      return Object.freeze({
        commandId,
        targetSelection: spec.targetSelection,
        valueKey: 'radius',
        value,
        valuesPatch: Object.freeze({ mode: 'resize-cylinder', radius: value }),
        isNoOp,
      });
    }

    // Signed offset-face (planar push/pull OR cylindrical radial offset)
    const isNoOp = Math.abs(dragValue - spec.initialValue) < 1e-6;
    return Object.freeze({
      commandId,
      targetSelection: spec.targetSelection,
      valueKey,
      value: dragValue,
      valuesPatch: Object.freeze({ [valueKey]: dragValue }),
      isNoOp,
    });
  },
});

function vecLen(v: Vec3): number {
  return Math.hypot(v[0], v[1], v[2]);
}

function unitVec(v: Vec3): Vec3 | null {
  const l = vecLen(v);
  if (!Number.isFinite(l) || l < 1e-8) return null;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function addScaled(p: Vec3, d: Vec3, s: number): Vec3 {
  return [p[0] + d[0] * s, p[1] + d[1] * s, p[2] + d[2] * s];
}

function isPlanarFace(face: { kind: string; name?: string; facet?: true; exact?: { kind: string } } | undefined): boolean {
  if (!face || face.facet) return false;
  // Merged composite display faces (e.g. faceted Dome bands `n3.bandA_0_0+n3.bandB_0_0`) are not single planar faces.
  if (face.name?.includes('+')) return false;
  return face.exact?.kind === 'plane' || face.kind === 'plane';
}

function faceNormal(face: { normal: Vec3; exact?: { kind: 'plane'; n: Vec3 } | { kind: 'cylinder' } }): Vec3 | null {
  const raw = face.exact?.kind === 'plane' ? face.exact.n : face.normal;
  return unitVec(raw);
}

function hasLiveDoc(ctx: Ctx): boolean {
  return Boolean(ctx.doc && Array.isArray(ctx.doc.nodes) && ctx.doc.nodes.length > 0);
}

/**
 * Verify that `offset-face` genuinely qualifies on `targetCtx` (not merely shallow `.available()`).
 * When called with synthetic mock contexts without a `doc`, assumes available for unit tests.
 */
function canOffsetFace(targetCtx: Ctx, isBore = false): boolean {
  if (!hasLiveDoc(targetCtx)) return true;
  return isStudioCommandQualified(targetCtx, OFFSET_FACE_CMD, {
    cacheTag: isBore ? 'gizmo-bore' : 'gizmo-offset',
    valueOverrides: isBore ? OFFSET_BORE_PROBE_OVERRIDES : OFFSET_FACE_PROBE_OVERRIDES,
  });
}

const GIZMO_EXTRUDE_OBLIQUE_PROBE = Object.freeze({ h: 3, op: 'join' });

function isCardinalAxisNormal(n: Vec3 | null): boolean {
  if (!n) return false;
  return Math.max(Math.abs(n[0]), Math.abs(n[1]), Math.abs(n[2])) > 0.995;
}

function canExtrudeFace(targetCtx: Ctx, normal: Vec3 | null = null): boolean {
  if (!hasLiveDoc(targetCtx)) return true;
  // Share the `'default'` probe cache entry with ContextualActionChips for zero duplicate eval.
  if (!isStudioCommandQualified(targetCtx, EXTRUDE_CMD)) return false;
  // Oblique narrow faces (e.g. 24-sided prism walls) can also hit small-step Boolean slivers on v0.2.0.
  if (!isCardinalAxisNormal(normal)) {
    return isStudioCommandQualified(targetCtx, EXTRUDE_CMD, {
      cacheTag: 'gizmo-extrude-small',
      valueOverrides: GIZMO_EXTRUDE_OBLIQUE_PROBE,
    });
  }
  return true;
}

function canCommandRun(
  cmd: Command | undefined,
  targetCtx: Ctx,
  options?: { readonly cacheTag?: string; readonly valueOverrides?: Readonly<Record<string, string | number>> },
): boolean {
  if (!hasLiveDoc(targetCtx)) return true;
  return isStudioCommandQualified(targetCtx, cmd, options);
}

function isLikelyFilletOrBlendFace(
  ctx: Ctx,
  bodyIdx: number,
  face: { name?: string },
): boolean {
  if (!hasLiveDoc(ctx) || !face.name) return false;
  const dot = face.name.indexOf('.');
  if (dot > 0) {
    const nodeId = face.name.slice(0, dot);
    const node = ctx.doc.nodes.find((n, i) => (n.id ?? `n${i + 1}`) === nodeId);
    if (node?.kind === 'fillet' || node?.kind === 'chamfer' || node?.kind === 'face-dome') {
      return true;
    }
  }
  const refNode = ctx.bodies[bodyIdx]?.ref?.node;
  if (refNode !== undefined && ctx.doc.nodes[refNode]?.kind === 'fillet' && face.name.endsWith('.face')) {
    return true;
  }
  return false;
}

function isSheetMetalBody(ctx: Ctx, body: Ctx['bodies'][number] | undefined): boolean {
  if (!body) return false;
  if (body.flat) return true;
  if (!ctx.doc?.nodes?.length) return false;
  try {
    const node = ctx.doc.nodes[refOf(body).node];
    if (node?.kind?.startsWith('sheet-')) return true;
  } catch { /* ignore */ }
  return false;
}

/**
 * Resolve unified Face + Edge Smart Direct Manipulation handles for an idle 3D selection.
 * Every emitted handle is pre-qualified against real command capability so users never
 * drag a gizmo arrow that is guaranteed to refuse:
 * - Single Planar Face -> `offset-face` (if qualified, + Shift-drag `extrude`), else `extrude` (`Join +` / `Cut -`)
 * - Single Cylindrical Face -> radial `offset-face` (if qualified: Cylinder wall or Hole bore), else `transform-face` on non-fillet cylinders
 * - Single 3D Edge -> Inward Bisector (`fillet` / `chamfer`, if available) + Qualified Adjacent Planar Face Slide (`offset-face`)
 */
export function resolveSmartDirectHandles(
  ctx: Ctx,
  edgePrimaryMode: SmartEdgePrimaryMode = 'fillet',
  facePrimaryMode: SmartFacePrimaryMode = 'extrude',
): readonly SmartDirectHandleSpec[] {
  const locale = loadStudioLocale();
  const tr = (key: StudioMessageKey, params?: Record<string, string | number>) => studioT(locale, key, params);
  const { selection, bodies } = ctx;
  if (selection.bodies.length > 0 || selection.sketches?.length || selection.vertices?.length) {
    return EMPTY_SPECS;
  }

  // Case 1M: Multiple Planar Faces Selected -> Simultaneous Multi-Face Extrude / Cut Handle
  if (selection.faces.length >= 2 && selection.edges.length === 0) {
    const allPlanar = selection.faces.every(pick => {
      const b = bodies[pick.body];
      const f = b?.mesh.faces[pick.face];
      return Boolean(b && f && b.topology?.kind !== 'sheet' && !isSheetMetalBody(ctx, b) && isPlanarFace(f));
    });
    if (!allPlanar) return EMPTY_SPECS;
    const primaryPick = selection.faces[selection.faces.length - 1];
    const primaryBody = bodies[primaryPick.body];
    const primaryFace = primaryBody?.mesh.faces[primaryPick.face];
    const normal = primaryFace ? faceNormal(primaryFace) : null;
    if (!primaryFace || !normal) return EMPTY_SPECS;
    const targetSelection: Selection = { faces: [...selection.faces], edges: [], bodies: [] };
    const targetCtx: Ctx = { ...ctx, selection: targetSelection };
    if (!canExtrudeFace(targetCtx, normal)) return EMPTY_SPECS;
    const at: Vec3 = [primaryFace.centroid[0], primaryFace.centroid[1], primaryFace.centroid[2]];
    return Object.freeze([
      Object.freeze({
        id: 'smart:face-extrude',
        kind: 'face-extrude',
        commandId: 'extrude',
        valueKey: 'h',
        at,
        dir: normal,
        label: tr('smartDirect.label.extrudeCutFace'),
        initialValue: 0,
        step: 0.5,
        unit: 'mm',
        accent: 'direct',
        targetSelection,
        hint: tr('smartDirect.hint.extrudeJoinCut'),
      }),
    ]);
  }

  // Case 1: Single 3D Face Selected (Planar Push/Pull or Extrude/Cut, OR Cylindrical Hole/Boss Resize)
  if (selection.faces.length === 1 && selection.edges.length === 0) {
    const pick = selection.faces[0];
    const body = bodies[pick.body];
    const face = body?.mesh.faces[pick.face];
    if (!body || !face || face.facet || body.topology?.kind === 'sheet' || isSheetMetalBody(ctx, body)) return EMPTY_SPECS;

    const targetSelection: Selection = { faces: [pick], edges: [], bodies: [] };
    const targetCtx: Ctx = { ...ctx, selection: targetSelection };

    // 1A. Cylindrical Face -> Fillet Blend Radius (+0) OR Radial Cylinder/Hole Resize Handle
    if (face.exact?.kind === 'cylinder' && Number.isFinite(face.exact.r) && face.exact.r > 0) {
      const cyl = face.exact;
      const axis = unitVec(cyl.a);
      if (!axis) return EMPTY_SPECS;
      const dc: Vec3 = [
        face.centroid[0] - cyl.c[0],
        face.centroid[1] - cyl.c[1],
        face.centroid[2] - cyl.c[2],
      ];
      const axial = dot3(dc, axis);
      const axisPt = addScaled(cyl.c, axis, axial);
      let radial = unitVec([
        face.centroid[0] - axisPt[0],
        face.centroid[1] - axisPt[1],
        face.centroid[2] - axisPt[2],
      ]);
      if (!radial) {
        const ref: Vec3 = Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
        radial = unitVec(cross3(axis, ref));
      }
      if (!radial) return EMPTY_SPECS;
      const r = Math.round(cyl.r * 1000) / 1000;
      const anchor = addScaled(axisPt, radial, r);
      const isBore = cyl.out === -1;

      // Fillet blend face -> Class 1 parametric inverse (`Fillet.radius`, +0 history nodes, #196).
      if (isLikelyFilletOrBlendFace(ctx, pick.body, face)) {
        const filletInverse = probeClass1ParametricInverse(targetCtx, 0.5);
        if (filletInverse?.parametricCandidate && filletInverse.parametricCandidate.parameterKey === 'radius') {
          const baseR = filletInverse.parametricCandidate.previousValue ?? r;
          const maxShrink = Math.max(0.25, baseR - MIN_POSITIVE_MM);
          const dragDir = unitVec(face.normal) ?? radial;
          const at: Vec3 = [face.centroid[0], face.centroid[1], face.centroid[2]];
          return Object.freeze([
            Object.freeze({
              id: 'smart:fillet-radius',
              kind: 'fillet-radius',
              commandId: 'offset-face',
              valueKey: 'd',
              at,
              dir: dragDir,
              label: tr('smartDirect.label.editTarget', { target: filletInverse.targetLabel }),
              initialValue: 0,
              baseRadius: baseR,
              min: -maxShrink,
              step: 0.25,
              unit: 'mm',
              accent: 'fillet',
              targetSelection,
              hint: tr('smartDirect.hint.editTargetHistory0', { target: filletInverse.targetLabel }),
            }),
          ]);
        }
        return EMPTY_SPECS;
      }

      // Sweep/Pipe cylindrical wall -> Class 1 parametric inverse (+0 history nodes, #196).
      const cylInverse = hasLiveDoc(ctx) ? probeClass1ParametricInverse(targetCtx, isBore ? -0.5 : 0.5) : null;
      const cylTargetNode = cylInverse?.parametricCandidate
        ? ctx.doc.nodes[cylInverse.parametricCandidate.targetNodeIndex]
        : null;
      const isSweepWall = Boolean(
        cylInverse?.parametricCandidate
        && (cylTargetNode?.kind === 'sweep-curve' || cylInverse.parametricCandidate.labelKey === 'directEdit.inverse.sweepPipeRadius'),
      );
      if (isSweepWall && cylInverse?.parametricCandidate) {
        const baseR = cylInverse.parametricCandidate.previousValue ?? r;
        const maxShrink = Math.max(0.25, baseR - MIN_POSITIVE_MM);
        return Object.freeze([
          Object.freeze({
            id: 'smart:sweep-resize',
            kind: 'sweep-resize',
            commandId: 'offset-face',
            valueKey: 'd',
            at: anchor,
            dir: radial,
            label: tr('smartDirect.label.editTarget', { target: cylInverse.targetLabel }),
            initialValue: 0,
            baseRadius: baseR,
            min: -maxShrink,
            step: 0.5,
            unit: 'mm',
            accent: 'direct',
            targetSelection,
            hint: tr('smartDirect.hint.resizeSweptSection', { target: cylInverse.targetLabel }),
          }),
        ]);
      }

      // Prefer native radial `offset-face` on live docs (works on standalone Cylinders AND Hole bores without refusal).
      if (hasLiveDoc(ctx) && canOffsetFace(targetCtx, isBore)) {
        const maxShrink = Math.max(0.5, r - MIN_POSITIVE_MM);
        return Object.freeze([
          Object.freeze({
            id: 'smart:cylinder-resize',
            kind: 'cylinder-resize',
            commandId: 'offset-face',
            valueKey: 'd',
            at: anchor,
            dir: radial,
            label: isBore ? tr('smartDirect.label.resizeBoreRadius') : tr('smartDirect.label.resizeCylinderRadius'),
            initialValue: 0,
            baseRadius: r,
            isBore,
            // For outer cylinder: outward drag (+mm) -> +d grows radius; min d = -(r - 0.25)
            // For inner bore: outward drag (+mm) -> scale -1 -> -d widens bore; max d = +(r - 0.25)
            scale: isBore ? -1 : 1,
            min: isBore ? -Infinity : -maxShrink,
            max: isBore ? maxShrink : Infinity,
            step: 0.5,
            unit: 'mm',
            accent: 'direct',
            targetSelection,
            hint: isBore
              ? tr('smartDirect.hint.boreRadius')
              : tr('smartDirect.hint.cylinderRadius'),
          }),
        ]);
      }

      // Fallback to `transform-face` resize-cylinder when available (e.g. synthetic mock contexts or direct bores).
      if (!hasLiveDoc(ctx) || (isBore && canCommandRun(TRANSFORM_FACE_CMD, targetCtx, {
        cacheTag: 'gizmo-resize-cyl',
        valueOverrides: { mode: 'resize-cylinder', radius: r + 1 },
      }))) {
        return Object.freeze([
          Object.freeze({
            id: 'smart:cylinder-resize',
            kind: 'cylinder-resize',
            commandId: 'transform-face',
            valueKey: 'radius',
            at: anchor,
            dir: radial,
            label: isBore ? tr('smartDirect.label.resizeBoreRadius') : tr('smartDirect.label.resizeCylinderRadius'),
            initialValue: r,
            baseRadius: r,
            isBore,
            min: MIN_POSITIVE_MM,
            step: 0.5,
            unit: 'mm',
            accent: 'direct',
            targetSelection,
            hint: tr('smartDirect.hint.resizeRadiusLive'),
          }),
        ]);
      }

      return EMPTY_SPECS;
    }

    // 1B. Planar Face -> Revolve End-Cap (+0 deg) OR Bidirectional Extrude/Cut / Class 1 Offset (+0)
    if (isPlanarFace(face)) {
      const normal = faceNormal(face);
      if (!normal) return EMPTY_SPECS;
      const at: Vec3 = [face.centroid[0], face.centroid[1], face.centroid[2]];
      const planarInverse = hasLiveDoc(ctx) ? probeClass1ParametricInverse(targetCtx, 1) : null;

      // Revolve end-cap face -> Class 1 `Revolve.angle` (+0 history nodes, #196).
      if (planarInverse?.parametricCandidate?.parameterKey === 'angle' && planarInverse.parametricCandidate.unit === 'deg') {
        const prevAngle = planarInverse.parametricCandidate.previousValue ?? 180;
        const minDelta = -(prevAngle - 1);
        const maxDelta = 360 - prevAngle;
        return Object.freeze([
          Object.freeze({
            id: 'smart:revolve-angle',
            kind: 'revolve-angle',
            commandId: 'offset-face',
            valueKey: 'd',
            at,
            dir: normal,
            label: tr('smartDirect.label.editTarget', { target: planarInverse.targetLabel }),
            initialValue: 0,
            min: minDelta,
            max: maxDelta,
            step: 5,
            scale: 2,
            unit: 'deg',
            accent: 'direct',
            targetSelection,
            hint: tr('smartDirect.hint.adjustTargetHistory0', { target: planarInverse.targetLabel }),
          }),
        ]);
      }

      // Check Class 1 parametric inverse BEFORE raw `offset-face` refusal so holed+filleted top faces
      // (`Extrude.height`) and Sketch side walls (`Sketch.max.x` / `points[...]`) always qualify (#196).
      const hasClass1Inverse = Boolean(planarInverse?.parametricCandidate);
      const offsetOk = hasClass1Inverse || canOffsetFace(targetCtx);
      const extrudeOk = canExtrudeFace(targetCtx, normal);

      const useOffset = facePrimaryMode === 'offset' ? offsetOk : !extrudeOk;

      if (!useOffset && extrudeOk) {
        return Object.freeze([
          Object.freeze({
            id: 'smart:face-extrude',
            kind: 'face-extrude',
            commandId: 'extrude',
            ...(offsetOk ? { shiftCommandId: 'offset-face' as const } : {}),
            valueKey: 'h',
            at,
            dir: normal,
            label: tr('smartDirect.label.extrudeCutFace'),
            initialValue: 0,
            step: 0.5,
            unit: 'mm',
            accent: 'direct',
            targetSelection,
            hint: offsetOk
              ? hasClass1Inverse
                ? tr('smartDirect.hint.extrudeShiftTarget', { target: planarInverse!.targetLabel })
                : tr('smartDirect.hint.extrudeShiftOffset')
              : tr('smartDirect.hint.extrudeJoinCut'),
          }),
        ]);
      }

      if (offsetOk) {
        return Object.freeze([
          Object.freeze({
            id: 'smart:face-push-pull',
            kind: 'face-push-pull',
            commandId: 'offset-face',
            ...(extrudeOk ? { shiftCommandId: 'extrude' as const } : {}),
            valueKey: 'd',
            at,
            dir: normal,
            label: hasClass1Inverse
              ? tr('smartDirect.label.editTarget', { target: planarInverse!.targetLabel })
              : tr('smartDirect.label.offsetFace'),
            initialValue: 0,
            step: 0.5,
            unit: 'mm',
            accent: 'direct',
            targetSelection,
            hint: hasClass1Inverse
              ? extrudeOk
                ? tr('smartDirect.hint.editTargetShiftExtrude', { target: planarInverse!.targetLabel })
                : tr('smartDirect.hint.editTargetHistory0', { target: planarInverse!.targetLabel })
              : extrudeOk
                ? tr('smartDirect.hint.offsetShiftExtrude')
                : tr('smartDirect.hint.offsetFace'),
          }),
        ]);
      }

      return EMPTY_SPECS;
    }

    // 1C. Non-Planar / Curved Parametric Inverse Faces (e.g. Swept NURBS/Pipe wall, Toroidal Fillet blend, #196)
    if (hasLiveDoc(ctx)) {
      const curvedInverse = probeClass1ParametricInverse(targetCtx, 0.5);
      if (curvedInverse?.parametricCandidate) {
        const dragDir = unitVec(face.normal);
        if (dragDir) {
          const cand = curvedInverse.parametricCandidate;
          const isFillet = ctx.doc.nodes[cand.targetNodeIndex]?.kind === 'fillet';
          const isAngle = cand.unit === 'deg' || cand.parameterKey === 'angle';
          const baseVal = cand.previousValue ?? 1;
          const maxShrink = Math.max(0.25, baseVal - MIN_POSITIVE_MM);
          const at: Vec3 = [face.centroid[0], face.centroid[1], face.centroid[2]];
          return Object.freeze([
            Object.freeze({
              id: isFillet ? 'smart:fillet-radius' : isAngle ? 'smart:revolve-angle' : 'smart:sweep-resize',
              kind: isFillet ? 'fillet-radius' : isAngle ? 'revolve-angle' : 'sweep-resize',
              commandId: 'offset-face',
              valueKey: 'd',
              at,
              dir: dragDir,
              label: tr('smartDirect.label.editTarget', { target: curvedInverse.targetLabel }),
              initialValue: 0,
              ...(isFillet || !isAngle ? { baseRadius: baseVal, min: -maxShrink } : { min: -(baseVal - 1), max: 360 - baseVal }),
              step: isAngle ? 5 : isFillet ? 0.25 : 0.5,
              ...(isAngle ? { scale: 2 } : {}),
              unit: cand.unit,
              accent: isFillet ? 'fillet' : 'direct',
              targetSelection,
              hint: tr('smartDirect.hint.editTargetHistory0', { target: curvedInverse.targetLabel }),
            }),
          ]);
        }
      }
    }

    return EMPTY_SPECS;
  }

  // Case 2: Single 3D Edge Selected (Bisector Fillet/Chamfer + Qualified Adjacent Planar Face Slide)
  if (selection.edges.length === 1 && selection.faces.length === 0) {
    const pick = selection.edges[0];
    const body = bodies[pick.body];
    const edge = body?.mesh.edges[pick.edge];
    if (!body || !edge || edge.boundary || body.topology?.kind === 'sheet' || isSheetMetalBody(ctx, body)) return EMPTY_SPECS;

    const faceIdxA = edge.faces[0];
    const faceIdxB = edge.faces[1];
    const faceA = body.mesh.faces[faceIdxA];
    const faceB = body.mesh.faces[faceIdxB];
    const mid: Vec3 = edge.nativeFilletRim
      ? [edge.nativeFilletRim.midpoint[0], edge.nativeFilletRim.midpoint[1], edge.nativeFilletRim.midpoint[2]]
      : [(edge.a[0] + edge.b[0]) / 2, (edge.a[1] + edge.b[1]) / 2, (edge.a[2] + edge.b[2]) / 2];

    const out: SmartDirectHandleSpec[] = [];

    // 2A. Inward Bisector Handle -> Instant Fillet (or Chamfer via mode toggle / Shift-drag)
    const edgeSelection: Selection = { faces: [], edges: [pick], bodies: [] };
    const edgeCtx: Ctx = { ...ctx, selection: edgeSelection };
    const filletOk = canCommandRun(FILLET_CMD, edgeCtx, { cacheTag: 'gizmo-fillet', valueOverrides: FILLET_PROBE_OVERRIDES });
    const chamferOk = canCommandRun(CHAMFER_CMD, edgeCtx, { cacheTag: 'gizmo-chamfer', valueOverrides: CHAMFER_PROBE_OVERRIDES });

    let bisector: Vec3 | null = null;
    if (edge.nativeFilletRim) {
      bisector = unitVec(edge.nativeFilletRim.direction);
    }
    if (!bisector && faceA && faceB) {
      const nA = faceNormal(faceA);
      const nB = faceNormal(faceB);
      if (nA && nB && Math.abs(dot3(nA, nB)) < PLANAR_DOT_LIMIT) {
        bisector = unitVec([-(nA[0] + nB[0]), -(nA[1] + nB[1]), -(nA[2] + nB[2])]);
      }
    }
    if (bisector && (filletOk || chamferOk)) {
      const wantChamfer = edgePrimaryMode === 'chamfer' ? chamferOk : !filletOk;
      const shiftToChamfer = !wantChamfer && chamferOk;
      out.push(Object.freeze({
        id: 'smart:edge-fillet',
        kind: wantChamfer ? 'edge-chamfer' : 'edge-fillet',
        commandId: wantChamfer ? 'chamfer' : 'fillet',
        ...(shiftToChamfer ? { shiftCommandId: 'chamfer' as const } : {}),
        valueKey: wantChamfer ? 'distance' : 'radius',
        at: mid,
        dir: bisector,
        label: wantChamfer ? tr('smartDirect.label.chamferEdge') : tr('smartDirect.label.filletEdge'),
        initialValue: 0,
        min: 0,
        step: 0.5,
        unit: 'mm',
        accent: 'fillet',
        targetSelection: edgeSelection,
        hint: wantChamfer
          ? tr('smartDirect.hint.chamferEdge')
          : shiftToChamfer
            ? tr('smartDirect.hint.filletEdgeShiftChamfer')
            : tr('smartDirect.hint.filletEdge'),
      }));
    }

    // 2B. Face-Slide Handle on straight edges between two non-coplanar planar faces (ONLY if offset-face qualifies!)
    if (edge.straight && faceA && faceB && isPlanarFace(faceA) && isPlanarFace(faceB)) {
      const nA = faceNormal(faceA);
      const nB = faceNormal(faceB);
      if (nA && nB && Math.abs(dot3(nA, nB)) < PLANAR_DOT_LIMIT) {
        const preferB = Math.abs(nA[2]) >= Math.abs(nB[2]);
        const candidates: readonly (readonly [number, Vec3])[] = preferB
          ? [[faceIdxB, nB], [faceIdxA, nA]]
          : [[faceIdxA, nA], [faceIdxB, nB]];
        for (const [slideIdx, slideDir] of candidates) {
          const slideSel: Selection = { faces: [{ body: pick.body, face: slideIdx }], edges: [], bodies: [] };
          if (!canOffsetFace({ ...ctx, selection: slideSel })) continue;
          out.push(Object.freeze({
            id: 'smart:edge-slide-face',
            kind: 'edge-slide-face',
            commandId: 'offset-face',
            valueKey: 'd',
            at: mid,
            dir: slideDir,
            label: tr('smartDirect.label.slideAdjacentFace'),
            initialValue: 0,
            step: 0.5,
            unit: 'mm',
            accent: 'slide',
            targetSelection: slideSel,
            hint: tr('smartDirect.hint.slideAdjacentFace'),
          }));
          break;
        }
      }
    }

    return out.length > 0 ? Object.freeze(out) : EMPTY_SPECS;
  }

  return EMPTY_SPECS;
}

/** Formats the live 3D drag chip readout for a Smart Direct handle in the active Studio locale (#336). */
export function formatSmartDirectDragLabel(
  spec: Pick<SmartDirectHandleSpec, 'kind' | 'commandId' | 'baseRadius' | 'isBore'>,
  v: number,
  locale: StudioLocale = loadStudioLocale(),
): string {
  const rounded = Math.round(v * 100) / 100;
  if (spec.kind === 'cylinder-resize') {
    const radius = spec.commandId === 'offset-face' && spec.baseRadius !== undefined
      ? Math.max(0.25, Math.round((spec.isBore ? spec.baseRadius - v : spec.baseRadius + v) * 100) / 100)
      : rounded;
    const dia = Math.round(radius * 200) / 100;
    return `R ${radius} mm (Ø ${dia})`;
  }
  if (spec.kind === 'fillet-radius') {
    const radius = spec.baseRadius !== undefined
      ? Math.max(0.25, Math.round((spec.baseRadius + v) * 100) / 100)
      : rounded;
    return `R ${radius} mm`;
  }
  if (spec.kind === 'revolve-angle') {
    return `${rounded > 0 ? '+' : ''}${rounded}°`;
  }
  if (spec.kind === 'sweep-resize') {
    if (spec.baseRadius !== undefined) {
      const radius = Math.max(0.25, Math.round((spec.baseRadius + v) * 100) / 100);
      const dia = Math.round(radius * 200) / 100;
      return `R ${radius} mm (Ø ${dia})`;
    }
    return `${rounded > 0 ? '+' : ''}${rounded} mm`;
  }
  if (spec.kind === 'face-extrude') {
    if (Math.abs(rounded) < 1e-4) return '0 mm';
    return rounded > 0
      ? studioT(locale, 'smartDirect.drag.join', { mm: rounded })
      : studioT(locale, 'smartDirect.drag.cut', { mm: Math.abs(rounded) });
  }
  if (spec.kind === 'edge-fillet') return `R ${rounded} mm`;
  if (spec.kind === 'edge-chamfer') return `C ${rounded} mm`;
  return `${rounded > 0 ? '+' : ''}${rounded} mm`;
}
