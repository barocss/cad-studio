import type { SketchNode } from '@barocss/cad-model/doc';
import {
  sampleSlot,
  shapeOutline,
  textShapePreviewOutlines,
  type P2,
  type Polygon,
  type SketchShape,
  type SketchState,
} from '@barocss/cad-model/sketch';
import { fitCubicBezierToBiarcSegments } from './biarcFit';
import { getSketchShapes } from './sketch2dTransform';
import { sanitizeExportFileStem } from '../files/exportFilename';

export type DxfProjectionPlane = 'XY' | 'XZ' | 'YZ';

/**
 * 1-Click Laser-Cut Clean DXF (1:1 mm, AutoCAD R2000 AC1015) Exporter (Stage 3.3).
 *
 * Designed specifically for laser cutting, waterjet, and 2D CNC routers:
 * - Strict 1:1 millimeter units (`$INSUNITS = 4`, `$MEASUREMENT = 1`)
 * - ZERO title blocks, ZERO dimension annotations, ZERO construction lines
 * - Exact `CIRCLE` entities for analytic circles and circular holes
 * - Exact `LWPOLYLINE` entities with DXF group code `42` (`BULGE = tan(sweep / 4)`) for
 *   straight lines, circular arcs, filleted corners, slots, and biarc-fitted Cubic Béziers (`<= 0.02 mm`)
 * - Exploded watertight glyph contours for Sketch Text shapes (`textShapePreviewOutlines`)
 */

export interface CleanDxfPolylineVertex {
  readonly x: number;
  readonly y: number;
  readonly bulge: number;
}

export type CleanDxfEntity =
  | { readonly kind: 'circle'; readonly cx: number; readonly cy: number; readonly r: number }
  | { readonly kind: 'lwpolyline'; readonly closed: boolean; readonly vertices: readonly CleanDxfPolylineVertex[] };

export interface CleanSketchDxfResult {
  readonly ok: true;
  readonly dxf: string;
  readonly entityCount: number;
  readonly circleCount: number;
  readonly polylineCount: number;
  readonly bounds: { readonly minX: number; readonly minY: number; readonly maxX: number; readonly maxY: number };
}

export type CleanSketchDxfOutcome =
  | CleanSketchDxfResult
  | { readonly ok: false; readonly reason: string };

const EPS = 1e-6;

function fmtDxfNum(n: number): string {
  const cleaned = Math.abs(n) < 1e-9 ? 0 : Math.round(n * 1e6) / 1e6;
  return String(cleaned);
}

function slotToExactBulgeVertices(a: P2, b: P2, r: number): readonly CleanDxfPolylineVertex[] | null {
  if (!(r > EPS)) return null;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len <= EPS) return null;
  const ux = dx / len;
  const uy = dy / len;
  // Left normal (-uy, ux), right normal (uy, -ux) -> CCW stadium loop with two 180° semicircular caps (bulge = +1)
  const nx = -uy;
  const ny = ux;
  return [
    { x: a[0] - nx * r, y: a[1] - ny * r, bulge: 0 },
    { x: b[0] - nx * r, y: b[1] - ny * r, bulge: 1 },
    { x: b[0] + nx * r, y: b[1] + ny * r, bulge: 0 },
    { x: a[0] + nx * r, y: a[1] + ny * r, bulge: 1 },
  ];
}

function polygonToCleanVertices(poly: Polygon): readonly CleanDxfPolylineVertex[] {
  const n = poly.points.length;
  if (n < 2) return [];
  const edgeCount = poly.closed ? n : n - 1;
  const verts: CleanDxfPolylineVertex[] = [];

  for (let i = 0; i < edgeCount; i++) {
    const a = poly.points[i];
    const b = poly.points[(i + 1) % n];
    const bez = poly.beziers?.[i] ?? null;
    const bulge = poly.bulges?.[i] ?? 0;
    if (bez && bez.cp1 && bez.cp2) {
      const biarcs = fitCubicBezierToBiarcSegments(a, bez.cp1, bez.cp2, b, 0.02);
      if (biarcs.length > 0) {
        for (const seg of biarcs) {
          verts.push({ x: seg.start[0], y: seg.start[1], bulge: Math.abs(seg.bulge) < 1e-7 ? 0 : seg.bulge });
        }
      } else {
        verts.push({ x: a[0], y: a[1], bulge: 0 });
      }
    } else {
      verts.push({ x: a[0], y: a[1], bulge: Math.abs(bulge) < 1e-7 ? 0 : bulge });
    }
  }
  if (!poly.closed) {
    const last = poly.points[n - 1];
    verts.push({ x: last[0], y: last[1], bulge: 0 });
  }
  return verts;
}

