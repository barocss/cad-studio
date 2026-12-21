import type { BodyResult, DisplayMesh, PointCloudBodyData } from '@barocss/cad-model/engine';
import { workerMeshVersion } from '@barocss/cad-model/engine/meshWire';

/**
 * Owned upload inputs. Worker-transferred DisplayMeshes carry an immutable monotonic version token
 * (`workerMeshVersion`) so `meshSignature`/`sameMesh` run in O(1) with zero TypedArray copying (#915).
 * Manually constructed caller meshes without a worker token fall back to exact copy + value comparison.
 */
export type MeshSignature =
  | { key: string; version: number; pointCloud?: PointCloudBodyData; mesh?: undefined }
  | { key: string; version?: undefined; pointCloud?: PointCloudBodyData; mesh: DisplayMesh };

function copyMesh(m: DisplayMesh): DisplayMesh {
  return {
    ...m,
    positions: m.positions.slice(),
    normals: m.normals.slice(),
    indices: m.indices.slice(),
    faceOfVertex: m.faceOfVertex.slice(),
    edgeLines: m.edgeLines.slice(),
    edgeOfSegment: m.edgeOfSegment.slice(),
    bounds: { min: [...m.bounds.min], max: [...m.bounds.max] },
  };
}

export function meshSignature(r: BodyResult): MeshSignature {
  const version = workerMeshVersion(r.mesh);
  return version !== undefined
    ? { key: r.key, version, pointCloud: r.pointCloud }
    : { key: r.key, pointCloud: r.pointCloud, mesh: copyMesh(r.mesh) };
}

function sameValues(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (x === y ? (x === 0 && 1 / x !== 1 / y) : !(Number.isNaN(x) && Number.isNaN(y))) return false;
  }
  return true;
}

/** Compare every uploaded value and pick/paint mapping; worker-versioned meshes match in O(1). */
export function sameMesh(saved: MeshSignature, result: BodyResult): boolean {
  if (saved.key !== result.key) return false;
  if (saved.pointCloud !== result.pointCloud) return false;
  if (saved.version !== undefined) return workerMeshVersion(result.mesh) === saved.version;
  const a = saved.mesh, b = result.mesh;
  return a.positions.length === b.positions.length
    && a.normals.length === b.normals.length
    && a.indices.length === b.indices.length
    && a.faceOfVertex.length === b.faceOfVertex.length
    && a.edgeLines.length === b.edgeLines.length
    && a.edgeOfSegment.length === b.edgeOfSegment.length
    && sameValues(a.bounds.min, b.bounds.min) && sameValues(a.bounds.max, b.bounds.max)
    && sameValues(a.positions, b.positions) && sameValues(a.normals, b.normals) && sameValues(a.indices, b.indices)
    && sameValues(a.faceOfVertex, b.faceOfVertex) && sameValues(a.edgeLines, b.edgeLines) && sameValues(a.edgeOfSegment, b.edgeOfSegment);
}
