import {
  evaluateCadPart,
  outputOf,
  projectBrepHiddenLines,
  splitFacetBrep,
  tessellateBrep,
  type Brep,
  type BrepProjection,
  type CadPartDocument,
} from '@barocss/cad';
import { sectionFrame, type DrawingSection, type Orientation, type SectionViewId, type XY } from '@barocss/cad-model/drawing';
import { onPlane, planeRings, type SectionCut, type SectionResult } from '@barocss/cad-model/drawing/section';
import { clipProjectionOutside, clipRingsOutside } from '@barocss/cad-model/drawing/breaks';

function planeSide(x: number, y: number, z: number, d: readonly number[], at: number): number {
  const [dx, dy, dz] = d;
  const a = x * dx, b = y * dy, c = z * dz;
  const distance = a + b + c - at;
  const axis = dx === 0 ? dy === 0 || dz === 0 : dy === 0 && dz === 0;
  const roundoff = axis ? 0 : 4 * Number.EPSILON * (Math.abs(a) + Math.abs(b) + Math.abs(c) + Math.abs(at));
  return Math.abs(distance) <= roundoff ? 0 : Math.sign(distance);
}

function splitOneBrep(
  brep: Brep,
  index: number,
  axis: 'x' | 'y' | 'z' | null,
  at: number,
  d: readonly [number, number, number],
  y: number,
  principalSign: 1 | -1 | undefined,
): { brep: Brep; facetLoops?: readonly (readonly (readonly [number, number, number])[])[] } | null {
  // First attempt exact analytic/NURBS split via evaluateCadPart(base-feature + split).
  try {
    const srcId = `asm_src_${index}`;
    const cutId = `asm_cut_${index}`;
    const part: CadPartDocument = {
      format: 'barocss-cad-part',
      version: 1,
      units: 'mm',
      parameters: {},
      features: [
        { id: srcId, kind: 'base-feature', brep } as unknown as CadPartDocument['features'][number],
        (axis
          ? { id: cutId, kind: 'split', target: srcId, axis, at }
          : { id: cutId, kind: 'split', target: srcId, normal: [...d], at: y }) as unknown as CadPartDocument['features'][number],
      ],
    };
    const evaluated = evaluateCadPart(part);
    const side = principalSign === -1 ? 0 : 1;
    const kept = outputOf(evaluated, `${cutId}/${side}`).brep;
    return { brep: kept };
  } catch {
    // Fallback to exact planar facet split when a B-rep contains faceted faces or near-tangent split.
    try {
      const split = splitFacetBrep(brep, { normal: d, offset: y, at: `asm_fcut_${index}` });
      if (!split.above) return null;
      return { brep: split.above, facetLoops: split.loops };
    } catch {
      return null;
    }
  }
}

function sectionOfBreps(
  breps: readonly Brep[],
  y: number,
  orientation: Orientation = 'y-',
  view: SectionViewId = 'front',
  dir?: [number, number, number],
  faceOnly = false,
): SectionResult {
  const frame = sectionFrame({ view, ...(dir ? { dir } : {}) }, orientation);
  const { d, principal } = frame;
  const axis: 'x' | 'y' | 'z' | null = principal ? (['x', 'y', 'z'] as const)[principal.k] : null;
  const at = principal ? principal.sign * y : y;

  if (!breps.length) {
    return {
      ok: false,
      error: axis
        ? `Nothing of the part lies behind ${axis.toUpperCase()} = ${at}.`
        : `Nothing of the part lies behind the plane at ${y} along [${d.map(x => +x.toFixed(6)).join(', ')}].`,
    };
  }

  try {
    const kept: Array<{
      brep: Brep;
      body: number;
      onSection: boolean;
      facetLoops?: readonly (readonly (readonly [number, number, number])[])[];
    }> = [];

    breps.forEach((brep, n) => {
      const X = tessellateBrep(brep, { segmentsPerQuarter: 4 }).positions;
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < X.length; i += 3) {
        const side = planeSide(X[i], X[i + 1], X[i + 2], d, y);
        if (side < lo) lo = side;
        if (side > hi) hi = side;
        if (lo < 0 && hi > 0) break;
      }
      if (hi <= 0) return;
      if (lo >= 0) {
        kept.push({ brep, body: n, onSection: lo === 0 });
        return;
      }
      const split = splitOneBrep(brep, n, axis, at, d as [number, number, number], y, principal?.sign);
      if (split) {
        kept.push({ brep: split.brep, body: n, onSection: true, facetLoops: split.facetLoops });
      }
    });

    if (!kept.length) {
      return {
        ok: false,
        error: axis
          ? `Nothing of the part lies behind ${axis.toUpperCase()} = ${at}.`
          : `Nothing of the part lies behind the plane at ${y} along [${d.map(x => +x.toFixed(6)).join(', ')}].`,
      };
    }

    const keptBreps = kept.map(k => k.brep);
    const projection = projectBrepHiddenLines(keptBreps, frame.view);
    const rings: XY[][] = [];
    const ringBodies: number[] = [];
    const sectionBreps: Brep[] = [];

    const projectPt = (p: readonly [number, number, number]): XY => [
      p[0] * projection.right[0] + p[1] * projection.right[1] + p[2] * projection.right[2],
      p[0] * projection.up[0] + p[1] * projection.up[1] + p[2] * projection.up[2],
    ];

    for (const item of kept) {
      if (!item.onSection) continue;
      sectionBreps.push(item.brep);
      const itemRings = planeRings(item.brep, d, y, projection);
      if (itemRings.length) {
        for (const ring of itemRings) {
          rings.push(ring);
          ringBodies.push(item.body);
        }
      } else if (item.facetLoops?.length) {
        for (const loop of item.facetLoops) {
          if (loop.length >= 3) {
            rings.push(loop.map(projectPt));
            ringBodies.push(item.body);
          }
        }
      }
    }

    return {
      ok: true,
      projection: faceOnly ? onPlane(projection, sectionBreps, d, y) : projection,
      rings,
      ringBodies,
    };
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) };
  }
}

