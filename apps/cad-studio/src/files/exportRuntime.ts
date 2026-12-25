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
  const fitsPreviewPacketCaps =
    packets.length <= 32
    && packets.every(p => p.positions.length <= 12288 && p.indices.length <= 23814);
  if (fitsPreviewPacketCaps) {
    try {
      const ab = encodeCadPreviewGlb(packets.length === 1 ? packets[0] : packets);
      return { bytes: new Uint8Array(ab), triangles: totalTriangles, bodyCount: originalBodyCount };
    } catch {
      // Fall through to direct glTF 2.0 binary multi-mesh encoder when sharp-corner smooth normals or high-poly SubD faces trip v0 preview packet caps.
    }
  }
  const ab = encodeDirectMultiMeshGlb(packets);
  return { bytes: new Uint8Array(ab), triangles: totalTriangles, bodyCount: originalBodyCount };
}

/**
 * Direct IEEE-754 Float32 / Uint32 glTF 2.0 binary (.glb) encoder supporting arbitrary vertex counts
 * (e.g. 20k-triangle Catmull-Clark SubD surfaces) and 100+ assembly occurrences in metres (0.001 * mm) (#1090).
 */
export function encodeDirectMultiMeshGlb(packets: readonly CadPreviewPacket[]): ArrayBuffer {
  const align4 = (n: number) => (n + 3) & ~3;
  const bufferViews: Array<{ buffer: 0; byteOffset: number; byteLength: number; target: number }> = [];
  const accessors: Array<{
    bufferView: number;
    componentType: number;
    count: number;
    type: 'SCALAR' | 'VEC2' | 'VEC3';
    min?: number[];
    max?: number[];
  }> = [];
  const meshes: Array<{ name: string; primitives: Array<{ attributes: { POSITION: number; NORMAL: number; TEXCOORD_0: number }; indices: number; mode: 4 }> }> = [];
  const nodes: Array<{ name: string; mesh: number }> = [];
  const binChunks: Uint8Array[] = [];
  let byteOffset = 0;

  const pushChunk = (raw: Uint8Array, target: number): number => {
    const paddedLen = align4(raw.byteLength);
    const chunk = paddedLen === raw.byteLength ? raw : (() => {
      const c = new Uint8Array(paddedLen);
      c.set(raw);
      return c;
    })();
    const viewIdx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset, byteLength: raw.byteLength, target });
    binChunks.push(chunk);
    byteOffset += paddedLen;
    return viewIdx;
  };

  for (let mi = 0; mi < packets.length; mi++) {
    const pkt = packets[mi];
    const vCount = Math.floor(pkt.positions.length / 3);
    const posMeters = new Float32Array(pkt.positions.length);
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < vCount; i++) {
      const x = Math.fround(pkt.positions[i * 3] * 0.001);
      const y = Math.fround(pkt.positions[i * 3 + 1] * 0.001);
      const z = Math.fround(pkt.positions[i * 3 + 2] * 0.001);
      posMeters[i * 3] = x;
      posMeters[i * 3 + 1] = y;
      posMeters[i * 3 + 2] = z;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }
    const normF32 = Float32Array.from(pkt.normals);
    const uvF32 = Float32Array.from(pkt.parameters);
    const idxU32 = Uint32Array.from(pkt.indices);

    const posView = pushChunk(new Uint8Array(posMeters.buffer), 34962);
    const posAcc = accessors.length;
    accessors.push({ bufferView: posView, componentType: 5126, count: vCount, type: 'VEC3', min: [minX, minY, minZ], max: [maxX, maxY, maxZ] });

    const normView = pushChunk(new Uint8Array(normF32.buffer), 34962);
    const normAcc = accessors.length;
    accessors.push({ bufferView: normView, componentType: 5126, count: vCount, type: 'VEC3' });

    const uvView = pushChunk(new Uint8Array(uvF32.buffer), 34962);
    const uvAcc = accessors.length;
    accessors.push({ bufferView: uvView, componentType: 5126, count: vCount, type: 'VEC2' });

    const idxView = pushChunk(new Uint8Array(idxU32.buffer), 34963);
    const idxAcc = accessors.length;
    accessors.push({ bufferView: idxView, componentType: 5125, count: idxU32.length, type: 'SCALAR' });

    const meshIdx = meshes.length;
    meshes.push({
      name: pkt.surfaceId,
      primitives: [{ attributes: { POSITION: posAcc, NORMAL: normAcc, TEXCOORD_0: uvAcc }, indices: idxAcc, mode: 4 }],
    });
    nodes.push({ name: pkt.surfaceId, mesh: meshIdx });
  }

  const gltfJson = {
    asset: { version: '2.0', generator: 'BaroCSS CAD Studio' },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, idx) => idx) }],
    nodes,
    meshes,
    buffers: [{ byteLength: byteOffset }],
    bufferViews,
    accessors,
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(gltfJson));
  const paddedJsonLen = align4(jsonBytes.byteLength);
  const totalLen = 12 + 8 + paddedJsonLen + 8 + byteOffset;
  const out = new ArrayBuffer(totalLen);
  const outBytes = new Uint8Array(out);
  const dv = new DataView(out);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, totalLen, true);
  dv.setUint32(12, paddedJsonLen, true);
  dv.setUint32(16, 0x4e4f534a, true);
  outBytes.set(jsonBytes, 20);
  outBytes.fill(0x20, 20 + jsonBytes.byteLength, 20 + paddedJsonLen);
  const binHeader = 20 + paddedJsonLen;
  dv.setUint32(binHeader, byteOffset, true);
  dv.setUint32(binHeader + 4, 0x004e4942, true);
  let cursor = binHeader + 8;
  for (const chunk of binChunks) {
    outBytes.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  return out;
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

import {
  exportMeshResolutionPreset,
  exportMeshUnitScaleFromMm,
  type ExportMeshResolution,
  type ExportMeshUnit,
} from './exportMeshSettings';

/** Encodes one or more visible CAD Studio bodies into a standard Wavefront `.obj` UTF-8 mesh buffer (#1130, #1829). */
export function encodeBodiesToObj(
  bodies: readonly BodyResult[],
  options?: { readonly unit?: ExportMeshUnit; readonly resolution?: ExportMeshResolution },
): { readonly bytes: Uint8Array; readonly triangles: number; readonly bodyCount: number } {
  const unit: ExportMeshUnit = options?.unit ?? 'mm';
  const resolution: ExportMeshResolution = options?.resolution ?? 'standard';
  const scale = exportMeshUnitScaleFromMm(unit);
  const preset = exportMeshResolutionPreset(resolution);
  const lines: string[] = [
    '# BaroCSS CAD Studio Wavefront OBJ Export',
    `# Units: ${unit} (right-handed Z-up) | Resolution: ${preset.id} (chord ${preset.chordToleranceMm} mm, angle ${preset.angleToleranceDeg} deg)`,
  ];
  let vertexOffset = 0;
  let totalTriangles = 0;
  let exportedBodies = 0;
  const fmt6 = (n: number) => (Math.abs(n) < 1e-9 ? '0' : Number(n.toFixed(6)).toString());

  for (let bi = 0; bi < bodies.length; bi++) {
    const body = bodies[bi];
    const rawPos = body.mesh.positions;
    const rawNrm = body.mesh.normals;
    const rawIdx = body.mesh.indices;
    const vCount = Math.floor(rawPos.length / 3);
    if (vCount < 3 || rawIdx.length < 3) continue;

    const faces: Array<[number, number, number]> = [];
    const computedNormals = new Float64Array(vCount * 3);
    const hasNormals = rawNrm && rawNrm.length >= vCount * 3;
    for (let i = 0; i + 2 < rawIdx.length; i += 3) {
      const a = rawIdx[i], b = rawIdx[i + 1], c = rawIdx[i + 2];
      if (a >= vCount || b >= vCount || c >= vCount || a === b || b === c || a === c) continue;
      const ax = rawPos[a * 3], ay = rawPos[a * 3 + 1], az = rawPos[a * 3 + 2];
      const ux = rawPos[b * 3] - ax, uy = rawPos[b * 3 + 1] - ay, uz = rawPos[b * 3 + 2] - az;
      const vx = rawPos[c * 3] - ax, vy = rawPos[c * 3 + 1] - ay, vz = rawPos[c * 3 + 2] - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (Math.hypot(nx, ny, nz) < 1e-10) continue;
      faces.push([a, b, c]);
      if (!hasNormals) {
        for (const vi of [a, b, c]) {
          computedNormals[vi * 3] += nx;
          computedNormals[vi * 3 + 1] += ny;
          computedNormals[vi * 3 + 2] += nz;
        }
      }
    }
    if (!faces.length) continue;

    exportedBodies += 1;
    totalTriangles += faces.length;
    const safeName = (body.key || `body_${bi + 1}`).replace(/[^A-Za-z0-9_.-]+/g, '_');
    lines.push(`o ${safeName}_${bi + 1}`);
    for (let i = 0; i < vCount; i++) {
      lines.push(`v ${fmt6(rawPos[i * 3] * scale)} ${fmt6(rawPos[i * 3 + 1] * scale)} ${fmt6(rawPos[i * 3 + 2] * scale)}`);
    }
    for (let i = 0; i < vCount; i++) {
      let nx = hasNormals ? rawNrm[i * 3] : computedNormals[i * 3];
      let ny = hasNormals ? rawNrm[i * 3 + 1] : computedNormals[i * 3 + 1];
      let nz = hasNormals ? rawNrm[i * 3 + 2] : computedNormals[i * 3 + 2];
      const len = Math.hypot(nx, ny, nz);
      if (len > 1e-8) {
        nx /= len;
        ny /= len;
        nz /= len;
      } else {
        nx = 0;
        ny = 0;
        nz = 1;
      }
      lines.push(`vn ${fmt6(nx)} ${fmt6(ny)} ${fmt6(nz)}`);
    }
    for (const [a, b, c] of faces) {
      const ia = vertexOffset + a + 1;
      const ib = vertexOffset + b + 1;
      const ic = vertexOffset + c + 1;
      lines.push(`f ${ia}//${ia} ${ib}//${ib} ${ic}//${ic}`);
    }
    vertexOffset += vCount;
  }

  if (!exportedBodies) {
    throw new Error('No exportable triangle meshes found for OBJ export.');
  }
  const bytes = new TextEncoder().encode(lines.join('\n') + '\n');
  return { bytes, triangles: totalTriangles, bodyCount: exportedBodies };
}

