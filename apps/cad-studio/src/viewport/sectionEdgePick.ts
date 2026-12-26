import { CadNumericPolicy } from '@barocss/cad';
import { cutAfter } from '@barocss/cad-model/doc';
import type { DisplayEdge, DisplayMesh, Vec3 } from '@barocss/cad-model/engine';
import { planeAxis, type SectionPlane } from './sectionView';

function edgeIdentity(mesh: DisplayMesh, edge: DisplayEdge): string | null {
  if (edge.names.length !== 1) return null;
  const adjacent = edge.faces.map(index => mesh.faces[index]?.name);
  if (!adjacent[0] || !adjacent[1] || adjacent[0] === adjacent[1]) return null;
  return JSON.stringify([edge.names[0], adjacent.sort()]);
}

function samePoint(a: Vec3, b: Vec3) {
  return a.every((value, axis) => value === b[axis]);
}

function sameSortedStrings(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const left = [...a].sort();
  const right = [...b].sort();
  return left.every((value, idx) => value === right[idx]);
}

/** True when a face was synthesized as a section cut cap rather than belonging to the source body. */
export function isSectionCapFace(face: DisplayMesh['faces'][number] | undefined, from: number): boolean {
  if (!face) return false;
  return face.id === 'section-cap' || cutAfter(face.name, from);
}

function edgeMidpoint(edge: DisplayEdge): Vec3 {
  return [
    (edge.a[0] + edge.b[0]) * 0.5,
    (edge.a[1] + edge.b[1]) * 0.5,
    (edge.a[2] + edge.b[2]) * 0.5,
  ];
}

function pointToSegmentDistSq(p: Vec3, a: Vec3, b: Vec3): number {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
  const lenSq = abx * abx + aby * aby + abz * abz;
  if (lenSq <= 1e-12) {
    const dx = p[0] - a[0], dy = p[1] - a[1], dz = p[2] - a[2];
    return dx * dx + dy * dy + dz * dz;
  }
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby + (p[2] - a[2]) * abz) / lenSq));
  const cx = a[0] + t * abx - p[0], cy = a[1] + t * aby - p[1], cz = a[2] + t * abz - p[2];
  return cx * cx + cy * cy + cz * cz;
}

function pointToEdgeDistSq(p: Vec3, edge: DisplayEdge): number {
  return pointToSegmentDistSq(p, edge.a, edge.b);
}

/**
 * Resolves a non-cap edge picked on a sectioned mesh (exact split OR clipped visual section)
 * back to its original B-Rep edge index on `source` — supporting both straight and curved
 * (e.g. cylindrical bore) edges as well as edges trimmed by the section plane (#1556).
 */
export function resolveSectionSourceEdge(
  source: DisplayMesh,
  shown: DisplayMesh,
  shownEdgeIndex: number,
  from: number,
): { edge: number | null; cap: boolean } {
  const edge = shown.edges[shownEdgeIndex];
  if (!edge) return { edge: null, cap: false };
  if (edge.faces.some(index => isSectionCapFace(shown.faces[index], from))) {
    return { edge: null, cap: true };
  }
  const shownAdjNames = edge.faces
    .map(index => shown.faces[index]?.name)
    .filter((name): name is string => Boolean(name));
  const hasNames = edge.names.length > 0;

  let candidates: DisplayEdge[] = [];
  if (hasNames && shownAdjNames.length >= 2) {
    candidates = source.edges.filter(src => {
      if (!sameSortedStrings(src.names, edge.names)) return false;
      const srcAdj = src.faces
        .map(index => source.faces[index]?.name)
        .filter((name): name is string => Boolean(name));
      return srcAdj.length === shownAdjNames.length && sameSortedStrings(srcAdj, shownAdjNames);
    });
  }
  if (!candidates.length && hasNames) {
    candidates = source.edges.filter(src => sameSortedStrings(src.names, edge.names));
  }
  if (!candidates.length && shownAdjNames.length >= 2) {
    candidates = source.edges.filter(src => {
      const srcAdj = src.faces
        .map(index => source.faces[index]?.name)
        .filter((name): name is string => Boolean(name));
      return srcAdj.length === shownAdjNames.length && sameSortedStrings(srcAdj, shownAdjNames);
    });
  }
  if (candidates.length === 1) {
    return { edge: candidates[0].index, cap: false };
  }
  if (candidates.length > 1) {
    const mid = edgeMidpoint(edge);
    const isTrimmedOrCurved = shown.faces.some((f, fi) => edge.faces.includes(fi) && f?.kind === 'curved');
    const maxDistSq = isTrimmedOrCurved ? 2500 : 25;
    let bestIdx = -1;
    let bestDist = Infinity;
    let secondDist = Infinity;
    for (const cand of candidates) {
      // Multi-step boolean curved intersection edges trimmed by a section plane shift their chord midpoint;
      // measure distance from shown midpoint + endpoints to the candidate segment for robust disambiguation (#1759).
      const dMid = pointToEdgeDistSq(mid, cand);
      const dA = pointToEdgeDistSq(edge.a, cand);
      const dB = pointToEdgeDistSq(edge.b, cand);
      const d = Math.min(dMid, Math.max(dA, dB));
      if (d < bestDist) {
        secondDist = bestDist;
        bestDist = d;
        bestIdx = cand.index;
      } else if (d < secondDist) {
        secondDist = d;
      }
    }
    if (bestIdx >= 0 && bestDist <= maxDistSq && bestDist < secondDist - 1e-6) {
      return { edge: bestIdx, cap: false };
    }
  }
  return { edge: null, cap: false };
}

