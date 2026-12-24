import type { FlatFormFeature, FlatPattern, FlatSegment } from '@barocss/cad-sheet';
import type { StudioDoc } from '@barocss/cad-model/doc';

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
    if (!spec || (existingPerBase.get(fm.id) ?? 0) >= spec.count) {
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