function composeSides(
  parts: readonly { pr: BrepProjection; rings: XY[][]; bodies: number[]; lo: number; hi: number }[],
  axis: 0 | 1,
): SectionResult {
  const edges: Array<BrepProjection['edges'][number]> = [];
  const rings: XY[][] = [];
  const ringBodies: number[] = [];
  const min: [number, number] = [Infinity, Infinity];
  const max: [number, number] = [-Infinity, -Infinity];

  for (const part of parts) {
    const keep: Array<{ axis: 0 | 1; from: number; to: number; gap: number }> = [];
    if (Number.isFinite(part.lo)) keep.push({ axis, from: -Infinity, to: part.lo, gap: 0 });
    if (Number.isFinite(part.hi)) keep.push({ axis, from: part.hi, to: Infinity, gap: 0 });
    const clipped = clipProjectionOutside(part.pr, keep);
    for (const e of clipped.edges) {
      if (e.pieces.length) {
        edges.push(e);
        continue;
      }
      const V = axis === 0 ? part.pr.right : part.pr.up;
      for (const p of e.ends ?? []) {
        const w = p[0] * V[0] + p[1] * V[1] + p[2] * V[2];
        if (w >= part.lo && w <= part.hi) {
          edges.push(e);
          break;
        }
      }
    }
    const r = keep.length ? clipRingsOutside(part.rings, keep) : { rings: part.rings, kept: part.rings.map((_, k) => k) };
    for (let i = 0; i < r.rings.length; i++) {
      rings.push(r.rings[i]);
      ringBodies.push(part.bodies[r.kept[i]] ?? 0);
    }
    for (const k of [0, 1] as const) {
      const lo = k === axis ? Math.max(part.pr.min[k], part.lo) : part.pr.min[k];
      const hi = k === axis ? Math.min(part.pr.max[k], part.hi) : part.pr.max[k];
      if (lo <= hi) {
        min[k] = Math.min(min[k], lo);
        max[k] = Math.max(max[k], hi);
      }
    }
  }
  const first = parts[0].pr;
  return {
    ok: true,
    projection: { right: first.right, up: first.up, toward: first.toward, edges, min, max },
    rings,
    ringBodies,
  };
}

function offsetSectionOfBreps(
  breps: readonly Brep[],
  s: DrawingSection,
  orientation: Orientation = 'y-',
): SectionResult {
  const steps = s.steps ?? [];
  const axis: 0 | 1 = s.along === 'vertical' ? 1 : 0;
  const depths = [s.at, ...steps.map(x => x.at)];
  const bounds = [-Infinity, ...steps.map(x => x.past), Infinity];
  const cut = new Map<number, SectionResult>();
  const parts: Array<{ pr: BrepProjection; rings: XY[][]; bodies: number[]; lo: number; hi: number }> = [];
  for (let i = 0; i < depths.length; i++) {
    const r = cut.get(depths[i]) ?? sectionOfBreps(breps, depths[i], orientation, s.view);
    cut.set(depths[i], r);
    if (!r.ok) return { ok: false, error: `${r.error} (the plane at ${depths[i]})` };
    parts.push({ pr: r.projection, rings: r.rings, bodies: r.ringBodies, lo: bounds[i], hi: bounds[i + 1] });
  }
  return composeSides(parts, axis);
}

function halfSectionOfBreps(
  breps: readonly Brep[],
  s: DrawingSection,
  orientation: Orientation = 'y-',
): SectionResult {
  const h = s.half!;
  const r = sectionOfBreps(breps, s.at, orientation, s.view);
  if (!r.ok) return r;
  let exterior: BrepProjection;
  try {
    exterior = projectBrepHiddenLines([...breps], sectionFrame({ view: s.view }, orientation).view);
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) };
  }
  const axis: 0 | 1 = h.line === 'vertical' ? 0 : 1;
  const after = h.cut === 'after';
  return composeSides([
    { pr: r.projection, rings: r.rings, bodies: r.ringBodies, lo: after ? h.at : -Infinity, hi: after ? Infinity : h.at },
    { pr: exterior, rings: [], bodies: [], lo: after ? -Infinity : h.at, hi: after ? h.at : Infinity },
  ], axis);
}

/**
 * Cuts drawing sections directly against world-transformed assembly B-Reps (including all visible placed instances).
 * Used when a drawing document contains placed assembly instances where single-part `sectionsCut(doc)` would see no nodes.
 */
export function assemblySectionsCut(
  breps: readonly Brep[],
  list: readonly DrawingSection[],
  orientation: Orientation = 'y-',
): SectionCut[] {
  return list.map(x => ({
    ...x,
    result: x.steps
      ? offsetSectionOfBreps(breps, x, orientation)
      : x.half
        ? halfSectionOfBreps(breps, x, orientation)
        : sectionOfBreps(breps, x.at, orientation, x.view, x.dir, !!(x.removed || x.revolved)),
  }));
}