function collectEntitiesFromShapes(
  shapes: readonly SketchShape[],
  parameters: Readonly<Record<string, number>> = {},
): CleanDxfEntity[] {
  const entities: CleanDxfEntity[] = [];

  for (const sh of shapes) {
    if (sh.construction) continue;

    if (sh.kind === 'circle') {
      if (sh.r > EPS) {
        entities.push({ kind: 'circle', cx: sh.c[0], cy: sh.c[1], r: sh.r });
      }
      continue;
    }

    if (sh.kind === 'rectangle') {
      const minX = Math.min(sh.a[0], sh.b[0]);
      const maxX = Math.max(sh.a[0], sh.b[0]);
      const minY = Math.min(sh.a[1], sh.b[1]);
      const maxY = Math.max(sh.a[1], sh.b[1]);
      if (maxX - minX > EPS && maxY - minY > EPS) {
        entities.push({
          kind: 'lwpolyline',
          closed: true,
          vertices: [
            { x: minX, y: minY, bulge: 0 },
            { x: maxX, y: minY, bulge: 0 },
            { x: maxX, y: maxY, bulge: 0 },
            { x: minX, y: maxY, bulge: 0 },
          ],
        });
      }
      continue;
    }

    if (sh.kind === 'slot') {
      const exact = slotToExactBulgeVertices(sh.a, sh.b, sh.r);
      if (exact) {
        entities.push({ kind: 'lwpolyline', closed: true, vertices: exact });
      } else if (sh.r > EPS) {
        const ring = sampleSlot(sh.a, sh.b, sh.r);
        if (ring.length >= 3) {
          entities.push({
            kind: 'lwpolyline',
            closed: true,
            vertices: ring.map(p => ({ x: p[0], y: p[1], bulge: 0 })),
          });
        }
      }
      continue;
    }

    if (sh.kind === 'polygon') {
      if (sh.points.length < 2) continue;
      const verts = polygonToCleanVertices(sh);
      if (verts.length >= 2) {
        entities.push({ kind: 'lwpolyline', closed: Boolean(sh.closed), vertices: verts });
      }
      for (const c of sh.circles ?? []) {
        if (c.r > EPS) {
          entities.push({ kind: 'circle', cx: c.c[0], cy: c.c[1], r: c.r });
        }
      }
      continue;
    }

    if (sh.kind === 'bezier') {
      const poles = sh.poles;
      if (poles.length === 2) {
        entities.push({
          kind: 'lwpolyline',
          closed: false,
          vertices: [
            { x: poles[0][0], y: poles[0][1], bulge: 0 },
            { x: poles[1][0], y: poles[1][1], bulge: 0 },
          ],
        });
      } else if (poles.length === 3) {
        const [p0, p1, p2] = poles;
        const cp1: P2 = [p0[0] + (2 / 3) * (p1[0] - p0[0]), p0[1] + (2 / 3) * (p1[1] - p0[1])];
        const cp2: P2 = [p2[0] + (2 / 3) * (p1[0] - p2[0]), p2[1] + (2 / 3) * (p1[1] - p2[1])];
        const biarcs = fitCubicBezierToBiarcSegments(p0, cp1, cp2, p2, 0.02);
        if (biarcs.length > 0) {
          entities.push({
            kind: 'lwpolyline',
            closed: false,
            vertices: [
              ...biarcs.map(seg => ({ x: seg.start[0], y: seg.start[1], bulge: seg.bulge })),
              { x: p2[0], y: p2[1], bulge: 0 },
            ],
          });
        }
      } else if (poles.length === 4) {
        const biarcs = fitCubicBezierToBiarcSegments(poles[0], poles[1], poles[2], poles[3], 0.02);
        if (biarcs.length > 0) {
          entities.push({
            kind: 'lwpolyline',
            closed: false,
            vertices: [
              ...biarcs.map(seg => ({ x: seg.start[0], y: seg.start[1], bulge: seg.bulge })),
              { x: poles[3][0], y: poles[3][1], bulge: 0 },
            ],
          });
        }
      }
      continue;
    }

    if (sh.kind === 'text') {
      const preview = textShapePreviewOutlines(sh);
      if (preview) {
        for (const ring of [...preview.outer, ...preview.holes]) {
          if (ring.length >= 3) {
            entities.push({
              kind: 'lwpolyline',
              closed: true,
              vertices: ring.map(pt => ({ x: pt[0], y: pt[1], bulge: 0 })),
            });
          }
        }
      }
      continue;
    }

    if (sh.kind === 'equation-curve') {
      const pts = shapeOutline(sh, parameters);
      if (pts.length >= 2) {
        const closed = sh.close !== undefined && sh.close !== 'none';
        entities.push({
          kind: 'lwpolyline',
          closed,
          vertices: pts.map(p => ({ x: p[0], y: p[1], bulge: 0 })),
        });
      }
    }
  }

  return entities;
}

