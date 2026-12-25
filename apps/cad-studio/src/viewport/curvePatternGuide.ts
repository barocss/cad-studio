import type { ModelNode, StudioDoc, SketchNode } from '@barocss/cad-model/doc';
import type { BodyResult, Vec3 } from '@barocss/cad-model/engine';
import type { Values } from '@barocss/cad-model/app';
import { sketchShapes, toWorld, type SketchShape } from '@barocss/cad-model/sketch';
import { resolveSketchNodePlane } from '../app/splitToolPicker';

export interface CurvePatternGuideSpec {
  readonly pathPoints: readonly Vec3[];
  readonly stationPoints: readonly Vec3[];
  readonly totalLengthMm: number;
  readonly count: number;
  readonly color?: string;
}

function sampleShape2D(shape: SketchShape): [number, number][] {
  switch (shape.kind) {
    case 'rectangle':
      return [
        [shape.a[0], shape.a[1]],
        [shape.b[0], shape.a[1]],
        [shape.b[0], shape.b[1]],
        [shape.a[0], shape.b[1]],
        [shape.a[0], shape.a[1]],
      ];
    case 'circle': {
      const segs = 36;
      return Array.from({ length: segs + 1 }, (_, i) => {
        const a = (i / segs) * Math.PI * 2;
        return [shape.c[0] + Math.cos(a) * shape.r, shape.c[1] + Math.sin(a) * shape.r] as [number, number];
      });
    }
    case 'polygon': {
      if (shape.points.length < 2) return [];
      const out = shape.points.map(p => [p[0], p[1]] as [number, number]);
      if (shape.closed) out.push([shape.points[0]![0], shape.points[0]![1]]);
      return out;
    }
    case 'bezier': {
      const poles = shape.poles;
      if (poles.length < 2) return [];
      const steps = 24;
      const evalDeCasteljau = (t: number): [number, number] => {
        let pts = poles.map(p => [p[0], p[1]] as [number, number]);
        while (pts.length > 1) {
          const next: [number, number][] = [];
          for (let i = 0; i < pts.length - 1; i++) {
            next.push([
              pts[i]![0] + (pts[i + 1]![0] - pts[i]![0]) * t,
              pts[i]![1] + (pts[i + 1]![1] - pts[i]![1]) * t,
            ]);
          }
          pts = next;
        }
        return pts[0]!;
      };
      return Array.from({ length: steps + 1 }, (_, i) => evalDeCasteljau(i / steps));
    }
    case 'slot': {
      const [ax, ay] = shape.a, [bx, by] = shape.b;
      const dx = bx - ax, dy = by - ay;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len, r = shape.r;
      const out: [number, number][] = [];
      const baseAngle = Math.atan2(ny, nx);
      for (let i = 0; i <= 12; i++) {
        const a = baseAngle + (i / 12) * Math.PI;
        out.push([ax + Math.cos(a) * r, ay + Math.sin(a) * r]);
      }
      for (let i = 0; i <= 12; i++) {
        const a = baseAngle + Math.PI + (i / 12) * Math.PI;
        out.push([bx + Math.cos(a) * r, by + Math.sin(a) * r]);
      }
      if (out.length) out.push(out[0]!);
      return out;
    }
    default:
      return [];
  }
}

function sampleGuidePolyline(doc: StudioDoc, bodies: readonly BodyResult[], guide: string): Vec3[] {
  if (guide.startsWith('sketch:')) {
    const idx = Number(guide.slice('sketch:'.length));
    const node = Number.isInteger(idx) ? doc.nodes[idx] : undefined;
    if (!node || node.kind !== 'sketch') return [];
    const plane = resolveSketchNodePlane(doc, idx);
    let shape: SketchShape | null = null;
    let done: SketchShape[] = [];
    try {
      ({ shape, done } = sketchShapes(node as SketchNode, doc.parameters));
    } catch {
      return [];
    }
    const candidates = [...done, ...(shape ? [shape] : [])].filter(s => !s.construction);
    const primary = candidates[0] ?? done[0] ?? shape;
    if (!primary) return [];
    return sampleShape2D(primary).map(pt => toWorld(plane, pt) as Vec3);
  }
  if (guide.startsWith('skeleton:')) {
    const idx = Number(guide.slice('skeleton:'.length));
    const node = Number.isInteger(idx) ? doc.nodes[idx] : undefined;
    if (!node || node.kind !== 'skeleton' || !Array.isArray(node.points)) return [];
    return node.points
      .filter((p): p is [number, number, number] => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite))
      .map(p => [p[0], p[1], p[2]] as Vec3);
  }
  if (guide.startsWith('edge:')) {
    const m = /^edge:(\d+):([\d,]+)$/.exec(guide);
    if (!m) return [];
    const body = bodies[Number(m[1])];
    const edgeIdx = Number(m[2]!.split(',')[0]);
    const edge = body?.mesh.edges[edgeIdx];
    if (!body || !edge) return [];
    return [
      [edge.a[0], edge.a[1], edge.a[2]],
      [edge.b[0], edge.b[1], edge.b[2]],
    ];
  }
  return [];
}

