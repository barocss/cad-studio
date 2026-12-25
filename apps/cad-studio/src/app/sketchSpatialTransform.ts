import type { SketchNode, StudioDoc } from '@barocss/cad-model/doc';
import type { Vec3 } from '@barocss/cad-model/engine';
import { sketchShapes, toWorld, type SketchPlane, type SketchShape } from '@barocss/cad-model/sketch';
import { resolveSketchNodePlane } from './splitToolPicker';

function round4(n: number): number {
  const r = Math.round(n * 1e4) / 1e4;
  return Object.is(r, -0) ? 0 : r;
}

function collectShape2DPoints(shape: SketchShape): [number, number][] {
  switch (shape.kind) {
    case 'rectangle':
      return [
        [shape.a[0], shape.a[1]],
        [shape.b[0], shape.a[1]],
        [shape.b[0], shape.b[1]],
        [shape.a[0], shape.b[1]],
      ];
    case 'circle':
      return [
        [shape.c[0] - shape.r, shape.c[1]],
        [shape.c[0] + shape.r, shape.c[1]],
        [shape.c[0], shape.c[1] - shape.r],
        [shape.c[0], shape.c[1] + shape.r],
      ];
    case 'slot':
      return [
        [shape.a[0], shape.a[1]],
        [shape.b[0], shape.b[1]],
      ];
    case 'polygon': {
      const pts: [number, number][] = shape.points.map(p => [p[0], p[1]] as [number, number]);
      if (shape.beziers) {
        for (const seg of shape.beziers) {
          if (!seg) continue;
          pts.push([seg.cp1[0], seg.cp1[1]], [seg.cp2[0], seg.cp2[1]]);
        }
      }
      return pts;
    }
    case 'bezier':
      return shape.poles.map(p => [p[0], p[1]] as [number, number]);
    default:
      return [];
  }
}

/** Computes the 2D bounding-box center of a sketch node in its local sketch plane. */
export function computeSketchLocalCenter(
  node: SketchNode,
  parameters?: StudioDoc['parameters'],
): [number, number] {
  const { shape, done } = sketchShapes(node, parameters);
  const all = [...done, ...(shape ? [shape] : [])];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of all) {
    for (const [x, y] of collectShape2DPoints(s)) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (!Number.isFinite(minX)) return [0, 0];
  return [(minX + maxX) / 2, (minY + maxY) / 2];
}

/** Computes the 3D world-space center of a sketch node (for anchoring its 3D Move/Rotate/Scale gizmo). */
export function computeSketchWorldCenter(doc: StudioDoc, sketchIndex: number): Vec3 {
  const node = doc.nodes[sketchIndex];
  if (!node || node.kind !== 'sketch') return [0, 0, 0];
  const plane = resolveSketchNodePlane(doc, sketchIndex);
  const local = computeSketchLocalCenter(node as SketchNode, doc.parameters);
  return toWorld(plane, local) as Vec3;
}

function rodriguesRotate(v: Vec3, axis: 0 | 1 | 2, rad: number): Vec3 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const k: Vec3 = axis === 0 ? [1, 0, 0] : axis === 1 ? [0, 1, 0] : [0, 0, 1];
  const dot = v[0] * k[0] + v[1] * k[1] + v[2] * k[2];
  const cx = k[1] * v[2] - k[2] * v[1];
  const cy = k[2] * v[0] - k[0] * v[2];
  const cz = k[0] * v[1] - k[1] * v[0];
  return [
    v[0] * c + cx * s + k[0] * dot * (1 - c),
    v[1] * c + cy * s + k[1] * dot * (1 - c),
    v[2] * c + cz * s + k[2] * dot * (1 - c),
  ];
}

function normalizeVec3(v: Vec3, fallback: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (!Number.isFinite(len) || len < 1e-12) return fallback;
  // Keep full IEEE-754 float64 precision so kernel planarFrame unit-length & orthogonality checks (< 1e-6) always pass.
  return [v[0] / len, v[1] / len, v[2] / len];
}

