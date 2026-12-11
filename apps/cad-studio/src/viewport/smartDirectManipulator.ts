import type { Vec3 } from '@barocss/cad-model/engine';
import type { Ctx, Selection } from '@barocss/cad-model/app';

export type SmartDirectActionKind =
  | 'face-push-pull'
  | 'cylinder-resize'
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

export interface SmartDirectHandleSpec {
  readonly id: string;
  readonly kind: SmartDirectActionKind;
  readonly commandId: SmartDirectCommandId;
  readonly shiftCommandId?: 'extrude' | 'chamfer';
  readonly valueKey: 'd' | 'radius' | 'distance';
  readonly at: Vec3;
  readonly dir: Vec3;
  readonly label: string;
  readonly initialValue: number;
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
  readonly valueKey: 'd' | 'radius' | 'distance';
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
  resolveHandles(ctx: Ctx, edgePrimaryMode?: SmartEdgePrimaryMode): readonly SmartDirectHandleSpec[];
  resolveCommandPatch(
    spec: SmartDirectHandleSpec,
    dragValue: number,
    options?: { readonly shiftKey?: boolean; readonly done?: boolean },
  ): DirectManipulationCommandPatch;
}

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
    const valueKey: 'd' | 'radius' | 'distance' = commandId === 'chamfer'
      ? 'distance'
      : commandId === 'extrude'
        ? 'd'
        : spec.valueKey;
    const isPositiveOnly = commandId === 'fillet' || commandId === 'chamfer' || commandId === 'transform-face';
    const value = isPositiveOnly ? Math.max(spec.min ?? MIN_POSITIVE_MM, dragValue) : dragValue;
    const isNoOp = Boolean(options?.done) && !isPositiveOnly && Math.abs(value - spec.initialValue) < 1e-6;
    const valuesPatch: Readonly<Record<string, number | string>> = commandId === 'transform-face'
      ? Object.freeze({ mode: 'resize-cylinder', radius: value })
      : Object.freeze({ [valueKey]: value });
    return Object.freeze({
      commandId,
      targetSelection: spec.targetSelection,
      valueKey,
      value,
      valuesPatch,
      isNoOp,
    });
  },
});

const EMPTY_SPECS: readonly SmartDirectHandleSpec[] = Object.freeze([]);
const PLANAR_DOT_LIMIT = 0.96; // Ignore coplanar/tangent faces when picking bisector / slide face
const MIN_POSITIVE_MM = 0.25;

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

function isPlanarFace(face: { kind: string; facet?: true; exact?: { kind: string } } | undefined): boolean {
  if (!face || face.facet) return false;
  return face.exact?.kind === 'plane' || face.kind === 'plane';
}

function faceNormal(face: { normal: Vec3; exact?: { kind: 'plane'; n: Vec3 } | { kind: 'cylinder' } }): Vec3 | null {
  const raw = face.exact?.kind === 'plane' ? face.exact.n : face.normal;
  return unitVec(raw);
}

/**
 * Resolve unified Face + Edge Smart Direct Manipulation handles for an idle 3D selection:
 * - Single Planar Face -> Normal Push/Pull (`offset-face`; Shift-drag launches `extrude`)
 * - Single Cylindrical Face -> Radial Resize (`transform-face` `resize-cylinder`)
 * - Single 3D Edge -> Inward Bisector (`fillet`; Shift-drag or Chamfer mode launches `chamfer`)
 *   + Opposing Adjacent Planar Face Slide (`offset-face` along adjacent face normal)
 */
