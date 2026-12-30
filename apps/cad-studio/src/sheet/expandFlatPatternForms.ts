import type { FlatFormFeature, FlatPattern, FlatSegment } from '@barocss/cad-sheet';
import type { StudioDoc } from '@barocss/cad-model/doc';
import {
  resolveFlatPatternForDoc,
  rotateFlatSegment,
} from '@barocss/cad-model/drawing';

type FlatPatternResolveOutcome = ReturnType<typeof resolveFlatPatternForDoc>;
type ProjectedEdge = Extract<FlatPatternResolveOutcome, { ok: true }>['projected']['projection']['edges'][number];

function shiftSegment(seg: FlatSegment, dx: number, dy: number): FlatSegment {
  if (seg.kind === 'line') {
    return { kind: 'line', a: [seg.a[0] + dx, seg.a[1] + dy], b: [seg.b[0] + dx, seg.b[1] + dy] };
  }
  if (seg.kind === 'arc') {
    return {
      ...seg,
      center: [seg.center[0] + dx, seg.center[1] + dy],
      start: [seg.start[0] + dx, seg.start[1] + dy],
      end: [seg.end[0] + dx, seg.end[1] + dy],
    };
  }
  return {
    ...seg,
    control: seg.control.map(p => [p[0] + dx, p[1] + dy] as [number, number]),
  };
}

function shiftForm(form: FlatFormFeature, dx: number, dy: number, id: string): FlatFormFeature {
  return {
    ...form,
    id,
    centerline: form.centerline.map(s => shiftSegment(s, dx, dy)),
    outline: form.outline.map(loop => loop.map(s => shiftSegment(s, dx, dy))),
    ...(form.lanceCuts ? { lanceCuts: form.lanceCuts.map(loop => loop.map(s => shiftSegment(s, dx, dy))) } : {}),
    labelAt: [form.labelAt[0] + dx, form.labelAt[1] + dy],
  };
}

function numericDim(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const n = Number(value.trim());
    return Number.isFinite(n) ? n : null;
  }
  if (value && typeof value === 'object' && 'value' in value) {
    const v = (value as { value?: unknown }).value;
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return null;
}

/**
 * Derive the unit stacking axis `ly2D` perpendicular to the louver centerline in flat-pattern 2D space.
 * Matches `@barocss/cad-sheet`'s rectangular footprint order (`c0->c1` along length `lx`, `c1->c2` along width `ly`).
 */
function louverStackDirection(form: FlatFormFeature): readonly [number, number] {
  const firstLoop = form.outline[0];
  if (firstLoop && firstLoop.length >= 2) {
    const s1 = firstLoop[1];
    if (s1?.kind === 'line') {
      const dx = s1.b[0] - s1.a[0];
      const dy = s1.b[1] - s1.a[1];
      const len = Math.hypot(dx, dy);
      if (len > 1e-9) return [dx / len, dy / len];
    }
  }
  const cl = form.centerline[0];
  if (cl?.kind === 'line') {
    const dx = cl.b[0] - cl.a[0];
    const dy = cl.b[1] - cl.a[1];
    const len = Math.hypot(dx, dy);
    if (len > 1e-9) return [-dy / len, dx / len];
  }
  return [0, 1];
}

/**
 * Expands stacked multi-instance sheet forming features (such as `sheet-louver` with `count > 1`)
 * in a flat pattern when the sheet kernel emitted only a single center form entry.
 * Idempotent: if the flat pattern already contains `>= count` forms for a node, leaves them unchanged.
 */
