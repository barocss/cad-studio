import { refOf, type Ctx } from '@barocss/cad-model/app';
import { faceProfile } from '@barocss/cad-model/app/faceProfile';
import {
  bodyNodeOf,
  featureId,
  prefixDoc,
  type BodyRef,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import {
  constructionPlaneIndices,
  evaluateConstructionPlaneNode,
  evaluateDoc,
  partBreps,
  toPartDocument,
  type BodyResult,
} from '@barocss/cad-model/engine';
import { bindPocketFloor, canBindPocketFloor, type PocketFloorBinding } from '@barocss/cad-model/engine/pocketFloor';
import {
  orderedVertexPlane,
  planeOfDisplayFace,
  sketchShapes,
  standardPlane,
  xyPlane,
  type Make,
  type PlaneKind,
  type SketchAnchor,
  type SketchPlane,
  type SketchState,
} from '@barocss/cad-model/sketch';
import { currentNativePlanePick } from '../app/midpointSketch';
import { sketchRegion } from '../app/sketchControls';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { currentNativeVertexPoints } from '../viewport/vertexPick';
import { constructionPlaneEditTargetIndex } from '../viewport/gizmos/historyEditGizmo';
import type { Command } from '@barocss/cad-model/app';

function refuse(title: string, hint: string) {
  return { ok: false as const, notice: { title, hint, detail: '' } };
}

/** Check explicit vertex picks before the command closes other tools. */
export function resolveSketchLaunchVertices(doc: StudioDoc, { selection, bodies }: Ctx, nativeVertexReady: boolean) {
  const picks = selection.vertices;
  if (!picks?.length) return { ok: true as const, plane: null };
  const mixedBodies = picks.length === 3 && picks.some(pick => pick.body !== picks[0].body);
  const points = nativeVertexReady && !selection.faces.length && !selection.edges.length && !selection.bodies.length
    && !selection.sketches?.length ? currentNativeVertexPoints(doc, bodies, picks) : null;
  const plane = points ? orderedVertexPlane(points) : null;
  if (plane) return { ok: true as const, plane };
  const locale = loadStudioLocale();
  const hint = mixedBodies
    ? studioT(locale, 'sketch.launch.mixedBodiesHint')
    : points
      ? studioT(locale, 'sketch.launch.collinearHint')
      : studioT(locale, 'sketch.launch.threeVerticesHint');
  return refuse(studioT(locale, 'sketch.launch.planeNotSetTitle'), hint);
}

export const ORIGIN_DATUM_PLANES: readonly {
  readonly id: PlaneKind;
  readonly label: string;
  readonly shortcut: '1' | '2' | '3';
}[] = Object.freeze([
  { id: 'xy', label: 'XY', shortcut: '1' },
  { id: 'xz', label: 'XZ', shortcut: '2' },
  { id: 'yz', label: 'YZ', shortcut: '3' },
]);

/**
 * Returns true only when an empty sketch on the default unanchored XY plane may auto-snap to a
 * hovered/clicked solid planar face. Explicitly chosen construction/angled planes (`Plane at angle`),
 * datum planes (`XZ` / `YZ`), 3-vertex planes, picked faces, or offset/tilted planes stay locked (#1497).
 */
export function canAutoSnapSketchFacePlane(sk: SketchState | null | undefined): boolean {
  if (!sk || sk.shape || (sk.done?.length ?? 0) > 0 || sk.editNode !== undefined) return false;
  const anchor = sk.anchor;
  if (anchor) {
    if (anchor.kind !== 'xy') return false;
    const offset = anchor.offset ?? 0;
    const angle = anchor.angle ?? 0;
    if (!Number.isFinite(offset) || Math.abs(offset) > 1e-6) return false;
    if (!Number.isFinite(angle) || Math.abs(angle) > 1e-6) return false;
  }
  const n = sk.plane.normal;
  const o = sk.plane.origin;
  if (
    !Number.isFinite(n[0]) || !Number.isFinite(n[1]) || !Number.isFinite(n[2]) ||
    !Number.isFinite(o[0]) || !Number.isFinite(o[1]) || !Number.isFinite(o[2])
  ) {
    return false;
  }
  if (Math.abs(n[0]) > 1e-4 || Math.abs(n[1]) > 1e-4 || Math.abs(Math.abs(n[2]) - 1) > 1e-4) return false;
  if (Math.abs(o[2]) > 1e-4) return false;
  return true;
}

/**
 * Returns true when `New Sketch` was launched with no pre-selected planar face, 3-point vertex plane,
 * or construction plane so Studio can present the 1-click `XY / XZ / YZ` in-viewport datum plane picker (Overhaul #6).
 */
export function shouldOfferSketchPlanePicker(input: {
  readonly command: string;
  readonly ctx: Pick<Ctx, 'selection'>;
  readonly hasPlacedSelection: boolean;
  readonly vertexPlane?: SketchPlane | null;
  readonly constructionPlaneRef?: number | null;
  readonly datumPlane?: PlaneKind | null;
}): boolean {
  if (input.command !== 'sketch') return false;
  if (input.hasPlacedSelection) return false;
  if (input.ctx.selection.faces.length > 0) return false;
  if (input.vertexPlane) return false;
  if (input.constructionPlaneRef !== null && input.constructionPlaneRef !== undefined) return false;
  if (input.datumPlane) return false;
  return true;
}

interface SketchLaunch {
  command: string;
  doc: StudioDoc;
  ctx: Ctx;
  hasPlacedSelection: boolean;
  vertexPlane?: SketchPlane | null;
  constructionPlaneRef?: number | null;
  datumPlane?: PlaneKind | null;
}

/**
 * Resolves the active pre-selected construction plane node index (`plane-along-path`, `offset-plane`,
 * `tangent-plane`, `plane-at-angle`, `three-point-plane`, `midplane`) from either the open History
 * editor (`editNode`) or an active `edit` command (`withOffsetPlaneEditHandles`) (#1687).
 */
export function resolveActiveConstructionPlaneRef(
  doc: Pick<StudioDoc, 'nodes'>,
  editNode: number | null | undefined,
  activeCmd?: Command | null,
): number | null {
  const candidates: (number | null | undefined)[] = [
    editNode,
    constructionPlaneEditTargetIndex(activeCmd),
  ];
  const validPlanes = constructionPlaneIndices(doc.nodes);
  for (const idx of candidates) {
    if (typeof idx === 'number' && Number.isInteger(idx) && validPlanes.includes(idx) && !doc.nodes[idx]?.suppressed) {
      return idx;
    }
  }
  return null;
}

function resolveLaunchConstructionPlane(doc: StudioDoc, planeRef: number | null | undefined): { planeRef: number; plane: SketchPlane } | null {
  if (planeRef === null || planeRef === undefined) return null;
  const node = doc.nodes[planeRef];
  if (!node || !constructionPlaneIndices(doc.nodes).includes(planeRef) || node.suppressed) return null;
  try {
    let brepMap: Map<string, ReturnType<typeof partBreps>[number]['brep']> | undefined;
    try {
      const items = partBreps(prefixDoc(doc, planeRef));
      if (items.length) {
        brepMap = new Map();
        for (const item of items) {
          const ref = bodyNodeOf(doc.nodes, item.key);
          const feature = ref ? featureId(doc.nodes, ref.node) : item.key;
          const outId = ref?.side === 'negative' ? `${feature}/0`
            : ref?.side === 'positive' ? `${feature}/1`
              : ref?.side.startsWith('part') ? `${feature}/${ref.side.slice(4)}`
                : feature;
          brepMap.set(outId, item.brep);
          brepMap.set(feature, item.brep);
        }
      }
    } catch {
      // Datum-based construction planes do not need upstream B-reps.
    }
    const evaluated = evaluateConstructionPlaneNode(doc, planeRef, undefined, brepMap).plane;
    return {
      planeRef,
      plane: {
        origin: [...evaluated.origin],
        normal: [...evaluated.normal],
        xAxis: [...evaluated.xAxis],
      },
    };
  } catch {
    return null;
  }
}

/** Prepare the starting sketch and the bounds used to frame its plane. */
export function prepareSketchLaunch({ command, doc, ctx, hasPlacedSelection, vertexPlane, constructionPlaneRef, datumPlane }: SketchLaunch) {
  const { bodies, selection } = ctx;
  const locale = loadStudioLocale();
  if (hasPlacedSelection && !selection.faces.length) {
    return refuse(
      studioT(locale, 'sketch.launch.placedFaceTitle'),
      studioT(locale, 'sketch.launch.placedFaceHint'),
    );
  }
  const pick = selection.faces[0], face = pick && bodies[pick.body]?.mesh.faces[pick.face];
  const cp = !vertexPlane && !face && !datumPlane ? resolveLaunchConstructionPlane(doc, constructionPlaneRef) : null;
  const fallbackKind: PlaneKind = datumPlane ?? 'xy';
  const plane = vertexPlane ?? (face ? planeOfDisplayFace(face) : cp ? cp.plane : datumPlane ? standardPlane(datumPlane) : xyPlane());
  if (!plane) {
    return refuse(
      studioT(locale, 'sketch.launch.cantSketchFaceTitle'),
      studioT(locale, 'sketch.launch.cantSketchFaceHint'),
    );
  }
  const pickBody = pick ? bodies[pick.body] : undefined;
  const base = face && pickBody ? refOf(pickBody) : null;
  const make: Make | undefined = command === 'revolve' ? 'revolve-y' : command === 'pipe' ? 'pipe' : command === 'loft' ? 'loft' : undefined;
  const profile = face && pickBody ? faceProfile(pickBody.mesh, pick.face) : null;
  const outline = profile ? (({ shape, done }) => [...(shape ? [shape] : []), ...done])(sketchShapes(profile)) : undefined;
  const canLinkFace = face && base?.side === 'solid' && !doc.instances?.length;
  const straightOutline = face?.nativeInsetOutline && profile?.profile === 'loop' && !profile.holes?.length
    && profile.segments.length >= 3 && profile.segments.every(segment => segment.kind === 'line');
  const linkSource = canLinkFace && base && straightOutline && face.nativePlaneName
    ? { kind: 'planar-face-outline-inset' as const, version: 1 as const, source: base, sourceFeature: featureId(doc.nodes, base.node), face: face.nativePlaneName } : undefined;
  const linkSourceHint = canLinkFace && !linkSource && outline?.length
    ? profile?.profile === 'loop' && profile.holes?.length ? 'Linked inset needs a face without holes.'
      : face.curvedBoundary ? 'Linked inset needs a straight outer boundary.'
      : 'Linked inset needs one native straight outline without holes.'
    : undefined;
  const nativeFloor = command === 'sketch' && pick && base && !doc.instances?.length && currentNativePlanePick(ctx, pick, doc);
  let pocketFloor: PocketFloorBinding | undefined;
  if (nativeFloor && base && canBindPocketFloor(doc, base, plane, nativeFloor.face.name)) {
    try {
      pocketFloor = bindPocketFloor(doc, base, plane, nativeFloor.face.name, toPartDocument(prefixDoc(doc, base.node + 1)).features);
    } catch {
      // An unsupported native floor remains an ordinary fixed face sketch.
    }
  }
  const anchor: SketchAnchor = vertexPlane ? { kind: 'vertices', offset: 0, vertexPlane }
    : face ? { kind: 'face', offset: 0, face: { plane, base, ...(outline?.length ? { outline } : {}),
      ...(linkSource ? { linkSource } : {}), ...(linkSourceHint ? { linkSourceHint } : {}), ...(pocketFloor ? { pocketFloor } : {}) } }
    : cp ? { kind: 'construction', offset: 0, planeRef: cp.planeRef, constructionPlane: cp.plane }
    : { kind: fallbackKind, offset: 0 };
  const sketch: SketchState = { plane, anchor, tool: make && make !== 'loft' ? 'circle' : 'rectangle', shape: null, base, ...(make ? { make } : {}) };
  const bounds = sketchRegion(base && pick ? [bodies[pick.body]] : bodies, plane);
  return { ok: true as const, sketch, bounds };
}

function sameVec3(a: readonly [number, number, number], b: readonly [number, number, number], tol: number): boolean {
  return Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol && Math.abs(a[2] - b[2]) <= tol;
}

/** Recover a face-hosted sketch's host face outline when reopening via Edit sketch so FACE projection stays available. */
export function resolveReopenedFaceOutline(
  sourceDoc: StudioDoc,
  sketchIndex: number,
  hostRef: BodyRef,
  plane: SketchPlane,
  currentBodies: readonly BodyResult[],
) {
  const matchesHost = (body: BodyResult) => body.ref?.node === hostRef.node && body.ref?.side === hostRef.side;
  let hostBody = currentBodies.find(matchesHost);
  if (!hostBody && sketchIndex > 0) {
    try {
      const prior = evaluateDoc(prefixDoc(sourceDoc, sketchIndex), 0);
      if (prior.ok) hostBody = prior.bodies.find(matchesHost);
    } catch {
      return undefined;
    }
  }
  if (!hostBody) return undefined;
  let bestFace = -1;
  let bestArea = -1;
  for (let i = 0; i < hostBody.mesh.faces.length; i++) {
    const face = hostBody.mesh.faces[i];
    if (face.kind !== 'plane' && face.exact?.kind !== 'plane') continue;
    const facePlane = planeOfDisplayFace(face);
    if (!facePlane) continue;
    if (!sameVec3(facePlane.normal, plane.normal, 1e-4)) continue;
    if (!sameVec3(facePlane.xAxis, plane.xAxis, 1e-4)) continue;
    if (!sameVec3(facePlane.origin, plane.origin, 1e-2)) continue;
    if (face.area > bestArea) {
      bestArea = face.area;
      bestFace = i;
    }
  }
  if (bestFace < 0) return undefined;
  const profile = faceProfile(hostBody.mesh, bestFace);
  if (!profile) return undefined;
  const outline = (({ shape, done }) => [...(shape ? [shape] : []), ...done])(sketchShapes(profile));
  return outline.length ? outline : undefined;
}
