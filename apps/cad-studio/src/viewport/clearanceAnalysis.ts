import { CLEARANCE_MAP_VERSION, applyFill, type ClearanceMap, type ClearancePair, type OverlapFill, type PlacedBody } from '@barocss/cad-model/team/clearanceMap';
import { multiply } from '@barocss/gpu/viewer';
import { motionOf, poseMatrix } from './instancePose';
import { placedBase, type StudioDoc } from '@barocss/cad-model/doc';
import type { ClearanceDisplay, ClearanceOverlay } from './clearanceDisplay';

/** Match the viewport's origin subassembly without flattening the root a second time. */
export function clearanceSourceDocument(doc: StudioDoc): StudioDoc {
  return { ...doc, instances: doc.instances?.filter(inst => !inst.hidden).map(inst => ({ ...inst, doc: placedBase(inst, doc) })) };
}
/** The bodies shown, by key exactly (O10: a placed copy's body has one key whatever produces it — the studio and this
 *  worker agree, so a disagreement shows as a missing overlay rather than being matched by its owner's prefix). */
export function visibleClearanceBodies(bodies: readonly PlacedBody[], visibleKeys: readonly string[]): PlacedBody[] {
  const shown = new Set(visibleKeys);
  return bodies.filter(body => shown.has(body.key));
}

/** Display transforms follow placement, then the current joint/explode/drag motion. Local Model data stays local. */
export function posedClearanceBodies(bodies: readonly PlacedBody[], motions: ReadonlyMap<string, Float64Array>, instanceIds: readonly string[]): PlacedBody[] {
  const ids = [...instanceIds].sort((a, b) => b.length - a.length);
  return bodies.map(body => {
    const owner = ids.find(id => body.key.startsWith(id + '/')), motion = motions.get(owner ?? body.key);
    if (!motion) return body;
    const placement = poseMatrix({ R: Float64Array.from(body.pose.m), t: Float64Array.from(body.pose.t) }, undefined), result = motionOf(multiply(motion, placement));
    return { ...body, pose: { m: Array.from(result.R), t: [result.t[0], result.t[1], result.t[2]] } };
  });
}
/** Model applyFill checks pose; the consumer additionally checks generation, version and revision. */
export function acceptClearanceFill(map: ClearanceMap, fill: OverlapFill, request: number, currentRequest: number): boolean {
  if (request !== currentRequest || map.version !== CLEARANCE_MAP_VERSION || map.revision !== fill.revision) return false;
  const pair = map.pairs.find(p => p.a === fill.a && p.b === fill.b);
  if (!pair || pair.pose !== fill.pose) return false;
  return applyFill(map, fill);
}
export function clearancePairState(pair: ClearancePair): ClearanceOverlay['state'] {
  return pair.overlap && 'refused' in pair.overlap ? 'refused' : pair.overlap && 'pending' in pair.overlap ? 'pending' : pair.state;
}
const palette: Record<ClearanceOverlay['state'], readonly [number, number, number]> = {
  overlap: [0.94, 0.13, 0.12], contact: [0.96, 0.64, 0.18], pending: [0.96, 0.64, 0.18], refused: [1, 0.12, 0.12],
  touching: [0.26, 0.66, 0.94], designed: [0.13, 0.72, 0.54], near: [0.98, 0.54, 0.12], clear: [0.35, 0.64, 0.8],
};
function normalsOf(positions: ArrayLike<number>, indices: Uint32Array): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const x = positions[b] - positions[a], y = positions[b + 1] - positions[a + 1], z = positions[b + 2] - positions[a + 2], u = positions[c] - positions[a], v = positions[c + 1] - positions[a + 1], w = positions[c + 2] - positions[a + 2];
    const n = [y * w - z * v, z * u - x * w, x * v - y * u];
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) normals[i + k] += n[k];
  }
  for (let i = 0; i < normals.length; i += 3) { const length = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1; for (let k = 0; k < 3; k++) normals[i + k] /= length; }
  return normals;
}
function applyBodyPose(pose: PlacedBody['pose'], x: number, y: number, z: number): [number, number, number] {
  const m = pose.m, t = pose.t;
  return [
    m[0]! * x + m[1]! * y + m[2]! * z + t[0]!,
    m[3]! * x + m[4]! * y + m[5]! * z + t[1]!,
    m[6]! * x + m[7]! * y + m[8]! * z + t[2]!,
  ];
}

