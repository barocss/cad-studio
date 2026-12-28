import type { DrawingSettings, DrawingTable, SheetLayout, SheetViewId, XY } from '@barocss/cad-model/drawing';

export interface PlacedTableBox {
  id: string;
  box: readonly [number, number, number, number];
}

export interface TableHit {
  id: string;
  box: readonly [number, number, number, number];
}

export interface StandardViewHit {
  id: SheetViewId;
  box: readonly [number, number, number, number];
}

const STANDARD_VIEW_ORDER: readonly SheetViewId[] = ['iso', 'dimetric', 'trimetric', 'top', 'front', 'right'];

/** Hit-test a placed drawing table (e.g. BOM table) in sheet mm coordinates. */
export function hitPlacedTable(
  q: XY,
  placed: readonly PlacedTableBox[] | undefined,
  tables: readonly DrawingTable[] | undefined,
): TableHit | null {
  if (!placed?.length || !tables?.length) return null;
  const editable = new Set(tables.map(t => t.id));
  for (const item of placed) {
    if (!editable.has(item.id)) continue;
    const [x0, y0, x1, y1] = item.box;
    if (q[0] >= x0 && q[0] <= x1 && q[1] >= y0 && q[1] <= y1) {
      return { id: item.id, box: item.box };
    }
  }
  return null;
}

/** Hit-test a visible standard projected view (`TOP`, `FRONT`, `RIGHT`, `ISO`, etc.) in sheet mm coordinates. */
export function hitStandardView(q: XY, layout: SheetLayout): StandardViewHit | null {
  for (const id of STANDARD_VIEW_ORDER) {
    const v = layout.views[id];
    if (!v || v.hidden) continue;
    const [x0, y0, x1, y1] = v.box;
    if (q[0] >= x0 && q[0] <= x1 && q[1] >= y0 && q[1] <= y1) {
      return { id, box: v.box };
    }
  }
  return null;
}

/** Clamp a table's top-left sheet coordinate inside the drawing frame. */
export function clampTableAt(
  at: XY,
  box: readonly [number, number, number, number],
  frame: readonly [number, number, number, number],
): XY {
  const w = Math.max(1, box[2] - box[0]);
  const h = Math.max(1, box[3] - box[1]);
  const minX = frame[0] + 2;
  const maxX = Math.max(minX, frame[2] - w - 2);
  const minY = frame[1] + 2;
  const maxY = Math.max(minY, frame[3] - h - 2);
  const rawX = Number.isFinite(at[0]) ? at[0] : minX;
  const rawY = Number.isFinite(at[1]) ? at[1] : minY;
  const x = Math.max(minX, Math.min(maxX, rawX));
  const y = Math.max(minY, Math.min(maxY, rawY));
  return [Math.round(x * 10) / 10 || 0, Math.round(y * 10) / 10 || 0];
}

/** Return updated DrawingSettings with a dragged table anchored at `at` (top-left). */
export function commitTableDrag(settings: DrawingSettings, tableId: string, at: XY): DrawingSettings {
  if (!Number.isFinite(at[0]) || !Number.isFinite(at[1])) return settings;
  const tables = settings.tables;
  if (!tables?.length) return settings;
  const target = tables.find(t => t.id === tableId);
  if (!target) return settings;
  const rx = Math.round(at[0] * 10) / 10 || 0;
  const ry = Math.round(at[1] * 10) / 10 || 0;
  if (target.at && target.at[0] === rx && target.at[1] === ry && (target.corner ?? 'top-left') === 'top-left') {
    return settings;
  }
  return {
    ...settings,
    tables: tables.map(t => t.id === tableId ? { ...t, at: [rx, ry] as XY, corner: 'top-left' as const } : t),
  };
}

export interface ViewDragOptions {
  /** When true (e.g. Shift-drag), bypasses orthographic projection alignment lock (#1607). */
  readonly freeMove?: boolean;
}

