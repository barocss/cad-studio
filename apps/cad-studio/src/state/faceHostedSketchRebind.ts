import { parentsOf, prefixDoc, type ModelNode, type SketchNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult, type DisplayFace, type Vec3 } from '@barocss/cad-model/engine';

const NORMAL_MATCH_DOT = 0.995;
const PARALLEL_FACE_DOT = 0.999;
const EXACT_PARALLEL_DOT = 0.9999;
const COPLANAR_TOL_MM = 0.1;
const ORIGIN_CHANGE_EPS_MM = 1e-6;

function dot3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function sub3(a: readonly [number, number, number], b: readonly [number, number, number]): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function addScaled3(
  origin: readonly [number, number, number],
  dir: readonly [number, number, number],
  scale: number,
): Vec3 {
  return [origin[0] + dir[0] * scale, origin[1] + dir[1] * scale, origin[2] + dir[2] * scale];
}

function norm3(v: readonly [number, number, number]): Vec3 | null {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (!Number.isFinite(len) || len <= 1e-9) return null;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function distSq3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  const dx = a[0] - b[0], dy = a[1] - b[1], dz = a[2] - b[2];
  return dx * dx + dy * dy + dz * dz;
}

function collectDependentNodes(nodes: readonly ModelNode[], editNode: number): Set<number> {
  const deps = new Set<number>([editNode]);
  for (let i = editNode + 1; i < nodes.length; i++) {
    const node = nodes[i];
    if (!node) continue;
    const parents = parentsOf(node);
    if (parents.some(p => deps.has(p))) {
      deps.add(i);
    }
  }
  return deps;
}

function planarFaceFrame(face: DisplayFace): { origin: Vec3; normal: Vec3 } | null {
  if (face.kind !== 'plane' && face.exact?.kind !== 'plane') return null;
  if (face.exact?.kind === 'plane') {
    const normal = norm3(face.exact.n);
    if (normal) return { origin: [...face.exact.o], normal };
  }
  const normal = norm3(face.normal);
  return normal ? { origin: [...face.centroid], normal } : null;
}

function findOldHostFace(
  body: BodyResult,
  sketchPlane: { readonly origin: readonly [number, number, number]; readonly normal: readonly [number, number, number] },
): { face: DisplayFace; origin: Vec3; normal: Vec3; signedOffset: number } | null {
  const skN = norm3(sketchPlane.normal);
  if (!skN) return null;
  let best: { face: DisplayFace; origin: Vec3; normal: Vec3; signedOffset: number; absDist: number; centroidDistSq: number } | null = null;
  for (const face of body.mesh.faces) {
    const frame = planarFaceFrame(face);
    if (!frame) continue;
    if (dot3(frame.normal, skN) < NORMAL_MATCH_DOT) continue;
    const signedOffset = dot3(sub3(sketchPlane.origin, frame.origin), frame.normal);
    const absDist = Math.abs(signedOffset);
    if (absDist > COPLANAR_TOL_MM) continue;
    const centroidDistSq = distSq3(sketchPlane.origin, face.centroid);
    if (
      !best
      || absDist < best.absDist - 1e-4
      || (Math.abs(absDist - best.absDist) <= 1e-4 && centroidDistSq < best.centroidDistSq)
    ) {
      best = { face, origin: frame.origin, normal: frame.normal, signedOffset, absDist, centroidDistSq };
    }
  }
  return best ? { face: best.face, origin: best.origin, normal: best.normal, signedOffset: best.signedOffset } : null;
}

function findNewHostFace(
  body: BodyResult,
  oldFace: DisplayFace,
  oldNormal: Vec3,
): { face: DisplayFace; origin: Vec3; normal: Vec3 } | null {
  const planarFaces: { face: DisplayFace; origin: Vec3; normal: Vec3 }[] = [];
  for (const face of body.mesh.faces) {
    const frame = planarFaceFrame(face);
    if (frame) planarFaces.push({ face, origin: frame.origin, normal: frame.normal });
  }
  // Priority 1: exact nativePlaneName or face.name match with compatible orientation.
  if (oldFace.nativePlaneName) {
    const byNative = planarFaces.filter(
      f => f.face.nativePlaneName === oldFace.nativePlaneName && dot3(f.normal, oldNormal) >= 0.5,
    );
    if (byNative.length === 1) return byNative[0];
  }
  const byName = planarFaces.filter(
    f => f.face.name === oldFace.name && dot3(f.normal, oldNormal) >= 0.5,
  );
  if (byName.length === 1) return byName[0];

  // Priority 2: parallel planar face closest to oldFace.centroid perpendicular to oldNormal.
  const parallel = planarFaces.filter(f => dot3(f.normal, oldNormal) >= PARALLEL_FACE_DOT);
  if (parallel.length === 1) return parallel[0];
  if (parallel.length > 1) {
    let best = parallel[0];
    let bestPerpDistSq = Infinity;
    for (const cand of parallel) {
      const delta = sub3(cand.face.centroid, oldFace.centroid);
      const along = dot3(delta, oldNormal);
      const perp = sub3(delta, [oldNormal[0] * along, oldNormal[1] * along, oldNormal[2] * along]);
      const dSq = perp[0] * perp[0] + perp[1] * perp[1] + perp[2] * perp[2];
      if (dSq < bestPerpDistSq) {
        bestPerpDistSq = dSq;
        best = cand;
      }
    }
    return best;
  }
  return null;
}

