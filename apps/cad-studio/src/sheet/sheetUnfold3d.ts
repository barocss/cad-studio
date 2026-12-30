import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { FlatLoop, FlatSegment } from '@barocss/cad-sheet';
import { expandFlatPatternForms } from './expandFlatPatternForms';

type XY = readonly [number, number];

function signedArea2D(ring: readonly XY[]): number {
  let area2 = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    area2 += a[0] * b[1] - b[0] * a[1];
  }
  return area2 * 0.5;
}

function sampleFlatSegment(seg: FlatSegment): XY[] {
  if (seg.kind === 'line') {
    return [seg.a, seg.b];
  }
  if (seg.kind === 'arc') {
    const [cx, cy] = seg.center;
    const r = seg.radius;
    if (!(Number.isFinite(r) && r > 1e-6)) return [seg.start, seg.end];
    const a0 = Math.atan2(seg.start[1] - cy, seg.start[0] - cx);
    const a1 = Math.atan2(seg.end[1] - cy, seg.end[0] - cx);
    let sweep = a1 - a0;
    if (seg.ccw) {
      while (sweep <= 1e-9) sweep += Math.PI * 2;
    } else {
      while (sweep >= -1e-9) sweep -= Math.PI * 2;
    }
    const steps = Math.max(4, Math.min(48, Math.ceil((Math.abs(sweep) / (Math.PI * 2)) * 32)));
    const pts: XY[] = [seg.start];
    for (let i = 1; i < steps; i++) {
      const ang = a0 + (sweep * i) / steps;
      pts.push([cx + Math.cos(ang) * r, cy + Math.sin(ang) * r]);
    }
    pts.push(seg.end);
    return pts;
  }
  // Spline fallback: sample control polygon endpoints cleanly.
  if (seg.kind === 'spline' && Array.isArray(seg.control) && seg.control.length >= 2) {
    return [...seg.control];
  }
  return [];
}

function sampleFlatLoop(loop: FlatLoop): XY[] {
  const raw: XY[] = [];
  for (const seg of loop.segments ?? []) {
    const pts = sampleFlatSegment(seg);
    for (const pt of pts) {
      if (!Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) continue;
      const prev = raw[raw.length - 1];
      if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 1e-5) {
        raw.push([pt[0], pt[1]]);
      }
    }
  }
  if (raw.length > 2) {
    const first = raw[0]!;
    const last = raw[raw.length - 1]!;
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= 1e-5) {
      raw.pop();
    }
  }
  return raw;
}

function cross2D(a: XY, b: XY, c: XY): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function pointInTriangle2D(p: XY, a: XY, b: XY, c: XY): boolean {
  const c1 = cross2D(a, b, p);
  const c2 = cross2D(b, c, p);
  const c3 = cross2D(c, a, p);
  return c1 >= -1e-9 && c2 >= -1e-9 && c3 >= -1e-9;
}

function segsIntersectStrict2D(a: XY, b: XY, c: XY, d: XY): boolean {
  const d1 = cross2D(a, b, c);
  const d2 = cross2D(a, b, d);
  const d3 = cross2D(c, d, a);
  const d4 = cross2D(c, d, b);
  return ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9))
    && ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9));
}

function pointInTriangleUnoriented2D(p: XY, a: XY, b: XY, c: XY): boolean {
  const area2 = cross2D(a, b, c);
  if (area2 > 0) return pointInTriangle2D(p, a, b, c);
  if (area2 < 0) return pointInTriangle2D(p, a, c, b);
  return false;
}

/** True if ray from `curr` toward `target` lies inside the interior sector of CCW polygon corner (prev, curr, next). */
function inInteriorConeCCW(prev: XY, curr: XY, next: XY, target: XY): boolean {
  if (cross2D(prev, curr, next) > 1e-9) {
    // Strictly convex corner: target must be strictly left of (curr->next) and (prev->curr).
    return cross2D(curr, target, prev) < -1e-9 && cross2D(curr, next, target) > 1e-9;
  }
  // Reflex or straight corner: target must NOT lie in the exterior wedge.
  return !(cross2D(curr, target, next) < -1e-9 && cross2D(curr, prev, target) > 1e-9);
}

