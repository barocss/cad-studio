import { extrudeProfile } from '@barocss/cad-model/app';
import type { SketchNode } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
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

/**
 * Estimates the minimum half-span (mm) of a 2D sketch profile so inward draft collapse
 * (`tan(deg) * height >= minHalfSpan`) can be bounded proactively in O(1) without kernel failure.
 */
export function sketchProfileMinHalfSpanMm(
  node: SketchNode,
  params?: Readonly<Record<string, number>>,
): number | null {
  if (node.profile === 'rectangle') {
    const x0 = numericDim(node.min[0], params);
    const y0 = numericDim(node.min[1], params);
    const x1 = numericDim(node.max[0], params);
    const y1 = numericDim(node.max[1], params);
    if (x0 === null || y0 === null || x1 === null || y1 === null) return null;
    const minSpan = Math.min(Math.abs(x1 - x0), Math.abs(y1 - y0));
    return minSpan > 1e-6 ? minSpan / 2 : null;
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
      return minWall > 1e-6 ? minWall : null;
    }
    return r;
  }
  const pts: [number, number][] = [];
  if (node.profile === 'polygon') {
    for (const p of node.points) {
      const u = numericDim(p[0], params);
      const v = numericDim(p[1], params);
      if (u !== null && v !== null) pts.push([u, v]);
    }
  } else if (node.profile === 'loop') {
    for (const seg of node.segments) {
      const u = numericDim(seg.start[0], params);
      const v = numericDim(seg.start[1], params);
      if (u !== null && v !== null) pts.push([u, v]);
    }
  }
  if (pts.length < 2) return null;
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (const [u, v] of pts) {
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  const minSpan = Math.min(maxU - minU, maxV - minV);
  return Number.isFinite(minSpan) && minSpan > 1e-6 ? minSpan / 2 : null;
}

/**
 * Computes the maximum safe inward draft angle (degrees, in `[1, 44]`) for an active `extrude`
 * command so dragging the draft ring or clicking spinbuttons stops cleanly before walls cross.
 */
export function resolveExtrudeMaxSafeDraftDeg(active: Active | null | undefined): number | null {
  if (!active || active.cmd.id !== 'extrude') return null;
  const profile = extrudeProfile(active.ctx);
  if (!profile) return null;
  const halfSpan = sketchProfileMinHalfSpanMm(profile.node, active.ctx.doc.parameters);
  if (!halfSpan) return null;
  const rawH = Math.abs(Number(active.values.h));
  if (!Number.isFinite(rawH) || rawH <= 1e-6) return null;
  let effH = rawH;
  if (active.values.direction === 'symmetric') {
    effH = rawH / 2;
  } else if (active.values.direction === 'two-sided') {
    const rawH2 = Math.abs(Number(active.values.h2 ?? 0));
    if (Number.isFinite(rawH2) && rawH2 > effH) effH = rawH2;
  }
  if (effH <= 1e-6) return null;
  const maxRad = Math.atan((halfSpan * 0.94) / effH);
  const maxDeg = Math.floor(maxRad * RAD_TO_DEG);
  return Math.max(1, Math.min(44, maxDeg));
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
 * Computes the maximum safe inward wall thickness (mm) for an active `shell` command
 * (`45%` of the smallest bounding-box dimension, preventing opposite walls from inverting).
 */
export function resolveShellMaxSafeThicknessMm(
  active: Active | null | undefined,
  bodies: readonly BodyResult[],
): number | null {
  if (!active || active.cmd.id !== 'shell') return null;
  const body = resolveSelectedBody(active, bodies);
  if (!body) return null;
  const { min, max } = body.mesh.bounds;
  const dx = max[0] - min[0];
  const dy = max[1] - min[1];
  const dz = max[2] - min[2];
  const minDim = Math.min(dx, dy, dz);
  if (!Number.isFinite(minDim) || minDim <= 0.4) return null;
  return Math.max(0.2, Math.floor(minDim * 0.45 * 10) / 10);
}

/**
 * Computes the maximum safe inward draft angle (degrees, in `[1, 44]`) for an active `draft` command.
 * Accounts for single-face full thickness (opposite wall stays fixed) vs multi-face half thickness,
 * and uses the actual neutral/parting coordinate to end span along the pull axis.
 */
export function resolveDraftMaxSafeDeg(
  active: Active | null | undefined,
  bodies: readonly BodyResult[],
): number | null {
  if (!active || active.cmd.id !== 'draft') return null;
  const body = resolveSelectedBody(active, bodies);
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
    if (active.values.sides === 'symmetric' || active.values.sides === 'two') {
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

/**
 * Unified proactive upper bound for 3D gizmos and HUD spinbuttons/sliders.
 * Returns `null` when no geometric upper bound applies.
 */
export function resolveProactiveFieldMax(
  active: Active | null | undefined,
  fieldKey: string,
  bodies: readonly BodyResult[],
): number | null {
  if (!active) return null;
  if (active.cmd.id === 'extrude' && fieldKey === 'draft') {
    return resolveExtrudeMaxSafeDraftDeg(active);
  }
  if (active.cmd.id === 'draft' && (fieldKey === 'deg' || fieldKey === 'deg2' || fieldKey === 'angle')) {
    return resolveDraftMaxSafeDeg(active, bodies);
  }
  if (active.cmd.id === 'shell' && (fieldKey === 't' || fieldKey === 'thickness')) {
    return resolveShellMaxSafeThicknessMm(active, bodies);
  }
  if (
    (active.cmd.id === 'fillet' && (fieldKey === 'radius' || fieldKey === 'endRadius'))
    || (active.cmd.id === 'chamfer' && (fieldKey === 'distance' || fieldKey === 'distance2'))
  ) {
    return resolveEdgeBlendMaxSafeMm(active, bodies);
  }
  return null;
}
