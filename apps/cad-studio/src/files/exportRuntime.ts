// Lazy-only runtime facade for export-only quote packaging, 3MF writing, and STL transforms.
// Never statically import this module from startup code so `@barocss/cad-model/engine`,
// `@barocss/cad-model/mfg`, and `@barocss/cad` stay fully tree-shakeable.
export { encodeBinaryStl, transformStlPositions } from '@barocss/cad';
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
      surfaceId: body.key || `body_${bi + 1}`,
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
  const ab = encodeCadPreviewGlb(packets.length === 1 ? packets[0] : packets);
  return { bytes: new Uint8Array(ab), triangles: totalTriangles, bodyCount: packets.length };
}