/**
 * Finds a mutually visible vertex on CCW polygon `poly` from the rightmost vertex `holePt` of a CW hole
 * using Eberly's +X ray-cast + minimum-angle reflex-vertex rule so bridges never cut across the hole
 * interior or reflex notches (#1536).
 */
function findHoleBridgeVertex(poly: readonly XY[], holePt: XY): number {
  const n = poly.length;
  const mx = holePt[0];
  const my = holePt[1];
  let bestIx = Infinity;
  let bestEdge = -1;
  let exactVertIdx = -1;

  for (let i = 0; i < n; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    // Handle horizontal edge lying right on the +X ray.
    if (Math.abs(a[1] - my) <= 1e-9 && Math.abs(b[1] - my) <= 1e-9) {
      if (Math.max(a[0], b[0]) < mx - 1e-9) continue;
      const candX = a[0] >= mx - 1e-9 ? a[0] : b[0];
      if (candX < bestIx - 1e-9) {
        bestIx = candX;
        bestEdge = i;
        exactVertIdx = a[0] >= mx - 1e-9 ? i : (i + 1) % n;
      }
      continue;
    }
    // Rightward-visible boundary edges of a CCW ring cross the +X ray upward (a.y <= my <= b.y).
    if (!(a[1] <= my + 1e-9 && b[1] >= my - 1e-9 && b[1] - a[1] > 1e-9)) continue;
    const t = (my - a[1]) / (b[1] - a[1]);
    const ix = a[0] + t * (b[0] - a[0]);
    if (ix < mx - 1e-9) continue;
    if (ix < bestIx - 1e-9) {
      bestIx = ix;
      bestEdge = i;
      if (Math.abs(ix - a[0]) <= 1e-7 && Math.abs(my - a[1]) <= 1e-7) {
        exactVertIdx = i;
      } else if (Math.abs(ix - b[0]) <= 1e-7 && Math.abs(my - b[1]) <= 1e-7) {
        exactVertIdx = (i + 1) % n;
      } else {
        exactVertIdx = -1;
      }
    }
  }

  // Exact vertex hit (also disambiguates duplicate vertex occurrences from earlier bridges via interior cone).
  if (exactVertIdx >= 0) {
    const hit = poly[exactVertIdx]!;
    for (let i = 0; i < n; i++) {
      const p = poly[i]!;
      if (Math.hypot(p[0] - hit[0], p[1] - hit[1]) > 1e-7) continue;
      if (inInteriorConeCCW(poly[(i + n - 1) % n]!, p, poly[(i + 1) % n]!, holePt)) {
        return i;
      }
    }
    return exactVertIdx;
  }

  if (bestEdge >= 0) {
    const nextIdx = (bestEdge + 1) % n;
    const a = poly[bestEdge]!;
    const b = poly[nextIdx]!;
    const pIdx = a[0] >= b[0] ? bestEdge : nextIdx;
    const pPt = poly[pIdx]!;
    const hitPt: XY = [bestIx, my];

    // Check reflex vertices inside triangle (holePt, hitPt, pPt) to prevent crossing concave notches.
    let bestReflexIdx = -1;
    let bestTan = Infinity;
    let bestDist = Infinity;
    for (let i = 0; i < n; i++) {
      if (i === bestEdge || i === nextIdx) continue;
      const r = poly[i]!;
      if (r[0] < mx - 1e-9) continue;
      if (Math.hypot(r[0] - mx, r[1] - my) <= 1e-7) continue;
      const prev = poly[(i + n - 1) % n]!;
      const next = poly[(i + 1) % n]!;
      // Skip strictly convex vertices; only reflex/flat corners can occlude segment (holePt -> pPt).
      if (cross2D(prev, r, next) > 1e-9) continue;
      if (!pointInTriangleUnoriented2D(r, holePt, hitPt, pPt)) continue;
      if (!inInteriorConeCCW(prev, r, next, holePt)) continue;
      const dx = Math.max(1e-12, r[0] - mx);
      const tanAngle = Math.abs(r[1] - my) / dx;
      const dist = Math.hypot(r[0] - mx, r[1] - my);
      if (tanAngle < bestTan - 1e-9 || (Math.abs(tanAngle - bestTan) <= 1e-9 && dist < bestDist)) {
        bestTan = tanAngle;
        bestDist = dist;
        bestReflexIdx = i;
      }
    }
    if (bestReflexIdx >= 0) return bestReflexIdx;

    // Disambiguate if pPt shares coordinates with a previously bridged outer vertex.
    for (let i = 0; i < n; i++) {
      const p = poly[i]!;
      if (Math.hypot(p[0] - pPt[0], p[1] - pPt[1]) > 1e-7) continue;
      if (inInteriorConeCCW(poly[(i + n - 1) % n]!, p, poly[(i + 1) % n]!, holePt)) {
        return i;
      }
    }
    return pIdx;
  }

  // Numerical fallback: shortest unblocked vertex in the +X half-plane (or global if none).
  for (const requireRight of [true, false]) {
    let bestOuterIdx = -1;
    let bestDist = Infinity;
    for (let oi = 0; oi < n; oi++) {
      const cand = poly[oi]!;
      if (requireRight && cand[0] < mx - 1e-9) continue;
      const dist = Math.hypot(cand[0] - mx, cand[1] - my);
      if (dist >= bestDist) continue;
      let blocked = false;
      for (let e = 0; e < n; e++) {
        if (e === oi || (e + 1) % n === oi) continue;
        if (segsIntersectStrict2D(holePt, cand, poly[e]!, poly[(e + 1) % n]!)) {
          blocked = true;
          break;
        }
      }
      if (!blocked) {
        bestDist = dist;
        bestOuterIdx = oi;
      }
    }
    if (bestOuterIdx >= 0) return bestOuterIdx;
  }
  return 0;
}