function serializeEntitiesToR2000Dxf(entities: readonly CleanDxfEntity[]): CleanSketchDxfOutcome {
  if (entities.length === 0) {
    return { ok: false, reason: 'No non-construction sketch geometry to export.' };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let circleCount = 0;
  let polylineCount = 0;

  const updateBounds = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  for (const ent of entities) {
    if (ent.kind === 'circle') {
      if (!Number.isFinite(ent.cx) || !Number.isFinite(ent.cy) || !Number.isFinite(ent.r) || !(ent.r > EPS)) {
        return { ok: false, reason: 'Sketch contains non-finite or invalid circle geometry.' };
      }
      circleCount += 1;
      updateBounds(ent.cx - ent.r, ent.cy - ent.r);
      updateBounds(ent.cx + ent.r, ent.cy + ent.r);
    } else {
      for (const v of ent.vertices) {
        if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.bulge)) {
          return { ok: false, reason: 'Sketch contains non-finite polyline coordinates.' };
        }
        updateBounds(v.x, v.y);
      }
      polylineCount += 1;
    }
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 100;
    maxY = 100;
  }

  let handleSeq = 0x100;
  const nextHandle = () => (handleSeq++).toString(16).toUpperCase();

  const lines: string[] = [];
  const pair = (code: number, value: string | number) => {
    lines.push(String(code), String(value));
  };

  // HEADER — Strict R2000 AC1015 1:1 Millimeters ($INSUNITS = 4, $MEASUREMENT = 1)
  pair(0, 'SECTION');
  pair(2, 'HEADER');
  pair(9, '$ACADVER');
  pair(1, 'AC1015');
  pair(9, '$INSUNITS');
  pair(70, 4);
  pair(9, '$MEASUREMENT');
  pair(70, 1);
  pair(9, '$EXTMIN');
  pair(10, fmtDxfNum(minX));
  pair(20, fmtDxfNum(minY));
  pair(30, 0);
  pair(9, '$EXTMAX');
  pair(10, fmtDxfNum(maxX));
  pair(20, fmtDxfNum(maxY));
  pair(30, 0);
  pair(0, 'ENDSEC');

  // Minimal R2000 TABLES (LTYPE + LAYER "0" continuous cut layer)
  pair(0, 'SECTION');
  pair(2, 'TABLES');
  pair(0, 'TABLE');
  pair(2, 'LTYPE');
  pair(5, '5');
  pair(100, 'AcDbSymbolTable');
  pair(70, 1);
  pair(0, 'LTYPE');
  pair(5, '14');
  pair(100, 'AcDbSymbolTableRecord');
  pair(100, 'AcDbLinetypeTableRecord');
  pair(2, 'CONTINUOUS');
  pair(70, 0);
  pair(3, 'Solid line');
  pair(72, 65);
  pair(73, 0);
  pair(40, 0);
  pair(0, 'ENDTAB');

  pair(0, 'TABLE');
  pair(2, 'LAYER');
  pair(5, '2');
  pair(100, 'AcDbSymbolTable');
  pair(70, 1);
  pair(0, 'LAYER');
  pair(5, '10');
  pair(100, 'AcDbSymbolTableRecord');
  pair(100, 'AcDbLayerTableRecord');
  pair(2, '0');
  pair(70, 0);
  pair(62, 7);
  pair(6, 'CONTINUOUS');
  pair(0, 'ENDTAB');
  pair(0, 'ENDSEC');

  // ENTITIES — Pure 1:1 Cut Geometry ONLY (CIRCLE & LWPOLYLINE with BULGE)
  pair(0, 'SECTION');
  pair(2, 'ENTITIES');

  for (const ent of entities) {
    if (ent.kind === 'circle') {
      pair(0, 'CIRCLE');
      pair(5, nextHandle());
      pair(100, 'AcDbEntity');
      pair(8, '0');
      pair(100, 'AcDbCircle');
      pair(10, fmtDxfNum(ent.cx));
      pair(20, fmtDxfNum(ent.cy));
      pair(30, 0);
      pair(40, fmtDxfNum(ent.r));
    } else {
      pair(0, 'LWPOLYLINE');
      pair(5, nextHandle());
      pair(100, 'AcDbEntity');
      pair(8, '0');
      pair(100, 'AcDbPolyline');
      pair(90, ent.vertices.length);
      pair(70, ent.closed ? 1 : 0);
      for (const v of ent.vertices) {
        pair(10, fmtDxfNum(v.x));
        pair(20, fmtDxfNum(v.y));
        if (Math.abs(v.bulge) > 1e-7) {
          pair(42, fmtDxfNum(v.bulge));
        }
      }
    }
  }

  pair(0, 'ENDSEC');
  pair(0, 'EOF');

  return {
    ok: true,
    dxf: lines.join('\r\n') + '\r\n',
    entityCount: entities.length,
    circleCount,
    polylineCount,
    bounds: { minX, minY, maxX, maxY },
  };
}

