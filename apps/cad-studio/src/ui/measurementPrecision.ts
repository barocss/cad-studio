import { measureItem, roundFaceAxis, type MeasurePick, type MeasureResult } from '@barocss/cad-model/app';
import type { DisplayMesh, Vec3 } from '@barocss/cad-model/engine';

export interface WorldDeltaBreakdown {
  dx: number;
  dy: number;
  dz: number;
  absDx: number;
  absDy: number;
  absDz: number;
}

export interface BoreCenterBreakdown {
  kind: 'bore-to-bore' | 'bore-to-target';
  /** 3D center-to-center distance (or bore center to target closest point) in mm. */
  centerDistance: number;
  /** Perpendicular axis-to-axis distance between two cylinders when available (mm). */
  axisOffset: number | null;
  coaxial: boolean;
  /** Diameter of pick A / B when round/cylindrical (mm). */
  diameterA: number | null;
  diameterB: number | null;
}

export interface DihedralAngleBreakdown {
  /** Acute angle between surfaces/edges in degrees (0–90). */
  acute: number;
  /** Supplementary obtuse dihedral angle in degrees (90–180). */
  supplement: number;
  relation: 'parallel' | 'perpendicular' | 'angled';
}

export interface MeasureTargetItem {
  pick: MeasurePick;
  mesh: DisplayMesh;
}

export interface CylinderFaceAnalyticMetrics {
  readonly radius: number;
  readonly diameter: number;
  readonly height: number;
  readonly centerAxisPoint: Vec3;
  readonly axisDir: Vec3;
  readonly circumference: number;
  readonly sweepRad: number;
  readonly analyticArea: number;
}

/**
 * Computes exact analytic cylindrical face properties (center axis coordinates,
 * circumference `2πr`, axial height, and analytic lateral area `Δθ·r·h`) so single-cylinder
 * inspection never falls back to coarse tessellated mesh area alone (#1755).
 */