/**
 * Resolves sheet-mm drag deltas while enforcing 1st/3rd-angle orthographic projection alignment (#1607):
 * - Moving base view `front` by `[dx, dy]` keeps `top` aligned in X (`[dx, 0]`) and `right` aligned in Y (`[0, dy]`).
 * - Moving projected view `top` constrains motion to Y (`[0, dy]`) unless `freeMove` is enabled.
 * - Moving projected view `right` constrains motion to X (`[dx, 0]`) unless `freeMove` is enabled.
 * - Pictorial views (`iso`, `dimetric`, `trimetric`) always move freely.
 */
export function resolveOrthographicDragDeltas(
  viewId: SheetViewId,
  delta: XY,
  freeMove = false,
): Partial<Record<SheetViewId, XY>> {
  const [dx, dy] = delta;
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return {};
  if (dx === 0 && dy === 0) return {};
  if (freeMove || viewId === 'iso' || viewId === 'dimetric' || viewId === 'trimetric') {
    return { [viewId]: [dx, dy] };
  }
  if (viewId === 'front') {
    const out: Partial<Record<SheetViewId, XY>> = { front: [dx, dy] };
    if (dx !== 0) out.top = [dx, 0];
    if (dy !== 0) out.right = [0, dy];
    return out;
  }
  if (viewId === 'top') {
    return dy !== 0 ? { top: [0, dy] } : {};
  }
  if (viewId === 'right') {
    return dx !== 0 ? { right: [dx, 0] } : {};
  }
  return { [viewId]: [dx, dy] };
}

/** Shift a view (and its orthographically locked projections) in a SheetLayout by `delta` (sheet mm) for instantaneous 60fps drag previews. */
export function previewLayoutWithViewDelta(
  layout: SheetLayout,
  viewId: SheetViewId,
  delta: XY,
  options?: ViewDragOptions,
): SheetLayout {
  const v = layout.views[viewId];
  if (!v || v.hidden || (delta[0] === 0 && delta[1] === 0)) return layout;
  const deltas = resolveOrthographicDragDeltas(viewId, delta, options?.freeMove);
  const entries = Object.entries(deltas) as Array<[SheetViewId, XY]>;
  if (!entries.length) return layout;
  let changed = false;
  const nextViews = { ...layout.views };
  for (const [id, [dx, dy]] of entries) {
    const target = nextViews[id];
    if (!target || target.hidden || (dx === 0 && dy === 0)) continue;
    nextViews[id] = {
      ...target,
      origin: [target.origin[0] + dx, target.origin[1] + dy] as XY,
      box: [target.box[0] + dx, target.box[1] + dy, target.box[2] + dx, target.box[3] + dy] as [number, number, number, number],
    };
    changed = true;
  }
  return changed ? { ...layout, views: nextViews } : layout;
}

/** Commit a dragged standard view's cumulative sheet offset (plus orthographically locked projections) into `settings.viewOffsets`. */
export function commitStandardViewDrag(
  settings: DrawingSettings,
  viewId: SheetViewId,
  delta: XY,
  options?: ViewDragOptions,
): DrawingSettings {
  const deltas = resolveOrthographicDragDeltas(viewId, delta, options?.freeMove);
  const entries = Object.entries(deltas) as Array<[SheetViewId, XY]>;
  if (!entries.length) return settings;
  const nextOffsets: Partial<Record<SheetViewId, XY>> = { ...(settings.viewOffsets ?? {}) };
  let changed = false;
  for (const [id, [ddx, ddy]] of entries) {
    const prev = nextOffsets[id] ?? [0, 0];
    const dx = Math.round((prev[0] + ddx) * 10) / 10 || 0;
    const dy = Math.round((prev[1] + ddy) * 10) / 10 || 0;
    if (dx === prev[0] && dy === prev[1]) continue;
    changed = true;
    if (dx === 0 && dy === 0) {
      delete nextOffsets[id];
    } else {
      nextOffsets[id] = [dx, dy];
    }
  }
  if (!changed) return settings;
  if (!Object.keys(nextOffsets).length) {
    const rest = { ...settings };
    delete rest.viewOffsets;
    return rest;
  }
  return { ...settings, viewOffsets: nextOffsets };
}
