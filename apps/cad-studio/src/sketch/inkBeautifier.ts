import type { P2, Polygon, SketchShape } from '@barocss/cad-model/sketch';

/**
 * Freehand Pen / Pencil Ink Beautifier (Stage 3.2):
 * Recognizes freehand 2D strokes into crisp analytic CAD primitives:
 * - Straight Line (with auto-Horizontal `H` / auto-Vertical `V` snapping within 6°)
 * - Exact Analytic Circle (`{ kind: 'circle', c, r }`)
 * - Exact Analytic Circular Arc (`{ kind: 'polygon', closed: false, points: [a, b], bulges: [tan(sweep/4), 0] }`)
 * - Axis-aligned Rectangle (`{ kind: 'rectangle', a, b }`) or Orthogonal Closed Quad (`Polygon` with `hv`)
 *
 * Returns `{ recognized: false }` for organic multi-inflection strokes so callers fall back
 * cleanly to smooth Cubic Bézier vector network fitting (`fitFreehandStrokeToVectorNetwork`).
 */

export type BeautifiedPrimitiveKind = 'line' | 'circle' | 'arc' | 'rectangle';

export type InkBeautifierOutcome =
  | {
      readonly recognized: true;
      readonly kind: BeautifiedPrimitiveKind;
      readonly shape: SketchShape;
      readonly mirroredShape?: SketchShape;
      readonly labelKey:
        | 'sketch.ink.recognizedLine'
        | 'sketch.ink.recognizedCircle'
        | 'sketch.ink.recognizedArc'
        | 'sketch.ink.recognizedRect';
      readonly summary: string;
    }
  | {
      readonly recognized: false;
    };

const EPS = 1e-6;
const HV_SNAP_RAD = (6 * Math.PI) / 180;

function round2(n: number): number {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

function mirrorPoint(p: P2, axis: 'x' | 'y'): [number, number] {
  return axis === 'y' ? [round2(-p[0]), round2(p[1])] : [round2(p[0]), round2(-p[1])];
}

function mirrorBeautifiedShape(shape: SketchShape, axis: 'x' | 'y' | 'off'): SketchShape | undefined {
  if (axis === 'off') return undefined;
  if (shape.kind === 'circle') {
    const mc = mirrorPoint(shape.c, axis);
    if (Math.hypot(mc[0] - shape.c[0], mc[1] - shape.c[1]) < 0.25) return undefined;
    return { ...shape, c: mc };
  }
  if (shape.kind === 'rectangle') {
    const ma = mirrorPoint(shape.a, axis);
    const mb = mirrorPoint(shape.b, axis);
    const minA: [number, number] = [Math.min(ma[0], mb[0]), Math.min(ma[1], mb[1])];
    const maxB: [number, number] = [Math.max(ma[0], mb[0]), Math.max(ma[1], mb[1])];
    if (Math.hypot(minA[0] - Math.min(shape.a[0], shape.b[0]), minA[1] - Math.min(shape.a[1], shape.b[1])) < 0.25) {
      return undefined;
    }
    return { ...shape, a: minA, b: maxB };
  }
  if (shape.kind === 'polygon') {
    const pts = shape.points.map(p => mirrorPoint(p, axis));
    const bulges = shape.bulges?.map(b => -b);
    return {
      ...shape,
      points: pts,
      ...(bulges ? { bulges } : {}),
    };
  }
  return undefined;
}

/** Algebraic Kåsa circle fit minimizing sum((x^2 + y^2 + D x + E y + F)^2). */
function fitAlgebraicCircle(pts: readonly P2[]): { center: P2; radius: number; relRmse: number } | null {
  const n = pts.length;
  if (n < 5) return null;
  let mx = 0;
  let my = 0;
  for (const p of pts) {
    mx += p[0];
    my += p[1];
  }
  mx /= n;
  my /= n;

  let suu = 0;
  let suv = 0;
  let svv = 0;
  let suuu = 0;
  let svvv = 0;
  let suvv = 0;
  let svuu = 0;
  for (const p of pts) {
    const u = p[0] - mx;
    const v = p[1] - my;
    suu += u * u;
    suv += u * v;
    svv += v * v;
    suuu += u * u * u;
    svvv += v * v * v;
    suvv += u * v * v;
    svuu += v * u * u;
  }
  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-6) return null;
  const rhs1 = 0.5 * (suuu + suvv);
  const rhs2 = 0.5 * (svvv + svuu);
  const uc = (rhs1 * svv - rhs2 * suv) / det;
  const vc = (suu * rhs2 - suv * rhs1) / det;
  const cx = mx + uc;
  const cy = my + vc;
  let sumR = 0;
  for (const p of pts) {
    sumR += Math.hypot(p[0] - cx, p[1] - cy);
  }
  const r = sumR / n;
  if (!Number.isFinite(r) || r < 1.0 || r > 50000) return null;

  let sqErr = 0;
  for (const p of pts) {
    const dr = Math.hypot(p[0] - cx, p[1] - cy) - r;
    sqErr += dr * dr;
  }
  const rmse = Math.sqrt(sqErr / n);
  return { center: [cx, cy], radius: r, relRmse: rmse / r };
}

