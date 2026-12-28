import {
  SCALES,
  fromSheet,
  layoutSheet,
  newDimensionId,
  relayoutAutoDimensionsForScale,
  sectionExtents,
  snapPoints,
  toSheet,
  withSections,
  type DrawingDimension,
  type DrawingSection,
  type DrawingSettings,
  type DrawingViews,
  type SheetLayout,
  type SheetSection,
  type ViewPlacement,
} from '@barocss/cad-model/drawing';
import type { BrepProjection } from '@barocss/cad';
import { applySheetScaleChange } from './SheetScaleControl';

type SideKey = 'above' | 'below' | 'left' | 'right';

const MAX_AUTO_LINEAR_ROWS_PER_SIDE = 4;
const SHEET_INNER_PAD_MM = 4;
const VIEW_CLEARANCE_MM = 6;
const FIRST_ROW_PAPER_MM = 8;
const ROW_STEP_PAPER_MM = 6.5;
const MIN_ROW_PAPER_MM = 5;
const LABEL_ROOM_MM = 6;

export interface DrawingViewsFitCheck {
  readonly fits: boolean;
  readonly overflowsFrame: boolean;
  readonly overlapsTitle: boolean;
  readonly overlappingViews: boolean;
}

export interface FitDrawingScaleResult {
  readonly settings: DrawingSettings;
  readonly appliedScale: number;
  readonly autoFittedFrom: number | null;
}

export interface CapAutoDimensionsResult {
  readonly settings: DrawingSettings;
  readonly droppedCount: number;
  readonly clampedCount: number;
}

function visiblePlacements(layout: SheetLayout): readonly ViewPlacement[] {
  const out: ViewPlacement[] = [];
  for (const vp of Object.values(layout.views)) {
    if (vp && !vp.hidden) out.push(vp);
  }
  for (const sec of layout.sections ?? []) {
    if (sec && !sec.hidden) out.push(sec);
  }
  return out;
}

function boxesOverlap(
  a: readonly [number, number, number, number],
  b: readonly [number, number, number, number],
  eps = 0.5,
): boolean {
  return a[0] < b[2] - eps && a[2] > b[0] + eps && a[1] < b[3] - eps && a[3] > b[1] + eps;
}

function isFiniteBox4(b: readonly [number, number, number, number]): boolean {
  return (
    Number.isFinite(b[0]) &&
    Number.isFinite(b[1]) &&
    Number.isFinite(b[2]) &&
    Number.isFinite(b[3]) &&
    b[2] >= b[0] &&
    b[3] >= b[1]
  );
}

/** Verifies that all visible views fit inside the printable frame, clear the title block, and do not overlap. */
export function checkDrawingViewsFit(layout: SheetLayout): DrawingViewsFitCheck {
  const placed = visiblePlacements(layout);
  const [fx0, fy0, fx1, fy1] = layout.frame;
  const title = layout.title;
  if (!isFiniteBox4(layout.frame) || !isFiniteBox4(title)) {
    return { fits: false, overflowsFrame: true, overlapsTitle: false, overlappingViews: false };
  }
  const eps = 0.5;
  let overflowsFrame = false;
  let overlapsTitle = false;
  let overlappingViews = false;

  for (let i = 0; i < placed.length; i++) {
    const b = placed[i].box;
    if (!isFiniteBox4(b)) {
      overflowsFrame = true;
      continue;
    }
    if (b[0] < fx0 - eps || b[1] < fy0 - eps || b[2] > fx1 + eps || b[3] > fy1 + eps) {
      overflowsFrame = true;
    }
    if (boxesOverlap(b, title, eps)) {
      overlapsTitle = true;
    }
    for (let j = i + 1; j < placed.length; j++) {
      if (isFiniteBox4(placed[j].box) && boxesOverlap(b, placed[j].box, eps)) {
        overlappingViews = true;
      }
    }
  }

  return {
    fits: layout.fits && !overflowsFrame && !overlapsTitle && !overlappingViews,
    overflowsFrame,
    overlapsTitle,
    overlappingViews,
  };
}

function placementForView(layout: SheetLayout, viewId: string): ViewPlacement | undefined {
  if (viewId.startsWith('section:')) {
    const secId = viewId.slice('section:'.length);
    return layout.sections?.find(s => s.section === secId && !s.hidden);
  }
  const vp = (layout.views as Record<string, ViewPlacement | undefined>)[viewId];
  return vp && !vp.hidden ? vp : undefined;
}

