/**
 * Direct `Hole` placement & History editing on cylindrical, conical, and spherical B-Rep faces
 * via auto-generated associative `tangent-plane` bindings (#1193).
 */
import {
  evaluateTangentPlane,
  extractCurvedSurfaceCarrier,
  type Brep,
  type CurvedSurfaceCarrier,
  type Point,
} from '@barocss/cad';
import {
  editFields,
  type Command,
  type Ctx,
  type EditField,
  type Field,
  type HandleSpec,
  type Values,
} from '@barocss/cad-model/app';
import {
  bodyNodeOf,
  dimNumber,
  featureId,
  featureLabel,
  prefixDoc,
  type Dim,
  type DocPlane,
  type ModelNode,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import {
  evaluateConstructionPlaneNode,
  partBreps,
  type BodyResult,
  type DisplayFace,
  type DisplayMesh,
  type Vec3,
} from '@barocss/cad-model/engine';

export interface CurvedHoleSupport {
  readonly bodyIndex: number;
  readonly faceIndex: number;
  readonly body: BodyResult;
  readonly face: DisplayFace;
  readonly faceNames: readonly string[];
  readonly carrier: CurvedSurfaceCarrier;
  readonly associativeReady: boolean;
  readonly initial: {
    readonly angleDeg: number;
    readonly elevationDeg: number;
    readonly x: number;
    readonly y: number;
  };
}

export interface EvaluatedCurvedHoleFrame {
  readonly plane: DocPlane;
  readonly uAxis: Vec3;
  readonly vAxis: Vec3;
  readonly normal: Vec3;
  readonly origin: Vec3;
  readonly angleDeg: number;
  readonly elevationDeg: number;
}

const EPS = 1e-9;
const RAD2DEG = 180 / Math.PI;
const DEG2RAD = Math.PI / 180;

const brepMapCache = new WeakMap<StudioDoc, ReadonlyMap<string, Brep>>();
const prefixBrepCache = new WeakMap<StudioDoc, Map<number, Map<string, Brep>>>();

function isFiniteVec3(v: readonly number[] | null | undefined): v is Vec3 {
  return (
    Array.isArray(v) &&
    v.length === 3 &&
    Number.isFinite(v[0]) &&
    Number.isFinite(v[1]) &&
    Number.isFinite(v[2])
  );
}

function dot(a: readonly number[], b: readonly number[]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: readonly number[], b: readonly number[]): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function sub(a: readonly number[], b: readonly number[]): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function add(a: readonly number[], b: readonly number[]): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function scale(a: readonly number[], s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

function norm(a: readonly number[]): number {
  return Math.hypot(a[0], a[1], a[2]);
}

function normalize(a: readonly number[]): Vec3 | null {
  const len = norm(a);
  if (!Number.isFinite(len) || len <= EPS) return null;
  return [a[0] / len, a[1] / len, a[2] / len];
}

function r4(v: number): number {
  return Math.round(v * 1e4) / 1e4;
}

function nativeFaceNamesOf(face: DisplayFace): string[] {
  return [...new Set(face.name.split('+').map(s => s.trim()).filter(Boolean))];
}

function getBrepMap(doc: StudioDoc): ReadonlyMap<string, Brep> {
  const cached = brepMapCache.get(doc);
  if (cached) return cached;
  const map = new Map<string, Brep>();
  try {
    for (const item of partBreps(doc)) {
      map.set(item.key, item.brep);
      const ref = bodyNodeOf(doc.nodes, item.key);
      if (ref) {
        const fid = featureId(doc.nodes, ref.node);
        map.set(fid, item.brep);
      }
    }
  } catch {
    // Non-B-Rep or synthetic mesh context.
  }
  brepMapCache.set(doc, map);
  return map;
}

function inferCarrierFromDisplayMesh(mesh: DisplayMesh, face: DisplayFace): CurvedSurfaceCarrier | null {
  if (face.kind !== 'curved' || face.facet || face.exact?.kind === 'plane') return null;

  const verts: Vec3[] = [];
  const vertNormals: Vec3[] = [];
  const vertCount = Math.min(mesh.faceOfVertex.length, Math.floor(mesh.positions.length / 3));
  for (let vi = 0; vi < vertCount; vi++) {
    if (mesh.faceOfVertex[vi] !== face.index) continue;
    verts.push([
      mesh.positions[vi * 3],
      mesh.positions[vi * 3 + 1],
      mesh.positions[vi * 3 + 2],
    ]);
    if (mesh.normals.length >= (vi + 1) * 3) {
      vertNormals.push([
        mesh.normals[vi * 3],
        mesh.normals[vi * 3 + 1],
        mesh.normals[vi * 3 + 2],
      ]);
    }
  }

  if (face.exact?.kind === 'cylinder') {
    const axis = normalize(face.exact.a);
    if (!axis || !(face.exact.r > EPS)) return null;
    const origin: Point = [face.exact.c[0], face.exact.c[1], face.exact.c[2]];
    let sMin = Infinity;
    let sMax = -Infinity;
    for (const p of verts) {
      const s = dot(sub(p, origin), axis);
      if (s < sMin) sMin = s;
      if (s > sMax) sMax = s;
    }
    const sMid = Number.isFinite(sMin) && Number.isFinite(sMax)
      ? 0.5 * (sMin + sMax)
      : dot(sub(face.centroid, origin), axis);
    let outward: 1 | -1 = 1;
    if (verts.length > 0 && vertNormals.length === verts.length) {
      let radialDotSum = 0;
      for (let i = 0; i < verts.length; i++) {
        const rel = sub(verts[i], origin);
        const rad = sub(rel, scale(axis, dot(rel, axis)));
        radialDotSum += dot(rad, vertNormals[i]);
      }
      if (radialDotSum < -EPS) outward = -1;
    }
    return {
      kind: 'cylinder',
      origin,
      axis,
      radius: face.exact.r,
      outward,
      sMid,
    };
  }

  if (face.radius !== undefined && Number.isFinite(face.radius) && face.radius > EPS && verts.length >= 6 && vertNormals.length === verts.length) {
    for (const sign of [1, -1] as const) {
      let cx = 0;
      let cy = 0;
      let cz = 0;
      let count = 0;
      for (let i = 0; i < verts.length; i++) {
        const nUnit = normalize(vertNormals[i]);
        if (!nUnit) continue;
        cx += verts[i][0] - sign * face.radius * nUnit[0];
        cy += verts[i][1] - sign * face.radius * nUnit[1];
        cz += verts[i][2] - sign * face.radius * nUnit[2];
        count++;
      }
      if (count < 3) continue;
      const center: Point = [cx / count, cy / count, cz / count];
      let maxResidual = 0;
      for (const p of verts) {
        const err = Math.abs(norm(sub(p, center)) - face.radius);
        if (err > maxResidual) maxResidual = err;
      }
      if (maxResidual <= Math.max(0.15, face.radius * 0.03)) {
        return {
          kind: 'sphere',
          center,
          radius: face.radius,
          outward: sign,
        };
      }
    }
  }

  return null;
}

/**
 * Projects a 3D pick point (or face normal fallback) onto `carrier` and returns initial
 * `(angleDeg, elevationDeg, x, y)` matching `@barocss/cad` `evaluateTangentPlane`.
 */
export function projectPointToCurvedHoleValues(
  carrier: CurvedSurfaceCarrier,
  pickPoint: readonly number[] | null | undefined,
  faceFallbackNormal?: readonly number[],
  snapStep = 0,
): { readonly angleDeg: number; readonly elevationDeg: number; readonly x: number; readonly y: number } {
  const snapCoord = (val: number): number =>
    snapStep > 0 && Number.isFinite(snapStep) ? Math.round(val / snapStep) * snapStep : r4(val);

  if (carrier.kind === 'cylinder') {
    const { origin: c, axis: a, radius: r, sMid } = carrier;
    let angleRad = 0;
    let surfacePt: Point | null = null;
    if (isFiniteVec3(pickPoint)) {
      const rel = sub(pickPoint, c);
      const sPick = dot(rel, a);
      const rad = sub(rel, scale(a, sPick));
      const rUnit = normalize(rad);
      if (rUnit) {
        surfacePt = add(add(c, scale(a, sPick)), scale(rUnit, r));
        angleRad = evaluateTangentPlane(carrier, { referencePoint: surfacePt }).angle;
      }
    }
    if (!surfacePt && isFiniteVec3(faceFallbackNormal)) {
      const rad = sub(faceFallbackNormal, scale(a, dot(faceFallbackNormal, a)));
      const rUnit = normalize(rad);
      if (rUnit) {
        const hintPt = add(add(c, scale(a, sMid)), scale(rUnit, r));
        angleRad = evaluateTangentPlane(carrier, { referencePoint: hintPt }).angle;
      }
    }
    const angleDeg = r4(angleRad * RAD2DEG);
    const evaluated = evaluateTangentPlane(carrier, { angle: angleDeg * DEG2RAD });
    const uAxis = evaluated.plane.xAxis;
    const vAxis = cross(evaluated.plane.normal, uAxis);
    if (!surfacePt) return { angleDeg, elevationDeg: 0, x: 0, y: 0 };
    const delta = sub(surfacePt, evaluated.plane.origin);
    return {
      angleDeg,
      elevationDeg: 0,
      x: 0,
      y: snapCoord(dot(delta, vAxis)),
    };
  }

  if (carrier.kind === 'cone') {
    const { origin: c, axis: a, radius: r0, halfAngle, sMid } = carrier;
    const ta = Math.tan(halfAngle);
    let angleRad = 0;
    let surfacePt: Point | null = null;
    if (isFiniteVec3(pickPoint)) {
      const rel = sub(pickPoint, c);
      const sPick = dot(rel, a);
      const rCone = Math.max(1e-3, r0 + sPick * ta);
      const rad = sub(rel, scale(a, sPick));
      const rUnit = normalize(rad);
      if (rUnit) {
        surfacePt = add(add(c, scale(a, sPick)), scale(rUnit, rCone));
        angleRad = evaluateTangentPlane(carrier, { referencePoint: surfacePt }).angle;
      }
    }
    if (!surfacePt && isFiniteVec3(faceFallbackNormal)) {
      const rad = sub(faceFallbackNormal, scale(a, dot(faceFallbackNormal, a)));
      const rUnit = normalize(rad);
      if (rUnit) {
        const rMid = Math.max(1e-3, r0 + sMid * ta);
        const hintPt = add(add(c, scale(a, sMid)), scale(rUnit, rMid));
        angleRad = evaluateTangentPlane(carrier, { referencePoint: hintPt }).angle;
      }
    }
    const angleDeg = r4(angleRad * RAD2DEG);
    const evaluated = evaluateTangentPlane(carrier, { angle: angleDeg * DEG2RAD });
    const uAxis = evaluated.plane.xAxis;
    const vAxis = cross(evaluated.plane.normal, uAxis);
    if (!surfacePt) return { angleDeg, elevationDeg: 0, x: 0, y: 0 };
    const delta = sub(surfacePt, evaluated.plane.origin);
    return {
      angleDeg,
      elevationDeg: 0,
      x: 0,
      y: snapCoord(dot(delta, vAxis)),
    };
  }

  // Sphere
  const { center } = carrier;
  let angleDeg = 0;
  let elevationDeg = 0;
  const candidate = isFiniteVec3(pickPoint)
    ? sub(pickPoint, center)
    : isFiniteVec3(faceFallbackNormal)
      ? ([faceFallbackNormal[0], faceFallbackNormal[1], faceFallbackNormal[2]] as Vec3)
      : null;
  const uUnit = candidate ? normalize(candidate) : null;
  if (uUnit) {
    elevationDeg = r4(Math.asin(Math.max(-1, Math.min(1, uUnit[2]))) * RAD2DEG);
    angleDeg = r4(Math.atan2(uUnit[1], uUnit[0]) * RAD2DEG);
  }
  return { angleDeg, elevationDeg, x: 0, y: 0 };
}

/**
 * Resolves analytic curved-face support (`cylinder` | `cone` | `sphere`) for the currently
 * selected single face in `ctx`, returning `null` for planar, sheet, facet, or unsupported faces.
 */
export function resolveCurvedFaceHoleSupport(ctx: Ctx): CurvedHoleSupport | null {
  if (ctx.selection.faces.length !== 1) return null;
  const sel = ctx.selection.faces[0];
  const body = ctx.bodies[sel.body];
  const face = body?.mesh.faces[sel.face];
  if (!body || !face || body.topology?.kind === 'sheet') return null;
  if (face.kind !== 'curved' || face.facet || face.exact?.kind === 'plane') return null;

  const faceNames = nativeFaceNamesOf(face);
  let carrier: CurvedSurfaceCarrier | null = null;
  let associativeReady = false;

  if (body.ref && faceNames.length > 0) {
    const brepMap = getBrepMap(ctx.doc);
    const fid = featureId(ctx.doc.nodes, body.ref.node);
    const brep = brepMap.get(body.key) ?? brepMap.get(fid);
    if (brep) {
      try {
        carrier = extractCurvedSurfaceCarrier(brep, faceNames);
        associativeReady = true;
      } catch {
        return null;
      }
    }
  }

  if (!carrier) {
    carrier = inferCarrierFromDisplayMesh(body.mesh, face);
  }
  if (!carrier) return null;

  const snapStep =
    ctx.pick && typeof ctx.holeSnapStep === 'number' && Number.isFinite(ctx.holeSnapStep) && ctx.holeSnapStep >= 0
      ? ctx.holeSnapStep
      : 0;
  const initial = projectPointToCurvedHoleValues(carrier, ctx.pick, face.normal, snapStep);

  return {
    bodyIndex: sel.body,
    faceIndex: sel.face,
    body,
    face,
    faceNames,
    carrier,
    associativeReady,
    initial,
  };
}

/** Evaluates the active orthonormal tangent `DocPlane` for `support` at `values`. */
export function evaluateCurvedHoleFrame(support: CurvedHoleSupport, values: Values): EvaluatedCurvedHoleFrame {
  const rawAngle = Number(values.angleDeg ?? support.initial.angleDeg);
  const angleDeg = Number.isFinite(rawAngle) ? rawAngle : support.initial.angleDeg;
  const rawElev = Number(values.elevationDeg ?? support.initial.elevationDeg);
  const elevationDeg =
    support.carrier.kind === 'sphere' && Number.isFinite(rawElev)
      ? Math.max(-90, Math.min(90, rawElev))
      : 0;

  const evaluated = evaluateTangentPlane(support.carrier, {
    angle: angleDeg * DEG2RAD,
    ...(support.carrier.kind === 'sphere' ? { elevation: elevationDeg * DEG2RAD } : {}),
  });
  const origin: Vec3 = [
    evaluated.plane.origin[0],
    evaluated.plane.origin[1],
    evaluated.plane.origin[2],
  ];
  const normal: Vec3 = [
    evaluated.plane.normal[0],
    evaluated.plane.normal[1],
    evaluated.plane.normal[2],
  ];
  const uAxis: Vec3 = [
    evaluated.plane.xAxis[0],
    evaluated.plane.xAxis[1],
    evaluated.plane.xAxis[2],
  ];
  const vAxis = cross(normal, uAxis);

  return {
    plane: { origin, normal, xAxis: uAxis },
    uAxis,
    vAxis,
    normal,
    origin,
    angleDeg,
    elevationDeg,
  };
}

/**
 * True when the active command or history edit targets a curved-face tangent-plane hole
 * (where planar AABB wall/corner island nudging does not apply).
 */
export function isCurvedTangentPlaneHoleContext(
  cmd: Pick<Command, 'id'>,
  ctx: Ctx,
  values: Values,
): boolean {
  if (cmd.id === 'hole') {
    const pick = ctx.selection.faces[0];
    const face = pick ? ctx.bodies[pick.body]?.mesh.faces[pick.face] : undefined;
    if (face && face.kind !== 'plane') return true;
  }
  if (cmd.id.startsWith('edit') && values.angleDeg !== undefined) {
    return true;
  }
  return false;
}

function replaceNodeAt(nodes: readonly ModelNode[], index: number, next: ModelNode): ModelNode[] {
  const copy = [...nodes];
  copy[index] = next;
  return copy;
}

function buildPrefixBrepMap(doc: StudioDoc, planeRef: number): Map<string, Brep> | undefined {
  const planeNode = doc.nodes[planeRef];
  const prefix = planeNode ? prefixDoc(doc, planeRef) : doc;
  const items = partBreps(prefix);
  if (!items.length) return undefined;
  const map = new Map<string, Brep>();
  for (const item of items) {
    const ref = bodyNodeOf(doc.nodes, item.key);
    const feature = ref ? featureId(doc.nodes, ref.node) : item.key;
    const outId = ref?.side === 'negative' ? `${feature}/0`
      : ref?.side === 'positive' ? `${feature}/1`
        : ref?.side.startsWith('part') ? `${feature}/${ref.side.slice(4)}`
          : feature;
    map.set(outId, item.brep);
    map.set(feature, item.brep);
  }
  return map;
}

function prefixUnchanged(a: StudioDoc, b: StudioDoc, count: number): boolean {
  if (a.parameters !== b.parameters || a.nodes.length < count || b.nodes.length < count) return false;
  for (let i = 0; i < count; i++) {
    if (a.nodes[i] !== b.nodes[i]) return false;
  }
  return true;
}

function resolveConstructionPlaneRefCached(
  doc: StudioDoc,
  planeRef: number,
  baseDocForCache?: StudioDoc,
): DocPlane | null {
  try {
    let brepsByFeatureId: Map<string, Brep> | undefined;
    const cacheAnchor = baseDocForCache && prefixUnchanged(baseDocForCache, doc, planeRef)
      ? baseDocForCache
      : doc;
    let perDoc = prefixBrepCache.get(cacheAnchor);
    if (perDoc?.has(planeRef)) {
      brepsByFeatureId = perDoc.get(planeRef);
    } else {
      try {
        brepsByFeatureId = buildPrefixBrepMap(cacheAnchor, planeRef);
        if (brepsByFeatureId) {
          if (!perDoc) {
            perDoc = new Map();
            prefixBrepCache.set(cacheAnchor, perDoc);
          }
          perDoc.set(planeRef, brepsByFeatureId);
        }
      } catch {
        // Datum or plane-ref construction planes do not require upstream B-reps.
      }
    }
    const resolved = evaluateConstructionPlaneNode(doc, planeRef, undefined, brepsByFeatureId).plane;
    return {
      origin: [...resolved.origin],
      normal: [...resolved.normal],
      xAxis: [...resolved.xAxis],
    };
  } catch {
    return null;
  }
}

/**
 * Augments `editFields` for `hole` nodes bound to a `tangent-plane` (`planeRef`) or custom `plane`
 * so History editing exposes `angleDeg`, `elevationDeg`, `Tangential offset` / `Axial offset` labels,
 * and `cbDia` / `cbDepth` counterbore fields against both pinned and upgraded SDK versions.
 */
export function augmentCurvedHoleEditFields(
  nodes: readonly ModelNode[],
  index: number,
  baseFields: readonly EditField[],
  params?: Readonly<Record<string, number>>,
): EditField[] {
  const node = nodes[index];
  if (!node || node.kind !== 'hole') return [...baseFields];
  if (node.plane === undefined && node.planeRef === undefined) return [...baseFields];

  const linkedPlaneIdx = node.planeRef;
  const linkedTangent =
    linkedPlaneIdx !== undefined && nodes[linkedPlaneIdx]?.kind === 'tangent-plane'
      ? (nodes[linkedPlaneIdx] as Extract<ModelNode, { kind: 'tangent-plane' }>)
      : undefined;

  const existingKeys = new Set(baseFields.map(f => f.key));
  const extraAngleFields: EditField[] = [];

  if (
    linkedTangent &&
    linkedPlaneIdx !== undefined &&
    (linkedTangent.angleDeg !== undefined || (!linkedTangent.referencePoint && !linkedTangent.parallelPlane))
  ) {
    if (!existingKeys.has('angleDeg')) {
      extraAngleFields.push({
        kind: 'number',
        key: 'angleDeg',
        label: linkedTangent.elevationDeg !== undefined ? 'Azimuth' : 'Angular position',
        unit: '°',
        get: ns => {
          const tp = ns[linkedPlaneIdx];
          return tp?.kind === 'tangent-plane' ? dimNumber(tp.angleDeg ?? 0, params) : 0;
        },
        set: (ns, value) => {
          const tp = ns[linkedPlaneIdx];
          if (!tp || tp.kind !== 'tangent-plane' || !Number.isFinite(value)) return [...ns];
          return replaceNodeAt(ns, linkedPlaneIdx, { ...tp, angleDeg: value });
        },
      });
    }
    if (linkedTangent.elevationDeg !== undefined && !existingKeys.has('elevationDeg')) {
      extraAngleFields.push({
        kind: 'number',
        key: 'elevationDeg',
        label: 'Elevation',
        unit: '°',
        get: ns => {
          const tp = ns[linkedPlaneIdx];
          return tp?.kind === 'tangent-plane' ? dimNumber(tp.elevationDeg ?? 0, params) : 0;
        },
        set: (ns, value) => {
          const tp = ns[linkedPlaneIdx];
          if (!tp || tp.kind !== 'tangent-plane' || !Number.isFinite(value)) return [...ns];
          return replaceNodeAt(ns, linkedPlaneIdx, {
            ...tp,
            elevationDeg: Math.max(-90, Math.min(90, value)),
          });
        },
      });
    }
  }

  const extraCounterboreFields: EditField[] = [];
  if (node.counterbore !== undefined) {
    if (!existingKeys.has('cbDia')) {
      extraCounterboreFields.push({
        kind: 'number',
        key: 'cbDia',
        label: 'Counterbore Ø',
        unit: 'mm',
        get: ns => {
          const h = ns[index];
          return h?.kind === 'hole' && h.counterbore ? dimNumber(h.counterbore.diameter, params) : NaN;
        },
        set: (ns, value) => {
          const h = ns[index];
          if (!h || h.kind !== 'hole' || !h.counterbore || !Number.isFinite(value) || value <= 0) return [...ns];
          return replaceNodeAt(ns, index, {
            ...h,
            counterbore: { ...h.counterbore, diameter: value },
          });
        },
      });
    }
    if (!existingKeys.has('cbDepth')) {
      extraCounterboreFields.push({
        kind: 'number',
        key: 'cbDepth',
        label: 'Counterbore depth',
        unit: 'mm',
        get: ns => {
          const h = ns[index];
          return h?.kind === 'hole' && h.counterbore ? dimNumber(h.counterbore.depth, params) : NaN;
        },
        set: (ns, value) => {
          const h = ns[index];
          if (!h || h.kind !== 'hole' || !h.counterbore || !Number.isFinite(value) || value <= 0) return [...ns];
          return replaceNodeAt(ns, index, {
            ...h,
            counterbore: { ...h.counterbore, depth: value },
          });
        },
      });
    }
  }

  const centerLabels: readonly [string, string] = linkedTangent
    ? ['Tangential offset', 'Axial offset']
    : ['Centre U', 'Centre V'];

  const out: EditField[] = [];
  let insertedAngles = false;
  let insertedCb = false;

  for (const field of baseFields) {
    if ((field.key === 'c0' || field.key === 'c1') && !insertedAngles && extraAngleFields.length > 0) {
      out.push(...extraAngleFields);
      insertedAngles = true;
    }
    if (field.key === 'c0') {
      out.push({ ...field, label: centerLabels[0] });
      continue;
    }
    if (field.key === 'c1') {
      out.push({ ...field, label: centerLabels[1] });
      continue;
    }
    out.push(field);
    if (field.key === 'depth' && !insertedCb && extraCounterboreFields.length > 0) {
      out.push(...extraCounterboreFields);
      insertedCb = true;
    }
  }

  if (!insertedAngles && extraAngleFields.length > 0) out.push(...extraAngleFields);
  if (!insertedCb && extraCounterboreFields.length > 0) out.push(...extraCounterboreFields);
  return out;
}

/**
 * Wraps History `editCommand` for `hole` nodes using `plane` or `planeRef` so 3D viewport handles
 * (`c0`/`c1` puck, `dia` rim arrow, `depth` inward arrow) sit directly on the evaluated tangent plane
 * and commit `angleDeg` / `elevationDeg` / `cbDia` / `cbDepth` edits cleanly.
 */
export function wrapCurvedHoleEditCommand(
  index: number,
  nodes: readonly ModelNode[],
  doc: StudioDoc,
  baseCmd: Command | null,
): Command | null {
  const node = nodes[index];
  if (!node || node.kind !== 'hole') return baseCmd;
  if (node.plane === undefined && node.planeRef === undefined) return baseCmd;

  const augmented = augmentCurvedHoleEditFields(
    nodes,
    index,
    editFields(nodes, index, doc.parameters, undefined, { doc }),
    doc.parameters,
  ).filter(
    f =>
      f.kind !== 'toggle' &&
      f.key !== 'end' &&
      !(f.kind === 'number' && Number.isNaN(f.get(nodes))),
  );
  if (augmented.length === 0) return baseCmd;

  const applyEditedNodes = (srcNodes: readonly ModelNode[], values: Values): ModelNode[] => {
    let out = [...srcNodes];
    for (const f of augmented) {
      if (!(f.key in values) || f.kind === 'toggle') continue;
      if (f.kind === 'number') {
        const numVal = Number(values[f.key]);
        if (Number.isFinite(numVal) && numVal !== f.get(out)) {
          out = f.set(out, numVal);
        }
      } else if (String(values[f.key]) !== f.get(out)) {
        out = f.set(out, String(values[f.key]));
      }
    }
    return out;
  };

  return {
    ...(baseCmd ?? {
      id: 'edit',
      label: `Edit ${featureLabel(node, index, nodes)}`,
      icon: 'edit',
      group: 'modify' as const,
      hint: 'Change this feature',
      available: () => ({ ok: true as const }),
    }),
    fields: (): Field[] =>
      augmented.map(f =>
        f.kind === 'choice'
          ? { key: f.key, label: f.label, kind: 'choice' as const, options: f.options }
          : { key: f.key, label: f.label, kind: (f.kind === 'number' && f.unit === '°' ? 'deg' : 'mm') as 'deg' | 'mm' },
      ),
    defaults: (ctx: Ctx): Values =>
      Object.fromEntries(augmented.map(f => [f.key, f.get(ctx.doc.nodes) as number | string])),
    build: (ctx: Ctx, v: Values): StudioDoc => ({
      ...ctx.doc,
      nodes: applyEditedNodes(ctx.doc.nodes, v),
    }),
    handles: (ctx: Ctx, v: Values): HandleSpec[] => {
      const nowNodes = applyEditedNodes(ctx.doc.nodes, v);
      const h = nowNodes[index];
      if (!h || h.kind !== 'hole') return [];
      const c0 = dimNumber(h.center[0] as Dim, ctx.doc.parameters);
      const c1 = dimNumber(h.center[1] as Dim, ctx.doc.parameters);
      const r = dimNumber(h.radius, ctx.doc.parameters);
      if (![c0, c1, r].every(Number.isFinite)) return [];

      let resolvedPlane = h.plane;
      if (!resolvedPlane && h.planeRef !== undefined) {
        resolvedPlane =
          resolveConstructionPlaneRefCached({ ...ctx.doc, nodes: nowNodes }, h.planeRef, ctx.doc) ?? undefined;
      }
      if (!resolvedPlane) return [];

      const n = resolvedPlane.normal;
      const uAxis: Vec3 = [...resolvedPlane.xAxis];
      const vAxis = cross(n, uAxis);
      const centre: Vec3 = [
        resolvedPlane.origin[0] + uAxis[0] * c0 + vAxis[0] * c1,
        resolvedPlane.origin[1] + uAxis[1] * c0 + vAxis[1] * c1,
        resolvedPlane.origin[2] + uAxis[2] * c0 + vAxis[2] * c1,
      ];
      const rim: Vec3 = [
        centre[0] + uAxis[0] * r,
        centre[1] + uAxis[1] * r,
        centre[2] + uAxis[2] * r,
      ];
      const out: HandleSpec[] = [
        { key: 'c0', at: centre, dir: uAxis, pair: { key: 'c1', dir: vAxis } },
        { key: 'dia', at: rim, dir: uAxis, scale: 2, min: 0.5, step: 0.5 },
      ];
      const inwardSign = h.side === 'min' ? 1 : -1;
      const down: Vec3 = [n[0] * inwardSign, n[1] * inwardSign, n[2] * inwardSign];
      if (h.depth !== undefined) {
        const depth = dimNumber(h.depth, ctx.doc.parameters);
        if (Number.isFinite(depth)) {
          out.push({
            key: 'depth',
            at: [centre[0] + down[0] * depth, centre[1] + down[1] * depth, centre[2] + down[2] * depth],
            dir: down,
            min: 0.5,
            step: 0.5,
          });
        }
      }
      return out;
    },
  };
}