/**
 * Re-evaluates the plane of downstream face-hosted sketches (`sketch.on` + fixed `sketch.plane`,
 * e.g. a sketch placed on a 45° chamfer face) when an upstream feature (`editNode`) is edited,
 * so the child sketch and its dependent extrudes/bosses stay seated on the updated face instead
 * of floating at the old pre-edit position (#1561).
 */
export function rebindFaceHostedSketches(
  beforeDoc: StudioDoc,
  candidateDoc: StudioDoc,
  editNode: number,
): StudioDoc {
  if (editNode < 0 || editNode >= candidateDoc.nodes.length) return candidateDoc;
  const deps = collectDependentNodes(candidateDoc.nodes, editNode);
  const targetSketchIndices: number[] = [];
  for (let i = editNode + 1; i < candidateDoc.nodes.length; i++) {
    const node = candidateDoc.nodes[i];
    if (
      node?.kind === 'sketch'
      && !node.suppressed
      && node.on
      && node.plane
      && node.planeRef === undefined
      && !node.pocketFloor
      && deps.has(node.on.node)
    ) {
      targetSketchIndices.push(i);
    }
  }
  if (!targetSketchIndices.length) return candidateDoc;

  const oldEvalCache = new Map<number, readonly BodyResult[] | null>();
  const newEvalCache = new Map<number, readonly BodyResult[] | null>();
  const evalPrefix = (
    doc: StudioDoc,
    hostNode: number,
    cache: Map<number, readonly BodyResult[] | null>,
  ): readonly BodyResult[] | null => {
    if (cache.has(hostNode)) return cache.get(hostNode) ?? null;
    try {
      const res = evaluateDoc(prefixDoc(doc, hostNode + 1), 0);
      const bodies = res.ok ? res.bodies : null;
      cache.set(hostNode, bodies);
      return bodies;
    } catch {
      cache.set(hostNode, null);
      return null;
    }
  };

  let changed = false;
  let nextNodes: ModelNode[] | null = null;

  for (const sketchIdx of targetSketchIndices) {
    const sk = candidateDoc.nodes[sketchIdx] as SketchNode;
    const hostRef = sk.on!;
    const skPlane = sk.plane!;
    const oldBodies = evalPrefix(beforeDoc, hostRef.node, oldEvalCache);
    const newBodies = evalPrefix(candidateDoc, hostRef.node, newEvalCache);
    if (!oldBodies || !newBodies) continue;

    const oldBody = oldBodies.find(b => b.ref?.node === hostRef.node && b.ref?.side === hostRef.side);
    const newBody = newBodies.find(b => b.ref?.node === hostRef.node && b.ref?.side === hostRef.side);
    if (!oldBody || !newBody) continue;

    const oldMatch = findOldHostFace(oldBody, skPlane);
    if (!oldMatch) continue;
    const newMatch = findNewHostFace(newBody, oldMatch.face, oldMatch.normal);
    if (!newMatch) continue;

    let newOrigin: Vec3;
    let newNormal: Vec3 = [...skPlane.normal];
    let newXAxis: Vec3 = [...skPlane.xAxis];

    if (dot3(newMatch.normal, oldMatch.normal) >= EXACT_PARALLEL_DOT) {
      const deltaN = dot3(sub3(newMatch.origin, skPlane.origin), oldMatch.normal) + oldMatch.signedOffset;
      newOrigin = addScaled3(skPlane.origin, oldMatch.normal, deltaN);
    } else {
      newNormal = [...newMatch.normal];
      const projX = sub3(skPlane.xAxis, [
        newNormal[0] * dot3(skPlane.xAxis, newNormal),
        newNormal[1] * dot3(skPlane.xAxis, newNormal),
        newNormal[2] * dot3(skPlane.xAxis, newNormal),
      ]);
      const orthX = norm3(projX);
      if (orthX) newXAxis = orthX;
      const deltaN = dot3(sub3(newMatch.origin, skPlane.origin), newNormal) + oldMatch.signedOffset;
      newOrigin = addScaled3(skPlane.origin, newNormal, deltaN);
    }

    const originMoved = Math.hypot(
      newOrigin[0] - skPlane.origin[0],
      newOrigin[1] - skPlane.origin[1],
      newOrigin[2] - skPlane.origin[2],
    ) > ORIGIN_CHANGE_EPS_MM;
    const normalMoved = Math.hypot(
      newNormal[0] - skPlane.normal[0],
      newNormal[1] - skPlane.normal[1],
      newNormal[2] - skPlane.normal[2],
    ) > 1e-6;
    if (!originMoved && !normalMoved) continue;

    if (!nextNodes) nextNodes = [...candidateDoc.nodes];
    nextNodes[sketchIdx] = {
      ...sk,
      plane: {
        origin: newOrigin,
        normal: newNormal,
        xAxis: newXAxis,
      },
    };
    changed = true;
  }

  return changed && nextNodes ? { ...candidateDoc, nodes: nextNodes } : candidateDoc;
}