function polylineLength(pts: readonly P2[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  return len;
}

/** Ramer-Douglas-Peucker simplification for corner detection on closed polygonal strokes. */
function simplifyRdp(pts: readonly P2[], epsilon: number): P2[] {
  if (pts.length <= 2) return [...pts];
  const a = pts[0];
  const b = pts[pts.length - 1];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  let maxDist = 0;
  let maxIdx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const dist =
      len > EPS
        ? Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / len
        : Math.hypot(p[0] - a[0], p[1] - a[1]);
    if (dist > maxDist) {
      maxDist = dist;
      maxIdx = i;
    }
  }
  if (maxDist > epsilon) {
    const left = simplifyRdp(pts.slice(0, maxIdx + 1), epsilon);
    const right = simplifyRdp(pts.slice(maxIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [a, b];
}

export function beautifyFreehandStroke(
  rawPoints: readonly P2[],
  options: { readonly symmetryAxis?: 'off' | 'x' | 'y' } = {},
): InkBeautifierOutcome {
  const symmetryAxis = options.symmetryAxis ?? 'off';
  if (rawPoints.length < 2) return { recognized: false };

  // Deduplicate ultra-close samples
  const pts: P2[] = [rawPoints[0]];
  for (let i = 1; i < rawPoints.length; i++) {
    const prev = pts[pts.length - 1];
    if (Math.hypot(rawPoints[i][0] - prev[0], rawPoints[i][1] - prev[1]) >= 0.25) {
      pts.push(rawPoints[i]);
    }
  }
  if (pts.length < 2) return { recognized: false };

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  const bboxW = maxX - minX;
  const bboxH = maxY - minY;
  const bboxDiag = Math.hypot(bboxW, bboxH);
  if (bboxDiag < 2.0) return { recognized: false };

  const start = pts[0];
  const end = pts[pts.length - 1];
  const chord = Math.hypot(end[0] - start[0], end[1] - start[1]);
  const totalLen = polylineLength(pts);
  const closeGap = chord;
  const isClosedIntent = pts.length >= 8 && totalLen > bboxDiag * 1.9 && closeGap <= Math.max(6.5, bboxDiag * 0.26);

  // 1. Straight Line Recognition (chord nearly equals arc length + low perpendicular deviation)
  if (!isClosedIntent && chord >= 2.0 && totalLen <= chord * 1.07) {
    const ux = (end[0] - start[0]) / chord;
    const uy = (end[1] - start[1]) / chord;
    let maxDev = 0;
    for (const p of pts) {
      const dev = Math.abs((p[0] - start[0]) * -uy + (p[1] - start[1]) * ux);
      if (dev > maxDev) maxDev = dev;
    }
    if (maxDev <= Math.max(1.8, chord * 0.055)) {
      const angle = Math.atan2(end[1] - start[1], end[0] - start[0]);
      const isHoriz = Math.abs(angle) <= HV_SNAP_RAD || Math.abs(Math.abs(angle) - Math.PI) <= HV_SNAP_RAD;
      const isVert = Math.abs(Math.abs(angle) - Math.PI * 0.5) <= HV_SNAP_RAD;
      const p0: [number, number] = [round2(start[0]), round2(start[1])];
      const p1: [number, number] = isHoriz
        ? [round2(end[0]), p0[1]]
        : isVert
          ? [p0[0], round2(end[1])]
          : [round2(end[0]), round2(end[1])];
      const snappedLen = round2(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]));
      const linePoly: Polygon = {
        kind: 'polygon',
        points: [p0, p1],
        closed: false,
        pending: false,
        ...(isHoriz ? { hv: { h: [0], v: [] } } : isVert ? { hv: { h: [], v: [0] } } : {}),
      };
      return {
        recognized: true,
        kind: 'line',
        shape: linePoly,
        mirroredShape: mirrorBeautifiedShape(linePoly, symmetryAxis),
        labelKey: 'sketch.ink.recognizedLine',
        summary: `${snappedLen} mm${isHoriz ? ' · H' : isVert ? ' · V' : ''}`,
      };
    }
  }

  // 2. Closed Circle vs Closed Rectangle Recognition
  if (isClosedIntent) {
    // Check Circle fit first
    const circleFit = fitAlgebraicCircle(pts);
    // Check 4-corner Rectangle fit so squares don't get misclassified as circles (circle relRmse of a square is ~0.098, whereas a drawn circle is < 0.085; check box fit residual too!)
    let boxMaxDist = 0;
    for (const [x, y] of pts) {
      const dEdge = Math.min(Math.abs(x - minX), Math.abs(x - maxX), Math.abs(y - minY), Math.abs(y - maxY));
      if (dEdge > boxMaxDist) boxMaxDist = dEdge;
    }
    const boxSqErrSum = pts.reduce((acc, [x, y]) => {
      const dEdge = Math.min(Math.abs(x - minX), Math.abs(x - maxX), Math.abs(y - minY), Math.abs(y - maxY));
      return acc + dEdge * dEdge;
    }, 0);
    const boxRelRmse = Math.sqrt(boxSqErrSum / pts.length) / Math.max(1, Math.min(bboxW, bboxH) * 0.5);

    const simplified = simplifyRdp([...pts, pts[0]], Math.max(2.0, bboxDiag * 0.075));
    // Closed RDP has start==end so 5 points = 4 corners
    const cornerCount = simplified.length - 1;

    if (
      circleFit &&
      circleFit.relRmse <= 0.105 &&
      (circleFit.relRmse < boxRelRmse * 0.85 || cornerCount >= 6)
    ) {
      // Verify angular coverage around center (>= 275°)
      let unwrapped = 0;
      let prevA = Math.atan2(pts[0][1] - circleFit.center[1], pts[0][0] - circleFit.center[0]);
      for (let i = 1; i < pts.length; i++) {
        const a = Math.atan2(pts[i][1] - circleFit.center[1], pts[i][0] - circleFit.center[0]);
        let d = a - prevA;
        while (d > Math.PI) d -= 2 * Math.PI;
        while (d < -Math.PI) d += 2 * Math.PI;
        unwrapped += d;
        prevA = a;
      }
      if (Math.abs(unwrapped) >= (275 * Math.PI) / 180) {
        const r = round2(circleFit.radius);
        const c: [number, number] = [round2(circleFit.center[0]), round2(circleFit.center[1])];
        const circleShape: SketchShape = { kind: 'circle', c, r };
        return {
          recognized: true,
          kind: 'circle',
          shape: circleShape,
          mirroredShape: mirrorBeautifiedShape(circleShape, symmetryAxis),
          labelKey: 'sketch.ink.recognizedCircle',
          summary: `Ø ${round2(r * 2)} mm`,
        };
      }
    }

    // Axis-aligned Rectangle recognition
    if (
      bboxW >= 3 &&
      bboxH >= 3 &&
      boxRelRmse <= 0.16 &&
      boxMaxDist <= Math.max(4.5, bboxDiag * 0.14) &&
      cornerCount >= 3 &&
      cornerCount <= 6
    ) {
      const a: [number, number] = [round2(minX), round2(minY)];
      const b: [number, number] = [round2(maxX), round2(maxY)];
      const rectShape: SketchShape = { kind: 'rectangle', a, b };
      return {
        recognized: true,
        kind: 'rectangle',
        shape: rectShape,
        mirroredShape: mirrorBeautifiedShape(rectShape, symmetryAxis),
        labelKey: 'sketch.ink.recognizedRect',
        summary: `${round2(b[0] - a[0])} × ${round2(b[1] - a[1])} mm`,
      };
    }
  }

  // 3. Open Circular Arc Recognition
  if (!isClosedIntent && pts.length >= 6 && totalLen > chord * 1.06) {
    const arcFit = fitAlgebraicCircle(pts);
    if (arcFit && arcFit.relRmse <= 0.085) {
      let sweep = 0;
      let prevA = Math.atan2(pts[0][1] - arcFit.center[1], pts[0][0] - arcFit.center[0]);
      let monotonicReversals = 0;
      let prevSign = 0;
      for (let i = 1; i < pts.length; i++) {
        const a = Math.atan2(pts[i][1] - arcFit.center[1], pts[i][0] - arcFit.center[0]);
        let d = a - prevA;
        while (d > Math.PI) d -= 2 * Math.PI;
        while (d < -Math.PI) d += 2 * Math.PI;
        if (Math.abs(d) > 0.015) {
          const s = d > 0 ? 1 : -1;
          if (prevSign !== 0 && s !== prevSign) monotonicReversals += 1;
          prevSign = s;
        }
        sweep += d;
        prevA = a;
      }
      const absDeg = (Math.abs(sweep) * 180) / Math.PI;
      if (monotonicReversals <= 1 && absDeg >= 32 && absDeg <= 320) {
        const a0 = Math.atan2(start[1] - arcFit.center[1], start[0] - arcFit.center[0]);
        const a1 = a0 + sweep;
        const pStart: [number, number] = [
          round2(arcFit.center[0] + arcFit.radius * Math.cos(a0)),
          round2(arcFit.center[1] + arcFit.radius * Math.sin(a0)),
        ];
        const pEnd: [number, number] = [
          round2(arcFit.center[0] + arcFit.radius * Math.cos(a1)),
          round2(arcFit.center[1] + arcFit.radius * Math.sin(a1)),
        ];
        const bulge = Math.tan(sweep / 4);
        if (Number.isFinite(bulge) && Math.abs(bulge) > 1e-4 && Math.hypot(pEnd[0] - pStart[0], pEnd[1] - pStart[1]) > 1.0) {
          const arcPoly: Polygon = {
            kind: 'polygon',
            points: [pStart, pEnd],
            bulges: [bulge, 0],
            closed: false,
            pending: false,
          };
          return {
            recognized: true,
            kind: 'arc',
            shape: arcPoly,
            mirroredShape: mirrorBeautifiedShape(arcPoly, symmetryAxis),
            labelKey: 'sketch.ink.recognizedArc',
            summary: `R ${round2(arcFit.radius)} mm · ${Math.round(absDeg)}°`,
          };
        }
      }
    }
  }

  return { recognized: false };
}
