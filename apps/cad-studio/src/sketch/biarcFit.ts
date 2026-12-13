import type { P2 } from '@barocss/cad-model/sketch';

export interface BiarcFitSegment {
  readonly start: P2;
  readonly end: P2;
  readonly bulge: number;
}

function projectPointDistOnSegment(p: P2, a: P2, b: P2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
  return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t));
}

function evalCubicPt(p0: P2, cp1: P2, cp2: P2, p3: P2, t: number): P2 {
  const u = 1 - t;
  const u2 = u * u;
  const u3 = u2 * u;
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    u3 * p0[0] + 3 * u2 * t * cp1[0] + 3 * u * t2 * cp2[0] + t3 * p3[0],
    u3 * p0[1] + 3 * u2 * t * cp1[1] + 3 * u * t2 * cp2[1] + t3 * p3[1],
  ];
}

function splitCubicAtHalf(p0: P2, cp1: P2, cp2: P2, p3: P2): [
  readonly [P2, P2, P2, P2],
  readonly [P2, P2, P2, P2],
] {
  const m01: P2 = [(p0[0] + cp1[0]) * 0.5, (p0[1] + cp1[1]) * 0.5];
  const m12: P2 = [(cp1[0] + cp2[0]) * 0.5, (cp1[1] + cp2[1]) * 0.5];
  const m23: P2 = [(cp2[0] + p3[0]) * 0.5, (cp2[1] + p3[1]) * 0.5];
  const q0: P2 = [(m01[0] + m12[0]) * 0.5, (m01[1] + m12[1]) * 0.5];
  const q1: P2 = [(m12[0] + m23[0]) * 0.5, (m12[1] + m23[1]) * 0.5];
  const mid: P2 = [(q0[0] + q1[0]) * 0.5, (q0[1] + q1[1]) * 0.5];
  return [
    [p0, m01, q0, mid],
    [mid, q1, m23, p3],
  ];
}

function unitTangentOrFallback(a: P2, b: P2, fallbackA: P2, fallbackB: P2): P2 {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = Math.hypot(dx, dy);
  if (l > 1e-6) return [dx / l, dy / l];
  const fdx = fallbackB[0] - fallbackA[0];
  const fdy = fallbackB[1] - fallbackA[1];
  const fl = Math.hypot(fdx, fdy) || 1;
  return [fdx / fl, fdy / fl];
}

function bulgeFromStartTangent(a: P2, b: P2, tStart: P2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = Math.hypot(dx, dy);
  if (l < 1e-6) return 0;
  const ux = dx / l;
  const uy = dy / l;
  const cross = tStart[0] * uy - tStart[1] * ux;
  const dot = tStart[0] * ux + tStart[1] * uy;
  const alpha = Math.atan2(cross, dot);
  // Circular arc tangent to tStart at a has sweep = 2*alpha -> bulge = tan(sweep/4) = tan(alpha/2).
  if (Math.abs(alpha) < 1e-5) return 0;
  const clamped = Math.max(-Math.PI * 0.92, Math.min(Math.PI * 0.92, alpha));
  return Math.tan(clamped * 0.5);
}

function distPointToArcSegment(p: P2, seg: BiarcFitSegment): number {
  if (Math.abs(seg.bulge) < 1e-5) {
    return projectPointDistOnSegment(p, seg.start, seg.end);
  }
  const dx = seg.end[0] - seg.start[0];
  const dy = seg.end[1] - seg.start[1];
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-6) return Math.hypot(p[0] - seg.start[0], p[1] - seg.start[1]);
  const sweep = 4 * Math.atan(seg.bulge);
  const half = sweep * 0.5;
  const sinHalf = Math.sin(half);
  if (Math.abs(sinHalf) < 1e-6) return projectPointDistOnSegment(p, seg.start, seg.end);
  const r = chord / (2 * Math.abs(sinHalf));
  const mx = (seg.start[0] + seg.end[0]) * 0.5;
  const my = (seg.start[1] + seg.end[1]) * 0.5;
  const nx = -dy / chord;
  const ny = dx / chord;
  const offset = (chord * 0.5) / Math.tan(half);
  const cx = mx + nx * offset;
  const cy = my + ny * offset;
  const startAng = Math.atan2(seg.start[1] - cy, seg.start[0] - cx);
  const theta = Math.atan2(p[1] - cy, p[0] - cx);
  const TWO_PI = Math.PI * 2;
  const onArc =
    sweep >= 0
      ? (((theta - startAng) % TWO_PI) + TWO_PI) % TWO_PI <= sweep + 1e-6
      : (((startAng - theta) % TWO_PI) + TWO_PI) % TWO_PI <= -sweep + 1e-6;
  if (onArc) {
    return Math.abs(Math.hypot(p[0] - cx, p[1] - cy) - r);
  }
  return Math.min(
    Math.hypot(p[0] - seg.start[0], p[1] - seg.start[1]),
    Math.hypot(p[0] - seg.end[0], p[1] - seg.end[1]),
  );
}

