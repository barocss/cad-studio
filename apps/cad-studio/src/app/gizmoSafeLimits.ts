import { CadPartLimits } from '@barocss/cad';
import { DRAFT_EDIT, extrudeProfile } from '@barocss/cad-model/app';
import { allPrinterProfiles } from '@barocss/cad-model/mfg';
import type { SketchNode } from '@barocss/cad-model/doc';
import type { BodyResult, DisplayMesh } from '@barocss/cad-model/engine';
import type { Active } from './commandState';
import { diagnoseFilletBottleneck, type FilletEdgeRef } from './filletTangentAndBottleneck';

const RAD_TO_DEG = 180 / Math.PI;

function finitePositive(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 1e-6 ? n : null;
}

function numericDim(val: unknown, params?: Readonly<Record<string, number>>): number | null {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (params && Object.hasOwn(params, trimmed) && Number.isFinite(params[trimmed])) {
      return params[trimmed];
    }
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function parseSelectedRegionIndices(region: unknown): number[] | null {
  if (region === undefined || region === null || region === '' || region === 'all') return null;
  const raw = String(region).trim();
  if (!raw || raw === 'all') return null;
  const out: number[] = [];
  for (const part of raw.split(',')) {
    const cleaned = part.trim().replace(/^r/i, '');
    const n = Number(cleaned);
    if (Number.isSafeInteger(n) && n >= 0) out.push(n);
  }
  return out.length > 0 ? out : null;
}

/**
 * Estimates the maximum safe inward offset (mm) for a 2D closed `loop` of line/arc segments
 * before a bounding wall, convex arc radius, line-arc joint (`(r0 - v0) / 2`), or short mitered
 * straight edge collapses (matching `drafted-extrusion.js` collapse conditions).
 */
function loopMinInwardOffsetMm(
  segments: readonly Extract<SketchNode, { profile: 'loop' }>['segments'][number][],
  params?: Readonly<Record<string, number>>,
): number | null {
  type ParsedSeg =
    | { readonly kind: 'line'; readonly start: [number, number]; readonly end: [number, number]; readonly len: number; readonly tx: number; readonly ty: number }
    | { readonly kind: 'arc'; readonly start: [number, number]; readonly end: [number, number]; readonly center: [number, number]; readonly radius: number; readonly ccw: boolean }
    | { readonly kind: 'other'; readonly start: [number, number]; readonly end: [number, number] };

  const parsed: ParsedSeg[] = [];
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  const expand = (u: number, v: number) => {
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  };

  for (const seg of segments) {
    const su = numericDim(seg.start[0], params);
    const sv = numericDim(seg.start[1], params);
    const endCoord = seg.kind === 'nurbs' ? seg.controlPoints[seg.controlPoints.length - 1] : seg.end;
    const eu = endCoord ? numericDim(endCoord[0], params) : null;
    const ev = endCoord ? numericDim(endCoord[1], params) : null;
    if (su === null || sv === null || eu === null || ev === null) continue;
    expand(su, sv);
    expand(eu, ev);
    if (seg.kind === 'line') {
      const len = Math.hypot(eu - su, ev - sv);
      if (len > 1e-9) {
        parsed.push({ kind: 'line', start: [su, sv], end: [eu, ev], len, tx: (eu - su) / len, ty: (ev - sv) / len });
      }
    } else if (seg.kind === 'arc') {
      const cu = numericDim(seg.center[0], params);
      const cv = numericDim(seg.center[1], params);
      if (cu !== null && cv !== null) {
        const radius = Math.hypot(su - cu, sv - cv);
        const ccw = seg.direction !== 'cw';
        if (radius > 1e-9) {
          // Include midpoint and axis extrema along the arc for accurate bounding box.
          const a0 = Math.atan2(sv - cv, su - cu);
          const a1 = Math.atan2(ev - cv, eu - cu);
          let sweep = a1 - a0;
          if (ccw) {
            if (sweep <= 1e-9) sweep += Math.PI * 2;
          } else {
            if (sweep >= -1e-9) sweep -= Math.PI * 2;
          }
          for (let k = 1; k <= 3; k++) {
            const ak = a0 + (sweep * k) / 4;
            expand(cu + Math.cos(ak) * radius, cv + Math.sin(ak) * radius);
          }
          parsed.push({ kind: 'arc', start: [su, sv], end: [eu, ev], center: [cu, cv], radius, ccw });
          continue;
        }
      }
      parsed.push({ kind: 'other', start: [su, sv], end: [eu, ev] });
    } else {
      parsed.push({ kind: 'other', start: [su, sv], end: [eu, ev] });
    }
  }

  if (parsed.length === 0) return null;
  const minSpan = Math.min(maxU - minU, maxV - minV);
  if (!Number.isFinite(minSpan) || minSpan <= 1e-6) return null;

  let limit = minSpan / 2;
  const n = parsed.length;

  // Compute signed area orientation (positive = CCW) so inward normal is accurate even for CW loops.
  let area2 = 0;
  for (const s of parsed) {
    area2 += s.start[0] * s.end[1] - s.end[0] * s.start[1];
  }
  const orient = area2 < -1e-9 ? -1 : 1;

  for (let i = 0; i < n; i++) {
    const a = parsed[i]!;
    const b = parsed[(i + 1) % n]!;

    // 1. Convex arc radius bound: r1 = r0 - d > 0 => d < r0.
    if (a.kind === 'arc' && ((orient > 0 && a.ccw) || (orient < 0 && !a.ccw))) {
      limit = Math.min(limit, a.radius);
    }

    // 2. Non-tangent line-arc joint bound (matches kernel drafted-extrusion.js:178-189):
    //    r1 = r0 - sigma*d, v1 = v0 + d, disc = r1^2 - v1^2 > 0 => d < (r0 - v0) / 2 when convex.
    if ((a.kind === 'line' && b.kind === 'arc') || (a.kind === 'arc' && b.kind === 'line')) {
      const line = a.kind === 'line' ? a : (b as Extract<ParsedSeg, { kind: 'line' }>);
      const arc = a.kind === 'arc' ? a : (b as Extract<ParsedSeg, { kind: 'arc' }>);
      const isConvexArc = (orient > 0 && arc.ccw) || (orient < 0 && !arc.ccw);
      if (isConvexArc) {
        const lx = -line.ty * orient;
        const ly = line.tx * orient;
        const v = a.end;
        const v0 = (v[0] - arc.center[0]) * lx + (v[1] - arc.center[1]) * ly;
        const clearance = (arc.radius - v0) * 0.5;
        if (Number.isFinite(clearance) && clearance > 1e-6) {
          limit = Math.min(limit, clearance);
        }
      }
    }

    // 3. Short straight line segment miter collapse bound between adjacent line segments.
    if (a.kind === 'line') {
      const prev = parsed[(i - 1 + n) % n]!;
      let shrinkRate = 0;
      if (prev.kind === 'line') {
        const cross = (prev.tx * a.ty - prev.ty * a.tx) * orient;
        const dot = prev.tx * a.tx + prev.ty * a.ty;
        if (cross > 1e-6) shrinkRate += (1 - dot) / cross;
      }
      if (b.kind === 'line') {
        const cross = (a.tx * b.ty - a.ty * b.tx) * orient;
        const dot = a.tx * b.tx + a.ty * b.ty;
        if (cross > 1e-6) shrinkRate += (1 - dot) / cross;
      }
      if (shrinkRate > 1e-6) {
        limit = Math.min(limit, a.len / shrinkRate);
      }
    }
  }

  return Number.isFinite(limit) && limit > 1e-6 ? limit : null;
}

/**
 * Estimates the minimum half-span (mm) of a 2D sketch profile so inward draft collapse
 * (`tan(deg) * height >= minHalfSpan`) can be bounded proactively in O(1) without kernel failure.
 */
export function sketchProfileMinHalfSpanMm(
  node: SketchNode,
  params?: Readonly<Record<string, number>>,
  region?: unknown,
): number | null {
  const regionIndices = parseSelectedRegionIndices(region);
  if (regionIndices && Array.isArray(node.regions) && node.regions.length > 0) {
    let minLimit = Infinity;
    for (const idx of regionIndices) {
      let span: number | null = null;
      if (idx === 0) {
        span = sketchProfileMinHalfSpanMm(node, params, 'all');
      } else {
        const regSegs = node.regions[idx - 1];
        if (Array.isArray(regSegs) && regSegs.length > 0) {
          span = loopMinInwardOffsetMm(regSegs, params);
        }
      }
      if (span !== null && span < minLimit) minLimit = span;
    }
    if (Number.isFinite(minLimit) && minLimit > 1e-6) return minLimit;
  }

  // When extruding all regions of a compound sketch (`node.regions` present), any single
  // sub-region collapsing causes the kernel extrusion to refuse; bound by the tightest region (#1355).
  let regionMinLimit = Infinity;
  if (!regionIndices && Array.isArray(node.regions) && node.regions.length > 0) {
    for (const regSegs of node.regions) {
      if (Array.isArray(regSegs) && regSegs.length > 0) {
        const span = loopMinInwardOffsetMm(regSegs, params);
        if (span !== null && span < regionMinLimit) regionMinLimit = span;
      }
    }
  }
  const clampWithRegions = (base: number | null): number | null => {
    if (base === null) return Number.isFinite(regionMinLimit) && regionMinLimit > 1e-6 ? regionMinLimit : null;
    return Number.isFinite(regionMinLimit) && regionMinLimit > 1e-6 ? Math.min(base, regionMinLimit) : base;
  };

  if (node.profile === 'rectangle') {
    const x0 = numericDim(node.min[0], params);
    const y0 = numericDim(node.min[1], params);
    const x1 = numericDim(node.max[0], params);
    const y1 = numericDim(node.max[1], params);
    if (x0 === null || y0 === null || x1 === null || y1 === null) return null;
    const minSpan = Math.min(Math.abs(x1 - x0), Math.abs(y1 - y0));
    return clampWithRegions(minSpan > 1e-6 ? minSpan / 2 : null);
  }
  if (node.profile === 'circle') {
    const r = numericDim(node.radius, params);
    if (r === null || r <= 1e-6) return null;
    if (node.holes?.length) {
      let minWall = r;
      for (const holeLoop of node.holes) {
        if (holeLoop.length === 1 && holeLoop[0]?.kind === 'arc') {
          const sx = numericDim(holeLoop[0].start[0], params);
          const sy = numericDim(holeLoop[0].start[1], params);
          const cx = numericDim(holeLoop[0].center[0], params);
          const cy = numericDim(holeLoop[0].center[1], params);
          if (sx !== null && sy !== null && cx !== null && cy !== null) {
            const hr = Math.hypot(sx - cx, sy - cy);
            if (hr > 0 && hr < r) minWall = Math.min(minWall, (r - hr) / 2);
          }
        }
      }
      return clampWithRegions(minWall > 1e-6 ? minWall : null);
    }
    return clampWithRegions(r);
  }
  if (node.profile === 'loop') {
    return clampWithRegions(loopMinInwardOffsetMm(node.segments, params));
  }
  if (node.profile === 'polygon') {
    const pts: [number, number][] = [];
    for (const p of node.points) {
      const u = numericDim(p[0], params);
      const v = numericDim(p[1], params);
      if (u !== null && v !== null) pts.push([u, v]);
    }
    if (pts.length < 2) return null;
    if (pts.length >= 3) {
      const segs = pts.map((p, i) => ({
        kind: 'line' as const,
        start: p,
        end: pts[(i + 1) % pts.length]!,
      }));
      return clampWithRegions(loopMinInwardOffsetMm(segs, params));
    }
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const [u, v] of pts) {
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    const minSpan = Math.min(maxU - minU, maxV - minV);
    return clampWithRegions(Number.isFinite(minSpan) && minSpan > 1e-6 ? minSpan / 2 : null);
  }
  return null;
}

/**
 * Computes the maximum safe inward draft angle (degrees, in `[0, 44]`) for an active `extrude`
 * command so dragging the draft ring or clicking spinbuttons stops cleanly before walls cross.
 */
export function resolveExtrudeMaxSafeDraftDeg(active: Active | null | undefined): number | null {
  if (!active || active.cmd.id !== 'extrude') return null;
  const profile = extrudeProfile(active.ctx);
  if (!profile) return null;
  const halfSpan = sketchProfileMinHalfSpanMm(profile.node, active.ctx.doc.parameters, active.values.region);
  if (!halfSpan) return null;
  const rawH = Math.abs(Number(active.values.h));
  if (!Number.isFinite(rawH) || rawH <= 1e-6) return null;
  let effH = rawH;
  if (active.values.direction === 'symmetric') {
    effH = rawH / 2;
  } else if (active.values.direction === 'two-sided') {
    // Kernel builds two-sided extrude as a single extrusion of total height `h + h2` from `from - h2` (#1355).
    const rawH2 = Math.abs(Number(active.values.h2 ?? 0));
    if (Number.isFinite(rawH2) && rawH2 > 0) effH = rawH + rawH2;
  }
  if (effH <= 1e-6) return null;
  const maxRad = Math.atan((halfSpan * 0.94) / effH);
  const maxDeg = Math.floor(maxRad * RAD_TO_DEG);
  return Math.max(0, Math.min(44, maxDeg));
}

function resolveSelectedBody(active: Active, bodies: readonly BodyResult[]): BodyResult | null {
  const bi =
    active.ctx.selection.bodies[0]
    ?? active.ctx.selection.faces[0]?.body
    ?? active.ctx.selection.edges[0]?.body;
  if (bi !== undefined && bodies[bi]) return bodies[bi];
  return bodies.length === 1 ? bodies[0] : null;
}

/**
 * Single Source of Truth for the maximum safe inward Shell wall thickness (mm) of a solid body:
 * - Closed axis (0 open faces along axis): `45%` of span so opposite walls never touch.
 * - Single-open axis (1 open face along axis, e.g. open-top box): `90%` of span so the single
 *   remaining floor/wall stays intact without falsely capping a `60×40×25 mm` open-top box at `11.2 mm` (#1355).
 * - Through-open axis (both `+` and `-` faces open): unbounded along that axis.
 * When `openFaceNormals` is omitted/empty, falls back to `45%` of the smallest bounding-box dimension.
 */
export function computeShellSafeMaxThicknessMm(
  bounds: BodyResult['mesh']['bounds'] | undefined,
  openFaceNormals?: readonly (readonly [number, number, number])[],
): number | null {
  if (!bounds) return null;
  const { min, max } = bounds;
  const spans = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  if (!spans.every(s => Number.isFinite(s) && s > 0.4)) return null;

  const openPos = [false, false, false];
  const openNeg = [false, false, false];
  if (openFaceNormals?.length) {
    for (const n of openFaceNormals) {
      const len = Math.hypot(n[0], n[1], n[2]);
      if (!Number.isFinite(len) || len <= 1e-6) continue;
      for (let k = 0; k < 3; k++) {
        const comp = n[k] / len;
        if (comp > 0.85) openPos[k] = true;
        else if (comp < -0.85) openNeg[k] = true;
      }
    }
  }

  let limit = Infinity;
  for (let k = 0; k < 3; k++) {
    const openCount = (openPos[k] ? 1 : 0) + (openNeg[k] ? 1 : 0);
    if (openCount === 0) {
      limit = Math.min(limit, spans[k] * 0.45);
    } else if (openCount === 1) {
      limit = Math.min(limit, spans[k] * 0.9);
    }
  }
  if (!Number.isFinite(limit)) {
    limit = Math.min(spans[0], spans[1], spans[2]) * 0.45;
  }
  return Math.max(0.2, Math.floor(limit * 10) / 10);
}

/**
 * Computes the maximum safe inward wall thickness (mm) for an active `shell` command,
 * accounting for any selected open faces so open-top boxes allow up to `min(span_closed*0.45, span_open*0.9)`.
 */
export function resolveShellMaxSafeThicknessMm(
  active: Active | null | undefined,
  bodies: readonly BodyResult[],
): number | null {
  if (!active || active.cmd.id !== 'shell') return null;
  const body = resolveSelectedBody(active, bodies);
  if (!body) return null;
  const openNormals: (readonly [number, number, number])[] = [];
  for (const fSel of active.ctx.selection.faces) {
    const face = bodies[fSel.body]?.mesh.faces[fSel.face];
    if (face?.normal) openNormals.push(face.normal);
  }
  return computeShellSafeMaxThicknessMm(body.mesh.bounds, openNormals);
}

/**
 * Computes the maximum safe inward draft angle (degrees, in `[1, 44]`) for an active `draft` command.
 * Accounts for single-face full thickness (opposite wall stays fixed) vs multi-face half thickness,
 * and uses the actual neutral/parting coordinate to end span along the pull axis.
 */
export function resolveDraftMaxSafeDeg(
  active: Active | null | undefined,
  bodies: readonly BodyResult[],
  fieldKey?: string,
): number | null {
  if (!active || (active.cmd.id !== 'draft' && active.cmd.id !== DRAFT_EDIT)) return null;
  const body = resolveSelectedBody(active, bodies) ?? (bodies.length === 1 ? bodies[0] : bodies.find(b => b?.mesh?.bounds));
  if (!body) return null;
  const { min, max } = body.mesh.bounds;
  const spans = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  if (!spans.every(s => Number.isFinite(s) && s > 1e-6)) return null;
  const pullRaw = String(active.values.pull ?? 'z').toLowerCase();
  const axis = pullRaw.endsWith('x') ? 0 : pullRaw.endsWith('y') ? 1 : 2;
  const isNegPull = pullRaw.startsWith('-');
  const neutralRaw = Number(active.values.neutral);
  const hasNeutral =
    Number.isFinite(neutralRaw)
    && neutralRaw >= min[axis] - 1e-3
    && neutralRaw <= max[axis] + 1e-3
    && (active.values.neutralMode === 'fixed' || active.values.sides === 'symmetric' || active.values.sides === 'two');
  let pullSpan = spans[axis];
  if (hasNeutral) {
    const posSpan = Math.max(0, max[axis] - neutralRaw);
    const negSpan = Math.max(0, neutralRaw - min[axis]);
    if (active.values.sides === 'two' && (fieldKey === 'deg' || fieldKey === 'deg2' || fieldKey === 'angle')) {
      const sideSpan = fieldKey === 'deg2'
        ? (isNegPull ? posSpan : negSpan)
        : (isNegPull ? negSpan : posSpan);
      pullSpan = Math.max(1e-3, sideSpan);
    } else if (active.values.sides === 'symmetric' || active.values.sides === 'two') {
      pullSpan = Math.max(1e-3, Math.max(posSpan, negSpan));
    } else {
      pullSpan = Math.max(1e-3, isNegPull ? negSpan : posSpan);
    }
  }
  const pickedFaces = active.ctx.selection.faces;
  const isSingleFace = pickedFaces.length === 1;
  // Determine the face-normal axis when a single planar face is selected so we measure actual wall depth.
  let depthSpan = Math.min(...spans.filter((_, i) => i !== axis));
  if (isSingleFace) {
    const f = bodies[pickedFaces[0].body]?.mesh.faces[pickedFaces[0].face];
    if (f) {
      const an = [Math.abs(f.normal[0]), Math.abs(f.normal[1]), Math.abs(f.normal[2])];
      const nAxis = an[0] >= an[1] && an[0] >= an[2] ? 0 : an[1] >= an[2] ? 1 : 2;
      if (nAxis !== axis && Number.isFinite(spans[nAxis]) && spans[nAxis] > 1e-6) {
        depthSpan = spans[nAxis];
      }
    }
  }
  // Single face keeps the opposite wall fixed (full depth available); multiple faces may taper inward from both sides.
  const availDepth = isSingleFace ? depthSpan * 0.96 : (depthSpan / 2) * 0.94;
  const maxRad = Math.atan(availDepth / pullSpan);
  const maxDeg = Math.floor(maxRad * RAD_TO_DEG);
  return Math.max(1, Math.min(44, maxDeg));
}

/**
 * Computes the maximum safe fillet radius or chamfer distance (mm) from the selected edges'
 * geometric bottleneck so 3D arrow drags and spinbuttons stop cleanly before kernel refusal.
 */
export function resolveEdgeBlendMaxSafeMm(
  active: Active | null | undefined,
  bodies: readonly BodyResult[],
): number | null {
  if (!active || (active.cmd.id !== 'fillet' && active.cmd.id !== 'chamfer')) return null;
  const refs: FilletEdgeRef[] = active.ctx.selection.edges.map(e => ({ body: e.body, edge: e.edge }));
  if (refs.length === 0 && active.ctx.selection.faces.length > 0) {
    // Collect sharp boundary edges of selected faces when filleting/chamfering by face.
    for (const fSel of active.ctx.selection.faces) {
      const mesh = bodies[fSel.body]?.mesh;
      if (!mesh) continue;
      for (let ei = 0; ei < mesh.edges.length; ei++) {
        const edge = mesh.edges[ei];
        if (!edge || edge.boundary) continue;
        if (edge.faces[0] === fSel.face || edge.faces[1] === fSel.face) {
          refs.push({ body: fSel.body, edge: ei });
        }
      }
    }
  }
  if (refs.length === 0) return null;
  const diag = diagnoseFilletBottleneck(bodies, refs, 1e6);
  const safe = finitePositive(diag?.maxSafeRadiusMm);
  return safe;
}

/** Maximum safe instance count for linear and curve patterns (matching circular pattern's 64-copy cap). */
export const PATTERN_MAX_SAFE_COUNT = 64;

/** Safe interactive tooth-count bounds for cylindrical knurling (#1371). */
export const KNURL_MIN_SAFE_TEETH = 8;
export const KNURL_MAX_SAFE_TEETH = 64;

/**
 * Computes the maximum safe Rib `length` (along X) or `width` (along Y) in mm so the rib
 * stays within the target solid body's XY bounding box around its center `(x, y)` (#1370).
 */
export function resolveRibMaxSafeSpanMm(
  active: Active | null | undefined,
  bodies: readonly BodyResult[],
  axis: 'x' | 'y',
): number | null {
  if (!active || active.cmd.id !== 'rib') return null;
  const body = resolveSelectedBody(active, bodies);
  const bounds = body?.mesh?.bounds;
  if (!bounds) return null;
  const k = axis === 'x' ? 0 : 1;
  const minK = bounds.min[k];
  const maxK = bounds.max[k];
  const totalSpan = maxK - minK;
  if (!Number.isFinite(totalSpan) || totalSpan <= 0.5) return null;
  const centerRaw = Number(active.values[axis]);
  const center = Number.isFinite(centerRaw) ? centerRaw : (minK + maxK) / 2;
  const marginNeg = Math.max(0, center - minK);
  const marginPos = Math.max(0, maxK - center);
  const symmetricMax = Math.min(marginNeg, marginPos) * 2;
  const safe = symmetricMax > 0.5 ? Math.min(totalSpan, symmetricMax) : totalSpan;
  return Math.max(0.5, Math.floor(safe * 10) / 10);
}

/**
 * Computes the maximum safe Rib `height` (protrusion along ±Z) in mm proportional to the
 * supporting target solid body's bounding box (`<= max(sizeX, sizeY, sizeZ)`), preventing
 * extreme oversized protrusions (e.g. 200 mm on a 64×32×8 mm block) from bypassing Safe Limits (#1378).
 */
export function resolveRibMaxSafeHeightMm(
  active: Active | null | undefined,
  bodies: readonly BodyResult[],
): number | null {
  if (!active || active.cmd.id !== 'rib') return null;
  const body = resolveSelectedBody(active, bodies);
  const bounds = body?.mesh?.bounds;
  if (!bounds) return null;
  const dx = Math.abs(bounds.max[0] - bounds.min[0]);
  const dy = Math.abs(bounds.max[1] - bounds.min[1]);
  const dz = Math.abs(bounds.max[2] - bounds.min[2]);
  const maxSpan = Math.max(dx, dy, dz);
  if (!Number.isFinite(maxSpan) || maxSpan <= 0.5) return null;
  return Math.max(1, Math.floor(maxSpan * 10) / 10);
}

/**
 * Computes the maximum safe Dome height (mm) proportional to the picked planar face's
 * characteristic diameter (`<= 5 × faceDiameter`), preventing extreme aspect-ratio distortion (#1371).
 */
export function resolveDomeMaxSafeHeightMm(
  active: Active | null | undefined,
  bodies: readonly BodyResult[],
): number | null {
  if (!active || active.cmd.id !== 'face-dome') return null;
  const fSel = active.ctx.selection.faces[0];
  if (!fSel) return null;
  const body = bodies[fSel.body];
  const face = body?.mesh.faces[fSel.face];
  if (!body || !face) return null;
  const { positions, faceOfVertex } = body.mesh;
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  let count = 0;
  for (let i = 0; i < faceOfVertex.length; i++) {
    if (faceOfVertex[i] !== fSel.face) continue;
    const x = positions[3 * i];
    const y = positions[3 * i + 1];
    const z = positions[3 * i + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    count++;
  }
  let diameter = 0;
  if (count >= 3 && Number.isFinite(minX) && Number.isFinite(maxX)) {
    diameter = Math.max(maxX - minX, maxY - minY, maxZ - minZ);
  }
  if (!(diameter > 1e-3) && Number.isFinite(face.area) && face.area > 1e-6) {
    diameter = 2 * Math.sqrt(face.area / Math.PI);
  }
  if (!(diameter > 1e-3)) return null;
  return Math.max(1, Math.floor(diameter * 5 * 10) / 10);
}

/**
 * UI-safe Dome height cap matching the physical slider ceiling (`<= 0.625 × minFaceSpan`, e.g.
 * `25 mm` on a `40×40 mm` box and `18.7 mm` on a `Ø30 mm` cylinder) so oversized `50 mm` domes
 * are proactively blocked with localized Safe Limit guidance (#1764).
 */
export function resolveDomeUiMaxSafeHeightMm(
  active: Active | null | undefined,
  bodies: readonly BodyResult[],
): number | null {
  const broad = resolveDomeMaxSafeHeightMm(active, bodies);
  if (broad === null || !active) return broad;
  const fSel = active.ctx.selection.faces[0];
  if (!fSel) return broad;
  const body = bodies[fSel.body];
  const face = body?.mesh.faces[fSel.face];
  if (!body || !face) return broad;
  const { positions, faceOfVertex } = body.mesh;
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  let count = 0;
  for (let i = 0; i < faceOfVertex.length; i++) {
    if (faceOfVertex[i] !== fSel.face) continue;
    const x = positions[3 * i];
    const y = positions[3 * i + 1];
    const z = positions[3 * i + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    count++;
  }
  const spans = count >= 3 && Number.isFinite(minX)
    ? [maxX - minX, maxY - minY, maxZ - minZ].filter(s => s > 0.25)
    : [];
  const minSpan = spans.length >= 2
    ? Math.min(...spans)
    : (Number.isFinite(face.area) && face.area > 1e-6 ? 2 * Math.sqrt(face.area / Math.PI) : 0);
  if (!(minSpan > 0.25)) return broad;
  const uiCap = Math.max(1, Math.floor(minSpan * 0.625 * 10) / 10);
  return Math.min(broad, uiCap);
}

/**
 * Computes the maximum safe Thicken wall thickness (mm) for an open curved/cylindrical sheet body
 * so thickening inward/both does not self-fold across a tight curvature radius (#1372).
 */
export function computeSheetSafeMaxThicknessMm(
  body: BodyResult | null | undefined,
  side?: unknown,
): number | null {
  if (!body || body.topology?.kind !== 'sheet') return null;
  let minRadius = Infinity;
  for (const face of body.mesh.faces) {
    const r = (face as { radius?: unknown }).radius;
    if (typeof r === 'number' && Number.isFinite(r) && r > 1e-4) {
      minRadius = Math.min(minRadius, r);
    }
  }
  if (!Number.isFinite(minRadius)) {
    // Fallback: inspect cylindrical/curved sheet bounds when analytic radius metadata isn't populated.
    const hasCurved = body.mesh.faces.some(f => f.kind !== 'plane');
    if (!hasCurved) return null;
    const { min, max } = body.mesh.bounds;
    const spans = [max[0] - min[0], max[1] - min[1], max[2] - min[2]].filter(s => Number.isFinite(s) && s > 1e-4);
    if (spans.length >= 2) {
      spans.sort((a, b) => a - b);
      minRadius = spans[0] / 2;
    }
  }
  if (!Number.isFinite(minRadius) || minRadius <= 1e-4) return null;
  const factor = side === 'both' ? 1.84 : 0.92;
  return Math.max(0.2, Math.floor(minRadius * factor * 10) / 10);
}

export function resolveThickenMaxSafeThicknessMm(
  active: Active | null | undefined,
  bodies: readonly BodyResult[],
): number | null {
  if (!active || active.cmd.id !== 'thicken') return null;
  const body = resolveSelectedBody(active, bodies);
  return computeSheetSafeMaxThicknessMm(body, active.values.side);
}

/**
 * Resolves the curvature-based safe maximum Thicken wall thickness (mm) directly from the
 * feature history graph during `NodeEditor` re-edit (where the evaluated body is already a solid
 * rather than the original open sheet, #1554).
 */
export function computeThickenHistorySafeMaxMm(
  nodes: readonly import('@barocss/cad-model/doc').ModelNode[],
  nodeIndex: number,
  side?: unknown,
): number | null {
  const node = nodes[nodeIndex];
  if (!node || node.kind !== 'thicken') return null;
  let cur: number | undefined = 'parent' in node && node.parent && typeof node.parent === 'object' && 'node' in node.parent
    ? (node.parent as { node?: number }).node
    : undefined;
  let offsetAdjust = 0;
  const seen = new Set<number>([nodeIndex]);
  while (typeof cur === 'number' && cur >= 0 && cur < nodes.length && !seen.has(cur)) {
    seen.add(cur);
    const parent = nodes[cur];
    if (!parent) break;
    if (parent.kind === 'offset-surface' && typeof parent.distance === 'number' && Number.isFinite(parent.distance)) {
      offsetAdjust += parent.flip ? -parent.distance : parent.distance;
      cur = parent.parent?.node;
      continue;
    }
    // Resolve curved cylindrical radius when thickening an offset surface extracted from a solid Cylinder (#1772).
    const rawParent = parent as { kind: string; radius?: unknown; made?: { command?: string; values?: Record<string, unknown> } };
    if (rawParent.kind === 'cylinder' && typeof rawParent.radius === 'number' && Number.isFinite(rawParent.radius) && rawParent.radius > 1e-4) {
      const effR = Math.max(0.2, rawParent.radius + offsetAdjust);
      const factor = (side ?? ('side' in node ? node.side : undefined)) === 'both' ? 1.84 : 0.92;
      return Math.max(0.2, Math.floor(effR * factor * 10) / 10);
    }
    if (parent.kind === 'extrude' && parent.made?.command === 'cylinder' && parent.made.values) {
      const rawR = Number((parent.made.values as Record<string, unknown>).r ?? (parent.made.values as Record<string, unknown>).radius);
      const rawD = Number((parent.made.values as Record<string, unknown>).d ?? (parent.made.values as Record<string, unknown>).diameter);
      const baseR = Number.isFinite(rawR) && rawR > 1e-4 ? rawR : (Number.isFinite(rawD) && rawD > 1e-4 ? rawD / 2 : NaN);
      if (Number.isFinite(baseR) && baseR > 1e-4) {
        const effR = Math.max(0.2, baseR + offsetAdjust);
        const factor = (side ?? ('side' in node ? node.side : undefined)) === 'both' ? 1.84 : 0.92;
        return Math.max(0.2, Math.floor(effR * factor * 10) / 10);
      }
    }
    if (parent.kind === 'extrude' && typeof parent.sketch === 'number') {
      const sk = nodes[parent.sketch];
      if (sk?.kind === 'sketch' && sk.profile === 'circle' && typeof sk.radius === 'number' && Number.isFinite(sk.radius) && sk.radius > 1e-4) {
        const effR = Math.max(0.2, sk.radius + offsetAdjust);
        const factor = (side ?? ('side' in node ? node.side : undefined)) === 'both' ? 1.84 : 0.92;
        return Math.max(0.2, Math.floor(effR * factor * 10) / 10);
      }
    }
    if (parent.kind === 'surface-extrude' || parent.kind === 'surface-revolve') {
      const skIdx = typeof parent.sketch === 'number' ? parent.sketch : -1;
      const sk = skIdx >= 0 ? nodes[skIdx] : undefined;
      if (sk?.kind === 'sketch') {
        let minRadius = Infinity;
        if (sk.profile === 'circle' && typeof sk.radius === 'number' && Number.isFinite(sk.radius) && sk.radius > 1e-4) {
          minRadius = Math.min(minRadius, sk.radius);
        }
        if (sk.profile === 'loop' && Array.isArray(sk.segments)) {
          for (const seg of sk.segments) {
            if (seg && typeof seg === 'object' && 'r' in seg && typeof seg.r === 'number' && Number.isFinite(seg.r) && seg.r > 1e-4) {
              minRadius = Math.min(minRadius, seg.r);
            }
          }
        }
        const skBulges = 'bulges' in sk && Array.isArray((sk as { bulges?: unknown }).bulges)
          ? (sk as { bulges: readonly unknown[] }).bulges
          : null;
        if (sk.profile === 'polygon' && Array.isArray(sk.points) && skBulges) {
          const pts = sk.points;
          for (let i = 0; i < skBulges.length; i++) {
            const b = skBulges[i];
            if (typeof b !== 'number' || !Number.isFinite(b) || Math.abs(b) <= 1e-6) continue;
            const p0 = pts[i];
            const p1 = pts[(i + 1) % pts.length];
            if (!p0 || !p1) continue;
            const x0 = Number(p0[0]), y0 = Number(p0[1]), x1 = Number(p1[0]), y1 = Number(p1[1]);
            if (![x0, y0, x1, y1].every(Number.isFinite)) continue;
            const chord = Math.hypot(x1 - x0, y1 - y0);
            const sweep = 4 * Math.atan(Math.abs(b));
            const sinHalf = Math.sin(sweep / 2);
            if (chord > 1e-4 && sinHalf > 1e-6) {
              const r = chord / (2 * sinHalf);
              if (Number.isFinite(r) && r > 1e-4) minRadius = Math.min(minRadius, r);
            }
          }
        }
        if (Number.isFinite(minRadius)) {
          const effR = Math.max(0.2, minRadius + offsetAdjust);
          const factor = (side ?? ('side' in node ? node.side : undefined)) === 'both' ? 1.84 : 0.92;
          return Math.max(0.2, Math.floor(effR * factor * 10) / 10);
        }
      }
      break;
    }
    break;
  }
  return null;
}

export const SURFACE_EMBOSS_MAX_CAP_MM = 200;

/**
 * Computes the safe upper bound (mm) for `surface-emboss` / `deboss` depth from the target
 * body's bounding box along the target face normal (#1390):
 * - For `deboss`, caps strictly below target body thickness (`0.9 × thickness`, min `0.5 mm`)
 *   so an engraving cannot silently punch through the body or blow up the slider to `2500 mm`.
 * - For `emboss`, caps at a realistic body-proportional ceiling (`min(200, max(25, ceil(maxSpan * 2)))`).
 */
export function resolveSurfaceEmbossMaxSafeDepthMm(
  active: Active | null | undefined,
  bodies: readonly BodyResult[],
): { readonly maxMm: number; readonly bodyThicknessMm: number | null; readonly isDeboss: boolean } | null {
  if (!active) return null;
  const isEmboss = active.cmd.id === 'surface-emboss'
    || (active.cmd.id === 'edit' && active.cmd.icon === 'cad-surface-emboss');
  if (!isEmboss || active.values.mode === 'split-face') return null;
  const isDeboss = active.values.mode === 'deboss';
  const pick = active.ctx.selection.faces[0];
  const body = (pick ? bodies[pick.body] : undefined) ?? resolveSelectedBody(active, bodies) ?? bodies[0];
  if (!body?.mesh?.bounds) {
    return { maxMm: isDeboss ? 25 : 50, bodyThicknessMm: null, isDeboss };
  }
  const { min, max } = body.mesh.bounds;
  const spans = [
    Math.abs(max[0] - min[0]),
    Math.abs(max[1] - min[1]),
    Math.abs(max[2] - min[2]),
  ];
  const finiteSpans = spans.filter(s => Number.isFinite(s) && s > 1e-4);
  if (finiteSpans.length === 0) {
    return { maxMm: isDeboss ? 25 : 50, bodyThicknessMm: null, isDeboss };
  }
  const minSpan = Math.min(...finiteSpans);
  const maxSpan = Math.max(...finiteSpans);
  let thicknessAlongNormal = minSpan;
  const face = pick ? body.mesh.faces[pick.face] : undefined;
  if (face?.normal) {
    const nx = Math.abs(face.normal[0]);
    const ny = Math.abs(face.normal[1]);
    const nz = Math.abs(face.normal[2]);
    const nLen = Math.hypot(nx, ny, nz);
    if (nLen > 1e-6) {
      const projected = (nx * spans[0] + ny * spans[1] + nz * spans[2]) / nLen;
      if (Number.isFinite(projected) && projected > 1e-4) {
        thicknessAlongNormal = projected;
      }
    }
  }
  const roundedThickness = Math.round(thicknessAlongNormal * 100) / 100;
  if (isDeboss) {
    const safeDeboss = Math.max(0.5, Math.min(SURFACE_EMBOSS_MAX_CAP_MM, Math.floor(thicknessAlongNormal * 0.9 * 10) / 10));
    return { maxMm: safeDeboss, bodyThicknessMm: roundedThickness, isDeboss: true };
  }
  const safeEmboss = Math.min(SURFACE_EMBOSS_MAX_CAP_MM, Math.max(25, Math.ceil(maxSpan * 2)));
  return { maxMm: safeEmboss, bodyThicknessMm: roundedThickness, isDeboss: false };
}

/** Maximum safe surface extension distance (mm) to prevent runaway geometry blowup (#1405). */
export const EXTEND_SURFACE_MAX_SAFE_MM = 5000;

/** Maximum quads per side for `subd-box` to prevent runaway cage generation & UI stalls (#1857, #1698). */
export const SUBD_BOX_MAX_QUADS_PER_SIDE = 10;
export const SUBD_FROM_BODY_SPANS_MIN = 1;
export const SUBD_FROM_BODY_SPANS_MAX = 4;
export const SUBD_FROM_BODY_CREASE_MIN = 0;
export const SUBD_FROM_BODY_CREASE_MAX = 180;

export type SubdBoxValidationIssue =
  | { readonly kind: 'dimensions'; readonly fieldKey: 'w' | 'd' | 'h'; readonly value: number }
  | { readonly kind: 'dimensionsMax'; readonly fieldKey: 'w' | 'd' | 'h'; readonly value: number; readonly max: number }
  | { readonly kind: 'quads'; readonly fieldKey: 'n'; readonly value: number; readonly min: number; readonly max: number };

/**
 * Validates `subd-box` numeric inputs (`0 < w, d, h <= CadPartLimits.length` and integer `n` in `[1, 10]`)
 * before invoking `boxCage` so negative dimensions, `h = 99999`, or `n = 100` fail fast instead of stalling
 * or blowing up the quick slider range (#1857, #1995).
 */
export function validateSubdBoxValues(values: Readonly<Record<string, unknown>>): SubdBoxValidationIssue | null {
  for (const key of ['w', 'd', 'h'] as const) {
    const raw = values[key];
    if (raw === undefined || raw === '') continue;
    const num = Number(raw);
    if (!Number.isFinite(num) || num <= 0) {
      return { kind: 'dimensions', fieldKey: key, value: Number.isFinite(num) ? num : 0 };
    }
    if (num > CadPartLimits.length) {
      return { kind: 'dimensionsMax', fieldKey: key, value: num, max: CadPartLimits.length };
    }
  }
  const rawN = values.n;
  if (rawN !== undefined && rawN !== '') {
    const nVal = Number(rawN);
    if (!Number.isFinite(nVal) || !Number.isInteger(nVal) || nVal < 1 || nVal > SUBD_BOX_MAX_QUADS_PER_SIDE) {
      return {
        kind: 'quads',
        fieldKey: 'n',
        value: Number.isFinite(nVal) ? nVal : 0,
        min: 1,
        max: SUBD_BOX_MAX_QUADS_PER_SIDE,
      };
    }
  }
  return null;
}

export type SubdFromBodyValidationIssue =
  | { readonly kind: 'spansPerFace'; readonly fieldKey: 'spansPerFace'; readonly value: number; readonly min: number; readonly max: number }
  | { readonly kind: 'creaseAngleDeg'; readonly fieldKey: 'creaseAngleDeg'; readonly value: number; readonly min: number; readonly max: number };

/**
 * Validates `subd-from-body` inputs (`spansPerFace` integer in `[1, 4]`, `creaseAngleDeg` in `[0, 180]`)
 * so `0`, `-1`, or out-of-range values show an explicit inline error instead of silently clamping (#1995).
 */
export function validateSubdFromBodyValues(
  values: Readonly<Record<string, unknown>>,
): SubdFromBodyValidationIssue | null {
  const rawSpans = values.spansPerFace;
  if (rawSpans !== undefined && rawSpans !== '') {
    const num = Number(rawSpans);
    if (!Number.isFinite(num) || !Number.isInteger(num) || num < SUBD_FROM_BODY_SPANS_MIN || num > SUBD_FROM_BODY_SPANS_MAX) {
      return {
        kind: 'spansPerFace',
        fieldKey: 'spansPerFace',
        value: Number.isFinite(num) ? num : 0,
        min: SUBD_FROM_BODY_SPANS_MIN,
        max: SUBD_FROM_BODY_SPANS_MAX,
      };
    }
  }
  const rawCrease = values.creaseAngleDeg;
  if (rawCrease !== undefined && rawCrease !== '') {
    const num = Number(rawCrease);
    if (!Number.isFinite(num) || num < SUBD_FROM_BODY_CREASE_MIN || num > SUBD_FROM_BODY_CREASE_MAX) {
      return {
        kind: 'creaseAngleDeg',
        fieldKey: 'creaseAngleDeg',
        value: Number.isFinite(num) ? num : 0,
        min: SUBD_FROM_BODY_CREASE_MIN,
        max: SUBD_FROM_BODY_CREASE_MAX,
      };
    }
  }
  return null;
}

export interface HollowValidationIssue {
  readonly kind: 'wallNonPositive' | 'wallTooThick' | 'paramsInvalid';
  readonly fieldKey: 't' | 'h' | 'drain';
  readonly value: number;
  readonly limit?: number;
}

/**
 * Computes the half-span upper bound (mm) on hollow wall thickness `t` for the selected or single body
 * so `t = 999` fails immediately with a localized message instead of blowing up the slider (#1997).
 */
export function resolveHollowMaxSafeWallMm(
  selection: { readonly bodies?: readonly number[]; readonly faces?: readonly { readonly body: number }[] } | undefined,
  bodies: readonly BodyResult[],
): number | null {
  const bodyIdx = selection?.bodies?.[0] ?? selection?.faces?.[0]?.body;
  const target = (bodyIdx !== undefined ? bodies[bodyIdx] : undefined) ?? (bodies.length === 1 ? bodies[0] : undefined);
  const b = target?.mesh?.bounds;
  if (!b) return null;
  const sx = b.max[0] - b.min[0];
  const sy = b.max[1] - b.min[1];
  const sz = b.max[2] - b.min[2];
  const minSpan = Math.min(sx, sy, sz);
  if (!Number.isFinite(minSpan) || minSpan <= 1e-3) return null;
  return Math.max(0.1, Math.floor((minSpan / 2) * 1000) / 1000);
}

/**
 * Validates `hollow` inputs (`t > 0` and `< minBodySpan / 2`, `0 < h <= t / 2`, `drain > 0`) (#1997).
 */
export function validateHollowValues(
  values: Readonly<Record<string, unknown>>,
  maxSafeWallMm?: number | null,
): HollowValidationIssue | null {
  const rawT = values.t !== undefined ? values.t : values.wallThickness;
  let tNum = NaN;
  if (rawT !== undefined && rawT !== '') {
    tNum = Number(rawT);
    if (!Number.isFinite(tNum) || tNum <= 0) {
      return { kind: 'wallNonPositive', fieldKey: 't', value: Number.isFinite(tNum) ? tNum : 0 };
    }
    if (typeof maxSafeWallMm === 'number' && Number.isFinite(maxSafeWallMm) && tNum >= maxSafeWallMm - 1e-6) {
      return { kind: 'wallTooThick', fieldKey: 't', value: tNum, limit: maxSafeWallMm };
    }
  }
  const rawH = values.h;
  if (rawH !== undefined && rawH !== '') {
    const hNum = Number(rawH);
    if (!Number.isFinite(hNum) || hNum <= 0 || (Number.isFinite(tNum) && tNum > 0 && hNum > tNum / 2 + 1e-9)) {
      return { kind: 'paramsInvalid', fieldKey: 'h', value: Number.isFinite(hNum) ? hNum : 0 };
    }
  }
  const rawDrain = values.drain;
  if (rawDrain !== undefined && rawDrain !== '') {
    const dNum = Number(rawDrain);
    if (!Number.isFinite(dNum) || dNum <= 0) {
      return { kind: 'paramsInvalid', fieldKey: 'drain', value: Number.isFinite(dNum) ? dNum : 0 };
    }
  }
  return null;
}

export interface SplitBedConnectorIssue {
  readonly fieldKey: 'd' | 'length' | 'count' | 'fit' | 'wall';
  readonly value: number;
}

/**
 * Validates `split-bed` connector parameters (`d > 0`, `length > 0`, integer `count` in `[1, 8]`,
 * `fit > 0`, `wall >= 0`) synchronously before kernel evaluation (#1997).
 */
export function validateSplitBedConnectorValues(
  values: Readonly<Record<string, unknown>>,
): SplitBedConnectorIssue | null {
  if (values.d !== undefined && values.d !== '') {
    const d = Number(values.d);
    if (!Number.isFinite(d) || d <= 0) return { fieldKey: 'd', value: Number.isFinite(d) ? d : 0 };
  }
  if (values.length !== undefined && values.length !== '') {
    const len = Number(values.length);
    if (!Number.isFinite(len) || len <= 0) return { fieldKey: 'length', value: Number.isFinite(len) ? len : 0 };
  }
  if (values.count !== undefined && values.count !== '') {
    const count = Number(values.count);
    if (!Number.isFinite(count) || !Number.isInteger(count) || count < 1 || count > 8) {
      return { fieldKey: 'count', value: Number.isFinite(count) ? count : 0 };
    }
  }
  if (values.fit !== undefined && values.fit !== '') {
    const fit = Number(values.fit);
    if (!Number.isFinite(fit) || fit <= 0) return { fieldKey: 'fit', value: Number.isFinite(fit) ? fit : 0 };
  }
  if (values.wall !== undefined && values.wall !== '') {
    const wall = Number(values.wall);
    if (!Number.isFinite(wall) || wall < 0) return { fieldKey: 'wall', value: Number.isFinite(wall) ? wall : 0 };
  }
  return null;
}

/**
 * Computes the maximum safe corner-relief notch size (mm) for `sheet-corner-relief`
 * based on sheet thickness `T`, bend radius `R`, and the smallest non-thickness body/flange span (#1856).
 */
export function resolveSheetCornerReliefMaxSafeSizeMm(
  active: Active | null | undefined,
  bodies: readonly BodyResult[],
): number | null {
  if (!active) return null;
  const isCornerRelief = active.cmd.id === 'sheet-corner-relief'
    || (active.cmd.id === 'edit' && active.cmd.icon === 'cad-sheet-corner');
  if (!isCornerRelief) return null;
  return computeSheetCornerReliefMaxSafeSizeMmFromCtx(active.ctx.selection, bodies);
}

export function computeSheetCornerReliefMaxSafeSizeMmFromCtx(
  selection: { readonly edges?: readonly { readonly body: number; readonly edge: number }[]; readonly bodies?: readonly number[] },
  bodies: readonly BodyResult[],
): number | null {
  const edgePick = selection.edges?.[0];
  const body = (edgePick ? bodies[edgePick.body] : undefined)
    ?? (selection.bodies?.[0] !== undefined ? bodies[selection.bodies[0]] : undefined)
    ?? bodies.find(b => Boolean(b.sheet));
  if (!body?.sheet) return null;
  const T = body.sheet.thickness;
  const R = body.sheet.bendRadius;
  if (!(Number.isFinite(T) && T > 0)) return null;
  const baseDefault = (Number.isFinite(R) && R > 0 ? R : T) + T;
  const spans = body.mesh?.bounds
    ? [
        Math.abs(body.mesh.bounds.max[0] - body.mesh.bounds.min[0]),
        Math.abs(body.mesh.bounds.max[1] - body.mesh.bounds.min[1]),
        Math.abs(body.mesh.bounds.max[2] - body.mesh.bounds.min[2]),
      ].filter(s => Number.isFinite(s) && s > T * 1.5)
    : [];
  const minFlangeOrSheetSpan = spans.length > 0 ? Math.min(...spans) : baseDefault * 4;
  const spanCap = minFlangeOrSheetSpan * 0.4;
  const ruleCap = baseDefault * 3.5;
  const safeMax = Math.max(baseDefault, Math.min(spanCap, ruleCap));
  return Math.round(safeMax * 10) / 10;
}

/**
 * Estimates the maximum safe hem length (mm) for `sheet-hem` along the selected flange edge
 * so the folded hem leg cannot penetrate the adjacent base plate / wall (#1397).
 */
export function resolveSheetHemMaxSafeLengthMm(
  active: Active | null | undefined,
  bodies: readonly BodyResult[],
): number | null {
  if (!active) return null;
  if (active.values.hemType === 'rolled') return null;
  const edgePick = active.ctx.selection.edges[0];
  const body = (edgePick ? bodies[edgePick.body] : undefined)
    ?? bodies.find(b => b.sheet !== undefined)
    ?? bodies[0];
  if (!body) return null;
  const thickness = body.sheet?.thickness ?? 1.5;
  const bendRadius = body.sheet?.bendRadius ?? thickness;
  const bendClearance = bendRadius + thickness * 1.5;

  // Prefer the exact flange/plate skin leg span adjacent to the picked edge (excluding L-shaped thickness rim faces
  // whose centroids drift inward on flanged plates and falsely trigger 1 mm hem limits, #2036).
  if (edgePick && body.mesh.edges[edgePick.edge]) {
    const edge = body.mesh.edges[edgePick.edge]!;
    const ex = edge.b[0] - edge.a[0];
    const ey = edge.b[1] - edge.a[1];
    const ez = edge.b[2] - edge.a[2];
    const eLen = Math.hypot(ex, ey, ez);
    if (eLen > 1e-6) {
      const eDir = [ex / eLen, ey / eLen, ez / eLen] as const;
      const mid = [
        (edge.a[0] + edge.b[0]) * 0.5,
        (edge.a[1] + edge.b[1]) * 0.5,
        (edge.a[2] + edge.b[2]) * 0.5,
      ] as const;
      const ptDist = (p: readonly number[], q: readonly number[]) =>
        Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      const perpDistFromEdgeLine = (p: readonly number[]) => {
        const dx = p[0] - edge.a[0];
        const dy = p[1] - edge.a[1];
        const dz = p[2] - edge.a[2];
        const proj = dx * eDir[0] + dy * eDir[1] + dz * eDir[2];
        return Math.hypot(dx - proj * eDir[0], dy - proj * eDir[1], dz - proj * eDir[2]);
      };
      const thicknessTol = thickness * 1.5;
      const endpointTol = Math.max(1e-3, thickness * 0.05);

      const candidateFaces: Array<{ idx: number; face: (typeof body.mesh.faces)[number] }> = [];
      const edgeNames = new Set(edge.names.flatMap(n => n.split('|')));
      for (let fi = 0; fi < body.mesh.faces.length; fi++) {
        const f = body.mesh.faces[fi]!;
        if (f.kind !== 'plane') continue;
        const listedInEdge = Array.isArray(edge.faces) && edge.faces.includes(fi);
        const matchesName = edgeNames.has(f.name) || (f.nativePlaneName ? edgeNames.has(f.nativePlaneName) : false);
        if (listedInEdge || matchesName) candidateFaces.push({ idx: fi, face: f });
      }

      // First pass: measure actual perpendicular skin span from edges incident to `edge.a`/`edge.b`.
      // Any face whose incident perpendicular edge has length <= 1.5 * thickness is a sheet thickness rim face,
      // NOT the sheet skin face that the hem folds onto.
      let bestSkinSpan = Infinity;
      for (const { idx: fi, face: f } of candidateFaces) {
        const fKeys = new Set<string>([f.name]);
        if (f.nativePlaneName) fKeys.add(f.nativePlaneName);
        let hasThinIncident = false;
        let maxIncidentSpan = 0;
        let foundIncident = false;
        for (let ei = 0; ei < body.mesh.edges.length; ei++) {
          if (ei === edgePick.edge) continue;
          const other = body.mesh.edges[ei]!;
          const onFace = (Array.isArray(other.faces) && other.faces.includes(fi))
            || other.names.some(n => n.split('|').some(part => fKeys.has(part)));
          if (!onFace) continue;
          const sharesA = ptDist(other.a, edge.a) <= endpointTol || ptDist(other.b, edge.a) <= endpointTol;
          const sharesB = ptDist(other.a, edge.b) <= endpointTol || ptDist(other.b, edge.b) <= endpointTol;
          if (!sharesA && !sharesB) continue;
          const ox = other.b[0] - other.a[0];
          const oy = other.b[1] - other.a[1];
          const oz = other.b[2] - other.a[2];
          const oLen = Math.hypot(ox, oy, oz);
          if (oLen <= 1e-6) continue;
          const dotParallel = Math.abs((ox * eDir[0] + oy * eDir[1] + oz * eDir[2]) / oLen);
          if (dotParallel > 0.98) continue;
          foundIncident = true;
          const farPt = sharesA
            ? (ptDist(other.a, edge.a) <= endpointTol ? other.b : other.a)
            : (ptDist(other.a, edge.b) <= endpointTol ? other.b : other.a);
          const span = perpDistFromEdgeLine(farPt);
          if (oLen <= thicknessTol || span <= thicknessTol) {
            hasThinIncident = true;
            break;
          }
          if (span > maxIncidentSpan) maxIncidentSpan = span;
        }
        if (foundIncident && !hasThinIncident && maxIncidentSpan > thicknessTol && maxIncidentSpan < bestSkinSpan) {
          bestSkinSpan = maxIncidentSpan;
        }
      }
      if (Number.isFinite(bestSkinSpan) && bestSkinSpan < Infinity) {
        return Math.max(1, Math.floor((bestSkinSpan - bendClearance) * 10) / 10);
      }

      // Fallback when incident edge topology is unavailable: use centroid perpendicular distance.
      let bestLegSpan = Infinity;
      for (const { face: f } of candidateFaces) {
        const dx = f.centroid[0] - mid[0];
        const dy = f.centroid[1] - mid[1];
        const dz = f.centroid[2] - mid[2];
        const proj = dx * eDir[0] + dy * eDir[1] + dz * eDir[2];
        const perp = Math.hypot(dx - proj * eDir[0], dy - proj * eDir[1], dz - proj * eDir[2]);
        const fullLeg = perp * 2;
        if (fullLeg > thicknessTol && fullLeg < bestLegSpan) {
          bestLegSpan = fullLeg;
        }
      }
      if (Number.isFinite(bestLegSpan) && bestLegSpan < Infinity) {
        return Math.max(1, Math.floor((bestLegSpan - bendClearance) * 10) / 10);
      }
    }
  }

  // Fallback for re-edit or when native edge-face lookup didn't match: check parent flange node length in doc.
  const docNodes = active.ctx.doc.nodes;
  for (let i = docNodes.length - 1; i >= 0; i--) {
    const n = docNodes[i];
    if (n?.kind === 'sheet-flange' && typeof n.length === 'number' && Number.isFinite(n.length) && n.length > 0) {
      return Math.max(1, Math.floor((n.length - bendClearance) * 10) / 10);
    }
  }
  const { min, max } = body.mesh.bounds;
  const spans = [Math.abs(max[0] - min[0]), Math.abs(max[1] - min[1]), Math.abs(max[2] - min[2])]
    .filter(s => Number.isFinite(s) && s > thickness * 2);
  if (spans.length === 0) return null;
  const minFlangeSpan = Math.min(...spans);
  return Math.max(1, Math.floor((minFlangeSpan - bendClearance) * 10) / 10);
}

/**
 * Estimates the maximum safe roll radius (mm) for `sheet-hem` (`rolled` / `teardrop`)
 * from the parent flange leg span and sheet thickness so oversized radii (e.g. R30 on a 20 mm
 * flange / 2 mm sheet) trigger a clear Safe Limit warning instead of runaway slider growth (#1550).
 */
export function resolveSheetHemMaxSafeRollRadiusMm(
  active: Active | null | undefined,
  bodies: readonly BodyResult[],
): number | null {
  if (!active) return null;
  if (active.values.hemType !== 'rolled' && active.values.hemType !== 'teardrop') return null;
  const edgePick = active.ctx.selection.edges[0];
  const body = (edgePick ? bodies[edgePick.body] : undefined)
    ?? bodies.find(b => b.sheet !== undefined)
    ?? bodies[0];
  if (!body) return null;
  const thickness = body.sheet?.thickness ?? 1.5;
  let flangeSpan: number | null = null;
  if (edgePick && body.mesh.edges[edgePick.edge]) {
    const edge = body.mesh.edges[edgePick.edge]!;
    const ex = edge.b[0] - edge.a[0];
    const ey = edge.b[1] - edge.a[1];
    const ez = edge.b[2] - edge.a[2];
    const eLen = Math.hypot(ex, ey, ez);
    if (eLen > 1e-6) {
      const eDir = [ex / eLen, ey / eLen, ez / eLen] as const;
      const mid = [
        (edge.a[0] + edge.b[0]) * 0.5,
        (edge.a[1] + edge.b[1]) * 0.5,
        (edge.a[2] + edge.b[2]) * 0.5,
      ] as const;
      let bestLegSpan = Infinity;
      const edgeNames = new Set(edge.names.flatMap(n => n.split('|')));
      for (const f of body.mesh.faces) {
        if (f.kind !== 'plane') continue;
        const matchesName = edgeNames.has(f.name) || (f.nativePlaneName ? edgeNames.has(f.nativePlaneName) : false);
        if (!matchesName) continue;
        const dx = f.centroid[0] - mid[0];
        const dy = f.centroid[1] - mid[1];
        const dz = f.centroid[2] - mid[2];
        const proj = dx * eDir[0] + dy * eDir[1] + dz * eDir[2];
        const perp = Math.hypot(dx - proj * eDir[0], dy - proj * eDir[1], dz - proj * eDir[2]);
        const fullLeg = perp * 2;
        if (fullLeg > thickness * 1.5 && fullLeg < bestLegSpan) {
          bestLegSpan = fullLeg;
        }
      }
      if (Number.isFinite(bestLegSpan) && bestLegSpan < Infinity) {
        flangeSpan = bestLegSpan;
      }
    }
  }
  if (flangeSpan === null) {
    const docNodes = active.ctx.doc.nodes;
    for (let i = docNodes.length - 1; i >= 0; i--) {
      const n = docNodes[i];
      if (n?.kind === 'sheet-flange' && typeof n.length === 'number' && Number.isFinite(n.length) && n.length > 0) {
        flangeSpan = n.length;
        break;
      }
    }
  }
  const thicknessCap = thickness * 8;
  const legCap = flangeSpan !== null ? flangeSpan * 0.5 : thicknessCap;
  return Math.max(1, Math.floor(Math.min(legCap, thicknessCap) * 10) / 10);
}

export interface DirectMoveEdgeSafeLimitViolation {
  readonly fieldKey: 'dx' | 'dy' | 'dz' | 'distance' | 'angle';
  readonly value: number;
  readonly maxAbs: number;
  readonly safeValue: number;
  readonly unit: 'mm' | 'deg';
}

/**
 * Computes the signed volume of a closed triangle mesh (mm³).
 * Negative signed volume indicates inverted winding / inside-out solid deformation.
 */
export function computeDisplayMeshSignedVolume(mesh: DisplayMesh | null | undefined): number | null {
  const pos = mesh?.positions;
  const idx = mesh?.indices;
  if (!pos || !idx || pos.length < 9 || idx.length < 3) return null;
  let vol6 = 0;
  for (let i = 0; i + 2 < idx.length; i += 3) {
    const ia = idx[i]! * 3;
    const ib = idx[i + 1]! * 3;
    const ic = idx[i + 2]! * 3;
    if (ia + 2 >= pos.length || ib + 2 >= pos.length || ic + 2 >= pos.length) continue;
    const ax = pos[ia]!, ay = pos[ia + 1]!, az = pos[ia + 2]!;
    const bx = pos[ib]!, by = pos[ib + 1]!, bz = pos[ib + 2]!;
    const cx = pos[ic]!, cy = pos[ic + 1]!, cz = pos[ic + 2]!;
    vol6 += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }
  return Number.isFinite(vol6) ? vol6 / 6 : null;
}

/**
 * Checks whether a `direct-move-edge` offset/slide/tilt exceeds safe geometric bounds
 * for the target solid body (preventing adjacent-face collapse, self-intersection, or
 * inside-out solid inversion, #1415).
 */
export function resolveDirectMoveEdgeSafeLimit(
  active: Active | null | undefined,
  bodies: readonly BodyResult[],
): DirectMoveEdgeSafeLimitViolation | null {
  if (!active) return null;
  const isMoveEdge = active.cmd.id === 'direct-move-edge'
    || (active.cmd.id === 'edit' && active.cmd.label === 'Move edge');
  if (!isMoveEdge) return null;

  const pickedEdges = active.ctx.selection.edges;
  const bodyIdx = pickedEdges.length > 0 ? pickedEdges[0]!.body : (active.ctx.selection.bodies[0] ?? 0);
  const body = bodies[bodyIdx] ?? active.ctx.bodies[bodyIdx] ?? bodies[0] ?? active.ctx.bodies[0];
  if (!body?.mesh?.bounds) return null;
  const { min, max } = body.mesh.bounds;
  const spans: [number, number, number] = [
    Math.abs(max[0] - min[0]),
    Math.abs(max[1] - min[1]),
    Math.abs(max[2] - min[2]),
  ];
  const maxSpan = Math.max(spans[0], spans[1], spans[2]);
  if (!Number.isFinite(maxSpan) || maxSpan <= 1e-4) return null;

  const mode = String(active.values.mode ?? 'translate');
  if (mode === 'tilt') {
    const rawAngle = Number(active.values.angle);
    if (Number.isFinite(rawAngle) && Math.abs(rawAngle) > 85) {
      return {
        fieldKey: 'angle',
        value: Math.round(rawAngle * 100) / 100,
        maxAbs: 85,
        safeValue: Math.sign(rawAngle) * 85,
        unit: 'deg',
      };
    }
    return null;
  }

  if (mode === 'slide') {
    const rawDist = Number(active.values.distance);
    const maxSlide = Math.max(0.5, Math.floor(maxSpan * 0.85 * 10) / 10);
    if (Number.isFinite(rawDist) && Math.abs(rawDist) > maxSlide + 1e-6) {
      return {
        fieldKey: 'distance',
        value: Math.round(rawDist * 100) / 100,
        maxAbs: maxSlide,
        safeValue: Math.sign(rawDist) * maxSlide,
        unit: 'mm',
      };
    }
    return null;
  }

  // Translate mode: compute average midpoint of selected edges to distinguish inward vs outward motion.
  let midX = 0, midY = 0, midZ = 0, edgeCount = 0;
  for (const pick of pickedEdges) {
    const edge = body.mesh.edges[pick.edge];
    if (!edge) continue;
    midX += 0.5 * (edge.a[0] + edge.b[0]);
    midY += 0.5 * (edge.a[1] + edge.b[1]);
    midZ += 0.5 * (edge.a[2] + edge.b[2]);
    edgeCount++;
  }
  const mid: [number, number, number] | null = edgeCount > 0
    ? [midX / edgeCount, midY / edgeCount, midZ / edgeCount]
    : null;

  const axisSpecs: readonly { key: 'dx' | 'dy' | 'dz'; idx: 0 | 1 | 2 }[] = [
    { key: 'dx', idx: 0 },
    { key: 'dy', idx: 1 },
    { key: 'dz', idx: 2 },
  ];

  for (const { key, idx } of axisSpecs) {
    const raw = active.values[key];
    if (raw === undefined || raw === '') continue;
    const delta = Number(raw);
    if (!Number.isFinite(delta) || Math.abs(delta) <= 1e-6) continue;
    const span = spans[idx] > 1e-4 ? spans[idx] : maxSpan;
    const inwardMax = Math.max(0.5, Math.floor(span * 0.85 * 10) / 10);
    const outwardMax = Math.max(inwardMax, Math.floor(Math.max(span * 1.5, maxSpan * 1.5) * 10) / 10);

    let limitMm = outwardMax;
    if (mid) {
      const distToMin = mid[idx] - min[idx];
      const distToMax = max[idx] - mid[idx];
      const nearMin = distToMin <= span * 0.25;
      const nearMax = distToMax <= span * 0.25;
      if ((nearMin && delta > 0) || (nearMax && delta < 0)) {
        limitMm = inwardMax;
      }
    } else if (Math.abs(delta) > inwardMax && Math.abs(delta) > outwardMax) {
      limitMm = outwardMax;
    }

    if (Math.abs(delta) > limitMm + 1e-6) {
      return {
        fieldKey: key,
        value: Math.round(delta * 100) / 100,
        maxAbs: limitMm,
        safeValue: Math.sign(delta) * limitMm,
        unit: 'mm',
      };
    }
  }
  return null;
}

/**
 * Computes the maximum safe dowel/plug pin length (mm) for `split-bed` so the pin bores
 * never punch through the outer end walls of the split pieces (#1416).
 */
export function resolveSplitBedMaxSafePinLengthMm(
  active: Active | null | undefined,
  bodies: readonly BodyResult[],
): number | null {
  if (!active) return null;
  const isSplitBed = active.cmd.id === 'split-bed'
    || (active.cmd.id === 'edit' && active.cmd.label === 'Split to fit the bed');
  if (!isSplitBed) return null;

  const bodyIdx = active.ctx.selection.bodies[0]
    ?? active.ctx.selection.faces[0]?.body
    ?? active.ctx.selection.edges[0]?.body
    ?? 0;
  const body = bodies[bodyIdx] ?? active.ctx.bodies[bodyIdx] ?? bodies[0] ?? active.ctx.bodies[0];
  if (!body?.mesh?.bounds) return null;
  const { min, max } = body.mesh.bounds;
  const ext: [number, number, number] = [
    Math.abs(max[0] - min[0]),
    Math.abs(max[1] - min[1]),
    Math.abs(max[2] - min[2]),
  ];
  if (ext.some(v => !Number.isFinite(v) || v <= 1e-4)) return null;

  const printers = allPrinterProfiles(active.ctx.printers);
  const printerId = typeof active.values.printer === 'string' ? active.values.printer : '';
  const printer = printers.find(p => p.id === printerId) ?? printers[0];
  const buildVolume: readonly [number, number, number] = printer?.buildVolume ?? [256, 256, 256];

  const wallRaw = Number(active.values.wall);
  const endWall = Number.isFinite(wallRaw) && wallRaw > 0 ? wallRaw : 2;
  const fitRaw = Number(active.values.fit);
  const axialClearance = Number.isFinite(fitRaw) && fitRaw >= 0 ? fitRaw : 0.3;

  // Identify the axis (or axes) exceeding the printer build volume; compute the tightest piece depth along cut normal.
  let minMaxPinLength = Infinity;
  for (let axis = 0; axis < 3; axis++) {
    if (ext[axis]! > buildVolume[axis]! + 1e-6) {
      const pieces = Math.max(2, Math.ceil(ext[axis]! / buildVolume[axis]!));
      const pieceDepth = ext[axis]! / pieces;
      // For 2 pieces, each piece receives one half-pin from one cut face; for 3+ pieces, an interior piece
      // receives half-pins from both cut faces so each half-pin must stay within (pieceDepth - endWall) / 2.
      const maxHalfDepth = pieces >= 3
        ? (pieceDepth - endWall) / 2 - axialClearance
        : pieceDepth - endWall - axialClearance;
      const candidateMax = Math.max(2, Math.floor(maxHalfDepth * 2 * 10) / 10);
      if (candidateMax < minMaxPinLength) {
        minMaxPinLength = candidateMax;
      }
    }
  }
  if (!Number.isFinite(minMaxPinLength)) {
    // Fallback if body already fits bed: bound to longest axis minus end walls.
    const maxExt = Math.max(ext[0], ext[1], ext[2]);
    return Math.max(2, Math.floor((maxExt - 2 * (endWall + axialClearance)) * 10) / 10);
  }
  return minMaxPinLength;
}

/**
 * Unified proactive upper bound for 3D gizmos and HUD spinbuttons/sliders.
 * Returns `null` when no geometric upper bound applies.
 */
export interface SpringValidationViolation {
  readonly diagnosticCode: 'SPRING_WIRE_POSITIVE' | 'SPRING_COIL_POSITIVE' | 'SPRING_WIRE_EXCEEDS_COIL' | 'SPRING_COILS_RANGE';
  readonly fieldKey: 'd' | 'D' | 'n';
  readonly measured: number;
  readonly limit: number;
}

export const SPRING_ACTIVE_COILS_MIN = 0.5;
export const SPRING_ACTIVE_COILS_MAX = 100;

/**
 * Validates physical coil spring geometry bounds (`0 < wire Ø < mean coil Ø`, `0.5 <= active coils <= 100`)
 * so oversized wire diameters or `999` coils fail immediately instead of expanding the slider or stalling (#2010, #1996).
 */
export function validateSpringValues(
  values: Readonly<Record<string, unknown>>,
): SpringValidationViolation | null {
  const wire = Number(values.d);
  const coil = Number(values.D);
  const activeCoils = Number(values.n);
  if (values.d !== undefined && values.d !== '' && (!Number.isFinite(wire) || wire <= 0)) {
    return { diagnosticCode: 'SPRING_WIRE_POSITIVE', fieldKey: 'd', measured: Number.isFinite(wire) ? wire : 0, limit: 0.1 };
  }
  if (values.D !== undefined && values.D !== '' && (!Number.isFinite(coil) || coil <= 0)) {
    return { diagnosticCode: 'SPRING_COIL_POSITIVE', fieldKey: 'D', measured: Number.isFinite(coil) ? coil : 0, limit: 0.5 };
  }
  if (Number.isFinite(wire) && Number.isFinite(coil) && wire > 0 && coil > 0 && wire >= coil) {
    const safeWire = Math.max(0.1, Math.floor((coil - 0.1) * 10) / 10);
    return { diagnosticCode: 'SPRING_WIRE_EXCEEDS_COIL', fieldKey: 'd', measured: wire, limit: safeWire };
  }
  if (
    values.n !== undefined
    && values.n !== ''
    && (!Number.isFinite(activeCoils) || activeCoils < SPRING_ACTIVE_COILS_MIN || activeCoils > SPRING_ACTIVE_COILS_MAX)
  ) {
    return {
      diagnosticCode: 'SPRING_COILS_RANGE',
      fieldKey: 'n',
      measured: Number.isFinite(activeCoils) ? activeCoils : 0,
      limit: Number.isFinite(activeCoils) && activeCoils > SPRING_ACTIVE_COILS_MAX ? SPRING_ACTIVE_COILS_MAX : SPRING_ACTIVE_COILS_MIN,
    };
  }
  return null;
}

/**
 * Computes safe interior `(x, y)` default center coordinates for `vent` on the selected planar face,
 * clamping away from the raw click point when clicking near an enclosure wall edge (#2012).
 */
export function clampVentDefaultsToFaceBounds(
  ctx: { readonly selection: Active['ctx']['selection']; readonly bodies: readonly BodyResult[] },
  values: Record<string, unknown>,
): Record<string, unknown> {
  const probe = { cmd: { id: 'vent' }, ctx, values } as unknown as Active;
  const uv = resolvePlanarFaceUVBounds(probe, ctx.bodies);
  if (!uv) return values;
  const isCircle = values.boundary === 'circle';
  const rawW = Number(values.width);
  const rawH = Number(isCircle ? values.width : values.height);
  const margin = 0.5;
  const maxW = Math.max(1, uv.spanU - margin * 2);
  const maxH = Math.max(1, uv.spanV - margin * 2);
  const w = Number.isFinite(rawW) && rawW > 0 ? Math.min(rawW, isCircle ? Math.min(maxW, maxH) : maxW) : Math.min(40, maxW * 0.6);
  const h = isCircle ? w : (Number.isFinite(rawH) && rawH > 0 ? Math.min(rawH, maxH) : Math.min(24, maxH * 0.6));
  const halfW = w / 2;
  const halfH = h / 2;
  const minSafeU = Math.min(uv.centerU, uv.minU + halfW + margin);
  const maxSafeU = Math.max(uv.centerU, uv.maxU - halfW - margin);
  const minSafeV = Math.min(uv.centerV, uv.minV + halfH + margin);
  const maxSafeV = Math.max(uv.centerV, uv.maxV - halfH - margin);
  const rawU = Number(values.x ?? uv.centerU);
  const rawV = Number(values.y ?? uv.centerV);
  const nextX = Math.round(Math.min(maxSafeU, Math.max(minSafeU, Number.isFinite(rawU) ? rawU : uv.centerU)) * 10) / 10;
  const nextY = Math.round(Math.min(maxSafeV, Math.max(minSafeV, Number.isFinite(rawV) ? rawV : uv.centerV)) * 10) / 10;
  const nextW = Math.round(w * 10) / 10;
  const nextH = Math.round(h * 10) / 10;
  return {
    ...values,
    width: nextW,
    ...(isCircle ? {} : { height: nextH }),
    x: nextX,
    y: nextY,
  };
}

export function resolveProactiveFieldMax(
  active: Active | null | undefined,
  fieldKey: string,
  bodies: readonly BodyResult[],
): number | null {
  if (!active) return null;
  if (
    (active.cmd.id === 'spring' || (active.cmd.id === 'edit' && active.cmd.icon === 'cad-spring'))
    && fieldKey === 'd'
  ) {
    const coil = Number(active.values.D);
    if (Number.isFinite(coil) && coil > 0.2) {
      return Math.max(0.5, Math.floor((coil - 0.1) * 10) / 10);
    }
  }
  if (
    (active.cmd.id === 'split-bed' || (active.cmd.id === 'edit' && active.cmd.label === 'Split to fit the bed'))
    && fieldKey === 'length'
  ) {
    return resolveSplitBedMaxSafePinLengthMm(active, bodies);
  }
  if (
    (active.cmd.id === 'surface-emboss' || (active.cmd.id === 'edit' && active.cmd.icon === 'cad-surface-emboss'))
    && fieldKey === 'depth'
  ) {
    return resolveSurfaceEmbossMaxSafeDepthMm(active, bodies)?.maxMm ?? null;
  }
  if (
    (active.cmd.id === 'sheet-hem' || (active.cmd.id === 'edit' && active.cmd.icon === 'cad-sheet-hem'))
    && fieldKey === 'length'
  ) {
    return resolveSheetHemMaxSafeLengthMm(active, bodies);
  }
  if (
    (active.cmd.id === 'sheet-hem' || (active.cmd.id === 'edit' && active.cmd.icon === 'cad-sheet-hem'))
    && fieldKey === 'radius'
  ) {
    return resolveSheetHemMaxSafeRollRadiusMm(active, bodies);
  }
  if (
    (active.cmd.id === 'sheet-flange' || (active.cmd.id === 'edit' && active.cmd.icon === 'cad-sheet-flange'))
    && fieldKey === 'angle'
  ) {
    return 179;
  }
  if (
    (active.cmd.id === 'sheet-corner-relief' || (active.cmd.id === 'edit' && active.cmd.icon === 'cad-sheet-corner'))
    && fieldKey === 'size'
  ) {
    return resolveSheetCornerReliefMaxSafeSizeMm(active, bodies);
  }
  if (
    (active.cmd.id === 'extend-surface' || (active.cmd.id === 'edit' && active.cmd.icon === 'cad-extend-surface'))
    && fieldKey === 'distance'
  ) {
    return EXTEND_SURFACE_MAX_SAFE_MM;
  }
  if (active.cmd.id === 'extrude' && fieldKey === 'draft') {
    return resolveExtrudeMaxSafeDraftDeg(active);
  }
  if ((active.cmd.id === 'draft' || active.cmd.id === DRAFT_EDIT) && (fieldKey === 'deg' || fieldKey === 'deg2' || fieldKey === 'angle')) {
    return resolveDraftMaxSafeDeg(active, bodies, fieldKey);
  }
  if (active.cmd.id === 'shell' && (fieldKey === 't' || fieldKey === 'thickness')) {
    return resolveShellMaxSafeThicknessMm(active, bodies);
  }
  if (active.cmd.id === 'thicken' && (fieldKey === 't' || fieldKey === 'thickness')) {
    return resolveThickenMaxSafeThicknessMm(active, bodies);
  }
  if (active.cmd.id === 'rib' && fieldKey === 'width') {
    return resolveRibMaxSafeSpanMm(active, bodies, 'y');
  }
  if (active.cmd.id === 'rib' && fieldKey === 'length') {
    return resolveRibMaxSafeSpanMm(active, bodies, 'x');
  }
  if (active.cmd.id === 'rib' && fieldKey === 'height') {
    return resolveRibMaxSafeHeightMm(active, bodies);
  }
  if (active.cmd.id === 'face-dome' && fieldKey === 'height') {
    return resolveDomeMaxSafeHeightMm(active, bodies);
  }
  if (active.cmd.id === 'face-knurl' && fieldKey === 'count') {
    return KNURL_MAX_SAFE_TEETH;
  }
  if (
    (active.cmd.id === 'linear-pattern'
      || active.cmd.id === 'linear-feature-pattern'
      || active.cmd.id === 'curve-body-pattern')
    && (fieldKey === 'count' || fieldKey === 'count2')
  ) {
    return PATTERN_MAX_SAFE_COUNT;
  }
  return null;
}

export interface PlanarFaceUVBounds {
  readonly minU: number;
  readonly maxU: number;
  readonly minV: number;
  readonly maxV: number;
  readonly spanU: number;
  readonly spanV: number;
  readonly centerU: number;
  readonly centerV: number;
}

export interface PlasticFaceBoundViolation {
  readonly kind: 'snap-fit-length' | 'size' | 'position';
  readonly diagnosticCode: string;
  readonly fieldKey: string;
  readonly fieldLabel: string;
  readonly measured: number;
  readonly limit: number;
  readonly faceSpanMm?: number;
}

export function plasticFaceUVBasis(normal: readonly [number, number, number]): {
  uAxis: [number, number, number];
  vAxis: [number, number, number];
} {
  const nl = Math.hypot(normal[0], normal[1], normal[2]) || 1;
  const nx = normal[0] / nl, ny = normal[1] / nl, nz = normal[2] / nl;
  const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
  if (az >= 1 - 1e-6) return { uAxis: [1, 0, 0], vAxis: [0, 1, 0] };
  if (ax >= 1 - 1e-6) return { uAxis: [0, 1, 0], vAxis: [0, 0, 1] };
  if (ay >= 1 - 1e-6) return { uAxis: [1, 0, 0], vAxis: [0, 0, 1] };
  const h = Math.hypot(nx, ny);
  const uAxis: [number, number, number] = h > 1e-9 ? [-ny / h, nx / h, 0] : [1, 0, 0];
  const vAxis: [number, number, number] = [
    ny * uAxis[2] - nz * uAxis[1],
    nz * uAxis[0] - nx * uAxis[2],
    nx * uAxis[1] - ny * uAxis[0],
  ];
  return { uAxis, vAxis };
}

/**
 * Computes the local `(U, V)` bounding box of the selected planar face using the exact same
 * `faceUVBasis` convention as `@barocss/cad-model`'s enclosure commands (`snap-fit`, `vent`, `panel-cutout`) (#1444).
 */
export function resolvePlanarFaceUVBounds(
  active: Active | null | undefined,
  bodies: readonly BodyResult[],
): PlanarFaceUVBounds | null {
  const fSel = active?.ctx.selection.faces[0];
  if (!fSel) return null;
  const body = bodies[fSel.body];
  const face = body?.mesh?.faces[fSel.face];
  if (!body?.mesh || !face || face.kind !== 'plane') return null;
  const { positions, faceOfVertex } = body.mesh;
  const { uAxis, vAxis } = plasticFaceUVBasis(face.normal);
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  let count = 0;
  for (let i = 0; i < faceOfVertex.length; i++) {
    if (faceOfVertex[i] !== fSel.face) continue;
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    const u = x * uAxis[0] + y * uAxis[1] + z * uAxis[2];
    const v = x * vAxis[0] + y * vAxis[1] + z * vAxis[2];
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
    count++;
  }
  if (count < 3 || ![minU, maxU, minV, maxV].every(Number.isFinite)) return null;
  const spanU = maxU - minU;
  const spanV = maxV - minV;
  if (!(spanU > 1e-4) || !(spanV > 1e-4)) return null;
  return {
    minU,
    maxU,
    minV,
    maxV,
    spanU,
    spanV,
    centerU: (minU + maxU) / 2,
    centerV: (minV + maxV) / 2,
  };
}

/**
 * Checks parent-face UV bounding-box Safe Limits for Plastic Labs commands
 * (`snap-fit`, `vent`, `panel-cutout`) so oversized dimensions or out-of-face offsets
 * trigger a clear Safe Limit warning + 1-click recovery instead of silent commit (#1444).
 */
export function resolvePlasticFaceBoundViolation(
  active: Active | null | undefined,
  bodies: readonly BodyResult[],
): PlasticFaceBoundViolation | null {
  if (!active) return null;
  const id = active.cmd.id;
  if (
    id !== 'snap-fit'
    && id !== 'vent'
    && id !== 'panel-cutout'
    && id !== 'plastic-rest'
    && id !== 'mounting-boss'
    && id !== 'boss'
  ) return null;
  const uv = resolvePlanarFaceUVBounds(active, bodies);
  const fSel = active.ctx.selection.faces[0];
  const hostBounds = (fSel ? bodies[fSel.body]?.mesh?.bounds : bodies[0]?.mesh?.bounds) ?? null;
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const clampSafe = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

  if (id === 'mounting-boss' || id === 'boss') {
    const od = Number(active.values.outerDiameter);
    if (Number.isFinite(od) && od > 0) {
      let faceSpanMm: number | null = uv ? Math.min(uv.spanU, uv.spanV) : null;
      if (faceSpanMm === null && hostBounds) {
        const dx = Math.abs(hostBounds.max[0] - hostBounds.min[0]);
        const dy = Math.abs(hostBounds.max[1] - hostBounds.min[1]);
        const minSpan = Math.min(dx, dy);
        if (Number.isFinite(minSpan) && minSpan > 1e-4) faceSpanMm = minSpan;
      }
      if (faceSpanMm !== null && faceSpanMm > 0 && od > faceSpanMm + 1e-4) {
        return {
          kind: 'size',
          diagnosticCode: 'BOSS_BOUNDS_LIMIT',
          fieldKey: 'outerDiameter',
          fieldLabel: 'Outer Ø',
          measured: r2(od),
          limit: Math.max(0.4, Math.floor(faceSpanMm * 0.8 * 10) / 10),
          faceSpanMm: r1(faceSpanMm),
        };
      }
    }
    return null;
  }

  if (id === 'snap-fit') {
    const beamLen = Number(active.values.beamLength);
    if (hostBounds && Number.isFinite(beamLen)) {
      const dx = Math.abs(hostBounds.max[0] - hostBounds.min[0]);
      const dy = Math.abs(hostBounds.max[1] - hostBounds.min[1]);
      const dz = Math.abs(hostBounds.max[2] - hostBounds.min[2]);
      const maxSpan = Math.max(dx, dy, dz);
      if (Number.isFinite(maxSpan) && maxSpan > 1) {
        const safeMax = Math.max(1, Math.floor(maxSpan * 10) / 10);
        if (beamLen > safeMax + 1e-4) {
          return {
            kind: 'snap-fit-length',
            diagnosticCode: 'SNAP_FIT_BOUNDS_LIMIT',
            fieldKey: 'beamLength',
            fieldLabel: 'Beam length',
            measured: r2(beamLen),
            limit: safeMax,
          };
        }
      }
    }
    if (uv) {
      const width = Number(active.values.width);
      const maxFaceSpan = Math.max(uv.spanU, uv.spanV);
      if (Number.isFinite(width) && width > maxFaceSpan + 1e-4) {
        return {
          kind: 'size',
          diagnosticCode: 'SNAP_FIT_BOUNDS_LIMIT',
          fieldKey: 'width',
          fieldLabel: 'Width',
          measured: r2(width),
          limit: Math.max(1, Math.floor(maxFaceSpan * 0.85 * 10) / 10),
          faceSpanMm: r1(maxFaceSpan),
        };
      }
      const dirDeg = ((Number(active.values.direction) || 0) % 360 + 360) % 360;
      const alongV = Math.abs(Math.sin((dirDeg * Math.PI) / 180)) > 0.5;
      const baseT = Math.max(0, Number(active.values.baseThickness) || 0);
      const hookUndercut = Math.max(0, Number(active.values.hookUndercut) || 0);
      const halfWidth = Number.isFinite(width) && width > 0 ? width / 2 : 0;
      const footprintU = Math.min(uv.spanU * 0.45, alongV ? baseT + hookUndercut : halfWidth);
      const footprintV = Math.min(uv.spanV * 0.45, alongV ? halfWidth : baseT + hookUndercut);
      const x = Number(active.values.x);
      if (Number.isFinite(x) && (x - footprintU < uv.minU - 1e-4 || x + footprintU > uv.maxU + 1e-4)) {
        const safeMinU = uv.minU + Math.max(footprintU, Math.min(2, uv.spanU * 0.25));
        const safeMaxU = uv.maxU - Math.max(footprintU, Math.min(2, uv.spanU * 0.25));
        return {
          kind: 'position',
          diagnosticCode: 'SNAP_FIT_BOUNDS_LIMIT',
          fieldKey: 'x',
          fieldLabel: 'Position U',
          measured: r2(x),
          limit: r1(safeMaxU >= safeMinU ? clampSafe(x, safeMinU, safeMaxU) : (uv.minU + uv.maxU) / 2),
          faceSpanMm: r1(uv.spanU),
        };
      }
      const y = Number(active.values.y);
      if (Number.isFinite(y) && (y - footprintV < uv.minV - 1e-4 || y + footprintV > uv.maxV + 1e-4)) {
        const safeMinV = uv.minV + Math.max(footprintV, Math.min(2, uv.spanV * 0.25));
        const safeMaxV = uv.maxV - Math.max(footprintV, Math.min(2, uv.spanV * 0.25));
        return {
          kind: 'position',
          diagnosticCode: 'SNAP_FIT_BOUNDS_LIMIT',
          fieldKey: 'y',
          fieldLabel: 'Position V',
          measured: r2(y),
          limit: r1(safeMaxV >= safeMinV ? clampSafe(y, safeMinV, safeMaxV) : (uv.minV + uv.maxV) / 2),
          faceSpanMm: r1(uv.spanV),
        };
      }
    }
    return null;
  }

  if (id === 'vent' && uv) {
    const isCircle = active.values.boundary === 'circle';
    const w = Number(active.values.width);
    const h = isCircle ? w : Number(active.values.height);
    const u = Number(active.values.x);
    const v = Number(active.values.y);
    const maxW = Math.max(2, Math.floor((uv.spanU - 1) * 10) / 10);
    const maxH = Math.max(2, Math.floor((uv.spanV - 1) * 10) / 10);
    const effectiveMaxW = isCircle ? Math.min(maxW, maxH) : maxW;
    if (Number.isFinite(w) && w > (isCircle ? Math.min(uv.spanU, uv.spanV) : uv.spanU) - 1e-3) {
      return {
        kind: 'size',
        diagnosticCode: 'VENT_BOUNDS_LIMIT',
        fieldKey: 'width',
        fieldLabel: isCircle ? 'Diameter' : 'Width',
        measured: r2(w),
        limit: Math.max(2, Math.floor(effectiveMaxW * 0.85 * 10) / 10),
        faceSpanMm: r1(isCircle ? Math.min(uv.spanU, uv.spanV) : uv.spanU),
      };
    }
    if (!isCircle && Number.isFinite(h) && h > uv.spanV - 1e-3) {
      return {
        kind: 'size',
        diagnosticCode: 'VENT_BOUNDS_LIMIT',
        fieldKey: 'height',
        fieldLabel: 'Height',
        measured: r2(h),
        limit: Math.max(2, Math.floor(maxH * 0.85 * 10) / 10),
        faceSpanMm: r1(uv.spanV),
      };
    }
    if (Number.isFinite(u) && Number.isFinite(w)) {
      const halfW = w / 2;
      if (u - halfW < uv.minU - 1e-3 || u + halfW > uv.maxU + 1e-3) {
        const lo = Math.min(uv.centerU, uv.minU + halfW + 0.5);
        const hi = Math.max(uv.centerU, uv.maxU - halfW - 0.5);
        return {
          kind: 'position',
          diagnosticCode: 'VENT_BOUNDS_LIMIT',
          fieldKey: 'x',
          fieldLabel: 'Centre U',
          measured: r2(u),
          limit: r1(clampSafe(u, lo, hi)),
          faceSpanMm: r1(uv.spanU),
        };
      }
    }
    if (Number.isFinite(v) && Number.isFinite(h)) {
      const halfH = h / 2;
      if (v - halfH < uv.minV - 1e-3 || v + halfH > uv.maxV + 1e-3) {
        const lo = Math.min(uv.centerV, uv.minV + halfH + 0.5);
        const hi = Math.max(uv.centerV, uv.maxV - halfH - 0.5);
        return {
          kind: 'position',
          diagnosticCode: 'VENT_BOUNDS_LIMIT',
          fieldKey: 'y',
          fieldLabel: 'Centre V',
          measured: r2(v),
          limit: r1(clampSafe(v, lo, hi)),
          faceSpanMm: r1(uv.spanV),
        };
      }
    }
    return null;
  }

  if (id === 'panel-cutout' && uv) {
    const dia = Number(active.values.diameter);
    const u = Number(active.values.x);
    const v = Number(active.values.y);
    const minSpan = Math.min(uv.spanU, uv.spanV);
    // `panel-cutout` UI (x, y) is normalized to face-local [0, spanU] x [0, spanV]
    // with geometric center at (spanU / 2, spanV / 2) regardless of world offset (#1551).
    const localCenterU = uv.spanU / 2;
    const localCenterV = uv.spanV / 2;
    if (Number.isFinite(dia) && dia >= minSpan - 1e-3) {
      return {
        kind: 'size',
        diagnosticCode: 'PANEL_CUTOUT_BOUNDS_LIMIT',
        fieldKey: 'diameter',
        fieldLabel: 'Bore diameter',
        measured: r2(dia),
        limit: Math.max(4, Math.floor(minSpan * 0.8 * 10) / 10),
        faceSpanMm: r1(minSpan),
      };
    }
    if (Number.isFinite(u) && Number.isFinite(dia)) {
      const r = dia / 2;
      if (u - r < -1e-3 || u + r > uv.spanU + 1e-3) {
        const lo = Math.min(localCenterU, r + 0.5);
        const hi = Math.max(localCenterU, uv.spanU - r - 0.5);
        return {
          kind: 'position',
          diagnosticCode: 'PANEL_CUTOUT_BOUNDS_LIMIT',
          fieldKey: 'x',
          fieldLabel: 'Centre U',
          measured: r2(u),
          limit: r1(clampSafe(u, lo, hi)),
          faceSpanMm: r1(uv.spanU),
        };
      }
    }
    if (Number.isFinite(v) && Number.isFinite(dia)) {
      const r = dia / 2;
      if (v - r < -1e-3 || v + r > uv.spanV + 1e-3) {
        const lo = Math.min(localCenterV, r + 0.5);
        const hi = Math.max(localCenterV, uv.spanV - r - 0.5);
        return {
          kind: 'position',
          diagnosticCode: 'PANEL_CUTOUT_BOUNDS_LIMIT',
          fieldKey: 'y',
          fieldLabel: 'Centre V',
          measured: r2(v),
          limit: r1(clampSafe(v, lo, hi)),
          faceSpanMm: r1(uv.spanV),
        };
      }
    }
  }

  if (id === 'plastic-rest' && uv) {
    const isCircle = active.values.shape === 'circle';
    const w = Number(active.values.width);
    const l = isCircle ? w : Number(active.values.length);
    const u = Number(active.values.x);
    const v = Number(active.values.y);
    const spanForW = isCircle ? Math.min(uv.spanU, uv.spanV) : uv.spanU;
    if (Number.isFinite(w) && w > spanForW - 1e-3) {
      return {
        kind: 'size',
        diagnosticCode: 'REST_BOUNDS_LIMIT',
        fieldKey: 'width',
        fieldLabel: isCircle ? 'Diameter' : 'Width / Ø',
        measured: r2(w),
        limit: Math.max(2, Math.floor(spanForW * 0.85 * 10) / 10),
        faceSpanMm: r1(spanForW),
      };
    }
    if (!isCircle && Number.isFinite(l) && l > uv.spanV - 1e-3) {
      return {
        kind: 'size',
        diagnosticCode: 'REST_BOUNDS_LIMIT',
        fieldKey: 'length',
        fieldLabel: 'Length',
        measured: r2(l),
        limit: Math.max(2, Math.floor(uv.spanV * 0.85 * 10) / 10),
        faceSpanMm: r1(uv.spanV),
      };
    }
    if (Number.isFinite(u) && Number.isFinite(w)) {
      const halfW = w / 2;
      if (u - halfW < uv.minU - 1e-3 || u + halfW > uv.maxU + 1e-3) {
        const lo = Math.min(uv.centerU, uv.minU + halfW + 0.5);
        const hi = Math.max(uv.centerU, uv.maxU - halfW - 0.5);
        return {
          kind: 'position',
          diagnosticCode: 'REST_BOUNDS_LIMIT',
          fieldKey: 'x',
          fieldLabel: 'Centre U',
          measured: r2(u),
          limit: r1(clampSafe(u, lo, hi)),
          faceSpanMm: r1(uv.spanU),
        };
      }
    }
    if (Number.isFinite(v) && Number.isFinite(l)) {
      const halfL = l / 2;
      if (v - halfL < uv.minV - 1e-3 || v + halfL > uv.maxV + 1e-3) {
        const lo = Math.min(uv.centerV, uv.minV + halfL + 0.5);
        const hi = Math.max(uv.centerV, uv.maxV - halfL - 0.5);
        return {
          kind: 'position',
          diagnosticCode: 'REST_BOUNDS_LIMIT',
          fieldKey: 'y',
          fieldLabel: 'Centre V',
          measured: r2(v),
          limit: r1(clampSafe(v, lo, hi)),
          faceSpanMm: r1(uv.spanV),
        };
      }
    }
  }
  return null;
}

export const SHEET_LOFTED_FLANGE_SLIDER_MAX_T_MM = 20;

export interface SheetLoftedFlangeThicknessLimit {
  /** Smallest half-span / inscribed radius across base and top openings (mm). */
  readonly minRadiusMm: number;
  /** Maximum safe sheet thickness strictly below `minRadiusMm` and the 20 mm ceiling (mm). */
  readonly maxMm: number;
}

/**
 * Computes the geometric Safe Limit for `sheet-lofted-flange` thickness (#1541):
 * thickness must stay strictly below `0.5 * min(baseWidth, baseDepth, topWidth)` (and `<= 20 mm`)
 * so the inner offset wall of the transition duct never self-intersects or collapses the opening.
 */
export function resolveSheetLoftedFlangeMaxSafeThicknessMm(
  values: Readonly<Record<string, unknown>>,
  doc?: Active['ctx']['doc'] | null,
  nodeIndex?: number | null,
): SheetLoftedFlangeThicknessLimit | null {
  let minHalfSpan = Infinity;
  const checkSpan = (raw: unknown) => {
    const n = Number(raw);
    if (Number.isFinite(n) && n > 1e-6) {
      minHalfSpan = Math.min(minHalfSpan, n * 0.5);
    }
  };
  checkSpan(values.baseW);
  checkSpan(values.baseD);
  checkSpan(values.topD);
  checkSpan(values.topDepth);

  if (!Number.isFinite(minHalfSpan) && doc && nodeIndex !== undefined && nodeIndex !== null) {
    const node = doc.nodes[nodeIndex];
    if (node?.kind === 'sheet-lofted-flange') {
      const skA = doc.nodes[node.sketchA];
      const skB = doc.nodes[node.sketchB];
      if (skA?.kind === 'sketch') {
        const halfA = sketchProfileMinHalfSpanMm(skA, doc.parameters);
        if (halfA !== null && halfA > 1e-6) minHalfSpan = Math.min(minHalfSpan, halfA);
      }
      if (skB?.kind === 'sketch') {
        const halfB = sketchProfileMinHalfSpanMm(skB, doc.parameters);
        if (halfB !== null && halfB > 1e-6) minHalfSpan = Math.min(minHalfSpan, halfB);
      }
    }
  }

  if (!Number.isFinite(minHalfSpan) || minHalfSpan <= 0.1) return null;
  const minRadiusMm = Math.round(minHalfSpan * 100) / 100;
  const geomMax = Math.max(0.2, Math.floor((minHalfSpan - 0.1) * 10) / 10);
  const maxMm = Math.min(SHEET_LOFTED_FLANGE_SLIDER_MAX_T_MM, geomMax);
  return { minRadiusMm, maxMm };
}