/** Export an active `SketchState` directly to a 1:1 Laser-Cut Clean DXF string. */
export function exportCleanSketchStateDxf(
  sketch: SketchState,
  parameters: Readonly<Record<string, number>> = {},
): CleanSketchDxfOutcome {
  const shapes = getSketchShapes(sketch);
  const entities = collectEntitiesFromShapes(shapes, parameters);
  return serializeEntitiesToR2000Dxf(entities);
}

function resolveNumDim(v: unknown, parameters: Readonly<Record<string, number>>): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && v in parameters) return parameters[v];
  return Number(v) || 0;
}

function evaluateRationalNurbs2D(
  degree: number,
  knots: readonly number[],
  controlPoints: readonly P2[],
  weights: readonly number[] | undefined,
  t: number,
): P2 {
  const n = controlPoints.length - 1;
  let span = degree;
  if (t >= knots[n + 1]) span = n;
  else if (t <= knots[degree]) span = degree;
  else {
    let low = degree;
    let high = n + 1;
    let mid = Math.floor((low + high) / 2);
    while (t < knots[mid] || t >= knots[mid + 1]) {
      if (t < knots[mid]) high = mid;
      else low = mid;
      mid = Math.floor((low + high) / 2);
    }
    span = mid;
  }
  const d: [number, number, number][] = [];
  for (let j = 0; j <= degree; j++) {
    const idx = span - degree + j;
    const pt = controlPoints[Math.max(0, Math.min(n, idx))];
    const w = weights ? weights[Math.max(0, Math.min(n, idx))] : 1;
    d.push([pt[0] * w, pt[1] * w, w]);
  }
  for (let r = 1; r <= degree; r++) {
    for (let j = degree; j >= r; j--) {
      const i = span - degree + j;
      const denom = knots[i + degree - r + 1] - knots[i];
      const alpha = Math.abs(denom) > 1e-12 ? (t - knots[i]) / denom : 0;
      d[j] = [
        (1 - alpha) * d[j - 1][0] + alpha * d[j][0],
        (1 - alpha) * d[j - 1][1] + alpha * d[j][1],
        (1 - alpha) * d[j - 1][2] + alpha * d[j][2],
      ];
    }
  }
  const [hx, hy, hw] = d[degree];
  const invW = Math.abs(hw) > 1e-12 ? 1 / hw : 1;
  return [hx * invW, hy * invW];
}