/**
 * Adaptive G1 tangent circular biarc fitter (Bolton 1975 equal-chord incenter biarc) for closed
 * Cubic Bézier edges (#111, #142). Produces 1–4 smooth tangent circular biarcs (`bulges != 0`)
 * keeping max deviation `< maxDevMm` (default 0.05 mm) instead of chopping into straight chords.
 */
export function fitCubicBezierToBiarcSegments(
  p0: P2,
  cp1: P2,
  cp2: P2,
  p3: P2,
  maxDevMm = 0.05,
  maxDepth = 3,
): readonly BiarcFitSegment[] {
  const fitRec = (a: P2, c1: P2, c2: P2, b: P2, depth: number): BiarcFitSegment[] => {
    const chord = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (chord < 1e-4) return [];
    const d1Flat = projectPointDistOnSegment(c1, a, b);
    const d2Flat = projectPointDistOnSegment(c2, a, b);
    if (Math.max(d1Flat, d2Flat) <= maxDevMm * 0.75) {
      return [{ start: a, end: b, bulge: 0 }];
    }

    const t0 = unitTangentOrFallback(a, c1, a, b);
    const t1 = unitTangentOrFallback(c2, b, a, b);
    const vx = b[0] - a[0];
    const vy = b[1] - a[1];
    const tx = t0[0] + t1[0];
    const ty = t0[1] + t1[1];
    const dotT = t0[0] * t1[0] + t0[1] * t1[1];
    const aCoef = dotT - 1;
    const bCoef = vx * tx + vy * ty;
    const cCoef = 0.5 * (vx * vx + vy * vy);

    let d = Number.NaN;
    if (Math.abs(aCoef) < 1e-7) {
      if (bCoef > 1e-7) d = cCoef / bCoef;
    } else {
      const disc = bCoef * bCoef - 4 * aCoef * cCoef;
      if (disc >= 0) {
        d = (bCoef - Math.sqrt(disc)) / (2 * aCoef);
      }
    }

    let pair: BiarcFitSegment[] | null = null;
    if (Number.isFinite(d) && d > 1e-5 && d < chord * 20) {
      const q1: P2 = [a[0] + d * t0[0], a[1] + d * t0[1]];
      const q2: P2 = [b[0] - d * t1[0], b[1] - d * t1[1]];
      const mid: P2 = [(q1[0] + q2[0]) * 0.5, (q1[1] + q2[1]) * 0.5];
      const tMid = unitTangentOrFallback(q1, q2, a, b);
      const b1 = bulgeFromStartTangent(a, mid, t0);
      const b2 = bulgeFromStartTangent(mid, b, tMid);
      if (Number.isFinite(b1) && Number.isFinite(b2) && Math.abs(b1) < 3.5 && Math.abs(b2) < 3.5) {
        pair = [
          { start: a, end: mid, bulge: b1 },
          { start: mid, end: b, bulge: b2 },
        ];
      }
    }

    let maxErr = Infinity;
    if (pair) {
      maxErr = 0;
      for (const t of [0.15, 0.3, 0.45, 0.55, 0.7, 0.85]) {
        const pt = evalCubicPt(a, c1, c2, b, t);
        const err = Math.min(distPointToArcSegment(pt, pair[0]), distPointToArcSegment(pt, pair[1]));
        if (err > maxErr) maxErr = err;
      }
    }

    if (pair && (maxErr <= maxDevMm || depth >= maxDepth)) {
      return pair;
    }
    if (depth < maxDepth) {
      const [left, right] = splitCubicAtHalf(a, c1, c2, b);
      return [
        ...fitRec(left[0], left[1], left[2], left[3], depth + 1),
        ...fitRec(right[0], right[1], right[2], right[3], depth + 1),
      ];
    }
    const mid = evalCubicPt(a, c1, c2, b, 0.5);
    const b1 = bulgeFromStartTangent(a, mid, t0);
    const tMid = unitTangentOrFallback(a, b, a, b);
    const b2 = bulgeFromStartTangent(mid, b, tMid);
    return [
      { start: a, end: mid, bulge: Number.isFinite(b1) ? Math.max(-2, Math.min(2, b1)) : 0 },
      { start: mid, end: b, bulge: Number.isFinite(b2) ? Math.max(-2, Math.min(2, b2)) : 0 },
    ];
  };

  return fitRec(p0, cp1, cp2, p3, 0);
}
