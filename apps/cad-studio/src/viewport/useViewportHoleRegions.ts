import { useMemo } from 'react';
import { holeCentres, type ModelNode } from '@barocss/cad-model/doc';
import { cross, type BodyResult, type Vec3 } from '@barocss/cad-model/engine';
import type { SketchState } from '@barocss/cad-model/sketch';
import { addedHoles, holeGroup, holeRegions, type ToolRegion } from '@barocss/cad-model/app/holeRegion';
import type { Active } from '../app/commandState';

interface HoleRegionInputs {
  active: Active | null;
  editNode: number | null;
  nodes: readonly ModelNode[];
  bodies: readonly BodyResult[];
  selectedBodies: readonly number[];
  rendering: boolean;
  drawing: boolean;
  sketch: SketchState | null;
}

function unitVec3(v: readonly number[]): Vec3 | null {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (!Number.isFinite(len) || len <= 1e-9) return null;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function boundsExtentAlongDir(
  bounds: { readonly min: readonly number[]; readonly max: readonly number[] },
  start: Vec3,
  dir: Vec3,
): number {
  let maxProj = 0;
  for (let ix = 0; ix < 2; ix++) {
    const x = ix === 0 ? bounds.min[0] : bounds.max[0];
    for (let iy = 0; iy < 2; iy++) {
      const y = iy === 0 ? bounds.min[1] : bounds.max[1];
      for (let iz = 0; iz < 2; iz++) {
        const z = iz === 0 ? bounds.min[2] : bounds.max[2];
        const proj = (x - start[0]) * dir[0] + (y - start[1]) * dir[1] + (z - start[2]) * dir[2];
        if (proj > maxProj) maxProj = proj;
      }
    }
  }
  return maxProj;
}

/**
 * Computes translucent 3D tool regions for both standard axis-aligned holes and curved-face / custom-plane holes.
 * `@barocss/cad-model/app/holeRegion`'s `holeRegions` only handles cardinal `axis` (`x`/`y`/`z`) holes;
 * holes with an explicit `plane` (e.g. curved cylinder side faces) are projected in their resolved tangent plane.
 */
export function computeHoleToolRegions(
  nodes: readonly ModelNode[],
  indices: readonly number[],
  bounds: { readonly min: readonly number[]; readonly max: readonly number[] },
): ToolRegion[] {
  const out: ToolRegion[] = [];
  const axisIndices: number[] = [];
  for (const idx of indices) {
    const node = nodes[idx];
    if (node?.kind !== 'hole') continue;
    const plane = (node as { plane?: { origin: Vec3; normal: Vec3; xAxis: Vec3 } }).plane;
    if (!plane) {
      axisIndices.push(idx);
      continue;
    }
    const r = typeof node.radius === 'number' ? node.radius : NaN;
    if (!(r > 0)) continue;
    const nUnit = unitVec3(plane.normal);
    const xUnit = unitVec3(plane.xAxis);
    if (!nUnit || !xUnit) continue;
    const yUnit = unitVec3(cross(nUnit, xUnit));
    if (!yUnit) continue;
    const dir: Vec3 = [-nUnit[0], -nUnit[1], -nUnit[2]];
    const center = node.center.map(v => (typeof v === 'number' ? v : NaN));
    if (!Number.isFinite(center[0]) || !Number.isFinite(center[1])) continue;
    const cskRaw = (node as { countersink?: unknown; csk?: unknown }).countersink ?? (node as { csk?: unknown }).csk;
    const csk = typeof cskRaw === 'number' ? cskRaw : NaN;
    const explicitDepth = node.depth === undefined ? undefined : (typeof node.depth === 'number' ? node.depth : NaN);

    for (const [ca, cb] of holeCentres([center[0], center[1]], node.pattern)) {
      const start: Vec3 = [
        plane.origin[0] + xUnit[0] * ca + yUnit[0] * cb,
        plane.origin[1] + xUnit[1] * ca + yUnit[1] * cb,
        plane.origin[2] + xUnit[2] * ca + yUnit[2] * cb,
      ];
      const throughExtent = boundsExtentAlongDir(bounds, start, dir);
      const fallbackExtent = Math.hypot(
        bounds.max[0] - bounds.min[0],
        bounds.max[1] - bounds.min[1],
        bounds.max[2] - bounds.min[2],
      );
      const maxExtent = throughExtent > 1e-4 ? throughExtent : fallbackExtent;
      const depth = explicitDepth === undefined ? maxExtent : Math.min(explicitDepth, maxExtent);
      if (!(depth > 0)) continue;
      out.push({ start, dir, length: depth, r0: r, r1: r });
      if (Number.isFinite(csk) && csk / 2 > r) {
        out.push({
          start,
          dir,
          length: Math.min(csk / 2 - r, depth),
          r0: csk / 2,
          r1: Math.max(r, csk / 2 - depth),
        });
      }
    }
  }
  if (axisIndices.length > 0) {
    out.push(...holeRegions(nodes as ModelNode[], axisIndices, bounds as { min: Vec3; max: Vec3 }));
  }
  return out;
}

export function useViewportHoleRegions({
  active, editNode, nodes, bodies, selectedBodies, rendering, drawing, sketch,
}: HoleRegionInputs): ToolRegion[] {
  // A hole's whole region, see-through, while it is placed or edited: where it runs off the part's edge
  // only a notch shows of it otherwise.
  return useMemo((): ToolRegion[] => {
    if (rendering || drawing || sketch) return [];
    if (active?.cmd.id === 'hole' && active.cmd.build && active.ctx.selection.faces[0]) {
      try {
        const next = active.cmd.build(active.ctx, active.values), b = active.ctx.bodies[active.ctx.selection.faces[0].body];
        return b ? computeHoleToolRegions(next.nodes, addedHoles(next.nodes, active.ctx.doc.nodes.length), b.mesh.bounds) : [];
      } catch { return []; }
    }
    if (active || editNode === null || nodes[editNode]?.kind !== 'hole') return [];
    const group = holeGroup(nodes, editNode), cut = new RegExp(`\\bn(${group.join('|')})\\.side`);
    const b = bodies.find(x => x.mesh.faces.some(f => cut.test(f.name))) ?? bodies[selectedBodies[0] ?? -1];
    return b ? computeHoleToolRegions(nodes, group, b.mesh.bounds) : [];
  }, [active, editNode, nodes, bodies, selectedBodies, rendering, drawing, sketch]);
}
