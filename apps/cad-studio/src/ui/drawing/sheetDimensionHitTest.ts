import type { DrawingDimension, Mark, Sheet, XY } from '@barocss/cad-model/drawing';

function pointToSegmentDist(p: XY, a: XY, b: XY): number {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const lenSq = vx * vx + vy * vy;
  if (lenSq <= 1e-12) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / lenSq));
  return Math.hypot(p[0] - (a[0] + t * vx), p[1] - (a[1] + t * vy));
}

function pointToTextBoxDist(p: XY, mark: Extract<Mark, { kind: 'text' }>): number {
  if (!Number.isFinite(p[0]) || !Number.isFinite(p[1]) || !Number.isFinite(mark.at[0]) || !Number.isFinite(mark.at[1]) || !Number.isFinite(mark.size)) {
    return Infinity;
  }
  const size = Math.max(1.8, mark.size);
  const w = Math.max(size * 1.4, mark.text.length * size * 0.65);
  const h = size * 1.35;
  const angleRad = ((Number.isFinite(mark.angle) ? (mark.angle ?? 0) : 0) * Math.PI) / 180;
  const dx = p[0] - mark.at[0];
  const dy = p[1] - mark.at[1];
  const cos = Math.cos(-angleRad);
  const sin = Math.sin(-angleRad);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;

  let minX = -w * 0.5;
  let maxX = w * 0.5;
  if (mark.anchor === 'start') {
    minX = 0;
    maxX = w;
  } else if (mark.anchor === 'end') {
    minX = -w;
    maxX = 0;
  }
  const minY = -h * 0.85;
  const maxY = h * 0.35;

  const cx = lx < minX ? minX - lx : lx > maxX ? lx - maxX : 0;
  const cy = ly < minY ? minY - ly : ly > maxY ? ly - maxY : 0;
  return Math.hypot(cx, cy);
}

function pointToMarkDist(p: XY, mark: Mark): { dist: number; isText: boolean } {
  if (mark.kind === 'text') {
    return { dist: pointToTextBoxDist(p, mark), isText: true };
  }
  if (mark.kind === 'line') {
    return { dist: pointToSegmentDist(p, mark.a, mark.b), isText: false };
  }
  if (mark.kind === 'polyline') {
    let best = Infinity;
    for (let i = 0; i + 1 < mark.points.length; i++) {
      const d = pointToSegmentDist(p, mark.points[i], mark.points[i + 1]);
      if (d < best) best = d;
    }
    return { dist: best, isText: false };
  }
  if (mark.kind === 'arc') {
    const r = Math.hypot(mark.u[0], mark.u[1]);
    if (r <= 1e-6) return { dist: Infinity, isText: false };
    const radial = Math.abs(Math.hypot(p[0] - mark.center[0], p[1] - mark.center[1]) - r);
    return { dist: radial, isText: false };
  }
  return { dist: Infinity, isText: false };
}

/**
 * Geometric hit-test for rendered sheet dimensions in sheet mm coordinates.
 * Ensures manual & auto dimensions (e.g. linear `64`, diameter `Ø8 THRU`) remain reliably
 * selectable and draggable in Select (V) mode even when thin lines or overlapping view ink
 * cause DOM `e.target.closest('g.dimension')` to miss.
 */
export function hitSheetDimension(
  q: XY,
  sheet: Sheet | null | undefined,
  dimensions: readonly DrawingDimension[],
  toleranceMm = 3.2,
): DrawingDimension | null {
  if (!sheet || !dimensions.length || !Number.isFinite(q[0]) || !Number.isFinite(q[1]) || !Number.isFinite(toleranceMm)) return null;
  const byId = new Map(dimensions.map(d => [d.id, d]));
  let bestDim: DrawingDimension | null = null;
  let bestScore = Infinity;

  for (const group of sheet.groups) {
    if (group.role !== 'dimension' || !group.id) continue;
    const dim = byId.get(group.id);
    if (!dim) continue;
    for (const mark of group.marks) {
      const { dist, isText } = pointToMarkDist(q, mark);
      if (dist > toleranceMm) continue;
      // Prioritize direct text hits over line hits when dimensions overlap.
      const score = isText ? dist * 0.5 : dist;
      if (score < bestScore) {
        bestScore = score;
        bestDim = dim;
      }
    }
  }

  return bestDim;
}