function loopSegmentsToEntity(
  segs: readonly {
    readonly kind: string;
    readonly start?: readonly [number, number] | readonly [unknown, unknown];
    readonly center?: readonly [number, number] | readonly [unknown, unknown];
    readonly direction?: 'cw' | 'ccw';
    readonly cp1?: readonly [unknown, unknown];
    readonly cp2?: readonly [unknown, unknown];
    readonly degree?: number;
    readonly knots?: readonly number[];
    readonly controlPoints?: readonly (readonly [unknown, unknown])[];
    readonly weights?: readonly number[];
  }[],
  closed: boolean,
  parameters: Readonly<Record<string, number>>,
): CleanDxfEntity | null {
  if (segs.length === 0) return null;
  const n = segs.length;
  const verts: CleanDxfPolylineVertex[] = [];
  for (let i = 0; i < n; i++) {
    const seg = segs[i];
    const nextSeg = segs[(i + 1) % n];
    if (!seg.start) continue;
    const ax = resolveNumDim(seg.start[0], parameters);
    const ay = resolveNumDim(seg.start[1], parameters);
    const bx = nextSeg?.start ? resolveNumDim(nextSeg.start[0], parameters) : ax;
    const by = nextSeg?.start ? resolveNumDim(nextSeg.start[1], parameters) : ay;

    if (seg.kind === 'arc' && seg.center) {
      const cx = resolveNumDim(seg.center[0], parameters);
      const cy = resolveNumDim(seg.center[1], parameters);
      const a0 = Math.atan2(ay - cy, ax - cx);
      let sweep = Math.atan2(by - cy, bx - cx) - a0;
      if (seg.direction === 'ccw') {
        while (sweep <= 1e-9) sweep += 2 * Math.PI;
      } else {
        while (sweep >= -1e-9) sweep -= 2 * Math.PI;
      }
      const subCount = Math.max(1, Math.ceil(Math.abs(sweep) / Math.PI));
      const subSweep = sweep / subCount;
      const r = Math.hypot(ax - cx, ay - cy);
      const bulge = Math.tan(subSweep / 4);
      for (let k = 0; k < subCount; k++) {
        const ang = a0 + subSweep * k;
        verts.push({ x: cx + r * Math.cos(ang), y: cy + r * Math.sin(ang), bulge });
      }
    } else if (seg.kind === 'bezier' && seg.cp1 && seg.cp2) {
      const cp1: P2 = [resolveNumDim(seg.cp1[0], parameters), resolveNumDim(seg.cp1[1], parameters)];
      const cp2: P2 = [resolveNumDim(seg.cp2[0], parameters), resolveNumDim(seg.cp2[1], parameters)];
      const biarcs = fitCubicBezierToBiarcSegments([ax, ay], cp1, cp2, [bx, by], 0.02);
      if (biarcs.length > 0) {
        for (const b of biarcs) verts.push({ x: b.start[0], y: b.start[1], bulge: b.bulge });
      } else {
        verts.push({ x: ax, y: ay, bulge: 0 });
      }
    } else if (seg.kind === 'nurbs' && Array.isArray(seg.controlPoints) && seg.controlPoints.length >= 2) {
      const cps: P2[] = seg.controlPoints.map(p => [resolveNumDim(p[0], parameters), resolveNumDim(p[1], parameters)]);
      const deg = typeof seg.degree === 'number' && seg.degree >= 1 ? Math.min(seg.degree, cps.length - 1) : Math.min(3, cps.length - 1);
      const isCubicBezier = deg === 3 && cps.length === 4 && (!seg.weights || seg.weights.every(w => Math.abs(w - 1) < 1e-6));
      if (isCubicBezier) {
        const biarcs = fitCubicBezierToBiarcSegments(cps[0], cps[1], cps[2], cps[3], 0.02);
        if (biarcs.length > 0) {
          for (const b of biarcs) verts.push({ x: b.start[0], y: b.start[1], bulge: b.bulge });
        } else {
          verts.push({ x: ax, y: ay, bulge: 0 });
        }
      } else if (Array.isArray(seg.knots) && seg.knots.length === cps.length + deg + 1) {
        const t0 = seg.knots[deg];
        const t1 = seg.knots[cps.length];
        const samples = Math.max(8, Math.min(64, cps.length * 4));
        for (let s = 0; s < samples; s++) {
          const t = t0 + ((t1 - t0) * s) / samples;
          const pt = evaluateRationalNurbs2D(deg, seg.knots, cps, seg.weights, t);
          verts.push({ x: pt[0], y: pt[1], bulge: 0 });
        }
      } else {
        verts.push({ x: ax, y: ay, bulge: 0 });
      }
    } else {
      verts.push({ x: ax, y: ay, bulge: 0 });
    }
  }
  if (verts.length < 2) return null;
  return { kind: 'lwpolyline', closed, vertices: verts };
}