function projectionForView(
  views: DrawingViews,
  sections: readonly SheetSection[],
  viewId: string,
): BrepProjection | undefined {
  if (viewId.startsWith('section:')) {
    const secId = viewId.slice('section:'.length);
    return sections.find(s => s.id === secId)?.projection;
  }
  return (views as Record<string, BrepProjection | undefined>)[viewId];
}

function availableSideRoomMm(
  vp: ViewPlacement,
  allPlaced: readonly ViewPlacement[],
  layout: SheetLayout,
): Record<SideKey, number> {
  const [vx0, vy0, vx1, vy1] = vp.box;
  const [fx0, fy0, fx1, fy1] = layout.frame;
  const [tx0, ty0] = layout.title;

  let above = vy0 - (fy0 + SHEET_INNER_PAD_MM);
  const bottomLimit = vx1 > tx0 - SHEET_INNER_PAD_MM ? ty0 - SHEET_INNER_PAD_MM : fy1 - SHEET_INNER_PAD_MM;
  let below = bottomLimit - vy1;
  let left = vx0 - (fx0 + SHEET_INNER_PAD_MM);
  const rightLimit = vy1 > ty0 - SHEET_INNER_PAD_MM ? tx0 - SHEET_INNER_PAD_MM : fx1 - SHEET_INNER_PAD_MM;
  let right = rightLimit - vx1;

  for (const other of allPlaced) {
    if (other === vp) continue;
    const [ox0, oy0, ox1, oy1] = other.box;
    const overlapX = vx0 < ox1 + 2 && vx1 > ox0 - 2;
    const overlapY = vy0 < oy1 + 2 && vy1 > oy0 - 2;
    if (overlapX) {
      if (oy1 <= vy0 + 0.5) above = Math.min(above, (vy0 - oy1) * 0.5 - VIEW_CLEARANCE_MM * 0.5);
      if (oy0 >= vy1 - 0.5) below = Math.min(below, (oy0 - vy1) * 0.5 - VIEW_CLEARANCE_MM * 0.5);
    }
    if (overlapY) {
      if (ox1 <= vx0 + 0.5) left = Math.min(left, (vx0 - ox1) * 0.5 - VIEW_CLEARANCE_MM * 0.5);
      if (ox0 >= vx1 - 0.5) right = Math.min(right, (ox0 - vx1) * 0.5 - VIEW_CLEARANCE_MM * 0.5);
    }
  }

  return {
    above: Math.max(0, above),
    below: Math.max(0, below),
    left: Math.max(0, left),
    right: Math.max(0, right),
  };
}

function classifyLinearSide(
  dim: Extract<DrawingDimension, { kind: 'linear' }>,
  pr: BrepProjection,
): SideKey {
  if (dim.orient === 'horizontal') {
    const midY = (pr.min[1] + pr.max[1]) * 0.5;
    return dim.place[1] >= midY ? 'above' : 'below';
  }
  if (dim.orient === 'vertical') {
    const midX = (pr.min[0] + pr.max[0]) * 0.5;
    return dim.place[0] <= midX ? 'left' : 'right';
  }
  const midY = (pr.min[1] + pr.max[1]) * 0.5;
  return dim.place[1] >= midY ? 'above' : 'below';
}

function dimPointXY(ref: unknown): readonly [number, number] | null {
  if (!ref || typeof ref !== 'object' || !('at' in ref)) return null;
  const at = (ref as { at?: unknown }).at;
  if (Array.isArray(at) && at.length >= 2 && typeof at[0] === 'number' && typeof at[1] === 'number') {
    return [at[0], at[1]];
  }
  return null;
}