/** Purely translates a 2D sketch node in 3D space by `delta` (mm). */
export function translateSketchInDoc(doc: StudioDoc, sketchIndex: number, delta: Vec3): StudioDoc {
  const node = doc.nodes[sketchIndex];
  if (!node || node.kind !== 'sketch') return doc;
  if (!delta.every(Number.isFinite)) return doc;
  const plane = resolveSketchNodePlane(doc, sketchIndex);
  const nextPlane: SketchPlane = {
    origin: [
      round4(plane.origin[0] + delta[0]),
      round4(plane.origin[1] + delta[1]),
      round4(plane.origin[2] + delta[2]),
    ],
    xAxis: [...plane.xAxis],
    normal: [...plane.normal],
  };
  const nextNodes = doc.nodes.slice();
  const nextNode = { ...node, plane: nextPlane };
  delete (nextNode as { planeRef?: unknown }).planeRef;
  nextNodes[sketchIndex] = nextNode;
  return { ...doc, nodes: nextNodes };
}

/**
 * Purely rotates a 2D sketch node's 3D plane about world axis `X|Y|Z` by `degrees` around `pivot`
 * (defaults to the sketch's 3D world center so it rotates cleanly in place).
 */
export function rotateSketchInDoc(
  doc: StudioDoc,
  sketchIndex: number,
  axis: 0 | 1 | 2,
  degrees: number,
  pivot?: Vec3,
): StudioDoc {
  const node = doc.nodes[sketchIndex];
  if (!node || node.kind !== 'sketch' || !Number.isFinite(degrees) || Math.abs(degrees) < 1e-6) return doc;
  const plane = resolveSketchNodePlane(doc, sketchIndex);
  const center = pivot ?? computeSketchWorldCenter(doc, sketchIndex);
  const rad = (degrees * Math.PI) / 180;
  const relOrigin: Vec3 = [
    plane.origin[0] - center[0],
    plane.origin[1] - center[1],
    plane.origin[2] - center[2],
  ];
  const rotRel = rodriguesRotate(relOrigin, axis, rad);
  const nextOrigin: Vec3 = [
    round4(center[0] + rotRel[0]),
    round4(center[1] + rotRel[1]),
    round4(center[2] + rotRel[2]),
  ];
  const nextNormal = normalizeVec3(rodriguesRotate(plane.normal, axis, rad), plane.normal);
  // Re-orthogonalize xAxis against nextNormal so plane stays orthonormal
  const rawX = rodriguesRotate(plane.xAxis, axis, rad);
  const dotXN = rawX[0] * nextNormal[0] + rawX[1] * nextNormal[1] + rawX[2] * nextNormal[2];
  const orthoX: Vec3 = [
    rawX[0] - dotXN * nextNormal[0],
    rawX[1] - dotXN * nextNormal[1],
    rawX[2] - dotXN * nextNormal[2],
  ];
  const nextXAxis = normalizeVec3(orthoX, plane.xAxis);
  const nextPlane: SketchPlane = { origin: nextOrigin, xAxis: nextXAxis, normal: nextNormal };
  const nextNodes = doc.nodes.slice();
  const nextNode = { ...node, plane: nextPlane };
  delete (nextNode as { planeRef?: unknown }).planeRef;
  nextNodes[sketchIndex] = nextNode;
  return { ...doc, nodes: nextNodes };
}

function scalePt2(pt: readonly [number, number], center: readonly [number, number], factor: number): [number, number] {
  return [
    round4(center[0] + (pt[0] - center[0]) * factor),
    round4(center[1] + (pt[1] - center[1]) * factor),
  ];
}