function computePlacedWorldBounds(body: PlacedBody): { min: [number, number, number]; max: [number, number, number] } | null {
  const pos = body.mesh.positions;
  if (!pos || pos.length < 3) return null;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i + 2 < pos.length; i += 3) {
    const [wx, wy, wz] = applyBodyPose(body.pose, pos[i]!, pos[i + 1]!, pos[i + 2]!);
    if (wx < minX) minX = wx; if (wy < minY) minY = wy; if (wz < minZ) minZ = wz;
    if (wx > maxX) maxX = wx; if (wy > maxY) maxY = wy; if (wz > maxZ) maxZ = wz;
  }
  return Number.isFinite(minX) ? { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] } : null;
}

/**
 * Filters a near/contact clearance surface band so only triangles whose outward world normal
 * faces toward the partner body (and whose closest vertex is within `nearMm`) are highlighted,
 * preventing perpendicular side walls or opposite back faces from lighting up (#2061).
 */
function filterFacingBandIndices(
  ownBody: PlacedBody,
  partnerBody: PlacedBody | undefined,
  partnerBounds: { min: [number, number, number]; max: [number, number, number] } | null,
  closestOwnLocal: readonly [number, number, number],
  closestPartnerLocal: readonly [number, number, number],
  positions: Float32Array | Float64Array,
  indices: Uint32Array,
  field: Float32Array | undefined,
  nearMm: number,
  minGapMm: number,
): Uint32Array {
  if (!partnerBody || indices.length < 3) return indices;
  const wClosestOwn = applyBodyPose(ownBody.pose, closestOwnLocal[0], closestOwnLocal[1], closestOwnLocal[2]);
  const wClosestPartner = applyBodyPose(partnerBody.pose, closestPartnerLocal[0], closestPartnerLocal[1], closestPartnerLocal[2]);
  const gDx = wClosestPartner[0] - wClosestOwn[0];
  const gDy = wClosestPartner[1] - wClosestOwn[1];
  const gDz = wClosestPartner[2] - wClosestOwn[2];
  const gLen = Math.hypot(gDx, gDy, gDz);
  const gapDir: [number, number, number] | null = gLen > 1e-5 ? [gDx / gLen, gDy / gLen, gDz / gLen] : null;

  const kept: number[] = [];
  let minFieldTriOffset = -1;
  let minFieldSeen = Infinity;

  for (let t = 0; t + 2 < indices.length; t += 3) {
    const ia = indices[t]!, ib = indices[t + 1]!, ic = indices[t + 2]!;
    if (field && field.length > Math.max(ia, ib, ic)) {
      const fMin = Math.min(field[ia]!, field[ib]!, field[ic]!);
      const fAvg = (field[ia]! + field[ib]! + field[ic]!) / 3;
      if (fAvg < minFieldSeen) {
        minFieldSeen = fAvg;
        minFieldTriOffset = t;
      }
      if (fMin > nearMm + 1e-4) continue;
    }
    const a = ia * 3, b = ib * 3, c = ic * 3;
    const w0 = applyBodyPose(ownBody.pose, positions[a]!, positions[a + 1]!, positions[a + 2]!);
    const w1 = applyBodyPose(ownBody.pose, positions[b]!, positions[b + 1]!, positions[b + 2]!);
    const w2 = applyBodyPose(ownBody.pose, positions[c]!, positions[c + 1]!, positions[c + 2]!);
    const e1x = w1[0] - w0[0], e1y = w1[1] - w0[1], e1z = w1[2] - w0[2];
    const e2x = w2[0] - w0[0], e2y = w2[1] - w0[1], e2z = w2[2] - w0[2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const nLen = Math.hypot(nx, ny, nz);
    if (nLen <= 1e-9) continue;
    const ux = nx / nLen, uy = ny / nLen, uz = nz / nLen;

    const cx = (w0[0] + w1[0] + w2[0]) / 3;
    const cy = (w0[1] + w1[1] + w2[1]) / 3;
    const cz = (w0[2] + w1[2] + w2[2]) / 3;

    let facing = false;
    if (partnerBounds) {
      const qx = Math.max(partnerBounds.min[0], Math.min(partnerBounds.max[0], cx));
      const qy = Math.max(partnerBounds.min[1], Math.min(partnerBounds.max[1], cy));
      const qz = Math.max(partnerBounds.min[2], Math.min(partnerBounds.max[2], cz));
      const dx = qx - cx, dy = qy - cy, dz = qz - cz;
      const dLen = Math.hypot(dx, dy, dz);
      if (dLen > 1e-5) {
        const dotBox = (ux * dx + uy * dy + uz * dz) / dLen;
        facing = dotBox > 0.08;
      } else if (gapDir) {
        facing = ux * gapDir[0] + uy * gapDir[1] + uz * gapDir[2] > 0.08;
      } else if (field && field.length > Math.max(ia, ib, ic)) {
        facing = Math.max(field[ia]!, field[ib]!, field[ic]!) <= Math.max(1e-3, minGapMm + nearMm * 0.25);
      } else {
        facing = true;
      }
    } else if (gapDir) {
      facing = ux * gapDir[0] + uy * gapDir[1] + uz * gapDir[2] > 0.08;
    } else {
      facing = true;
    }

    if (facing) {
      kept.push(ia, ib, ic);
    }
  }

  if (kept.length === indices.length) return indices;
  if (kept.length > 0) return Uint32Array.from(kept);
  if (minFieldTriOffset >= 0) {
    return Uint32Array.from([
      indices[minFieldTriOffset]!,
      indices[minFieldTriOffset + 1]!,
      indices[minFieldTriOffset + 2]!,
    ]);
  }
  return indices;
}

/** Vertex colours consume only the Model's independent band field; display tessellation indices are not substituted. */
export function clearanceOverlays(map: ClearanceMap, bodies: readonly PlacedBody[]): ClearanceOverlay[] {
  const overlays: ClearanceOverlay[] = [];
  const boundsCache = new Map<string, { min: [number, number, number]; max: [number, number, number] } | null>();
  const getBounds = (body: PlacedBody | undefined) => {
    if (!body) return null;
    if (!boundsCache.has(body.key)) boundsCache.set(body.key, computePlacedWorldBounds(body));
    return boundsCache.get(body.key) ?? null;
  };
  const add = (pair: ClearancePair, side: string, body: PlacedBody | undefined, positions: Float32Array | Float64Array, indices: Uint32Array, field?: Float32Array) => {
    if (!body || !indices.length) return;
    const state = clearancePairState(pair), colors = new Float32Array(positions.length), base = palette[state];
    for (let vertex = 0; vertex < positions.length / 3; vertex++) {
      const fraction = state === 'near' && field ? Math.min(1, Math.max(0, field[vertex] / map.near.value)) : 0;
      colors.set([base[0], base[1] + fraction * 0.28, base[2]], vertex * 3);
    }
    // Draw payloads remain Float32; keep the canonical Model overlap coordinates intact.
    overlays.push({ id: `${pair.a}|${pair.b}|${side}`, bodyKey: body.key, positions: positions instanceof Float64Array ? new Float32Array(positions) : positions, indices, colors, normals: normalsOf(positions, indices), field,
      model: poseMatrix({ R: Float64Array.from(body.pose.m), t: Float64Array.from(body.pose.t) }, undefined), state, hatched: state === 'refused', opacity: state === 'pending' ? 0.38 : 0.65 });
  };
  for (const pair of map.pairs) {
    if (pair.a === pair.b) continue;
    const a = bodies.find(body => body.key === pair.a), b = bodies.find(body => body.key === pair.b);
    if (pair.band) {
      const indicesA = a
        ? filterFacingBandIndices(a, b, getBounds(b), pair.closest.a, pair.closest.b, pair.band.a.positions, pair.band.a.indices, pair.band.a.field, map.near.value, pair.minGap)
        : pair.band.a.indices;
      const indicesB = b
        ? filterFacingBandIndices(b, a, getBounds(a), pair.closest.b, pair.closest.a, pair.band.b.positions, pair.band.b.indices, pair.band.b.field, map.near.value, pair.minGap)
        : pair.band.b.indices;
      add(pair, 'band-a', a, pair.band.a.positions, indicesA, pair.band.a.field);
      add(pair, 'band-b', b, pair.band.b.positions, indicesB, pair.band.b.field);
    }
    if (pair.overlap && 'mesh' in pair.overlap && pair.overlap.volume > 0) add(pair, 'overlap-a', a, pair.overlap.mesh.positions, pair.overlap.mesh.indices);
  }
  return overlays;
}
export function clearanceDisplay(map: ClearanceMap, bodies: readonly PlacedBody[], request: number, stage: ClearanceDisplay['stage']): ClearanceDisplay {
  const distinctPairs = map.pairs.some(pair => pair.a === pair.b) ? map.pairs.filter(pair => pair.a !== pair.b) : map.pairs;
  return { version: map.version, request, revision: map.revision, near: map.near.value, stage, pairs: distinctPairs, overlays: clearanceOverlays(map, bodies) };
}