export function resolveSmartDirectHandles(
  ctx: Ctx,
  edgePrimaryMode: SmartEdgePrimaryMode = 'fillet',
): readonly SmartDirectHandleSpec[] {
  const { selection, bodies } = ctx;
  if (selection.bodies.length > 0 || selection.sketches?.length || selection.vertices?.length) {
    return EMPTY_SPECS;
  }

  // Case 1: Single 3D Face Selected (Planar Push/Pull OR Cylindrical Hole/Boss Resize)
  if (selection.faces.length === 1 && selection.edges.length === 0) {
    const pick = selection.faces[0];
    const body = bodies[pick.body];
    const face = body?.mesh.faces[pick.face];
    if (!body || !face || face.facet || body.topology?.kind === 'sheet') return EMPTY_SPECS;

    // 1A. Cylindrical Face -> Radial Resize Handle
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
      return Object.freeze([
        Object.freeze({
          id: 'smart:cylinder-resize',
          kind: 'cylinder-resize',
          commandId: 'transform-face',
          valueKey: 'radius',
          at: anchor,
          dir: radial,
          label: isBore ? 'Resize Bore Radius' : 'Resize Cylinder Radius',
          initialValue: r,
          min: MIN_POSITIVE_MM,
          step: 0.5,
          unit: 'mm',
          accent: 'direct',
          targetSelection: { faces: [pick], edges: [], bodies: [] },
          hint: 'Drag to resize radius live · Click to type exact radius',
        }),
      ]);
    }

    // 1B. Planar Face -> Normal Push/Pull Handle (+ Shift-drag Extrude)
    if (isPlanarFace(face)) {
      const normal = faceNormal(face);
      if (!normal) return EMPTY_SPECS;
      const at: Vec3 = [face.centroid[0], face.centroid[1], face.centroid[2]];
      return Object.freeze([
        Object.freeze({
          id: 'smart:face-push-pull',
          kind: 'face-push-pull',
          commandId: 'offset-face',
          shiftCommandId: 'extrude',
          valueKey: 'd',
          at,
          dir: normal,
          label: 'Push / Pull Face',
          initialValue: 0,
          step: 0.5,
          unit: 'mm',
          accent: 'direct',
          targetSelection: { faces: [pick], edges: [], bodies: [] },
          hint: 'Drag to Push / Pull face · Hold Shift + drag to Extrude',
        }),
      ]);
    }

    return EMPTY_SPECS;
  }

  // Case 2: Single 3D Edge Selected (Bisector Fillet/Chamfer + Adjacent Planar Face Slide)
  if (selection.edges.length === 1 && selection.faces.length === 0) {
    const pick = selection.edges[0];
    const body = bodies[pick.body];
    const edge = body?.mesh.edges[pick.edge];
    if (!body || !edge || edge.boundary || body.topology?.kind === 'sheet') return EMPTY_SPECS;

    const faceIdxA = edge.faces[0];
    const faceIdxB = edge.faces[1];
    const faceA = body.mesh.faces[faceIdxA];
    const faceB = body.mesh.faces[faceIdxB];
    const mid: Vec3 = edge.nativeFilletRim
      ? [edge.nativeFilletRim.midpoint[0], edge.nativeFilletRim.midpoint[1], edge.nativeFilletRim.midpoint[2]]
      : [(edge.a[0] + edge.b[0]) / 2, (edge.a[1] + edge.b[1]) / 2, (edge.a[2] + edge.b[2]) / 2];

    const out: SmartDirectHandleSpec[] = [];

    // 2A. Inward Bisector Handle -> Instant Fillet (or Chamfer via mode toggle / Shift-drag)
    let bisector: Vec3 | null = null;
    if (edge.nativeFilletRim) {
      bisector = unitVec(edge.nativeFilletRim.direction);
    }
    if (!bisector && faceA && faceB) {
      const nA = faceNormal(faceA);
      const nB = faceNormal(faceB);
      if (nA && nB && Math.abs(dot3(nA, nB)) < PLANAR_DOT_LIMIT) {
        // Inward bisector points into the solid between the two adjacent faces
        bisector = unitVec([-(nA[0] + nB[0]), -(nA[1] + nB[1]), -(nA[2] + nB[2])]);
      }
    }
    if (bisector) {
      const isChamfer = edgePrimaryMode === 'chamfer';
      out.push(Object.freeze({
        id: 'smart:edge-fillet',
        kind: isChamfer ? 'edge-chamfer' : 'edge-fillet',
        commandId: isChamfer ? 'chamfer' : 'fillet',
        shiftCommandId: isChamfer ? undefined : 'chamfer',
        valueKey: isChamfer ? 'distance' : 'radius',
        at: mid,
        dir: bisector,
        label: isChamfer ? 'Chamfer Edge' : 'Fillet Edge',
        initialValue: 0,
        min: MIN_POSITIVE_MM,
        step: 0.5,
        unit: 'mm',
        accent: 'fillet',
        targetSelection: { faces: [], edges: [pick], bodies: [] },
        hint: isChamfer
          ? 'Drag inward to Chamfer edge'
          : 'Drag inward to Fillet · Hold Shift + drag to Chamfer',
      }));
    }

    // 2B. Face-Slide Handle(s) on straight edges between two non-coplanar planar faces
    if (edge.straight && faceA && faceB && isPlanarFace(faceA) && isPlanarFace(faceB)) {
      const nA = faceNormal(faceA);
      const nB = faceNormal(faceB);
      if (nA && nB && Math.abs(dot3(nA, nB)) < PLANAR_DOT_LIMIT) {
        // Pick the better-aligned side face to slide (prefer vertical wall when paired with a horizontal cap, else faceB)
        const preferB = Math.abs(nA[2]) >= Math.abs(nB[2]);
        const slideIdx = preferB ? faceIdxB : faceIdxA;
        const slideDir = preferB ? nB : nA;
        out.push(Object.freeze({
          id: 'smart:edge-slide-face',
          kind: 'edge-slide-face',
          commandId: 'offset-face',
          valueKey: 'd',
          at: mid,
          dir: slideDir,
          label: 'Slide Adjacent Face',
          initialValue: 0,
          step: 0.5,
          unit: 'mm',
          accent: 'slide',
          targetSelection: { faces: [{ body: pick.body, face: slideIdx }], edges: [], bodies: [] },
          hint: 'Drag along face to slide opposing wall directly',
        }));
      }
    }

    return out.length > 0 ? Object.freeze(out) : EMPTY_SPECS;
  }

  return EMPTY_SPECS;
}
