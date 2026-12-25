import type { Ctx, Values } from '@barocss/cad-model/app';
import type { ModelNode } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';

type Vec3 = readonly [number, number, number];

export const SHEET_FORMING_UV_COMMAND_IDS = new Set<string>([
  'sheet-extruded-hole',
  'sheet-louver',
  'sheet-dimple',
  'sheet-bridge-lance',
  'sheet-knockout',
  'sheet-card-guide',
  'sheet-half-shear',
  'sheet-lance-tab',
]);

function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function sub3(a: Vec3, b: Vec3): [number, number, number] {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function cross3(a: Vec3, b: Vec3): [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function unit3(v: Vec3): [number, number, number] {
  const len = Math.hypot(v[0], v[1], v[2]);
  return len > 1e-12 ? [v[0] / len, v[1] / len, v[2] / len] : [0, 0, 1];
}

export interface SheetFaceUvFrame {
  readonly origin: [number, number, number];
  readonly uAxis: [number, number, number];
  readonly vAxis: [number, number, number];
  readonly normal: [number, number, number];
  readonly minU: number;
  readonly maxU: number;
  readonly minV: number;
  readonly maxV: number;
}

/**
 * Matches `@barocss/cad-model` `sheetFaceFrame(face)` and computes the face's exact UV bounds
 * from `mesh.positions` + `mesh.faceOfVertex`.
 */
export function computeSheetFaceUvFrame(
  body: BodyResult,
  faceIndex: number,
): SheetFaceUvFrame | null {
  const face = body.mesh.faces[faceIndex];
  if (!face || face.kind !== 'plane') return null;
  const exact = (face as { exact?: { kind?: string; n?: Vec3; o?: Vec3 } }).exact;
  const n = unit3(exact?.kind === 'plane' && exact.n ? exact.n : face.normal);
  const o: [number, number, number] = exact?.kind === 'plane' && exact.o
    ? [exact.o[0], exact.o[1], exact.o[2]]
    : [face.centroid[0], face.centroid[1], face.centroid[2]];
  const seed: Vec3 = Math.abs(n[0]) < 0.85 ? [1, 0, 0] : [0, 1, 0];
  const sDotN = dot3(seed, n);
  const uAxis = unit3([seed[0] - n[0] * sDotN, seed[1] - n[1] * sDotN, seed[2] - n[2] * sDotN]);
  const vAxis = unit3(cross3(n, uAxis));

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  const fov = body.mesh.faceOfVertex;
  const pos = body.mesh.positions;
  if (fov && pos) {
    for (let vi = 0; vi < fov.length; vi++) {
      if (fov[vi] !== faceIndex) continue;
      const dx = pos[3 * vi]! - o[0];
      const dy = pos[3 * vi + 1]! - o[1];
      const dz = pos[3 * vi + 2]! - o[2];
      const u = dx * uAxis[0] + dy * uAxis[1] + dz * uAxis[2];
      const v = dx * vAxis[0] + dy * vAxis[1] + dz * vAxis[2];
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
  }
  if (![minU, maxU, minV, maxV].every(Number.isFinite) || maxU - minU < 1e-4 || maxV - minV < 1e-4) {
    const dc = sub3(face.centroid, o);
    const cu = dot3(dc, uAxis);
    const cv = dot3(dc, vAxis);
    const half = Math.sqrt(Math.max(face.area, 1)) * 0.5;
    minU = cu - half;
    maxU = cu + half;
    minV = cv - half;
    maxV = cv + half;
  }
  return { origin: o, uAxis, vAxis, normal: n, minU, maxU, minV, maxV };
}

interface ExistingFormFootprint {
  readonly u: number;
  readonly v: number;
  readonly radius: number;
}

function readNum(raw: unknown, fallback: number): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function collectExistingFormFootprints(nodes: readonly ModelNode[]): ExistingFormFootprint[] {
  const out: ExistingFormFootprint[] = [];
  for (const node of nodes) {
    if (!node || node.suppressed) continue;
    const rec = node as unknown as Record<string, unknown>;
    if (
      node.kind === 'sheet-extruded-hole'
      || node.kind === 'sheet-louver'
      || node.kind === 'sheet-dimple'
      || node.kind === 'sheet-bridge-lance'
      || node.kind === 'sheet-knockout'
      || node.kind === 'sheet-card-guide'
      || node.kind === 'sheet-half-shear'
      || node.kind === 'sheet-lance-tab'
      || node.kind === 'sheet-flat-cut'
    ) {
      const center = rec.center;
      if (Array.isArray(center) && center.length >= 2) {
        const cu = readNum(center[0], NaN);
        const cv = readNum(center[1], NaN);
        if (!Number.isFinite(cu) || !Number.isFinite(cv)) continue;
        const count = Math.max(1, Math.round(readNum(rec.count, 1)));
        const spacing = readNum(rec.spacing, 0);
        const angleRad = (readNum(rec.angle, 0) * Math.PI) / 180;
        const halfSpan = Math.max(
          readNum(rec.length, 0) * 0.5,
          readNum(rec.width, 0) * 0.5,
          readNum(rec.diameter, 0) * 0.5,
          readNum(rec.innerDiameter, 0) * 0.5 + readNum(rec.wallThickness, 1.5) + readNum(rec.flare, 0.8),
          4,
        );
        for (let k = 0; k < count; k++) {
          const offset = (k - (count - 1) * 0.5) * spacing;
          const ku = cu + Math.cos(angleRad) * offset;
          const kv = cv + Math.sin(angleRad) * offset;
          out.push({ u: ku, v: kv, radius: halfSpan + 2 });
        }
      }
      continue;
    }
    if (node.kind === 'sheet-bead') {
      const width = readNum(rec.width, 8);
      const pts = rec.points;
      if (Array.isArray(pts) && pts.length > 0) {
        for (const pt of pts) {
          if (Array.isArray(pt) && pt.length >= 2) {
            const pu = readNum(pt[0], NaN);
            const pv = readNum(pt[1], NaN);
            if (Number.isFinite(pu) && Number.isFinite(pv)) {
              out.push({ u: pu, v: pv, radius: width * 0.5 + 3 });
            }
          }
        }
        // Also cover midpoint of bead segments
        for (let i = 0; i + 1 < pts.length; i++) {
          const a = pts[i];
          const b = pts[i + 1];
          if (Array.isArray(a) && Array.isArray(b)) {
            const mu = (readNum(a[0], 0) + readNum(b[0], 0)) * 0.5;
            const mv = (readNum(a[1], 0) + readNum(b[1], 0)) * 0.5;
            const segHalf = Math.hypot(readNum(b[0], 0) - readNum(a[0], 0), readNum(b[1], 0) - readNum(a[1], 0)) * 0.5;
            out.push({ u: mu, v: mv, radius: Math.max(width * 0.5 + 3, Math.min(segHalf * 0.5, 18)) });
          }
        }
      }
    }
  }
  return out;
}

function louverHalfExtents(
  length: number,
  width: number,
  count: number,
  spacing: number,
  angleDeg: number,
  edgeMargin: number,
  bendClearance: number,
): { halfU: number; halfV: number } {
  const safeCount = Math.max(1, Math.round(count));
  const rawHalfU = length * 0.5;
  const rawHalfV = ((safeCount - 1) * spacing + width) * 0.5;
  const rad = (angleDeg * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  return {
    halfU: rawHalfU * c + rawHalfV * s + edgeMargin,
    halfV: rawHalfU * s + rawHalfV * c + bendClearance,
  };
}

function fitLouverDefaultsToFace(
  defaults: Values,
  spanU: number,
  spanV: number,
  thickness: number,
  bendRadius: number,
): { values: Values; halfU: number; halfV: number } {
  const angle = readNum(defaults.angle, 0);
  const edgeMargin = Math.max(1.5, thickness * 0.75);
  const bendClearance = Math.max(2.5, bendRadius + thickness + 0.5);
  const minLength = Math.max(6, Math.ceil((2 * thickness + 3) * 2) / 2);

  let length = readNum(defaults.length, 24);
  let width = readNum(defaults.width, 8);
  let count = Math.max(1, Math.round(readNum(defaults.count, 3)));
  let spacing = readNum(defaults.spacing, 12);

  const fits = (l: number, w: number, c: number, sp: number) => {
    const ext = louverHalfExtents(l, w, c, sp, angle, edgeMargin, bendClearance);
    return ext.halfU * 2 <= spanU + 1e-6 && ext.halfV * 2 <= spanV + 1e-6;
  };

  if (!fits(length, width, count, spacing)) {
    const roundHalf = (x: number) => Math.max(3, Math.floor(x * 2) / 2);
    const maxSafeLength = Math.max(minLength, roundHalf(spanU - edgeMargin * 2));
    const candidates: Array<[number, number, number, number]> = [
      [Math.min(length, maxSafeLength), width, count, spacing],
      [Math.min(length, maxSafeLength), Math.min(width, 6), Math.min(count, 2), Math.min(spacing, 9)],
      [Math.min(length, maxSafeLength), Math.min(width, 6), 1, Math.min(spacing, 10)],
      [Math.min(18, maxSafeLength), Math.min(width, 5), 1, 8],
      [minLength, 3.5, 1, 6],
    ];
    for (const [cl, cw, cc, csp] of candidates) {
      if (fits(cl, cw, cc, csp)) {
        length = cl;
        width = cw;
        count = cc;
        spacing = csp;
        break;
      }
    }
  }

  const ext = louverHalfExtents(length, width, count, spacing, angle, edgeMargin, bendClearance);
  const nextValues: Values = {
    ...defaults,
    length,
    width,
    count,
    spacing,
  };
  return { values: nextValues, halfU: ext.halfU, halfV: ext.halfV };
}

function estimateFeatureRadius(cmdId: string, values: Values): number {
  if (cmdId === 'sheet-extruded-hole') {
    const id = readNum(values.innerDiameter, 5);
    const wt = readNum(values.wallThickness, 1.5);
    const fl = readNum(values.flare, 0.9);
    return id * 0.5 + wt + fl + 2;
  }
  if (cmdId === 'sheet-louver') {
    const length = readNum(values.length, 24);
    const width = readNum(values.width, 8);
    const count = Math.max(1, Math.round(readNum(values.count, 1)));
    const spacing = readNum(values.spacing, 12);
    const stackSpan = (count - 1) * spacing + width;
    return Math.max(length, stackSpan) * 0.5 + 2;
  }
  if (cmdId === 'sheet-dimple') {
    return Math.max(readNum(values.diameter, 12), readNum(values.width, 12)) * 0.5 + 2;
  }
  return Math.max(readNum(values.length, 16), readNum(values.width, 8), readNum(values.diameter, 10)) * 0.5 + 2;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Seeds initial `(u, v)` placement for planar sheet-metal forming commands (#1546):
 * 1. Projects the user's clicked 3D face hit point (`ctx.pick`) into the face's local `(U, V)` frame
 *    when available and safely inside the face margin.
 * 2. For `sheet-louver`, adapts stacked `count`/dimensions and bend-clearance margins so launching
 *    Louver on flanged/narrow sheet faces starts valid inside the face bounds (#1833).
 * 3. Avoids colliding with existing forming features (Bead, Louver, Dimple, Burring, etc.) already
 *    present on the sheet body by probing deterministic interior UV offsets when the initial spot overlaps.
 */
export function seedSheetFormingUv(
  cmdId: string,
  ctx: Ctx,
  defaults: Values,
): Values {
  if (!SHEET_FORMING_UV_COMMAND_IDS.has(cmdId)) return defaults;
  if (defaults.u === undefined || defaults.v === undefined) return defaults;
  const pickedFace = ctx.selection.faces[0];
  if (!pickedFace) return defaults;
  const body = ctx.bodies[pickedFace.body];
  if (!body) return defaults;
  const frame = computeSheetFaceUvFrame(body, pickedFace.face);
  if (!frame) return defaults;

  const spanU = frame.maxU - frame.minU;
  const spanV = frame.maxV - frame.minV;
  const sheetT = body.sheet?.thickness ?? 1.5;
  const sheetR = body.sheet?.bendRadius ?? sheetT;

  let workingDefaults = defaults;
  let marginU: number;
  let marginV: number;
  if (cmdId === 'sheet-louver') {
    const fitted = fitLouverDefaultsToFace(defaults, spanU, spanV, sheetT, sheetR);
    workingDefaults = fitted.values;
    marginU = Math.min(fitted.halfU, spanU * 0.5);
    marginV = Math.min(fitted.halfV, spanV * 0.5);
  } else {
    const r = estimateFeatureRadius(cmdId, defaults);
    marginU = Math.min(r, spanU * 0.35);
    marginV = Math.min(r, spanV * 0.35);
  }
  const radius = estimateFeatureRadius(cmdId, workingDefaults);
  const loU = frame.minU + marginU;
  const hiU = frame.maxU - marginU;
  const loV = frame.minV + marginV;
  const hiV = frame.maxV - marginV;
  const clampU = (u: number) => (loU <= hiU ? Math.max(loU, Math.min(hiU, u)) : (frame.minU + frame.maxU) * 0.5);
  const clampV = (v: number) => (loV <= hiV ? Math.max(loV, Math.min(hiV, v)) : (frame.minV + frame.maxV) * 0.5);

  const centerU = clampU(readNum(workingDefaults.u, (frame.minU + frame.maxU) * 0.5));
  const centerV = clampV(readNum(workingDefaults.v, (frame.minV + frame.maxV) * 0.5));
  let preferredU = centerU;
  let preferredV = centerV;
  let hasPick = false;

  if (ctx.pick && Array.isArray(ctx.pick) && ctx.pick.length === 3 && ctx.pick.every(Number.isFinite)) {
    const d = sub3(ctx.pick as Vec3, frame.origin);
    const planeDist = Math.abs(dot3(d, frame.normal));
    if (planeDist <= 2.5) {
      const pu = dot3(d, frame.uAxis);
      const pv = dot3(d, frame.vAxis);
      if (pu >= frame.minU - 2 && pu <= frame.maxU + 2 && pv >= frame.minV - 2 && pv <= frame.maxV + 2) {
        preferredU = clampU(pu);
        preferredV = clampV(pv);
        hasPick = true;
      }
    }
  }

  const obstacles = collectExistingFormFootprints(ctx.doc.nodes);
  const isClear = (u: number, v: number): boolean =>
    obstacles.every(obs => Math.hypot(u - obs.u, v - obs.v) >= obs.radius + radius);

  if (isClear(preferredU, preferredV)) {
    if (hasPick || cmdId === 'sheet-louver') {
      return { ...workingDefaults, u: round1(preferredU), v: round1(preferredV) };
    }
    return workingDefaults;
  }

  // Probe a deterministic grid of interior face points, choosing the closest collision-free spot.
  const fracs = [0.22, 0.36, 0.5, 0.64, 0.78];
  let best: [number, number] | null = null;
  let bestDist = Infinity;
  for (const fu of fracs) {
    for (const fv of fracs) {
      const cu = clampU(frame.minU + spanU * fu);
      const cv = clampV(frame.minV + spanV * fv);
      if (!isClear(cu, cv)) continue;
      const dist = Math.hypot(cu - preferredU, cv - preferredV);
      if (dist < bestDist) {
        bestDist = dist;
        best = [cu, cv];
      }
    }
  }

  if (best) {
    return { ...workingDefaults, u: round1(best[0]), v: round1(best[1]) };
  }
  return hasPick || cmdId === 'sheet-louver'
    ? { ...workingDefaults, u: round1(preferredU), v: round1(preferredV) }
    : workingDefaults;
}
