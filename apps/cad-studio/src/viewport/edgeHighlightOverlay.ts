import type { BodyResult } from '@barocss/cad-model/engine';

export type Vec3Tuple = [number, number, number];

export interface OverlayEdgeRef {
  readonly body: number;
  readonly edge: number;
}

export interface EdgeHighlightOverlayResult {
  readonly pathD: string;
  readonly endpoints: readonly [number, number][];
  readonly segmentCount: number;
}

export interface ProjectBodyEdgeOverlayInput {
  readonly bodies: readonly BodyResult[];
  readonly edgeRefs: readonly OverlayEdgeRef[];
  readonly projectSegment: (
    a: Vec3Tuple,
    b: Vec3Tuple,
  ) => readonly [readonly [number, number], readonly [number, number]] | null;
  readonly hiddenBodies?: ReadonlySet<number> | null;
  readonly offsets?: ReadonlyMap<number, readonly [number, number, number]> | readonly (readonly [number, number, number])[] | null;
  readonly transforms?: ReadonlyMap<number, ArrayLike<number>> | Readonly<Record<number, ArrayLike<number>>> | null;
}

const CHAIN_TOL_PX = 0.75;
const CLOSED_EDGE_TOL_MM = 1e-3;

function fmtPx(v: number): string {
  return (Math.round(v * 10) / 10).toString();
}

function getOffset(
  offsets: ProjectBodyEdgeOverlayInput['offsets'],
  idx: number,
): readonly [number, number, number] | undefined {
  if (!offsets) return undefined;
  return offsets instanceof Map ? offsets.get(idx) : (offsets as readonly (readonly [number, number, number])[])[idx];
}

function getTransform(
  transforms: ProjectBodyEdgeOverlayInput['transforms'],
  idx: number,
): ArrayLike<number> | undefined {
  if (!transforms) return undefined;
  return transforms instanceof Map
    ? transforms.get(idx)
    : (transforms as Readonly<Record<number, ArrayLike<number>>>)[idx];
}

function applyBodyTransform(
  pt: readonly [number, number, number],
  tr?: ArrayLike<number>,
  off?: readonly [number, number, number],
): Vec3Tuple {
  let x = pt[0];
  let y = pt[1];
  let z = pt[2];
  if (tr && tr.length >= 16) {
    const nx = tr[0] * x + tr[4] * y + tr[8] * z + tr[12];
    const ny = tr[1] * x + tr[5] * y + tr[9] * z + tr[13];
    const nz = tr[2] * x + tr[6] * y + tr[10] * z + tr[14];
    x = nx;
    y = ny;
    z = nz;
  }
  if (off) {
    x += off[0];
    y += off[1];
    z += off[2];
  }
  return [x, y, z];
}

function isFiniteVec3(v: unknown): v is readonly [number, number, number] {
  return (
    Array.isArray(v)
    && v.length >= 3
    && Number.isFinite(v[0])
    && Number.isFinite(v[1])
    && Number.isFinite(v[2])
  );
}

function dist3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
}

/**
 * Project one or more 3D B-Rep body edges (straight, curved arc, B-spline, or closed loop)
 * into a compact batched SVG `<path d="...">` + open-edge endpoint dots for zero-z-fighting
 * Retina-crisp 3D edge hover and selection highlights (#161).
 */