function linearSpanMetric(
  dim: Extract<DrawingDimension, { kind: 'linear' }>,
): number {
  const a = dimPointXY(dim.a);
  const b = dimPointXY(dim.b);
  if (!a || !b) return 0;
  if (dim.orient === 'horizontal') return Math.abs(b[0] - a[0]);
  if (dim.orient === 'vertical') return Math.abs(b[1] - a[1]);
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

function linearDedupKey(dim: Extract<DrawingDimension, { kind: 'linear' }>): string {
  const span = Math.round(linearSpanMetric(dim) * 100);
  const a = dimPointXY(dim.a);
  const b = dimPointXY(dim.b);
  if (!a || !b) return `${dim.view}|${dim.orient}|${dim.id}`;
  if (dim.orient === 'horizontal') {
    const lo = Math.round(Math.min(a[0], b[0]) * 100);
    const hi = Math.round(Math.max(a[0], b[0]) * 100);
    return `${dim.view}|h|${lo}|${hi}|${span}`;
  }
  if (dim.orient === 'vertical') {
    const lo = Math.round(Math.min(a[1], b[1]) * 100);
    const hi = Math.round(Math.max(a[1], b[1]) * 100);
    return `${dim.view}|v|${lo}|${hi}|${span}`;
  }
  return `${dim.view}|a|${span}|${dim.id}`;
}

/**
 * Caps and deduplicates excessive `auto: true` linear dimension stacks per view side,
 * re-packs surviving rows cleanly inside available margins/gaps, and clamps all auto
 * dimension anchor points inside the printable sheet frame so nothing overflows or overlaps.
 */
export function capAndClampAutoDimensions(
  settings: DrawingSettings,
  views: DrawingViews,
  sections: readonly SheetSection[] = [],
  options?: { readonly maxRowsPerSide?: number },
): CapAutoDimensionsResult {
  const dims = settings.dimensions ?? [];
  if (!dims.length) return { settings, droppedCount: 0, clampedCount: 0 };

  const maxRowsCap = options?.maxRowsPerSide ?? MAX_AUTO_LINEAR_ROWS_PER_SIDE;
  const layout = layoutSheet(views, settings, sectionExtents(settings, sections));
  const placed = visiblePlacements(layout);
  const [fx0, fy0, fx1, fy1] = layout.frame;
  const [tx0, ty0] = layout.title;

  type LinearGroupItem = {
    readonly index: number;
    readonly dim: Extract<DrawingDimension, { kind: 'linear' }>;
    readonly span: number;
    readonly dedupKey: string;
  };

  const groups = new Map<string, LinearGroupItem[]>();
  const keptIndices = new Set<number>();
  const roomByView: Record<string, { above: number; below: number; left: number; right: number }> = {};

  for (let i = 0; i < dims.length; i++) {
    const d = dims[i];
    if (!d.auto || d.kind !== 'linear') {
      keptIndices.add(i);
      continue;
    }
    const pr = projectionForView(views, sections, d.view);
    if (!pr) {
      keptIndices.add(i);
      continue;
    }
    const side = classifyLinearSide(d, pr);
    const key = `${d.view}::${side}`;
    const list = groups.get(key) ?? [];
    list.push({ index: i, dim: d, span: linearSpanMetric(d), dedupKey: linearDedupKey(d) });
    groups.set(key, list);
  }

  const packedPlaces = new Map<number, [number, number]>();
  let droppedCount = 0;

  for (const [groupKey, items] of groups) {
    const [viewId, side] = groupKey.split('::') as [string, SideKey];
    const vp = placementForView(layout, viewId);
    const pr = projectionForView(views, sections, viewId);

    // Deduplicate identical spans on the same view & side.
    const seen = new Set<string>();
    const unique: LinearGroupItem[] = [];
    for (const item of items) {
      if (seen.has(item.dedupKey)) {
        droppedCount += 1;
        continue;
      }
      seen.add(item.dedupKey);
      unique.push(item);
    }

    const avail = vp ? availableSideRoomMm(vp, placed, layout)[side] : 40;
    const maxByRoom = Math.max(1, Math.floor(Math.max(0, avail - MIN_ROW_PAPER_MM) / ROW_STEP_PAPER_MM) + 1);
    const limit = Math.max(1, Math.min(maxRowsCap, maxByRoom));

    // Keep the widest overall dimension + largest distinct feature steps, then order inner-to-outer.
    let survivors = unique;
    if (unique.length > limit) {
      const bySpanDesc = [...unique].sort((a, b) => b.span - a.span || a.index - b.index);
      survivors = bySpanDesc.slice(0, limit);
      droppedCount += unique.length - survivors.length;
    }
    survivors.sort((a, b) => a.span - b.span || a.index - b.index);

    const effectiveFirst = Math.min(FIRST_ROW_PAPER_MM, Math.max(MIN_ROW_PAPER_MM, avail - 3.5));
    const effectiveStep = survivors.length > 1
      ? Math.min(
          ROW_STEP_PAPER_MM,
          Math.max(4.5, (Math.max(effectiveFirst, avail - 3.5) - effectiveFirst) / (survivors.length - 1)),
        )
      : ROW_STEP_PAPER_MM;

    for (let k = 0; k < survivors.length; k++) {
      const item = survivors[k];
      keptIndices.add(item.index);
      if (vp && pr && vp.scale > 0) {
        const paperOff = Math.min(Math.max(MIN_ROW_PAPER_MM, avail - 3), effectiveFirst + effectiveStep * k);
        const modelOff = paperOff / vp.scale;
        const [px, py] = item.dim.place;
        if (side === 'above') packedPlaces.set(item.index, [px, pr.max[1] + modelOff]);
        else if (side === 'below') packedPlaces.set(item.index, [px, pr.min[1] - modelOff]);
        else if (side === 'left') packedPlaces.set(item.index, [pr.min[0] - modelOff, py]);
        else packedPlaces.set(item.index, [pr.max[0] + modelOff, py]);
      }
    }

    if (survivors.length > 0) {
      const needMm = effectiveFirst + effectiveStep * (survivors.length - 1) + 4;
      const entry = roomByView[viewId] ?? { above: 0, below: 0, left: 0, right: 0 };
      entry[side] = Math.max(entry[side], Math.min(avail, needMm + (side === 'below' ? LABEL_ROOM_MM : 0)));
      roomByView[viewId] = entry;
    }
  }

  let clampedCount = 0;
  const nextDimensions: DrawingDimension[] = [];

  for (let i = 0; i < dims.length; i++) {
    if (!keptIndices.has(i)) continue;
    let dim = dims[i];
    const repacked = packedPlaces.get(i);
    if (repacked && 'place' in dim) {
      dim = { ...dim, place: repacked } as DrawingDimension;
    }
    if (dim.auto && 'place' in dim && Array.isArray(dim.place)) {
      const vp = placementForView(layout, dim.view);
      if (vp) {
        const [sx, sy] = toSheet(vp, dim.place);
        const minX = fx0 + SHEET_INNER_PAD_MM;
        const minY = fy0 + SHEET_INNER_PAD_MM;
        const maxX = sy > ty0 - SHEET_INNER_PAD_MM ? tx0 - SHEET_INNER_PAD_MM : fx1 - SHEET_INNER_PAD_MM;
        const maxY = sx > tx0 - SHEET_INNER_PAD_MM ? ty0 - SHEET_INNER_PAD_MM : fy1 - SHEET_INNER_PAD_MM;
        const cx = Math.min(Math.max(sx, minX), Math.max(minX, maxX));
        const cy = Math.min(Math.max(sy, minY), Math.max(minY, maxY));
        if (Math.abs(cx - sx) > 0.25 || Math.abs(cy - sy) > 0.25) {
          const clampedModel = fromSheet(vp, [cx, cy]);
          dim = { ...dim, place: clampedModel } as DrawingDimension;
          clampedCount += 1;
        }
      }
    }
    nextDimensions.push(dim);
  }

  const changed = droppedCount > 0 || clampedCount > 0 || packedPlaces.size > 0;
  let finalDimensions = nextDimensions;
  let ensuredDepth = false;
  // Guarantee overall Y-depth dimension is preserved when auto-dimension runs on an orthogonal part
  // (prevents `OVERALL_MISSING` depth warnings on boxes/plates with holes, #2002).
  if (dims.some(d => d.auto) && views.top?.min && views.top?.max) {
    const depthExt = views.top.max[1] - views.top.min[1];
    if (Number.isFinite(depthExt) && depthExt > 1e-4) {
      const hasDepth = finalDimensions.some(d => {
        if (d.kind !== 'linear') return false;
        const a = dimPointXY(d.a);
        const b = dimPointXY(d.b);
        if (!a || !b) return false;
        if (d.view === 'top' && d.orient === 'vertical') {
          return Math.abs(Math.abs(b[1] - a[1]) - depthExt) <= 1e-3 * Math.max(1, depthExt);
        }
        if (d.view === 'right' && d.orient === 'horizontal') {
          return Math.abs(Math.abs(b[0] - a[0]) - depthExt) <= 1e-3 * Math.max(1, depthExt);
        }
        return false;
      });
      if (!hasDepth && Array.isArray(views.top.right) && Array.isArray(views.top.up) && views.top.edges.every(e => Array.isArray(e.pieces))) {
        const snaps = snapPoints(views.top);
        const minSnap = snaps.reduce<typeof snaps[number] | null>((best, s) => (!best || s.at[1] < best.at[1] ? s : best), null);
        const maxSnap = snaps.reduce<typeof snaps[number] | null>((best, s) => (!best || s.at[1] > best.at[1] ? s : best), null);
        const tol = 1e-4 * Math.max(1, depthExt);
        if (minSnap && maxSnap && Math.abs(minSnap.at[1] - views.top.min[1]) <= tol && Math.abs(maxSnap.at[1] - views.top.max[1]) <= tol) {
          const vpTop = placementForView(layout, 'top');
          const availTop = vpTop ? availableSideRoomMm(vpTop, placed, layout) : null;
          const placeLeft = availTop ? availTop.left >= availTop.right : true;
          const paperOff = FIRST_ROW_PAPER_MM;
          const modelOff = vpTop && vpTop.scale > 0 ? paperOff / vpTop.scale : 8;
          const placeX = placeLeft ? views.top.min[0] - modelOff : views.top.max[0] + modelOff;
          finalDimensions = [
            ...finalDimensions,
            {
              id: newDimensionId(finalDimensions),
              kind: 'linear',
              view: 'top',
              orient: 'vertical',
              a: minSnap.ref,
              b: maxSnap.ref,
              place: [placeX, (views.top.min[1] + views.top.max[1]) * 0.5],
              auto: true,
            } as DrawingDimension,
          ];
          ensuredDepth = true;
        }
      }
    }
  }
  if (!changed && !ensuredDepth) return { settings, droppedCount: 0, clampedCount: 0 };

  const nextSettings: DrawingSettings = {
    ...settings,
    dimensions: finalDimensions,
    ...(settings.room ? { room: { ...settings.room, ...roomByView } } : {}),
  };
  return { settings: nextSettings, droppedCount, clampedCount };
}

/**
 * Applies a sheet scale change safely: if the requested manual scale would make views overflow
 * the A4/A3 printable border or overlap adjacent views, automatically falls back to the largest
 * fitting scale and reports `autoFittedFrom`, then reflows & clamps all auto-dimensions.
 */
export function fitDrawingScaleChange(
  views: DrawingViews,
  settings: DrawingSettings,
  prevScale: number,
  requestedScale: number | undefined,
  sections: readonly SheetSection[] = [],
): FitDrawingScaleResult {
  const nextBase = applySheetScaleChange(settings, requestedScale);
  const extents = sectionExtents(nextBase, sections);
  const candidateLayout = layoutSheet(views, nextBase, extents);

  let effectiveBase = nextBase;
  let appliedScale = requestedScale ?? candidateLayout.scale;
  let autoFittedFrom: number | null = null;

  if (requestedScale !== undefined && !checkDrawingViewsFit(candidateLayout).fits) {
    const autoBase = applySheetScaleChange(settings, undefined);
    const autoLayout = layoutSheet(views, autoBase, sectionExtents(autoBase, sections));
    let bestScale = autoLayout.scale;
    for (const candidate of SCALES) {
      if (candidate > requestedScale) continue;
      const probe = layoutSheet(views, { ...autoBase, scale: candidate }, extents);
      if (checkDrawingViewsFit(probe).fits) {
        bestScale = candidate;
        break;
      }
    }
    effectiveBase = applySheetScaleChange(settings, bestScale);
    appliedScale = bestScale;
    autoFittedFrom = requestedScale;
  }

  const rescaled = relayoutAutoDimensionsForScale(effectiveBase, views, prevScale, appliedScale, sections);
  const fitted = capAndClampAutoDimensions(rescaled, views, sections);
  return {
    settings: fitted.settings,
    appliedScale,
    autoFittedFrom,
  };
}

/** Paper-space AABB `[x0, y0, x1, y1]` for a view's attached dimensions (extension lines + text label margin, #1441). */
export function computeDimensionPaperAabbs(
  dimensions: readonly DrawingDimension[],
  layout: SheetLayout,
  marginMm = 8,
): ReadonlyArray<readonly [number, number, number, number]> {
  const safeMargin = Number.isFinite(marginMm) && marginMm >= 0 ? marginMm : 0;
  const placed = new Map<string, ViewPlacement>();
  for (const vp of visiblePlacements(layout)) {
    placed.set(vp.id, vp);
  }
  const boxes: [number, number, number, number][] = [];
  for (const dim of dimensions) {
    const vp = placed.get(dim.view);
    if (!vp) continue;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const addPt = (pt: readonly [number, number]) => {
      if (!Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) return;
      const [px, py] = toSheet(vp, [pt[0], pt[1]]);
      if (!Number.isFinite(px) || !Number.isFinite(py)) return;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    };
    const addDimPoint = (pt: unknown) => {
      if (Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1])) {
        addPt([pt[0], pt[1]]);
      } else if (pt && typeof pt === 'object' && 'at' in pt) {
        const at = (pt as { at?: unknown }).at;
        if (Array.isArray(at) && at.length >= 2 && Number.isFinite(at[0]) && Number.isFinite(at[1])) {
          addPt([at[0], at[1]]);
        }
      }
    };
    if ('place' in dim) addDimPoint((dim as { place?: unknown }).place);
    if (dim.kind === 'linear') {
      addDimPoint(dim.a);
      addDimPoint(dim.b);
    } else if ('center' in dim) {
      addDimPoint((dim as { center?: unknown }).center);
    }
    if (Number.isFinite(minX) && Number.isFinite(minY) && Number.isFinite(maxX) && Number.isFinite(maxY)) {
      boxes.push([minX - safeMargin, minY - safeMargin, maxX + safeMargin, maxY + safeMargin]);
    }
  }
  return boxes;
}