function mergeHolesIntoOuterCCW(outerCCW: readonly XY[], holesCW: readonly (readonly XY[])[]): XY[] {
  let poly: XY[] = [...outerCCW];
  if (holesCW.length === 0) return poly;
  // Sort holes by rightmost X descending so each bridge connects cleanly without crossing unmerged holes.
  const sortedHoles = [...holesCW]
    .filter(h => h.length >= 3)
    .map(h => {
      let maxIdx = 0;
      for (let i = 1; i < h.length; i++) {
        if (h[i]![0] > h[maxIdx]![0]) maxIdx = i;
      }
      return { hole: h, maxIdx, maxX: h[maxIdx]![0] };
    })
    .sort((a, b) => b.maxX - a.maxX);

  for (const { hole, maxIdx } of sortedHoles) {
    const holePt = hole[maxIdx]!;
    const bestOuterIdx = findHoleBridgeVertex(poly, holePt);
    const rotatedHole: XY[] = [];
    for (let k = 0; k < hole.length; k++) {
      rotatedHole.push(hole[(maxIdx + k) % hole.length]!);
    }
    poly = [
      ...poly.slice(0, bestOuterIdx + 1),
      ...rotatedHole,
      hole[maxIdx]!,
      poly[bestOuterIdx]!,
      ...poly.slice(bestOuterIdx + 1),
    ];
  }
  return poly;
}