export function expandFlatPatternForms(
  flat: FlatPattern,
  nodes: readonly StudioDoc['nodes'][number][],
): FlatPattern {
  const forms = flat.forms;
  if (!forms?.length || !nodes.length) return flat;

  const multiNodes = new Map<string, { count: number; spacing: number }>();
  for (const node of nodes) {
    if (node.kind !== 'sheet-louver' && node.kind !== 'sheet-bridge-lance') continue;
    const count = typeof node.count === 'number' && Number.isInteger(node.count) ? node.count : 1;
    if (count <= 1) continue;
    const width = numericDim(node.width) ?? 0;
    const spacing = numericDim(node.spacing) ?? (width > 0 ? width + 4 : 0);
    if (!node.id) continue;
    if (spacing > 0) {
      multiNodes.set(node.id, { count, spacing });
    }
  }
  if (!multiNodes.size) return flat;

  // Count existing form entries per base node id so we never double-expand.
  const existingPerBase = new Map<string, number>();
  for (const fm of forms) {
    const baseId = fm.id.replace(/#\d+$/, '');
    existingPerBase.set(baseId, (existingPerBase.get(baseId) ?? 0) + 1);
  }

  let changed = false;
  const expanded: FlatFormFeature[] = [];
  for (const fm of forms) {
    const spec = multiNodes.get(fm.id);
    if (!spec || fm.outline.length >= spec.count || (existingPerBase.get(fm.id) ?? 0) >= spec.count) {
      expanded.push(fm);
      continue;
    }
    const [uyX, uyY] = louverStackDirection(fm);
    for (let idx = 0; idx < spec.count; idx++) {
      const shiftY = (idx - (spec.count - 1) / 2) * spec.spacing;
      expanded.push(shiftForm(fm, uyX * shiftY, uyY * shiftY, `${fm.id}#${idx + 1}`));
    }
    changed = true;
  }

  return changed ? { ...flat, forms: expanded } : flat;
}

const TAU = Math.PI * 2;

function arcSweepCcw(start: readonly [number, number], end: readonly [number, number], center: readonly [number, number], ccw: boolean): { t0: number; t1: number; full: boolean } {
  const a0 = Math.atan2(start[1] - center[1], start[0] - center[0]);
  const a1 = Math.atan2(end[1] - center[1], end[0] - center[0]);
  const same = Math.hypot(start[0] - end[0], start[1] - end[1]) <= 1e-6;
  if (same) return { t0: 0, t1: TAU, full: true };
  const wrap = (a: number) => {
    let r = a % TAU;
    if (r < 0) r += TAU;
    return r;
  };
  if (ccw) {
    let sw = wrap(a1 - a0);
    if (sw <= 1e-9) sw = TAU;
    return { t0: a0, t1: a0 + sw, full: sw >= TAU - 1e-6 };
  }
  let sw = wrap(a0 - a1);
  if (sw <= 1e-9) sw = TAU;
  return { t0: a1, t1: a1 + sw, full: sw >= TAU - 1e-6 };
}

function flatSegmentToProjectedEdge(seg: FlatSegment, name: string): ProjectedEdge | null {
  if (seg.kind === 'line') {
    if (!Number.isFinite(seg.a[0]) || !Number.isFinite(seg.a[1]) || !Number.isFinite(seg.b[0]) || !Number.isFinite(seg.b[1])) {
      return null;
    }
    if (Math.hypot(seg.b[0] - seg.a[0], seg.b[1] - seg.a[1]) <= 1e-6) return null;
    return {
      name,
      kind: 'line',
      pieces: [{ curve: { kind: 'line', a: [seg.a[0], seg.a[1]], b: [seg.b[0], seg.b[1]] }, visible: true }],
      ends: [[seg.a[0], seg.a[1], 0], [seg.b[0], seg.b[1], 0]],
      circle: null,
    };
  }
  if (seg.kind === 'arc') {
    if (!Number.isFinite(seg.radius) || !(seg.radius > 1e-6)) return null;
    const { t0, t1, full } = arcSweepCcw(seg.start, seg.end, seg.center, seg.ccw);
    return {
      name,
      kind: 'circle',
      pieces: [{
        curve: {
          kind: 'arc',
          center: [seg.center[0], seg.center[1]],
          u: [seg.radius, 0],
          v: [0, seg.radius],
          t0,
          t1,
        },
        visible: true,
      }],
      ends: full ? null : [[seg.start[0], seg.start[1], 0], [seg.end[0], seg.end[1], 0]],
      circle: {
        center: [seg.center[0], seg.center[1], 0],
        radius: seg.radius,
        normal: [0, 0, 1],
        full,
        sweep: Math.abs(t1 - t0),
      },
    };
  }
  if (seg.kind === 'spline' && Array.isArray(seg.control) && seg.control.length >= 2) {
    const pts = seg.control.filter(pt => Number.isFinite(pt[0]) && Number.isFinite(pt[1])).map(pt => [pt[0], pt[1]] as [number, number]);
    if (pts.length < 2) return null;
    return {
      name,
      kind: 'curve',
      pieces: [{ curve: { kind: 'polyline', points: pts }, visible: true }],
      ends: [[pts[0]![0], pts[0]![1], 0], [pts[pts.length - 1]![0], pts[pts.length - 1]![1], 0]],
      circle: null,
    };
  }
  return null;
}

/**
 * Enriches a resolved 2D Drawing flat pattern view with sheet-metal forming outlines, lance cuts,
 * and centerlines (e.g., louvers, beads, bridge lances, dimples) so 2D Drawing `FLAT PATTERN`
 * preserves every stamped feature alongside outer contours and bend lines (#2008).
 */
export function enrichResolvedFlatPatternWithForms(
  resolved: FlatPatternResolveOutcome,
  nodes: readonly StudioDoc['nodes'][number][],
): FlatPatternResolveOutcome {
  if (!resolved.ok) return resolved;
  const expandedFlat = expandFlatPatternForms(resolved.flat, nodes);
  const forms = expandedFlat.forms;
  if (!forms?.length) return resolved;

  const { box } = expandedFlat;
  const rot = resolved.projected.rotationDeg;
  const extraEdges: ProjectedEdge[] = [];

  for (let fi = 0; fi < forms.length; fi++) {
    const fm = forms[fi]!;
    const formPrefix = `flat.form.${fm.id || fi}`;
    for (let li = 0; li < (fm.outline?.length ?? 0); li++) {
      const loop = fm.outline[li]!;
      for (let si = 0; si < loop.length; si++) {
        const rotated = rotateFlatSegment(loop[si]!, box, rot);
        const edge = flatSegmentToProjectedEdge(rotated, `${formPrefix}.outline.${li}.${si}`);
        if (edge) extraEdges.push(edge);
      }
    }
    for (let ci = 0; ci < (fm.lanceCuts?.length ?? 0); ci++) {
      const cut = fm.lanceCuts![ci]!;
      for (let si = 0; si < cut.length; si++) {
        const rotated = rotateFlatSegment(cut[si]!, box, rot);
        const edge = flatSegmentToProjectedEdge(rotated, `${formPrefix}.lance.${ci}.${si}`);
        if (edge) extraEdges.push(edge);
      }
    }
    for (let si = 0; si < (fm.centerline?.length ?? 0); si++) {
      const rotated = rotateFlatSegment(fm.centerline[si]!, box, rot);
      const edge = flatSegmentToProjectedEdge(rotated, `${formPrefix}.center.${si}`);
      if (edge) extraEdges.push(edge);
    }
  }

  if (extraEdges.length === 0) return resolved;
  return {
    ...resolved,
    flat: expandedFlat,
    projected: {
      ...resolved.projected,
      flat: expandedFlat,
      projection: {
        ...resolved.projected.projection,
        edges: [...resolved.projected.projection.edges, ...extraEdges],
      },
    },
  };
}