function aabbOverlaps(
  a: readonly [number, number, number, number],
  b: readonly [number, number, number, number],
): boolean {
  return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
}

/**
 * Adds a new section view (e.g. `SECTION B-B`) while accounting for existing views'
 * attached dimension extension lines & text label AABBs so the new section never overlaps
 * existing dimensions and re-triggers layout issues (#1441).
 */
export function placeSectionAvoidingDimensionOverlap(
  settings: DrawingSettings,
  views: DrawingViews,
  nextSections: readonly DrawingSection[],
  addedSectionId: string,
  sections: readonly SheetSection[] = [],
): DrawingSettings {
  const baseSettings = withSections(settings, [...nextSections]);
  const fitted = capAndClampAutoDimensions(baseSettings, views, sections);
  const afterSettings = fitted.settings;
  const dims = afterSettings.dimensions ?? [];
  if (!dims.length) return afterSettings;

  const layout = layoutSheet(views, afterSettings, sectionExtents(afterSettings, sections));
  const addedViewKey = `section:${addedSectionId}`;
  const placedViews = visiblePlacements(layout);
  const addedPlacement = placedViews.find(vp => vp.id === addedViewKey || vp.id === addedSectionId);
  if (!addedPlacement) return afterSettings;

  const secBox = addedPlacement.box;
  const dimBoxes = computeDimensionPaperAabbs(dims, layout, 6);
  const hasOverlap = dimBoxes.some(db => aabbOverlaps(secBox, db));
  if (!hasOverlap) return afterSettings;

  const [fx0, fy0, fx1, fy1] = layout.frame;
  const [tx0, ty0, tx1, ty1] = layout.title;
  const secW = Math.max(10, secBox[2] - secBox[0]);
  const secH = Math.max(10, secBox[3] - secBox[1]);
  const pad = 8;
  const obstacles: (readonly [number, number, number, number])[] = [
    ...placedViews.filter(vp => vp !== addedPlacement).map(vp => [
      vp.box[0] - pad,
      vp.box[1] - pad,
      vp.box[2] + pad,
      vp.box[3] + pad,
    ] as const),
    ...dimBoxes,
    [tx0 - pad, ty0 - pad, tx1 + pad, ty1 + pad] as const,
  ];

  const minCx = fx0 + secW / 2 + pad;
  const maxCx = fx1 - secW / 2 - pad;
  const minCy = fy0 + secH / 2 + pad;
  const maxCy = fy1 - secH / 2 - pad;
  let chosenCenter: [number, number] | null = null;
  if (minCx <= maxCx && minCy <= maxCy) {
    const stepX = Math.max(8, (maxCx - minCx) / 10);
    const stepY = Math.max(8, (maxCy - minCy) / 8);
    outer: for (let cy = maxCy; cy >= minCy - 1e-6; cy -= stepY) {
      for (let cx = maxCx; cx >= minCx - 1e-6; cx -= stepX) {
        const cand: readonly [number, number, number, number] = [
          cx - secW / 2,
          cy - secH / 2,
          cx + secW / 2,
          cy + secH / 2,
        ];
        if (!obstacles.some(obs => aabbOverlaps(cand, obs))) {
          chosenCenter = [Math.round(cx * 10) / 10, Math.round(cy * 10) / 10];
          break outer;
        }
      }
    }
  }
  if (!chosenCenter) return afterSettings;

  const relocatedSections = nextSections.map(s =>
    s.id === addedSectionId
      ? { ...s, removed: { ...(s.removed ?? {}), at: chosenCenter } }
      : s,
  );
  return withSections(afterSettings, relocatedSections);
}