function pointAtArcLength(pts: readonly Vec3[], cumLen: readonly number[], s: number): Vec3 {
  const total = cumLen[cumLen.length - 1] ?? 0;
  const clamped = Math.max(0, Math.min(total, s));
  for (let i = 1; i < cumLen.length; i++) {
    if (clamped <= cumLen[i]! || i === cumLen.length - 1) {
      const segLen = cumLen[i]! - cumLen[i - 1]!;
      const t = segLen > 1e-9 ? (clamped - cumLen[i - 1]!) / segLen : 0;
      const a = pts[i - 1]!, b = pts[i]!;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    }
  }
  return pts[0]!;
}

function sampleGuidePolylineFromNode(doc: StudioDoc, bodies: readonly BodyResult[], node: ModelNode | undefined): Vec3[] {
  if (!node || (node.kind !== 'curve-body-pattern' && node.kind !== 'curve-feature-pattern')) return [];
  const path = node.path as unknown as Record<string, unknown> | undefined;
  if (!path || typeof path !== 'object') return [];
  if (typeof path.sketch === 'number') {
    return sampleGuidePolyline(doc, bodies, `sketch:${path.sketch}`);
  }
  if (typeof path.skeleton === 'number') {
    return sampleGuidePolyline(doc, bodies, `skeleton:${path.skeleton}`);
  }
  if (Array.isArray(path.controlPoints) && path.controlPoints.length >= 2) {
    return path.controlPoints
      .filter((p): p is [number, number, number] => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite))
      .map(p => [p[0], p[1], p[2]] as Vec3);
  }
  if (Array.isArray(path.edges) && path.edges.length > 0) {
    const firstEdge = path.edges[0] as { body?: number; edge?: number } | undefined;
    if (firstEdge && typeof firstEdge.body === 'number' && typeof firstEdge.edge === 'number') {
      return sampleGuidePolyline(doc, bodies, `edge:${firstEdge.body}:${firstEdge.edge}`);
    }
  }
  return [];
}

/**
 * Resolves the 0ms 3D curve-pattern guide overlay (dashed path + copy station dots + summary pill)
 * for `curve-body-pattern` from the active command values or timeline edit node (#1339, #1495).
 */
export function resolveCurvePatternGuideSpec(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  values: Values,
  node?: ModelNode,
): CurvePatternGuideSpec | null {
  const guide = typeof values.guide === 'string' ? values.guide.trim() : '';
  const pathPoints = guide
    ? sampleGuidePolyline(doc, bodies, guide)
    : sampleGuidePolylineFromNode(doc, bodies, node);
  if (pathPoints.length < 2) return null;

  const cumLen: number[] = [0];
  for (let i = 1; i < pathPoints.length; i++) {
    const a = pathPoints[i - 1]!, b = pathPoints[i]!;
    cumLen.push(cumLen[i - 1]! + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
  }
  const totalLengthMm = cumLen[cumLen.length - 1]!;
  if (!Number.isFinite(totalLengthMm) || totalLengthMm < 1e-4) return null;

  const nodeRec = (node && (node.kind === 'curve-body-pattern' || node.kind === 'curve-feature-pattern')
    ? node
    : undefined) as { startOffset?: unknown; endOffset?: unknown; spacingMode?: unknown; spacing?: unknown; count?: unknown; ratios?: unknown } | undefined;
  const startOffsetRaw = values.startOffset ?? nodeRec?.startOffset;
  const endOffsetRaw = values.endOffset ?? nodeRec?.endOffset;
  const startOffset = Math.max(0, Number.isFinite(Number(startOffsetRaw)) ? Number(startOffsetRaw) : 0);
  const endOffset = Math.max(0, Number.isFinite(Number(endOffsetRaw)) ? Number(endOffsetRaw) : 0);
  const usable = Math.max(0, totalLengthMm - startOffset - endOffset);
  const spacingMode = String(values.spacingMode ?? nodeRec?.spacingMode ?? 'count');

  const distances: number[] = [];
  if (spacingMode === 'spacing') {
    const spacingRaw = values.spacing ?? nodeRec?.spacing;
    const step = Math.max(0.1, Number.isFinite(Number(spacingRaw)) ? Number(spacingRaw) : 10);
    const n = Math.max(1, Math.min(64, Math.floor(usable / step) + 1));
    for (let i = 0; i < n; i++) distances.push(startOffset + i * step);
  } else if (spacingMode === 'ratios') {
    const raw = String(values.ratios ?? (Array.isArray(nodeRec?.ratios) ? nodeRec.ratios.join(',') : ''));
    const parsed = raw
      .split(/[\s,;]+/)
      .map(Number)
      .filter(n => Number.isFinite(n) && n >= 0 && n <= 1);
    for (const r of (parsed.length ? parsed : [0, 0.5, 1]).slice(0, 64)) {
      distances.push(startOffset + r * usable);
    }
  } else {
    const countRaw = values.count ?? nodeRec?.count;
    const countNum = Number(countRaw);
    if (countRaw !== undefined && countRaw !== '' && (!Number.isInteger(countNum) || countNum < 1 || countNum > 64)) {
      return null;
    }
    const count = Math.max(1, Math.min(64, Number.isInteger(countNum) ? countNum : 3));
    if (count === 1) {
      distances.push(startOffset);
    } else {
      for (let i = 0; i < count; i++) {
        distances.push(startOffset + (usable * i) / (count - 1));
      }
    }
  }

  const stationPoints = distances.map(d => pointAtArcLength(pathPoints, cumLen, d));
  return {
    pathPoints,
    stationPoints,
    totalLengthMm: Math.round(totalLengthMm * 10) / 10,
    count: stationPoints.length,
    color: '#38bdf8',
  };
}