export function projectBodyEdgeOverlay({
  bodies,
  edgeRefs,
  projectSegment,
  hiddenBodies,
  offsets,
  transforms,
}: ProjectBodyEdgeOverlayInput): EdgeHighlightOverlayResult {
  if (!edgeRefs.length) {
    return { pathD: '', endpoints: [], segmentCount: 0 };
  }

  const cmds: string[] = [];
  const endpoints: [number, number][] = [];
  let segmentCount = 0;

  // Group requested edge indices per body so we scan each body's `edgeOfSegment` at most once.
  const byBody = new Map<number, Set<number>>();
  for (const ref of edgeRefs) {
    if (hiddenBodies?.has(ref.body)) continue;
    const body = bodies[ref.body];
    if (!body?.mesh) continue;
    let set = byBody.get(ref.body);
    if (!set) {
      set = new Set<number>();
      byBody.set(ref.body, set);
    }
    set.add(ref.edge);
  }

  for (const [bodyIdx, edgeSet] of byBody) {
    const body = bodies[bodyIdx];
    const mesh = body?.mesh;
    if (!mesh) continue;
    const tr = getTransform(transforms, bodyIdx);
    const off = getOffset(offsets, bodyIdx);

    const segsByEdge = new Map<number, [Vec3Tuple, Vec3Tuple][]>();
    const L = mesh.edgeLines;
    const edgeOfSeg = mesh.edgeOfSegment;
    if (L && edgeOfSeg && L.length >= 6) {
      const totalSegs = Math.floor(L.length / 6);
      for (let s = 0; s < totalSegs; s++) {
        const edgeIdx = edgeOfSeg[2 * s];
        if (!edgeSet.has(edgeIdx)) continue;
        let list = segsByEdge.get(edgeIdx);
        if (!list) {
          list = [];
          segsByEdge.set(edgeIdx, list);
        }
        const p0 = applyBodyTransform([L[6 * s], L[6 * s + 1], L[6 * s + 2]], tr, off);
        const p1 = applyBodyTransform([L[6 * s + 3], L[6 * s + 4], L[6 * s + 5]], tr, off);
        list.push([p0, p1]);
      }
    }

    for (const edgeIdx of edgeSet) {
      const info = mesh.edges[edgeIdx];
      const hasEndpoints = Boolean(info && isFiniteVec3(info.a) && isFiniteVec3(info.b));
      let segs = segsByEdge.get(edgeIdx);
      if ((!segs || segs.length === 0) && hasEndpoints && info) {
        const a = applyBodyTransform(info.a, tr, off);
        const b = applyBodyTransform(info.b, tr, off);
        segs = [[a, b]];
      }
      if (!segs || segs.length === 0) continue;

      let penX = Number.NaN;
      let penY = Number.NaN;
      for (const [p0, p1] of segs) {
        const proj = projectSegment(p0, p1);
        if (!proj) {
          penX = Number.NaN;
          penY = Number.NaN;
          continue;
        }
        const [[x0, y0], [x1, y1]] = proj;
        if (!Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(x1) || !Number.isFinite(y1)) {
          penX = Number.NaN;
          penY = Number.NaN;
          continue;
        }
        if (
          Number.isFinite(penX)
          && Math.abs(x0 - penX) <= CHAIN_TOL_PX
          && Math.abs(y0 - penY) <= CHAIN_TOL_PX
        ) {
          cmds.push(`L${fmtPx(x1)} ${fmtPx(y1)}`);
        } else {
          cmds.push(`M${fmtPx(x0)} ${fmtPx(y0)} L${fmtPx(x1)} ${fmtPx(y1)}`);
        }
        penX = x1;
        penY = y1;
        segmentCount += 1;
      }

      // Emit crisp endpoint dots only on open edges (not closed circles/loops where a ≈ b)
      if (hasEndpoints && info && dist3(info.a, info.b) > CLOSED_EDGE_TOL_MM) {
        const aW = applyBodyTransform(info.a, tr, off);
        const bW = applyBodyTransform(info.b, tr, off);
        const pa = projectSegment(aW, aW)?.[0];
        const pb = projectSegment(bW, bW)?.[0];
        if (pa && Number.isFinite(pa[0]) && Number.isFinite(pa[1])) endpoints.push([pa[0], pa[1]]);
        if (pb && Number.isFinite(pb[0]) && Number.isFinite(pb[1])) endpoints.push([pb[0], pb[1]]);
      }
    }
  }

  return {
    pathD: cmds.join(' '),
    endpoints,
    segmentCount,
  };
}