/** Export a committed `SketchNode` (from Model Tree / Feature History right-click) directly to a 1:1 Clean DXF string. */
export function exportCleanSketchNodeDxf(
  node: SketchNode,
  parameters: Readonly<Record<string, number>> = {},
): CleanSketchDxfOutcome {
  const entities: CleanDxfEntity[] = [];

  if (node.profile === 'rectangle') {
    const minX = resolveNumDim(node.min[0], parameters);
    const minY = resolveNumDim(node.min[1], parameters);
    const maxX = resolveNumDim(node.max[0], parameters);
    const maxY = resolveNumDim(node.max[1], parameters);
    entities.push({
      kind: 'lwpolyline',
      closed: true,
      vertices: [
        { x: minX, y: minY, bulge: 0 },
        { x: maxX, y: minY, bulge: 0 },
        { x: maxX, y: maxY, bulge: 0 },
        { x: minX, y: maxY, bulge: 0 },
      ],
    });
  } else if (node.profile === 'circle') {
    const cx = node.center ? resolveNumDim(node.center[0], parameters) : 0;
    const cy = node.center ? resolveNumDim(node.center[1], parameters) : 0;
    const r = resolveNumDim(node.radius, parameters);
    if (r > EPS) entities.push({ kind: 'circle', cx, cy, r });
  } else if (node.profile === 'polygon') {
    const pts = node.points.map(p => [resolveNumDim(p[0], parameters), resolveNumDim(p[1], parameters)]);
    if (pts.length >= 2) {
      entities.push({
        kind: 'lwpolyline',
        closed: node.closed !== false,
        vertices: pts.map(p => ({ x: p[0], y: p[1], bulge: 0 })),
      });
    }
  } else if (node.profile === 'loop') {
    const closed = node.closed !== false;
    const first = loopSegmentsToEntity(node.segments as never[], closed, parameters);
    if (first) entities.push(first);
    for (const extra of node.regions ?? []) {
      const ent = loopSegmentsToEntity(extra as never[], true, parameters);
      if (ent) entities.push(ent);
    }
  }

  for (const holeSegs of node.holes ?? []) {
    const ent = loopSegmentsToEntity(holeSegs as never[], true, parameters);
    if (ent) entities.push(ent);
  }

  for (const txt of node.texts ?? []) {
    const numericText: Extract<SketchShape, { kind: 'text' }> = {
      kind: 'text',
      text: txt.text,
      font: txt.font,
      size: resolveNumDim(txt.size, parameters),
      at: [resolveNumDim(txt.at[0], parameters), resolveNumDim(txt.at[1], parameters)],
      ...(txt.angle !== undefined ? { angle: txt.angle } : {}),
      ...(txt.tracking !== undefined ? { tracking: resolveNumDim(txt.tracking, parameters) } : {}),
      ...(txt.tolerance !== undefined ? { tolerance: txt.tolerance } : {}),
      ...(txt.construction ? { construction: true as const } : {}),
    };
    const txtEntities = collectEntitiesFromShapes([numericText], parameters);
    entities.push(...txtEntities);
  }

  return serializeEntitiesToR2000Dxf(entities);
}