function scaleDimPair(pair: readonly [unknown, unknown], center: readonly [number, number], factor: number): [number, number] | null {
  const x = Number(pair[0]), y = Number(pair[1]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return scalePt2([x, y], center, factor);
}

function scaleLoopSegment(seg: Record<string, unknown>, center: readonly [number, number], factor: number): Record<string, unknown> {
  const out: Record<string, unknown> = { ...seg };
  if (Array.isArray(seg.start) && seg.start.length === 2) {
    const s = scaleDimPair(seg.start as [unknown, unknown], center, factor);
    if (s) out.start = s;
  }
  if (Array.isArray(seg.end) && seg.end.length === 2) {
    const s = scaleDimPair(seg.end as [unknown, unknown], center, factor);
    if (s) out.end = s;
  }
  if (Array.isArray(seg.center) && seg.center.length === 2) {
    const s = scaleDimPair(seg.center as [unknown, unknown], center, factor);
    if (s) out.center = s;
  }
  if (Array.isArray(seg.controlPoints)) {
    out.controlPoints = seg.controlPoints.map(p => {
      if (Array.isArray(p) && p.length === 2) {
        return scaleDimPair(p as [unknown, unknown], center, factor) ?? p;
      }
      if (Array.isArray(p) && p.length === 3) {
        const s = scaleDimPair([p[0], p[1]], center, factor);
        return s ? [s[0], s[1], p[2]] : p;
      }
      return p;
    });
  }
  return out;
}

function scaleLoopArray(loops: unknown[], center: readonly [number, number], factor: number): unknown[] {
  return loops.map(loop =>
    Array.isArray(loop)
      ? loop.map(seg =>
          seg && typeof seg === 'object'
            ? scaleLoopSegment(seg as Record<string, unknown>, center, factor)
            : seg,
        )
      : loop,
  );
}

function scaleOutlineRecord(outline: Record<string, unknown>, center: readonly [number, number], factor: number): Record<string, unknown> {
  const out: Record<string, unknown> = { ...outline };
  if (Array.isArray(outline.points)) {
    out.points = outline.points.map(p =>
      Array.isArray(p) && p.length === 2 ? (scaleDimPair(p as [unknown, unknown], center, factor) ?? p) : p,
    );
  }
  if (Array.isArray(outline.beziers)) {
    out.beziers = outline.beziers.map(b => {
      if (!b || typeof b !== 'object') return b;
      const rec = b as Record<string, unknown>;
      return {
        ...rec,
        ...(Array.isArray(rec.cp1) && rec.cp1.length === 2
          ? { cp1: scaleDimPair(rec.cp1 as [unknown, unknown], center, factor) ?? rec.cp1 }
          : {}),
        ...(Array.isArray(rec.cp2) && rec.cp2.length === 2
          ? { cp2: scaleDimPair(rec.cp2 as [unknown, unknown], center, factor) ?? rec.cp2 }
          : {}),
      };
    });
  }
  if (outline.lengths && typeof outline.lengths === 'object') {
    const nextLengths: Record<string, number> = {};
    for (const [k, v] of Object.entries(outline.lengths as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v)) nextLengths[k] = Math.max(0.05, round4(v * factor));
    }
    out.lengths = nextLengths;
  }
  if (outline.radii && typeof outline.radii === 'object') {
    const nextRadii: Record<string, number> = {};
    for (const [k, v] of Object.entries(outline.radii as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v)) nextRadii[k] = Math.max(0.05, round4(v * factor));
    }
    out.radii = nextRadii;
  }
  if (Array.isArray(outline.circles)) {
    out.circles = outline.circles.map(item => {
      if (!item || typeof item !== 'object') return item;
      const rec = item as Record<string, unknown>;
      return {
        ...rec,
        ...(Array.isArray(rec.c) && rec.c.length === 2
          ? { c: scaleDimPair(rec.c as [unknown, unknown], center, factor) ?? rec.c }
          : {}),
        ...(typeof rec.r === 'number' && Number.isFinite(rec.r)
          ? { r: Math.max(0.05, round4(rec.r * factor)) }
          : {}),
      };
    });
  }
  if (outline.spline && typeof outline.spline === 'object') {
    const sp = outline.spline as Record<string, unknown>;
    out.spline = {
      ...sp,
      ...(Array.isArray(sp.fit)
        ? {
            fit: sp.fit.map(p =>
              Array.isArray(p) && p.length === 2 ? (scaleDimPair(p as [unknown, unknown], center, factor) ?? p) : p,
            ),
          }
        : {}),
    };
  }
  if (outline.ellipse && typeof outline.ellipse === 'object') {
    const el = outline.ellipse as Record<string, unknown>;
    out.ellipse = {
      ...el,
      ...(Array.isArray(el.center) && el.center.length === 2
        ? { center: scaleDimPair(el.center as [unknown, unknown], center, factor) ?? el.center }
        : {}),
      ...(typeof el.rx === 'number' && Number.isFinite(el.rx) ? { rx: Math.max(0.05, round4(el.rx * factor)) } : {}),
      ...(typeof el.ry === 'number' && Number.isFinite(el.ry) ? { ry: Math.max(0.05, round4(el.ry * factor)) } : {}),
    };
  }
  return out;
}