function earClipCCW(ring: readonly XY[]): [number, number, number][] {
  const n = ring.length;
  if (n < 3) return [];
  const idx: number[] = [];
  for (let i = 0; i < n; i++) idx.push(i);
  const tris: [number, number, number][] = [];
  let guard = n * n + 16;
  while (idx.length > 3 && guard-- > 0) {
    let clipped = false;
    const m = idx.length;
    for (let i = 0; i < m; i++) {
      const iPrev = idx[(i + m - 1) % m]!;
      const iCurr = idx[i]!;
      const iNext = idx[(i + 1) % m]!;
      const a = ring[iPrev]!;
      const b = ring[iCurr]!;
      const c = ring[iNext]!;
      const area2 = cross2D(a, b, c);
      if (area2 <= 1e-9) continue;
      let containsAny = false;
      for (let j = 0; j < m; j++) {
        const k = idx[j]!;
        if (k === iPrev || k === iCurr || k === iNext) continue;
        const p = ring[k]!;
        if (
          Math.hypot(p[0] - a[0], p[1] - a[1]) <= 1e-7
          || Math.hypot(p[0] - b[0], p[1] - b[1]) <= 1e-7
          || Math.hypot(p[0] - c[0], p[1] - c[1]) <= 1e-7
        ) continue;
        if (pointInTriangle2D(p, a, b, c)) {
          containsAny = true;
          break;
        }
      }
      if (containsAny) continue;
      tris.push([iPrev, iCurr, iNext]);
      idx.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) {
      // Degenerate/collinear fallback: clip the most convex remaining corner so we never drop triangles.
      let bestI = 0;
      let bestArea = -Infinity;
      for (let i = 0; i < m; i++) {
        const a = ring[idx[(i + m - 1) % m]!]!;
        const b = ring[idx[i]!]!;
        const c = ring[idx[(i + 1) % m]!]!;
        const a2 = cross2D(a, b, c);
        if (a2 > bestArea) {
          bestArea = a2;
          bestI = i;
        }
      }
      const iPrev = idx[(bestI + m - 1) % m]!;
      const iCurr = idx[bestI]!;
      const iNext = idx[(bestI + 1) % m]!;
      if (bestArea > 1e-12) tris.push([iPrev, iCurr, iNext]);
      idx.splice(bestI, 1);
    }
  }
  if (idx.length === 3) {
    const a = ring[idx[0]!]!;
    const b = ring[idx[1]!]!;
    const c = ring[idx[2]!]!;
    if (cross2D(a, b, c) > 1e-12) {
      tris.push([idx[0]!, idx[1]!, idx[2]!]);
    }
  }
  return tris;
}

/**
 * Builds an in-place 3D unfolded flat-blank preview `BodyResult` from a sheet-metal body's
 * evaluated `flat` pattern (`loops` contour + inner cutout holes + `bends` + `thickness`, #1441, #1541).
 *
 * Extrudes the actual developed 2D polygon contour(s) (e.g., triangulated press-brake fan for
 * square-to-round Lofted Flange, notched L/U/T blanks for flanged sheet metal) instead of a
 * bounding-box rectangle, and draws all bend centerlines (`bend.centre` / `bend.arc`) on the top face.
 */