export function computeCylinderFaceMetrics(
  mesh: DisplayMesh,
  faceIndex: number,
): CylinderFaceAnalyticMetrics | null {
  const face = mesh.faces[faceIndex];
  if (!face) return null;
  let origin: Vec3 | null = null;
  let rawDir: Vec3 | null = null;
  let radius = 0;
  if (face.exact?.kind === 'cylinder' && face.exact.r > 1e-6) {
    origin = face.exact.c;
    rawDir = face.exact.a;
    radius = face.exact.r;
  } else if (face.kind === 'curved' && face.radius !== undefined && face.radius > 1e-6) {
    const axis = roundFaceAxis(mesh, faceIndex);
    if (axis) {
      origin = axis.point;
      rawDir = axis.dir;
      radius = face.radius;
    }
  }
  if (!origin || !rawDir || !(radius > 1e-6)) return null;
  const dirLen = Math.hypot(rawDir[0], rawDir[1], rawDir[2]);
  if (!(dirLen > 1e-9)) return null;
  const u: Vec3 = [rawDir[0] / dirLen, rawDir[1] / dirLen, rawDir[2] / dirLen];

  const { positions, faceOfVertex } = mesh;
  if (!positions || !faceOfVertex) return null;

  // Orthonormal basis (e1, e2) perpendicular to axis `u` for angular sweep measurement.
  const ref: Vec3 = Math.abs(u[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const e1Raw: Vec3 = [
    u[1] * ref[2] - u[2] * ref[1],
    u[2] * ref[0] - u[0] * ref[2],
    u[0] * ref[1] - u[1] * ref[0],
  ];
  const e1Len = Math.hypot(e1Raw[0], e1Raw[1], e1Raw[2]) || 1;
  const e1: Vec3 = [e1Raw[0] / e1Len, e1Raw[1] / e1Len, e1Raw[2] / e1Len];
  const e2: Vec3 = [
    u[1] * e1[2] - u[2] * e1[1],
    u[2] * e1[0] - u[0] * e1[2],
    u[0] * e1[1] - u[1] * e1[0],
  ];

  let tMin = Infinity;
  let tMax = -Infinity;
  const angles: number[] = [];
  for (let vi = 0; vi < faceOfVertex.length; vi++) {
    if (faceOfVertex[vi] !== faceIndex) continue;
    const off = vi * 3;
    const vx = positions[off]! - origin[0];
    const vy = positions[off + 1]! - origin[1];
    const vz = positions[off + 2]! - origin[2];
    const t = vx * u[0] + vy * u[1] + vz * u[2];
    if (t < tMin) tMin = t;
    if (t > tMax) tMax = t;
    const rx = vx - t * u[0];
    const ry = vy - t * u[1];
    const rz = vz - t * u[2];
    const cx = rx * e1[0] + ry * e1[1] + rz * e1[2];
    const cy = rx * e2[0] + ry * e2[1] + rz * e2[2];
    if (Math.hypot(cx, cy) > 1e-6) {
      angles.push(Math.atan2(cy, cx));
    }
  }
  if (!Number.isFinite(tMin) || !Number.isFinite(tMax)) return null;
  const height = Math.max(0, tMax - tMin);
  if (!(height > 1e-6)) return null;

  let sweepRad = 2 * Math.PI;
  if (angles.length >= 2) {
    angles.sort((a, b) => a - b);
    let maxGap = 0;
    for (let i = 1; i < angles.length; i++) {
      const gap = angles[i]! - angles[i - 1]!;
      if (gap > maxGap) maxGap = gap;
    }
    const wrapGap = (angles[0]! + 2 * Math.PI) - angles[angles.length - 1]!;
    if (wrapGap > maxGap) maxGap = wrapGap;
    // If largest gap between consecutive angular samples is > 45° (π/4), it's a partial cylindrical arc (e.g. R6 90° fillet).
    if (maxGap > Math.PI / 4) {
      sweepRad = Math.max(0, 2 * Math.PI - maxGap);
    }
  }

  const tMid = (tMin + tMax) * 0.5;
  const centerAxisPoint: Vec3 = [
    normalizeZero(origin[0] + u[0] * tMid),
    normalizeZero(origin[1] + u[1] * tMid),
    normalizeZero(origin[2] + u[2] * tMid),
  ];
  const circumference = 2 * Math.PI * radius;
  const analyticArea = sweepRad * radius * height;
  return {
    radius,
    diameter: radius * 2,
    height,
    centerAxisPoint,
    axisDir: u,
    circumference,
    sweepRad,
    analyticArea,
  };
}

function normalizeZero(value: number): number {
  return Math.abs(value) < 1e-9 ? 0 : value;
}

function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
}

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** World-space ΔX / ΔY / ΔZ decomposition between the two measured closest points. */
export function computeWorldDeltas(measured: MeasureResult): WorldDeltaBreakdown {
  const dx = normalizeZero(measured.b[0] - measured.a[0]);
  const dy = normalizeZero(measured.b[1] - measured.a[1]);
  const dz = normalizeZero(measured.b[2] - measured.a[2]);
  return {
    dx,
    dy,
    dz,
    absDx: Math.abs(dx),
    absDy: Math.abs(dy),
    absDz: Math.abs(dz),
  };
}

/**
 * Estimates the 3D center point of a cylindrical/round face by projecting its vertices
 * onto its `roundFaceAxis` line. Returns null if the face has no cylinder axis.
 */
function roundFaceCenterPoint(mesh: DisplayMesh, faceIndex: number): Vec3 | null {
  const face = mesh.faces[faceIndex];
  const axis = face?.exact?.kind === 'cylinder'
    ? { point: face.exact.c, dir: face.exact.a }
    : roundFaceAxis(mesh, faceIndex);
  if (!axis) return null;
  const { point, dir } = axis;
  const dirLen = Math.hypot(dir[0], dir[1], dir[2]);
  if (dirLen < 1e-9) return point;
  const u: Vec3 = [dir[0] / dirLen, dir[1] / dirLen, dir[2] / dirLen];

  const faceOfVertex = mesh.faceOfVertex;
  const positions = mesh.positions;
  if (!faceOfVertex || !positions) return point;

  let tMin = Infinity;
  let tMax = -Infinity;
  for (let vi = 0; vi < faceOfVertex.length; vi++) {
    if (faceOfVertex[vi] !== faceIndex) continue;
    const off = vi * 3;
    const vx = positions[off] - point[0];
    const vy = positions[off + 1] - point[1];
    const vz = positions[off + 2] - point[2];
    const t = dot3([vx, vy, vz], u);
    if (t < tMin) tMin = t;
    if (t > tMax) tMax = t;
  }
  if (!Number.isFinite(tMin) || !Number.isFinite(tMax)) return point;
  const tMid = (tMin + tMax) * 0.5;
  return [point[0] + u[0] * tMid, point[1] + u[1] * tMid, point[2] + u[2] * tMid];
}

/**
 * Estimates the 3D center of a circular/arc edge from its polyline vertices and circumcircle,
 * when `measureItem` reports a valid radius.
 */
function arcEdgeCenterPoint(mesh: DisplayMesh, edgeIndex: number, radius: number): Vec3 | null {
  const segs = mesh.edgeLines;
  const edgeOfSeg = mesh.edgeOfSegment;
  if (!segs || !edgeOfSeg) return null;
  const pts: Vec3[] = [];
  for (let s = 0; s < edgeOfSeg.length; s++) {
    if (edgeOfSeg[s] !== edgeIndex) continue;
    const off = s * 6;
    pts.push([segs[off], segs[off + 1], segs[off + 2]]);
    pts.push([segs[off + 3], segs[off + 4], segs[off + 5]]);
  }
  if (pts.length < 4) return null;
  let sx = 0, sy = 0, sz = 0;
  for (const p of pts) { sx += p[0]; sy += p[1]; sz += p[2]; }
  const mean: Vec3 = [sx / pts.length, sy / pts.length, sz / pts.length];
  const meanDist = dist3(mean, pts[0]);
  if (Math.abs(meanDist - radius) <= Math.max(0.05, radius * 0.03)) return mean;

  const p0 = pts[0];
  const p1 = pts[Math.floor(pts.length / 2)];
  const p2 = pts[pts.length - 1];
  const a: Vec3 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
  const b: Vec3 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
  const cross: Vec3 = [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const denom = 2 * dot3(cross, cross);
  if (denom < 1e-9) return null;
  const a2 = dot3(a, a);
  const b2 = dot3(b, b);
  const term1: Vec3 = [
    (cross[1] * a[2] - cross[2] * a[1]) * b2,
    (cross[2] * a[0] - cross[0] * a[2]) * b2,
    (cross[0] * a[1] - cross[1] * a[0]) * b2,
  ];
  const term2: Vec3 = [
    (b[1] * cross[2] - b[2] * cross[1]) * a2,
    (b[2] * cross[0] - b[0] * cross[2]) * a2,
    (b[0] * cross[1] - b[1] * cross[0]) * a2,
  ];
  const center: Vec3 = [
    p0[0] + (term1[0] + term2[0]) / denom,
    p0[1] + (term1[1] + term2[1]) / denom,
    p0[2] + (term1[2] + term2[2]) / denom,
  ];
  return Number.isFinite(center[0]) ? center : null;
}

function extractBoreCenter(item: MeasureTargetItem | null): { center: Vec3 | null; diameter: number | null } {
  if (!item) return { center: null, diameter: null };
  const summary = measureItem(item.mesh, item.pick);
  const diameter = summary.radius !== undefined ? summary.radius * 2 : null;
  if (item.pick.face !== undefined) {
    return { center: roundFaceCenterPoint(item.mesh, item.pick.face), diameter };
  }
  if (item.pick.edge !== undefined && summary.radius !== undefined) {
    return { center: arcEdgeCenterPoint(item.mesh, item.pick.edge, summary.radius), diameter };
  }
  return { center: null, diameter };
}

/**
 * Computes Center-to-Center bore distance when measuring between two bores/cylinders/arcs,
 * or from a bore/hole center to another target (plane, edge, vertex).
 */
export function computeBoreCenterInfo(
  items: readonly (MeasureTargetItem | null)[],
  measured: MeasureResult,
): BoreCenterBreakdown | null {
  const first = extractBoreCenter(items[0] ?? null);
  const second = extractBoreCenter(items[1] ?? null);

  if (measured.axes) {
    const centerDistance =
      first.center && second.center ? dist3(first.center, second.center) : measured.axes.offset;
    return {
      kind: 'bore-to-bore',
      centerDistance: normalizeZero(centerDistance),
      axisOffset: normalizeZero(measured.axes.offset),
      coaxial: measured.axes.coaxial,
      diameterA: first.diameter,
      diameterB: second.diameter,
    };
  }

  if (first.center && second.center) {
    const d = normalizeZero(dist3(first.center, second.center));
    return {
      kind: 'bore-to-bore',
      centerDistance: d,
      axisOffset: null,
      coaxial: d < 1e-4,
      diameterA: first.diameter,
      diameterB: second.diameter,
    };
  }

  if (first.center) {
    return {
      kind: 'bore-to-target',
      centerDistance: normalizeZero(dist3(first.center, measured.b)),
      axisOffset: null,
      coaxial: false,
      diameterA: first.diameter,
      diameterB: second.diameter,
    };
  }

  if (second.center) {
    return {
      kind: 'bore-to-target',
      centerDistance: normalizeZero(dist3(measured.a, second.center)),
      axisOffset: null,
      coaxial: false,
      diameterA: first.diameter,
      diameterB: second.diameter,
    };
  }

  return null;
}

/** Classifies parallel/perpendicular/dihedral angle and computes the supplementary obtuse angle. */
export function computeDihedralAngleInfo(measured: MeasureResult): DihedralAngleBreakdown | null {
  if (measured.angle === undefined || !Number.isFinite(measured.angle)) return null;
  const acute = normalizeZero(measured.angle);
  const supplement = normalizeZero(180 - acute);
  const relation: DihedralAngleBreakdown['relation'] =
    acute < 1e-3 ? 'parallel' : Math.abs(acute - 90) < 1e-3 ? 'perpendicular' : 'angled';
  return { acute, supplement, relation };
}

/** Formats a numeric measurement as a clean unit-free scalar string ready to paste into CAD dimension inputs. */
export function formatCopyableScalar(value: number, decimals = 3): string {
  if (!Number.isFinite(value)) return '0';
  const normalized = normalizeZero(value);
  const fixed = normalized.toFixed(decimals);
  return fixed.includes('.') ? fixed.replace(/\.?0+$/, '') : fixed;
}

/** Copies a measurement string to the system clipboard (returns true on success). */
export async function copyMeasurementText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}