function scaleRawShapeRecord(rec: Record<string, unknown>, center: readonly [number, number], factor: number): Record<string, unknown> {
  const out: Record<string, unknown> = { ...rec };
  if (Array.isArray(rec.min) && rec.min.length === 2) {
    const s = scaleDimPair(rec.min as [unknown, unknown], center, factor);
    if (s) out.min = s;
  }
  if (Array.isArray(rec.max) && rec.max.length === 2) {
    const s = scaleDimPair(rec.max as [unknown, unknown], center, factor);
    if (s) out.max = s;
  }
  if (Array.isArray(rec.a) && rec.a.length === 2) {
    const s = scaleDimPair(rec.a as [unknown, unknown], center, factor);
    if (s) out.a = s;
  }
  if (Array.isArray(rec.b) && rec.b.length === 2) {
    const s = scaleDimPair(rec.b as [unknown, unknown], center, factor);
    if (s) out.b = s;
  }
  if (Array.isArray(rec.center) && rec.center.length === 2) {
    const s = scaleDimPair(rec.center as [unknown, unknown], center, factor);
    if (s) out.center = s;
  }
  if (Array.isArray(rec.c) && rec.c.length === 2) {
    const s = scaleDimPair(rec.c as [unknown, unknown], center, factor);
    if (s) out.c = s;
  }
  if (Array.isArray(rec.end) && rec.end.length === 2) {
    const s = scaleDimPair(rec.end as [unknown, unknown], center, factor);
    if (s) out.end = s;
  }
  if (typeof rec.radius === 'number' && Number.isFinite(rec.radius)) {
    out.radius = Math.max(0.05, round4(rec.radius * factor));
  }
  if (typeof rec.r === 'number' && Number.isFinite(rec.r)) {
    out.r = Math.max(0.05, round4(rec.r * factor));
  }
  if (Array.isArray(rec.points)) {
    out.points = rec.points.map(p => {
      if (Array.isArray(p) && p.length === 2) {
        const s = scaleDimPair(p as [unknown, unknown], center, factor);
        return s ?? p;
      }
      return p;
    });
  }
  if (Array.isArray(rec.poles)) {
    out.poles = rec.poles.map(p => {
      if (Array.isArray(p) && p.length === 2) {
        const s = scaleDimPair(p as [unknown, unknown], center, factor);
        return s ?? p;
      }
      return p;
    });
  }
  if (Array.isArray(rec.segments)) {
    out.segments = rec.segments.map(seg =>
      seg && typeof seg === 'object' ? scaleLoopSegment(seg as Record<string, unknown>, center, factor) : seg,
    );
  }
  if (Array.isArray(rec.holes)) {
    out.holes = scaleLoopArray(rec.holes, center, factor);
  }
  if (Array.isArray(rec.regions)) {
    out.regions = scaleLoopArray(rec.regions, center, factor);
  }
  if (rec.slot && typeof rec.slot === 'object') {
    out.slot = scaleRawShapeRecord(rec.slot as Record<string, unknown>, center, factor);
  }
  if (rec.outline && typeof rec.outline === 'object') {
    out.outline = scaleOutlineRecord(rec.outline as Record<string, unknown>, center, factor);
  }
  if (Array.isArray(rec.holeOutlines)) {
    out.holeOutlines = rec.holeOutlines.map(item =>
      item && typeof item === 'object' ? scaleOutlineRecord(item as Record<string, unknown>, center, factor) : item,
    );
  }
  if (Array.isArray(rec.curves)) {
    out.curves = rec.curves.map(curve =>
      curve && typeof curve === 'object' ? scaleLoopSegment(curve as Record<string, unknown>, center, factor) : curve,
    );
  }
  if (Array.isArray(rec.construction)) {
    out.construction = rec.construction.map(item =>
      item && typeof item === 'object' ? scaleRawShapeRecord(item as Record<string, unknown>, center, factor) : item,
    );
  }
  return out;
}

/**
 * Purely scales a 2D sketch node's geometry uniformly around its 2D centroid.
 * Supports single-profile sketches (`rectangle`, `circle`, `slot`, `polygon`, `bezier`) and multi-shape sketches (`shapes[]`).
 */
export function scaleSketchInDoc(doc: StudioDoc, sketchIndex: number, factor: number): StudioDoc {
  const node = doc.nodes[sketchIndex];
  if (!node || node.kind !== 'sketch') return doc;
  if (!Number.isFinite(factor) || factor <= 0.05 || factor > 100 || Math.abs(factor - 1) < 1e-4) return doc;
  const center = computeSketchLocalCenter(node as SketchNode);
  const scaled = scaleRawShapeRecord(node as unknown as Record<string, unknown>, center, factor);
  if (Array.isArray((node as unknown as { shapes?: unknown[] }).shapes)) {
    scaled.shapes = ((node as unknown as { shapes: Record<string, unknown>[] }).shapes).map(item =>
      scaleRawShapeRecord(item, center, factor),
    );
  }
  const nextNodes = doc.nodes.slice();
  nextNodes[sketchIndex] = scaled as unknown as SketchNode;
  return { ...doc, nodes: nextNodes };
}
