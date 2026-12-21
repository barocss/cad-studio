export interface MeshWireframeData {
  /** All unique triangle edges (including face diagonals) as packed 3D segments `[x0,y0,z0, x1,y1,z1, ...]`. */
  readonly triangleEdges: Float32Array;
  /** Edges shared by exactly 1 triangle (unsealed hole rims / open sheet boundaries) as packed 3D segments. */
  readonly openBoundaryEdges: Float32Array;
  /** Number of triangles processed (capped by `maxTriangles`). */
  readonly triangleCount: number;
  /** Number of unique welded vertex positions across processed triangles. */
  readonly uniqueVertexCount: number;
  /** Number of open boundary edges (`incidentTriangles === 1`). */
  readonly openBoundaryEdgeCount: number;
  /** True when the input mesh exceeded `maxTriangles` and was truncated. */
  readonly truncated: boolean;
}

export interface BodyMeshLike {
  readonly family?: string;
  readonly key?: string;
  readonly areaBasis?: string;
  readonly isMesh?: boolean;
}

const QUANT_SCALE = 1e4;
/** 2^22 = 4,194,304 -> `lo * EDGE_STRIDE + hi` stays well under `Number.MAX_SAFE_INTEGER` (2^53 - 1). */
const EDGE_STRIDE = 4_194_304;

/**
 * Extracts unique triangle wireframe edges and open-boundary rim edges (`count === 1`) from a triangle mesh.
 * Quantizes vertex coordinates (`Math.round(x * 1e4)`) so split flat-shaded vertices are welded into canonical
 * vertex IDs before counting incident triangles per undirected edge.
 */