function projectPointToPlane(
  x: number,
  y: number,
  z: number,
  plane: DxfProjectionPlane,
): [number, number] {
  if (plane === 'XZ') return [x, z];
  if (plane === 'YZ') return [y, z];
  return [x, y];
}

function tryRecognizeCircleLoop(
  pts: readonly [number, number][],
): { cx: number; cy: number; r: number } | null {
  if (pts.length < 8) return null;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rx = (maxX - minX) / 2;
  const ry = (maxY - minY) / 2;
  const r = (rx + ry) / 2;
  if (!(r > 1e-3) || Math.abs(rx - ry) > Math.max(0.05, r * 0.02)) return null;
  const radialTol = Math.max(0.05, r * 0.02);
  for (const [x, y] of pts) {
    if (Math.abs(Math.hypot(x - cx, y - cy) - r) > radialTol) return null;
  }
  return { cx, cy, r };
}

function chainProjectedSegmentsToEntities(
  segments: readonly [[number, number], [number, number]][],
): CleanDxfEntity[] {
  const keyOf = (p: [number, number]) => `${Math.round(p[0] * 1e3)},${Math.round(p[1] * 1e3)}`;
  const adj = new Map<string, number[]>();
  const addEdge = (k: string, idx: number) => {
    const list = adj.get(k);
    if (list) list.push(idx);
    else adj.set(k, [idx]);
  };
  for (let i = 0; i < segments.length; i++) {
    addEdge(keyOf(segments[i][0]), i);
    addEdge(keyOf(segments[i][1]), i);
  }

  const used = new Uint8Array(segments.length);
  const entities: CleanDxfEntity[] = [];

  for (let startIdx = 0; startIdx < segments.length; startIdx++) {
    if (used[startIdx]) continue;
    used[startIdx] = 1;
    const chain: [number, number][] = [segments[startIdx][0], segments[startIdx][1]];

    const extend = (atEnd: boolean) => {
      for (;;) {
        const tip = atEnd ? chain[chain.length - 1] : chain[0];
        const tipKey = keyOf(tip);
        const candidates = adj.get(tipKey);
        if (!candidates) break;
        let nextEdge = -1;
        for (const ei of candidates) {
          if (!used[ei]) {
            nextEdge = ei;
            break;
          }
        }
        if (nextEdge === -1) break;
        used[nextEdge] = 1;
        const [a, b] = segments[nextEdge];
        const nextPt = keyOf(a) === tipKey ? b : a;
        if (atEnd) chain.push(nextPt);
        else chain.unshift(nextPt);
      }
    };

    extend(true);
    extend(false);

    const closed = chain.length >= 4 && keyOf(chain[0]) === keyOf(chain[chain.length - 1]);
    const pts = closed ? chain.slice(0, -1) : chain;
    if (closed) {
      const circle = tryRecognizeCircleLoop(pts);
      if (circle) {
        entities.push({ kind: 'circle', cx: circle.cx, cy: circle.cy, r: circle.r });
        continue;
      }
    }
    if (pts.length >= 2) {
      entities.push({
        kind: 'lwpolyline',
        closed,
        vertices: pts.map(([x, y]) => ({ x, y, bulge: 0 })),
      });
    }
  }
  return entities;
}

/**
 * Exports visible 3D bodies' projected B-Rep `edgeLines` onto the chosen projection plane
 * (`XY`, `XZ`, or `YZ`, 1:1 mm) so outer silhouettes AND inner through-holes/cutouts are preserved —
 * or, when no 3D bodies exist yet, exports all unsuppressed 2D `SketchNode` profiles (#1130, #1454).
 */
