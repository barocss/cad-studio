// Lazy-only runtime facade for export-only quote packaging, 3MF writing, and STL transforms.
// Never statically import this module from startup code so `@barocss/cad-model/engine`,
// `@barocss/cad-model/mfg`, and `@barocss/cad` stay fully tree-shakeable.
import { encodeBinaryStl, transformStlPositions } from '@barocss/cad';
export { encodeBinaryStl, transformStlPositions };
export { evaluateDoc } from '@barocss/cad-model/engine';
export {
  assessPartBodiesPrintFacePlacement,
  isPngBytes,
  meshToNamedFaceAsciiStl,
  quotePackage,
  renderFallbackThreeMfThumbnail,
  threeMfModelOf,
  write3mf,
} from '@barocss/cad-model/mfg';
import { encodeCadPreviewGlb, type CadPreviewPacket } from '@barocss/cad-interop';
import type { BodyResult } from '@barocss/cad-model/engine';

/** Encodes one or more visible CAD Studio bodies into a binary glTF 2.0 (.glb) buffer (#416). */
export function encodeBodiesToGlb(
  bodies: readonly BodyResult[],
  revision = 1,
): { readonly bytes: Uint8Array; readonly triangles: number; readonly bodyCount: number } {
  const packets: CadPreviewPacket[] = [];
  let totalTriangles = 0;
  for (let bi = 0; bi < bodies.length; bi++) {
    const body = bodies[bi];
    const rawPos = body.mesh.positions;
    const rawIdx = body.mesh.indices;
    const vCount = Math.floor(rawPos.length / 3);
    if (vCount < 3 || rawIdx.length < 3) continue;
    const positions: number[] = [];
    const normals: number[] = new Array(vCount * 3).fill(0);
    const parameters: number[] = [];
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < vCount; i++) {
      const x = rawPos[i * 3], y = rawPos[i * 3 + 1], z = rawPos[i * 3 + 2];
      positions.push(x, y, z);
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }
    const indices: number[] = [];
    for (let i = 0; i + 2 < rawIdx.length; i += 3) {
      const a = rawIdx[i], b = rawIdx[i + 1], c = rawIdx[i + 2];
      if (a >= vCount || b >= vCount || c >= vCount || a === b || b === c || a === c) continue;
      const ax = positions[a * 3], ay = positions[a * 3 + 1], az = positions[a * 3 + 2];
      const ux = positions[b * 3] - ax, uy = positions[b * 3 + 1] - ay, uz = positions[b * 3 + 2] - az;
      const vx = positions[c * 3] - ax, vy = positions[c * 3 + 1] - ay, vz = positions[c * 3 + 2] - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (Math.hypot(nx, ny, nz) < 1e-10) continue;
      indices.push(a, b, c);
      for (const vi of [a, b, c]) {
        normals[vi * 3] += nx;
        normals[vi * 3 + 1] += ny;
        normals[vi * 3 + 2] += nz;
      }
    }
    if (indices.length < 3) continue;
    const spanX = Math.max(1e-3, maxX - minX);
    const spanY = Math.max(1e-3, maxY - minY);
    for (let i = 0; i < vCount; i++) {
      const len = Math.hypot(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]);
      if (len > 1e-8) {
        normals[i * 3] /= len;
        normals[i * 3 + 1] /= len;
        normals[i * 3 + 2] /= len;
      } else {
        normals[i * 3] = 0;
        normals[i * 3 + 1] = 0;
        normals[i * 3 + 2] = 1;
      }
      parameters.push((positions[i * 3] - minX) / spanX, (positions[i * 3 + 1] - minY) / spanY);
    }
    totalTriangles += Math.floor(indices.length / 3);
    packets.push({
      version: 0,
      surfaceId: uniqueGlbSurfaceId(body.key, bi, packets),
      revision,
      lengthUnit: 'mm',
      coordinateSystem: 'right-handed-z-up',
      winding: 'ccw',
      positions,
      normals,
      indices,
      parameters,
      bounds: { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] },
    });
  }
  if (!packets.length) throw new Error('No exportable triangle meshes found for GLB export.');
  const originalBodyCount = packets.length;
  const encodedInput = packets.length === 1
    ? packets[0]
    : packets.length > 32
      ? coalesceGlbPreviewPackets(packets, 32)
      : packets;
  const ab = encodeCadPreviewGlb(encodedInput);
  return { bytes: new Uint8Array(ab), triangles: totalTriangles, bodyCount: originalBodyCount };
}