export function buildUnfoldedSheet3DBody(
  body: BodyResult,
  nodes?: readonly StudioDoc['nodes'][number][],
): BodyResult | null {
  const flat = body.flat && nodes?.length ? expandFlatPatternForms(body.flat, nodes) : body.flat;
  if (!flat) return null;
  const minX = flat.box.min[0];
  const minY = flat.box.min[1];
  const maxX = flat.box.max[0];
  const maxY = flat.box.max[1];
  const w = maxX - minX;
  const h = maxY - minY;
  if (!(Number.isFinite(w) && Number.isFinite(h) && w > 1e-6 && h > 1e-6)) return null;
  const t = Number.isFinite(flat.thickness) && flat.thickness > 1e-6 ? flat.thickness : 1.5;

  // Anchor the unfolded blank's XY min corner to the original body's XY min corner at z = body.mesh.bounds.min[2]
  // so unfolding a flange extends along its flat-pattern axes and updates CoM instead of pinning CoM to the folded base center (#1833).
  const origBounds = body.mesh.bounds;
  const origMinX = origBounds && Number.isFinite(origBounds.min[0]) ? origBounds.min[0] : 0;
  const origMinY = origBounds && Number.isFinite(origBounds.min[1]) ? origBounds.min[1] : 0;
  const z0 = origBounds && Number.isFinite(origBounds.min[2]) ? origBounds.min[2] : 0;
  const z1 = z0 + t;
  const offX = origMinX - minX;
  const offY = origMinY - minY;
  const x0 = origMinX;
  const x1 = origMinX + w;
  const y0 = origMinY;
  const y1 = origMinY + h;

  // Extract outer & inner hole loops from `flat.loops` (fallback to flat.box rectangle only if loops are absent).
  const rawLoops = Array.isArray(flat.loops) ? flat.loops : [];
  const sampledLoops = rawLoops
    .map(loop => ({ outer: Boolean(loop.outer), pts: sampleFlatLoop(loop).map(([px, py]): XY => [px + offX, py + offY]) }))
    .filter(l => l.pts.length >= 3 && Math.abs(signedArea2D(l.pts)) > 1e-5);

  const outerEntry = sampledLoops.find(l => l.outer) ?? sampledLoops[0];
  const outerCCW: XY[] = outerEntry
    ? (signedArea2D(outerEntry.pts) >= 0 ? outerEntry.pts : [...outerEntry.pts].reverse())
    : [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const holeLoopsCW: XY[][] = outerEntry
    ? sampledLoops
        .filter(l => l !== outerEntry)
        .map(l => (signedArea2D(l.pts) <= 0 ? l.pts : [...l.pts].reverse()))
    : [];

  const mergedRing = mergeHolesIntoOuterCCW(outerCCW, holeLoopsCW);
  const capTris = earClipCCW(mergedRing);
  // If triangulation fails on a degenerate contour, safely fall back to the bounding rectangle.
  const useFallbackRect = capTris.length === 0;
  const effectiveRing: XY[] = useFallbackRect ? [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] : mergedRing;
  const effectiveTris: [number, number, number][] = useFallbackRect ? [[0, 1, 2], [0, 2, 3]] : capTris;
  const effectiveWallLoops: XY[][] = useFallbackRect ? [effectiveRing] : [outerCCW, ...holeLoopsCW];

  const posList: number[] = [];
  const normList: number[] = [];
  const idxList: number[] = [];
  const faceOfVertList: number[] = [];
  const edgeSegs: number[] = [];

  // Face 0: Top (+Z)
  const topBase = posList.length / 3;
  for (const [px, py] of effectiveRing) {
    posList.push(px, py, z1);
    normList.push(0, 0, 1);
    faceOfVertList.push(0);
  }
  for (const [a, b, c] of effectiveTris) {
    idxList.push(topBase + a, topBase + b, topBase + c);
  }

  // Face 1: Bottom (-Z, reversed winding)
  const botBase = posList.length / 3;
  for (const [px, py] of effectiveRing) {
    posList.push(px, py, z0);
    normList.push(0, 0, -1);
    faceOfVertList.push(1);
  }
  for (const [a, b, c] of effectiveTris) {
    idxList.push(botBase + a, botBase + c, botBase + b);
  }

  // Side walls (face 2+) for outer boundary and each inner hole cutout loop
  let nextFaceId = 2;
  const sideFaces: Array<{
    name: string;
    kind: 'planar';
    normal: [number, number, number];
    area: number;
    centroid: [number, number, number];
  }> = [];
  for (const loop of effectiveWallLoops) {
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i]!;
      const b = loop[(i + 1) % loop.length]!;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const segLen = Math.hypot(dx, dy);
      if (segLen <= 1e-6) continue;
      // For CCW outer loop, outward normal is (dy, -dx); for CW hole loop, (dy, -dx) points inward into the hole.
      const nx = dy / segLen;
      const ny = -dx / segLen;
      const vBase = posList.length / 3;
      const faceId = nextFaceId++;
      posList.push(
        a[0], a[1], z0,
        b[0], b[1], z0,
        b[0], b[1], z1,
        a[0], a[1], z1,
      );
      normList.push(
        nx, ny, 0,
        nx, ny, 0,
        nx, ny, 0,
        nx, ny, 0,
      );
      faceOfVertList.push(faceId, faceId, faceId, faceId);
      idxList.push(vBase, vBase + 1, vBase + 2, vBase, vBase + 2, vBase + 3);
      sideFaces.push({
        name: `unfold.side${faceId - 2}`,
        kind: 'planar',
        normal: [nx, ny, 0],
        area: segLen * t,
        centroid: [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (z0 + z1) * 0.5],
      });
      // Top & bottom perimeter edges
      edgeSegs.push(a[0], a[1], z1, b[0], b[1], z1);
      edgeSegs.push(a[0], a[1], z0, b[0], b[1], z0);
    }
  }
  const perimeterEdgeCount = edgeSegs.length / 6;

  // Bend centerlines on the top face so bend / press-brake facet locations are clearly visible in 3D.
  const bendList = Array.isArray(flat.bends) ? flat.bends : [];
  for (const bend of bendList) {
    if (!bend) continue;
    if (bend.arc) {
      const pts = sampleFlatSegment({
        kind: 'arc',
        center: bend.arc.center,
        radius: bend.arc.radius,
        start: bend.arc.start,
        end: bend.arc.end,
        ccw: bend.arc.ccw,
      });
      for (let k = 0; k + 1 < pts.length; k++) {
        const p0 = pts[k]!;
        const p1 = pts[k + 1]!;
        edgeSegs.push(p0[0] + offX, p0[1] + offY, z1 + 0.03, p1[0] + offX, p1[1] + offY, z1 + 0.03);
      }
      continue;
    }
    const centre = bend.centre;
    if (Array.isArray(centre) && centre.length >= 2 && centre[0] && centre[1]) {
      const bx0 = centre[0][0] + offX;
      const by0 = centre[0][1] + offY;
      const bx1 = centre[1][0] + offX;
      const by1 = centre[1][1] + offY;
      if ([bx0, by0, bx1, by1].every(Number.isFinite)) {
        edgeSegs.push(bx0, by0, z1 + 0.03, bx1, by1, z1 + 0.03);
      }
    }
  }

  // Forming outlines, lance cuts, and centerlines (e.g., louvers, beads, bridge lances, dimples) on the top face (#2008).
  const pushFlatSegOnTop = (seg: FlatSegment) => {
    const pts = sampleFlatSegment(seg);
    for (let k = 0; k + 1 < pts.length; k++) {
      const p0 = pts[k]!;
      const p1 = pts[k + 1]!;
      const ax = p0[0] + offX;
      const ay = p0[1] + offY;
      const bx = p1[0] + offX;
      const by = p1[1] + offY;
      if ([ax, ay, bx, by].every(Number.isFinite) && Math.hypot(bx - ax, by - ay) > 1e-6) {
        edgeSegs.push(ax, ay, z1 + 0.03, bx, by, z1 + 0.03);
      }
    }
  };
  const formList = Array.isArray(flat.forms) ? flat.forms : [];
  for (const form of formList) {
    if (!form) continue;
    for (const loop of form.outline ?? []) {
      for (const seg of loop) pushFlatSegOnTop(seg);
    }
    for (const cut of form.lanceCuts ?? []) {
      for (const seg of cut) pushFlatSegOnTop(seg);
    }
    for (const seg of form.centerline ?? []) {
      pushFlatSegOnTop(seg);
    }
  }

  const edgeCount = edgeSegs.length / 6;
  const edgeOfVertex = new Float32Array(edgeCount * 2);
  const edges = [];
  for (let ei = 0; ei < edgeCount; ei++) {
    edgeOfVertex[ei * 2] = ei;
    edgeOfVertex[ei * 2 + 1] = ei;
    const o = ei * 6;
    const ax = edgeSegs[o]!;
    const ay = edgeSegs[o + 1]!;
    const az = edgeSegs[o + 2]!;
    const bx = edgeSegs[o + 3]!;
    const by = edgeSegs[o + 4]!;
    const bz = edgeSegs[o + 5]!;
    edges.push({
      id: `unfold.e${ei}`,
      name: `unfold.e${ei}`,
      kind: 'straight' as const,
      straight: true,
      a: [ax, ay, az] as [number, number, number],
      b: [bx, by, bz] as [number, number, number],
      length: Math.hypot(bx - ax, by - ay, bz - az),
      faces: ei < perimeterEdgeCount ? [0, 2] : [0],
      boundary: false,
    });
  }

  // Compute exact 2D area-weighted centroid of the triangulated developed blank so asymmetric L/U/T
  // unfolded sheet bodies report their true center of mass rather than staying pinned to the base plate (#1760).
  let triArea2Sum = 0;
  let triCxSum = 0;
  let triCySum = 0;
  for (const [ai, bi, ci] of effectiveTris) {
    const a = effectiveRing[ai]!;
    const b = effectiveRing[bi]!;
    const c = effectiveRing[ci]!;
    const a2 = cross2D(a, b, c);
    if (!Number.isFinite(a2)) continue;
    triArea2Sum += a2;
    triCxSum += a2 * (a[0] + b[0] + c[0]) / 3;
    triCySum += a2 * (a[1] + b[1] + c[1]) / 3;
  }
  const unfoldedArea = Math.abs(triArea2Sum) * 0.5;
  const fallbackCx = (x0 + x1) * 0.5;
  const fallbackCy = (y0 + y1) * 0.5;
  const comX = Math.abs(triArea2Sum) > 1e-9 && Number.isFinite(triCxSum / triArea2Sum) ? triCxSum / triArea2Sum : fallbackCx;
  const comY = Math.abs(triArea2Sum) > 1e-9 && Number.isFinite(triCySum / triArea2Sum) ? triCySum / triArea2Sum : fallbackCy;
  const comZ = (z0 + z1) * 0.5;
  const areaTop = Number.isFinite(flat.area) && flat.area > 1e-6 ? flat.area : (unfoldedArea > 1e-6 ? unfoldedArea : w * h);
  const faces = [
    { name: 'unfold.top', kind: 'planar' as const, normal: [0, 0, 1] as [number, number, number], area: areaTop, centroid: [comX, comY, z1] as [number, number, number] },
    { name: 'unfold.bottom', kind: 'planar' as const, normal: [0, 0, -1] as [number, number, number], area: areaTop, centroid: [comX, comY, z0] as [number, number, number] },
    ...sideFaces,
  ];

  const unfoldedBounds = { min: [x0, y0, z0] as [number, number, number], max: [x1, y1, z1] as [number, number, number] };
  return {
    ...body,
    // Override folded nativeBounds so inspector & fitBounds read the unfolded blank's exact extents (#1603).
    nativeBounds: unfoldedBounds,
    centroid: [comX, comY, comZ] as [number, number, number],
    volume: unfoldedArea > 1e-6 ? unfoldedArea * t : body.volume,
    mesh: {
      ...body.mesh,
      positions: new Float32Array(posList),
      normals: new Float32Array(normList),
      indices: new Uint32Array(idxList),
      faceOfVertex: new Float32Array(faceOfVertList),
      edgeLines: new Float32Array(edgeSegs),
      edgeOfSegment: edgeOfVertex,
      // Clear folded detail overrides (cylinderDetail / smoothDetail / loftDetail / bandDetail / arcSweepDetail)
      // so Viewport renders the unfolded flat plate instead of re-substituting the bent mesh (#1603, #1550, #1541).
      smoothDetail: undefined,
      loftDetail: undefined,
      cylinderDetail: undefined,
      bandDetail: undefined,
      arcSweepDetail: undefined,
      arcSweepExteriorDetail: undefined,
      bounds: unfoldedBounds,
      faces: faces as unknown as BodyResult['mesh']['faces'],
      edges: edges as unknown as BodyResult['mesh']['edges'],
    },
  };
}

/**
 * Substitutes 3D unfolded sheet bodies for any body keys currently toggled into 3D Unfold mode (#1441).
 * Returns the original array reference when `unfoldedKeys` is empty.
 */
export function applyUnfoldedSheet3DOverride(
  bodies: BodyResult[],
  unfoldedKeys: ReadonlySet<string>,
  nodes?: readonly StudioDoc['nodes'][number][],
): BodyResult[] {
  if (unfoldedKeys.size === 0) return bodies;
  let changed = false;
  const next = bodies.map(b => {
    if (!unfoldedKeys.has(b.key)) return b;
    const unfolded = buildUnfoldedSheet3DBody(b, nodes);
    if (!unfolded) return b;
    changed = true;
    return unfolded;
  });
  return changed ? next : bodies;
}