/** A single axis Section can reuse a straight source edge only if both native endpoints survive. */
export function retainedSectionEdges(source: DisplayMesh, shown: DisplayMesh, plane: SectionPlane, from: number) {
  const axis = planeAxis(plane), retained = new Map<number, number>();
  if (!axis) return retained;
  const { k, at, keep } = axis;
  const inside = (point: Vec3) => keep === 'positive' ? point[k] > at : point[k] < at;
  const originals = new Map<string, DisplayEdge | null>();
  for (const edge of source.edges) {
    const key = edge.nativeLine ? edgeIdentity(source, edge) : null;
    if (key !== null) originals.set(key, originals.has(key) ? null : edge);
  }
  for (const edge of shown.edges) {
    if (!inside(edge.a) || !inside(edge.b) || edge.faces.some(index => cutAfter(shown.faces[index]?.name ?? '', from))) continue;
    const key = edge.nativeLine ? edgeIdentity(shown, edge) : null, original = key !== null ? originals.get(key) : null;
    if (!original) continue;
    const same = (samePoint(edge.a, original.a) && samePoint(edge.b, original.b))
      || (samePoint(edge.a, original.b) && samePoint(edge.b, original.a));
    if (same) retained.set(edge.index, original.index);
  }
  return retained;
}

export type SectionVertexIds = ReadonlyMap<number, readonly [string, string]>;
export type SectionCornerMesh = { mesh: DisplayMesh; vertices: SectionVertexIds };

/** Prove an entire shown line is one original native edge before borrowing its endpoint IDs. */
export function retainedSectionVertexIds(source: DisplayMesh, shown: DisplayMesh, plane: SectionPlane, from: number): SectionVertexIds {
  const originals = new Map<string, DisplayEdge | null>();
  for (const edge of source.edges) {
    const key = edge.nativeLine && edge.nativeVertices ? edgeIdentity(source, edge) : null;
    if (key !== null) originals.set(key, originals.has(key) ? null : edge);
  }
  const kept = new Map<number, readonly [string, string]>();
  const inside = (point: Vec3) => plane.normal.reduce((value, n, i) => value + n * point[i], 0)
    - plane.offset > CadNumericPolicy.linearTolerance;
  for (const edge of shown.edges) {
    if ((!edge.nativeLine && !edge.nativeFinishLine) || !inside(edge.a) || !inside(edge.b)
      || edge.faces.some(index => cutAfter(shown.faces[index]?.name ?? '', from))) continue;
    const key = edgeIdentity(shown, edge), original = key !== null ? originals.get(key) : null;
    if (!original?.nativeVertices) continue;
    const [a, b] = original.nativeVertices;
    if (samePoint(edge.a, original.a) && samePoint(edge.b, original.b)) kept.set(edge.index, [a, b]);
    else if (samePoint(edge.a, original.b) && samePoint(edge.b, original.a)) kept.set(edge.index, [b, a]);
  }
  return kept;
}
