import { cross, dot, sub, type BodyResult, type Vec3 } from '@barocss/cad-model/engine';
import type { SurfaceAnalysisPullAxis } from '@barocss/gpu/viewer';

export interface ParsedDraftAngleInput {
  readonly kind: 'empty' | 'incomplete' | 'valid';
  readonly value: number | null;
  readonly clamped: 'negative' | 'max' | null;
}

/**
 * Parses raw text typed into the Draft Analysis reference angle input (`0°–60°`).
 * Unlike a raw `<input type="number">` controlled on `Number(e.target.value)` (which turns
 * `-` into `0` and then `-5` into `05` -> `5°`), this preserves incomplete sign/decimal entry
 * and explicitly clamps negative values to `0°` with `clamped: 'negative'` (#1755).
 */
export function parseDraftAngleInput(raw: string): ParsedDraftAngleInput {
  const trimmed = raw.trim();
  if (trimmed === '') return { kind: 'empty', value: null, clamped: null };
  if (trimmed === '-' || trimmed === '+' || trimmed === '.' || trimmed === '-.' || trimmed === '+.') {
    return { kind: 'incomplete', value: null, clamped: null };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return { kind: 'incomplete', value: null, clamped: null };
  if (num < 0) return { kind: 'valid', value: 0, clamped: 'negative' };
  if (num > 60) return { kind: 'valid', value: 60, clamped: 'max' };
  return { kind: 'valid', value: num, clamped: null };
}

export interface DraftAreaSummary {
  readonly totalAreaMm2: number;
  readonly positiveAreaMm2: number;
  readonly positivePct: number;
  readonly verticalAreaMm2: number;
  readonly verticalPct: number;
  readonly undercutAreaMm2: number;
  readonly undercutPct: number;
}

function pullAxisVector(pa: SurfaceAnalysisPullAxis): Vec3 {
  switch (pa) {
    case 'x': return [1, 0, 0];
    case '-x': return [-1, 0, 0];
    case 'y': return [0, 1, 0];
    case '-y': return [0, -1, 0];
    case '-z': return [0, 0, -1];
    default: return [0, 0, 1];
  }
}

/**
 * Aggregates triangle surface areas (mm²) and percentages (%) across visible bodies for
 * Draft Analysis classification: Positive (`>= req`), Vertical/Insufficient (`[-0.05°, req)`),
 * and Undercut (`< -0.05°`) (#1755).
 */
export function computeDraftAreaSummary(
  bodies: readonly BodyResult[],
  pullAxis: SurfaceAnalysisPullAxis,
  draftAngleDeg: number,
): DraftAreaSummary | null {
  if (!bodies.length) return null;
  const pull = pullAxisVector(pullAxis);
  const req = Math.max(0.1, Number.isFinite(draftAngleDeg) ? Math.max(0, draftAngleDeg) : 0);
  let positive = 0;
  let vertical = 0;
  let undercut = 0;

  for (const body of bodies) {
    const { positions: pos, indices: idx } = body.mesh;
    if (!pos?.length || !idx?.length) continue;
    for (let t = 0; t + 2 < idx.length; t += 3) {
      const i0 = idx[t]! * 3;
      const i1 = idx[t + 1]! * 3;
      const i2 = idx[t + 2]! * 3;
      const p0: Vec3 = [pos[i0]!, pos[i0 + 1]!, pos[i0 + 2]!];
      const p1: Vec3 = [pos[i1]!, pos[i1 + 1]!, pos[i1 + 2]!];
      const p2: Vec3 = [pos[i2]!, pos[i2 + 1]!, pos[i2 + 2]!];
      const c = cross(sub(p1, p0), sub(p2, p0));
      const cLen = Math.hypot(c[0], c[1], c[2]);
      if (!Number.isFinite(cLen) || cLen <= 1e-12) continue;
      const triArea = 0.5 * cLen;
      const n: Vec3 = [c[0] / cLen, c[1] / cLen, c[2] / cLen];
      const draftDeg = Math.asin(Math.max(-1, Math.min(1, dot(n, pull)))) * (180 / Math.PI);
      if (draftDeg >= req) positive += triArea;
      else if (draftDeg >= -0.05) vertical += triArea;
      else undercut += triArea;
    }
  }

  const total = positive + vertical + undercut;
  if (!(total > 1e-9)) return null;
  return {
    totalAreaMm2: total,
    positiveAreaMm2: positive,
    positivePct: (positive / total) * 100,
    verticalAreaMm2: vertical,
    verticalPct: (vertical / total) * 100,
    undercutAreaMm2: undercut,
    undercutPct: (undercut / total) * 100,
  };
}

export interface CurvatureProbeSample {
  readonly bodyIndex: number;
  readonly faceIndex: number;
  readonly faceKind: string;
  readonly isPlanar: boolean;
  /** Maximum principal curvature κ₁ (mm⁻¹). */
  readonly k1: number;
  /** Minimum principal curvature κ₂ (mm⁻¹). */
  readonly k2: number;
  /** Mean curvature H = (κ₁ + κ₂) / 2 (mm⁻¹). */
  readonly meanH: number;
  /** Gaussian curvature K = κ₁ · κ₂ (mm⁻²). */
  readonly gaussianK: number;
  /** Minimum radius of curvature R_min = 1 / max(|κ₁|, |κ₂|) (mm), or null when planar (∞). */
  readonly minRadiusMm: number | null;
  /** World-space hit point if available. */
  readonly point?: Vec3;
  /** Screen-space CSS coordinates for floating viewport tooltip. */
  readonly screenX?: number;
  readonly screenY?: number;
}

type ExactCurvatureSurface = {
  kind?: string;
  r?: number;
  R?: number;
  half?: number;
  halfAngle?: number;
};

/**
 * Computes exact analytic (or Weingarten shape-operator fallback) local curvature metrics
 * `(κ₁, κ₂, H, K, R_min)` for a hovered or clicked face during Curvature Analysis (#1755).
 */
export function computeCurvatureProbeSample(
  bodies: readonly BodyResult[],
  faceRef: { readonly body: number; readonly face: number } | null | undefined,
  extra?: { readonly point?: Vec3; readonly screenX?: number; readonly screenY?: number },
): CurvatureProbeSample | null {
  if (!faceRef) return null;
  const body = bodies[faceRef.body];
  if (!body) return null;
  const mesh = body.mesh;
  const face = mesh.faces[faceRef.face];
  if (!face) return null;

  let k1 = 0;
  let k2 = 0;
  const exact = face.exact as ExactCurvatureSurface | undefined;
  const faceRadius = typeof face.radius === 'number' && Number.isFinite(face.radius) && face.radius > 1e-6
    ? face.radius
    : undefined;

  if (exact?.kind === 'plane' || face.kind === 'plane') {
    k1 = 0;
    k2 = 0;
  } else if (exact?.kind === 'sphere') {
    const r = typeof exact.r === 'number' && Number.isFinite(exact.r) && exact.r > 1e-6 ? exact.r : faceRadius;
    if (r) { k1 = 1 / r; k2 = 1 / r; }
  } else if (exact?.kind === 'cylinder') {
    const r = typeof exact.r === 'number' && Number.isFinite(exact.r) && exact.r > 1e-6 ? exact.r : faceRadius;
    if (r) { k1 = 1 / r; k2 = 0; }
  } else if (exact?.kind === 'cone') {
    const r = typeof exact.r === 'number' && Number.isFinite(exact.r) && exact.r > 1e-6 ? exact.r : faceRadius;
    const half = typeof exact.half === 'number' ? exact.half : typeof exact.halfAngle === 'number' ? exact.halfAngle : 0;
    if (r) { k1 = Math.abs(Math.cos(half)) / r; k2 = 0; }
  } else if (exact?.kind === 'torus') {
    const minor = typeof exact.r === 'number' && Number.isFinite(exact.r) && exact.r > 1e-6 ? exact.r : faceRadius;
    const major = typeof exact.R === 'number' && Number.isFinite(exact.R) && exact.R > 1e-6 ? exact.R : undefined;
    if (minor) { k1 = 1 / minor; k2 = major ? 1 / (major + minor) : 0; }
  } else if (faceRadius) {
    k1 = 1 / faceRadius;
    k2 = 0;
  } else if (mesh.normals && mesh.faceOfVertex && mesh.positions && mesh.indices) {
    // Fallback: Weingarten shape operator on the triangle nearest `extra.point` (or first triangle of the face).
    const pos = mesh.positions;
    const idx = mesh.indices;
    const nrm = mesh.normals;
    const fov = mesh.faceOfVertex;
    let bestTri = -1;
    let bestDistSq = Infinity;
    for (let t = 0; t + 2 < idx.length; t += 3) {
      const i0 = idx[t]!;
      if (Math.round(fov[i0]!) !== faceRef.face) continue;
      if (!extra?.point) { bestTri = t; break; }
      const i1 = idx[t + 1]!;
      const i2 = idx[t + 2]!;
      const cx = (pos[i0 * 3]! + pos[i1 * 3]! + pos[i2 * 3]!) / 3;
      const cy = (pos[i0 * 3 + 1]! + pos[i1 * 3 + 1]! + pos[i2 * 3 + 1]!) / 3;
      const cz = (pos[i0 * 3 + 2]! + pos[i1 * 3 + 2]! + pos[i2 * 3 + 2]!) / 3;
      const d2 = (cx - extra.point[0]) ** 2 + (cy - extra.point[1]) ** 2 + (cz - extra.point[2]) ** 2;
      if (d2 < bestDistSq) { bestDistSq = d2; bestTri = t; }
    }
    if (bestTri >= 0) {
      const i0 = idx[bestTri]!, i1 = idx[bestTri + 1]!, i2 = idx[bestTri + 2]!;
      const w0: Vec3 = [pos[i0 * 3]!, pos[i0 * 3 + 1]!, pos[i0 * 3 + 2]!];
      const w1: Vec3 = [pos[i1 * 3]!, pos[i1 * 3 + 1]!, pos[i1 * 3 + 2]!];
      const w2: Vec3 = [pos[i2 * 3]!, pos[i2 * 3 + 1]!, pos[i2 * 3 + 2]!];
      const readN = (vi: number): Vec3 => {
        const nx = nrm[vi * 3]!, ny = nrm[vi * 3 + 1]!, nz = nrm[vi * 3 + 2]!;
        const mag = Math.hypot(nx, ny, nz);
        return mag > 1e-6 ? [nx / mag, ny / mag, nz / mag] : [0, 0, 1];
      };
      const n0 = readN(i0), n1 = readN(i1), n2 = readN(i2);
      const e1 = sub(w1, w0), e2 = sub(w2, w0);
      const e1Len = Math.hypot(e1[0], e1[1], e1[2]);
      if (e1Len > 1e-6) {
        const u: Vec3 = [e1[0] / e1Len, e1[1] / e1Len, e1[2] / e1Len];
        const e2DotU = dot(e2, u);
        const vRaw: Vec3 = [e2[0] - e2DotU * u[0], e2[1] - e2DotU * u[1], e2[2] - e2DotU * u[2]];
        const vLen = Math.hypot(vRaw[0], vRaw[1], vRaw[2]);
        if (vLen > 1e-6) {
          const v: Vec3 = [vRaw[0] / vLen, vRaw[1] / vLen, vRaw[2] / vLen];
          const dn1 = sub(n1, n0), dn2 = sub(n2, n0);
          const s11 = dot(dn1, u) / e1Len;
          const s21 = dot(dn1, v) / e1Len;
          const s12Raw = (dot(dn2, u) - e2DotU * s11) / vLen;
          const s22 = (dot(dn2, v) - e2DotU * s21) / vLen;
          const s12 = 0.5 * (s21 + s12Raw);
          const tr = s11 + s22;
          const disc = Math.sqrt(Math.max(0, (s11 - s22) ** 2 + 4 * s12 * s12));
          const p1 = Math.abs(0.5 * (tr + disc));
          const p2 = Math.abs(0.5 * (tr - disc));
          k1 = Math.max(p1, p2);
          k2 = Math.min(p1, p2);
          if (k1 > 1e-4 && k2 < k1 * 0.05) k2 = 0;
        }
      }
    }
  }

  const kMax = Math.max(Math.abs(k1), Math.abs(k2));
  const isPlanar = kMax <= 1e-6;
  return {
    bodyIndex: faceRef.body,
    faceIndex: faceRef.face,
    faceKind: exact?.kind ?? face.kind ?? 'surface',
    isPlanar,
    k1: isPlanar ? 0 : k1,
    k2: isPlanar ? 0 : k2,
    meanH: isPlanar ? 0 : 0.5 * (k1 + k2),
    gaussianK: isPlanar ? 0 : k1 * k2,
    minRadiusMm: isPlanar ? null : 1 / kMax,
    point: extra?.point,
    screenX: extra?.screenX,
    screenY: extra?.screenY,
  };
}