export function extractMeshWireframeLines(
  positions: ArrayLike<number>,
  indices: ArrayLike<number>,
  maxTriangles = 120_000,
): MeshWireframeData {
  const vertexCount = Math.floor(positions.length / 3);
  const totalTriangles = Math.floor(indices.length / 3);
  if (vertexCount <= 0 || totalTriangles <= 0 || maxTriangles <= 0) {
    return {
      triangleEdges: new Float32Array(0),
      openBoundaryEdges: new Float32Array(0),
      triangleCount: 0,
      uniqueVertexCount: 0,
      openBoundaryEdgeCount: 0,
      truncated: totalTriangles > Math.max(0, maxTriangles),
    };
  }

  const limit = Math.min(totalTriangles, maxTriangles);
  const truncated = totalTriangles > maxTriangles;

  // Map original vertex index -> canonical welded vertex ID (lazy, only for referenced vertices).
  const canonOf = new Int32Array(vertexCount);
  canonOf.fill(-1);
  const keyToCanon = new Map<string, number>();
  const canonicalCoords: number[] = [];
  let uniqueVertexCount = 0;

  const resolveCanonical = (vi: number): number => {
    if (vi < 0 || vi >= vertexCount) return -1;
    const existing = canonOf[vi];
    if (existing !== -1) return existing;
    const base = vi * 3;
    const x = positions[base];
    const y = positions[base + 1];
    const z = positions[base + 2];
    const qx = Math.round(x * QUANT_SCALE);
    const qy = Math.round(y * QUANT_SCALE);
    const qz = Math.round(z * QUANT_SCALE);
    const key = `${qx},${qy},${qz}`;
    let cid = keyToCanon.get(key);
    if (cid === undefined) {
      cid = uniqueVertexCount++;
      keyToCanon.set(key, cid);
      canonicalCoords.push(x, y, z);
    }
    canonOf[vi] = cid;
    return cid;
  };

  // Undirected edge -> incident triangle count.
  // Use numeric key when uniqueVertexCount stays below EDGE_STRIDE (always true for <= 120k triangles),
  // with a string fallback if a caller passes a huge custom maxTriangles.
  const numericEdgeCounts = new Map<number, number>();
  let fallbackEdgeCounts: Map<string, number> | null = null;

  const recordEdge = (u: number, v: number): void => {
    const lo = u < v ? u : v;
    const hi = u < v ? v : u;
    if (fallbackEdgeCounts === null && hi < EDGE_STRIDE) {
      const k = lo * EDGE_STRIDE + hi;
      numericEdgeCounts.set(k, (numericEdgeCounts.get(k) ?? 0) + 1);
      return;
    }
    if (fallbackEdgeCounts === null) {
      fallbackEdgeCounts = new Map<string, number>();
      for (const [nk, count] of numericEdgeCounts) {
        const nlo = Math.floor(nk / EDGE_STRIDE);
        const nhi = nk - nlo * EDGE_STRIDE;
        fallbackEdgeCounts.set(`${nlo}:${nhi}`, count);
      }
      numericEdgeCounts.clear();
    }
    const sk = `${lo}:${hi}`;
    fallbackEdgeCounts.set(sk, (fallbackEdgeCounts.get(sk) ?? 0) + 1);
  };

  let processedTriangles = 0;
  for (let t = 0; t < limit; t++) {
    const base = t * 3;
    const a = resolveCanonical(indices[base]);
    const b = resolveCanonical(indices[base + 1]);
    const c = resolveCanonical(indices[base + 2]);
    if (a < 0 || b < 0 || c < 0) continue;
    if (a === b || b === c || c === a) continue;
    processedTriangles++;
    recordEdge(a, b);
    recordEdge(b, c);
    recordEdge(c, a);
  }

  let openBoundaryEdgeCount = 0;
  let totalEdgeCount = 0;
  const stringEdges = fallbackEdgeCounts as Map<string, number> | null;

  if (stringEdges === null) {
    totalEdgeCount = numericEdgeCounts.size;
    for (const count of numericEdgeCounts.values()) {
      if (count === 1) openBoundaryEdgeCount++;
    }
    const triangleEdges = new Float32Array(totalEdgeCount * 6);
    const openBoundaryEdges = new Float32Array(openBoundaryEdgeCount * 6);
    let tw = 0;
    let ow = 0;
    for (const [nk, count] of numericEdgeCounts) {
      const lo = Math.floor(nk / EDGE_STRIDE);
      const hi = nk - lo * EDGE_STRIDE;
      const a3 = lo * 3;
      const b3 = hi * 3;
      const ax = canonicalCoords[a3];
      const ay = canonicalCoords[a3 + 1];
      const az = canonicalCoords[a3 + 2];
      const bx = canonicalCoords[b3];
      const by = canonicalCoords[b3 + 1];
      const bz = canonicalCoords[b3 + 2];
      triangleEdges[tw++] = ax;
      triangleEdges[tw++] = ay;
      triangleEdges[tw++] = az;
      triangleEdges[tw++] = bx;
      triangleEdges[tw++] = by;
      triangleEdges[tw++] = bz;
      if (count === 1) {
        openBoundaryEdges[ow++] = ax;
        openBoundaryEdges[ow++] = ay;
        openBoundaryEdges[ow++] = az;
        openBoundaryEdges[ow++] = bx;
        openBoundaryEdges[ow++] = by;
        openBoundaryEdges[ow++] = bz;
      }
    }
    return {
      triangleEdges,
      openBoundaryEdges,
      triangleCount: processedTriangles,
      uniqueVertexCount,
      openBoundaryEdgeCount,
      truncated,
    };
  }

  totalEdgeCount = stringEdges.size;
  for (const count of stringEdges.values()) {
    if (count === 1) openBoundaryEdgeCount++;
  }
  const triangleEdges = new Float32Array(totalEdgeCount * 6);
  const openBoundaryEdges = new Float32Array(openBoundaryEdgeCount * 6);
  let tw = 0;
  let ow = 0;
  for (const [sk, count] of stringEdges) {
    const sep = sk.indexOf(':');
    const lo = Number(sk.slice(0, sep));
    const hi = Number(sk.slice(sep + 1));
    const a3 = lo * 3;
    const b3 = hi * 3;
    const ax = canonicalCoords[a3];
    const ay = canonicalCoords[a3 + 1];
    const az = canonicalCoords[a3 + 2];
    const bx = canonicalCoords[b3];
    const by = canonicalCoords[b3 + 1];
    const bz = canonicalCoords[b3 + 2];
    triangleEdges[tw++] = ax;
    triangleEdges[tw++] = ay;
    triangleEdges[tw++] = az;
    triangleEdges[tw++] = bx;
    triangleEdges[tw++] = by;
    triangleEdges[tw++] = bz;
    if (count === 1) {
      openBoundaryEdges[ow++] = ax;
      openBoundaryEdges[ow++] = ay;
      openBoundaryEdges[ow++] = az;
      openBoundaryEdges[ow++] = bx;
      openBoundaryEdges[ow++] = by;
      openBoundaryEdges[ow++] = bz;
    }
  }
  return {
    triangleEdges,
    openBoundaryEdges,
    triangleCount: processedTriangles,
    uniqueVertexCount,
    openBoundaryEdgeCount,
    truncated,
  };
}

/**
 * Deterministically identifies whether a display body represents a faceted/imported mesh body
 * (avoiding false positives on analytic B-Rep solids).
 */
export function isFacetedDisplayBody(
  body: BodyMeshLike | null | undefined,
  meshBodyKeys?: ReadonlySet<string>,
): boolean {
  if (!body) return false;
  if (body.isMesh === true) return true;
  if (body.family === 'faceted') return true;
  if (body.areaBasis === 'display mesh') return true;
  if (meshBodyKeys && body.key && meshBodyKeys.has(body.key)) return true;
  return false;
}