export function exportDocumentOrBodiesDxf(
  nodes: readonly { readonly kind: string; readonly suppressed?: boolean }[],
  parameters: Readonly<Record<string, number>> = {},
  edgeLinesList: readonly (Float32Array | Float64Array)[] = [],
  options: { readonly plane?: DxfProjectionPlane } = {},
): CleanSketchDxfOutcome {
  const plane: DxfProjectionPlane = options.plane ?? 'XY';
  const entities: CleanDxfEntity[] = [];

  if (edgeLinesList.length > 0) {
    const seen = new Set<string>();
    const q = (v: number) => Math.round(v * 1e3);
    const projectedSegments: [[number, number], [number, number]][] = [];
    for (const lines of edgeLinesList) {
      for (let i = 0; i + 5 < lines.length; i += 6) {
        const p0 = projectPointToPlane(lines[i], lines[i + 1], lines[i + 2], plane);
        const p1 = projectPointToPlane(lines[i + 3], lines[i + 4], lines[i + 5], plane);
        if (Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) <= 1e-5) continue;
        const aKey = `${q(p0[0])},${q(p0[1])}`;
        const bKey = `${q(p1[0])},${q(p1[1])}`;
        if (aKey === bKey) continue;
        const segKey = aKey < bKey ? `${aKey}|${bKey}` : `${bKey}|${aKey}`;
        if (seen.has(segKey)) continue;
        seen.add(segKey);
        projectedSegments.push([p0, p1]);
      }
    }
    entities.push(...chainProjectedSegmentsToEntities(projectedSegments));
  }

  if (entities.length === 0) {
    for (const rawNode of nodes) {
      if (rawNode.kind !== 'sketch' || rawNode.suppressed) continue;
      const node = rawNode as unknown as SketchNode;
      if (node.profile === 'rectangle') {
        const minX = resolveNumDim(node.min[0], parameters);
        const minY = resolveNumDim(node.min[1], parameters);
        const maxX = resolveNumDim(node.max[0], parameters);
        const maxY = resolveNumDim(node.max[1], parameters);
        entities.push({
          kind: 'lwpolyline',
          closed: true,
          vertices: [
            { x: minX, y: minY, bulge: 0 },
            { x: maxX, y: minY, bulge: 0 },
            { x: maxX, y: maxY, bulge: 0 },
            { x: minX, y: maxY, bulge: 0 },
          ],
        });
      } else if (node.profile === 'circle') {
        const cx = node.center ? resolveNumDim(node.center[0], parameters) : 0;
        const cy = node.center ? resolveNumDim(node.center[1], parameters) : 0;
        const r = resolveNumDim(node.radius, parameters);
        if (r > EPS) entities.push({ kind: 'circle', cx, cy, r });
      } else if (node.profile === 'polygon') {
        const pts = node.points.map(p => [resolveNumDim(p[0], parameters), resolveNumDim(p[1], parameters)]);
        if (pts.length >= 2) {
          entities.push({
            kind: 'lwpolyline',
            closed: node.closed !== false,
            vertices: pts.map(p => ({ x: p[0], y: p[1], bulge: 0 })),
          });
        }
      } else if (node.profile === 'loop') {
        const closed = node.closed !== false;
        const first = loopSegmentsToEntity(node.segments as never[], closed, parameters);
        if (first) entities.push(first);
        for (const extra of node.regions ?? []) {
          const ent = loopSegmentsToEntity(extra as never[], true, parameters);
          if (ent) entities.push(ent);
        }
      }
      for (const holeSegs of node.holes ?? []) {
        const ent = loopSegmentsToEntity(holeSegs as never[], true, parameters);
        if (ent) entities.push(ent);
      }
    }
  }

  return serializeEntitiesToR2000Dxf(entities);
}

/** Triggers an immediate browser download of a `.dxf` file when running in DOM context. */
export function downloadCleanSketchDxf(dxfContent: string, baseName = 'sketch-1to1'): void {
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') return;
  const safeBase = sanitizeExportFileStem(baseName, 'sketch-1to1');
  const fileName = safeBase.toLowerCase().endsWith('.dxf') ? safeBase : `${safeBase}.dxf`;
  const blob = new Blob([dxfContent], { type: 'application/dxf;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