function uniqueGlbSurfaceId(rawKey: string | undefined, index: number, existing: readonly CadPreviewPacket[]): string {
  const taken = new Set(existing.map(p => p.surfaceId));
  const base = ((rawKey ?? '').trim().replace(/[^A-Za-z0-9_.-]/g, '_') || `body_${index + 1}`);
  if (!taken.has(base)) return base;
  let suffix = 2;
  while (taken.has(`${base}_${suffix}`)) suffix++;
  return `${base}_${suffix}`;
}

/**
 * Coalesces `> maxPackets` CAD preview packets into `<= maxPackets` combined glTF mesh surfaces
 * so multi-occurrence assemblies with 100+ solids export cleanly even when paired with an SDK build
 * enforcing a 32-packet preview cap (#1090).
 */
export function coalesceGlbPreviewPackets(
  packets: readonly CadPreviewPacket[],
  maxPackets = 32,
): CadPreviewPacket[] {
  if (packets.length <= maxPackets) return [...packets];
  const bucketCount = Math.max(1, Math.min(maxPackets, packets.length));
  const chunkSize = Math.ceil(packets.length / bucketCount);
  const merged: CadPreviewPacket[] = [];

  for (let start = 0; start < packets.length; start += chunkSize) {
    const group = packets.slice(start, start + chunkSize);
    if (group.length === 1) {
      merged.push(group[0]);
      continue;
    }
    const positions: number[] = [];
    const normals: number[] = [];
    const parameters: number[] = [];
    const indices: number[] = [];
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let vertexOffset = 0;

    for (const pkt of group) {
      const vCount = Math.floor(pkt.positions.length / 3);
      for (let i = 0; i < pkt.positions.length; i++) positions.push(pkt.positions[i]);
      for (let i = 0; i < pkt.normals.length; i++) normals.push(pkt.normals[i]);
      for (let i = 0; i < pkt.parameters.length; i++) parameters.push(pkt.parameters[i]);
      for (let i = 0; i < pkt.indices.length; i++) indices.push(pkt.indices[i] + vertexOffset);
      vertexOffset += vCount;
      minX = Math.min(minX, pkt.bounds.min[0]);
      minY = Math.min(minY, pkt.bounds.min[1]);
      minZ = Math.min(minZ, pkt.bounds.min[2]);
      maxX = Math.max(maxX, pkt.bounds.max[0]);
      maxY = Math.max(maxY, pkt.bounds.max[1]);
      maxZ = Math.max(maxZ, pkt.bounds.max[2]);
    }

    merged.push({
      version: 0,
      surfaceId: `assembly_group_${merged.length + 1}`,
      revision: group[0].revision,
      lengthUnit: 'mm',
      coordinateSystem: 'right-handed-z-up',
      winding: 'ccw',
      positions,
      normals,
      indices,
      parameters,
      bounds: { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] },
    });
  }
  return merged;
}

/** Merges multiple world-space `BodyResult` meshes into a single combined binary STL buffer (#1090). */
export function mergeBodiesToBinaryStl(
  bodies: readonly BodyResult[],
  unitScale = 1,
  header = 'barocss studio assembly stl',
): Uint8Array {
  let totalVertFloats = 0;
  let totalIndices = 0;
  for (const b of bodies) {
    totalVertFloats += b.mesh.positions.length;
    totalIndices += b.mesh.indices.length;
  }
  const mergedPositions = new Float64Array(totalVertFloats);
  const mergedIndices = new Uint32Array(totalIndices);
  let vFloatOffset = 0;
  let vCountOffset = 0;
  let iOffset = 0;
  for (const b of bodies) {
    const pos = b.mesh.positions;
    const idx = b.mesh.indices;
    for (let i = 0; i < pos.length; i++) {
      mergedPositions[vFloatOffset + i] = pos[i] * unitScale;
    }
    for (let i = 0; i < idx.length; i++) {
      mergedIndices[iOffset + i] = idx[i] + vCountOffset;
    }
    vFloatOffset += pos.length;
    vCountOffset += Math.floor(pos.length / 3);
    iOffset += idx.length;
  }
  return encodeBinaryStl(mergedPositions, mergedIndices, header, { normalsFromEncodedVertices: unitScale !== 1 });
}

