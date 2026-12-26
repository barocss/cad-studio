import type { DrawingDetail, DrawingViews, XY } from '@barocss/cad-model/drawing';

export interface DetailCropAnchor {
  readonly view: DrawingDetail['view'];
  /** Normalized `[u, v]` inside the parent view bounds (`0` = min, `1` = max). */
  readonly u: number;
  readonly v: number;
  /** Signed offsets from the nearest X/Y boundary edges when captured close to a corner/edge. */
  readonly nearMaxX: boolean;
  readonly nearMinX: boolean;
  readonly nearMaxY: boolean;
  readonly nearMinY: boolean;
  readonly offsetFromXEdge: number;
  readonly offsetFromYEdge: number;
  /** Captured radius of the nearest circular/fillet arc edge, if any. */
  readonly arcRadius?: number;
  readonly arcEdgeName?: string;
}

type ViewBounds = readonly [number, number, number, number];

function getProjectionForDetailParent(
  views: DrawingViews | null | undefined,
  viewId: DrawingDetail['view'],
): DrawingViews['front'] | undefined {
  if (!views || typeof viewId !== 'string' || !(viewId in views)) return undefined;
  const candidate = views[viewId as keyof DrawingViews];
  if (
    candidate
    && typeof candidate === 'object'
    && 'min' in candidate
    && 'max' in candidate
    && 'edges' in candidate
    && Array.isArray(candidate.edges)
  ) {
    return candidate as DrawingViews['front'];
  }
  return undefined;
}

function getViewBounds(views: DrawingViews | null | undefined, viewId: DrawingDetail['view']): ViewBounds | null {
  const proj = getProjectionForDetailParent(views, viewId);
  if (!proj?.min || !proj?.max) return null;
  const [minX, minY] = proj.min;
  const [maxX, maxY] = proj.max;
  if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) return null;
  if (maxX <= minX || maxY <= minY) return null;
  return [minX, minY, maxX, maxY];
}

function nearestArcInCrop(
  views: DrawingViews | null | undefined,
  viewId: DrawingDetail['view'],
  center: XY,
  radius: number,
): { name?: string; cx: number; cy: number; r: number } | null {
  const proj = getProjectionForDetailParent(views, viewId);
  if (!proj?.edges?.length) return null;
  const searchRadius = Math.max(radius * 1.4, 4);
  let best: { name?: string; cx: number; cy: number; r: number; dist: number } | null = null;
  for (const edge of proj.edges) {
    if (!Array.isArray(edge.pieces)) continue;
    for (const piece of edge.pieces) {
      const c = piece.curve;
      if (c?.kind !== 'arc') continue;
      const r = (Math.hypot(c.u[0], c.u[1]) + Math.hypot(c.v[0], c.v[1])) * 0.5;
      if (!(r > 0.25) || !Number.isFinite(r)) continue;
      // Full circles have sweep near 2*pi; corner fillets are partial arcs.
      const sweep = Math.abs(c.t1 - c.t0);
      const isFilletArc = sweep < Math.PI * 1.5;
      const tMid = (c.t0 + c.t1) * 0.5;
      const mx = c.center[0] + c.u[0] * Math.cos(tMid) + c.v[0] * Math.sin(tMid);
      const my = c.center[1] + c.u[1] * Math.cos(tMid) + c.v[1] * Math.sin(tMid);
      const dist = Math.hypot(mx - center[0], my - center[1]);
      if (dist > searchRadius) continue;
      // Prefer partial fillet arcs when equidistant from center.
      const weightedDist = isFilletArc ? dist * 0.75 : dist;
      if (!best || weightedDist < best.dist) {
        best = { name: edge.name, cx: mx, cy: my, r, dist: weightedDist };
      }
    }
  }
  return best ? { name: best.name, cx: best.cx, cy: best.cy, r: best.r } : null;
}

/**
 * Captures a detail view's crop center relative to its parent view's bounding box and nearest
 * corner fillet arc so 3D parametric resizing (e.g. widening `60 -> 80 mm`) keeps Detail B
 * framed around the same R4 fillet corner (#1768).
 */
export function captureDetailCropAnchor(
  views: DrawingViews | null | undefined,
  detail: Pick<DrawingDetail, 'view' | 'center' | 'radius'>,
): DetailCropAnchor | null {
  const b = getViewBounds(views, detail.view);
  if (!b) return null;
  const [minX, minY, maxX, maxY] = b;
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const [cx, cy] = detail.center;
  const u = (cx - minX) / spanX;
  const v = (cy - minY) / spanY;
  const edgeSnapBand = Math.max(detail.radius * 1.6, 6);
  const dMinX = Math.abs(cx - minX);
  const dMaxX = Math.abs(maxX - cx);
  const dMinY = Math.abs(cy - minY);
  const dMaxY = Math.abs(maxY - cy);
  const nearMaxX = dMaxX <= edgeSnapBand && dMaxX <= dMinX;
  const nearMinX = !nearMaxX && dMinX <= edgeSnapBand;
  const nearMaxY = dMaxY <= edgeSnapBand && dMaxY <= dMinY;
  const nearMinY = !nearMaxY && dMinY <= edgeSnapBand;
  const arc = nearestArcInCrop(views, detail.view, detail.center, detail.radius);
  return {
    view: detail.view,
    u,
    v,
    nearMaxX,
    nearMinX,
    nearMaxY,
    nearMinY,
    offsetFromXEdge: nearMaxX ? maxX - cx : nearMinX ? cx - minX : 0,
    offsetFromYEdge: nearMaxY ? maxY - cy : nearMinY ? cy - minY : 0,
    ...(arc ? { arcRadius: arc.r, ...(arc.name ? { arcEdgeName: arc.name } : {}) } : {}),
  };
}

/** Resolves a detail crop's updated model-space center inside `nextViews` using a captured anchor. */
export function resolveDetailCenterFromAnchor(
  views: DrawingViews | null | undefined,
  anchor: DetailCropAnchor,
  radius: number,
): XY | null {
  const b = getViewBounds(views, anchor.view);
  if (!b) return null;
  const [minX, minY, maxX, maxY] = b;
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  let nextX = anchor.nearMaxX
    ? maxX - anchor.offsetFromXEdge
    : anchor.nearMinX
      ? minX + anchor.offsetFromXEdge
      : minX + anchor.u * spanX;
  let nextY = anchor.nearMaxY
    ? maxY - anchor.offsetFromYEdge
    : anchor.nearMinY
      ? minY + anchor.offsetFromYEdge
      : minY + anchor.v * spanY;

  // When the anchor tracked a fillet/corner arc, lock onto that resized arc's new midpoint if found.
  if (anchor.arcRadius !== undefined || anchor.arcEdgeName) {
    const proj = getProjectionForDetailParent(views, anchor.view);
    if (proj?.edges?.length) {
      let matched: { x: number; y: number; dist: number } | null = null;
      for (const edge of proj.edges) {
        if (!Array.isArray(edge.pieces)) continue;
        const nameMatch = anchor.arcEdgeName && edge.name === anchor.arcEdgeName;
        for (const piece of edge.pieces) {
          const c = piece.curve;
          if (c?.kind !== 'arc') continue;
          const r = (Math.hypot(c.u[0], c.u[1]) + Math.hypot(c.v[0], c.v[1])) * 0.5;
          const radiusMatch = anchor.arcRadius !== undefined && Math.abs(r - anchor.arcRadius) <= Math.max(0.5, anchor.arcRadius * 0.25);
          if (!nameMatch && !radiusMatch) continue;
          const tMid = (c.t0 + c.t1) * 0.5;
          const mx = c.center[0] + c.u[0] * Math.cos(tMid) + c.v[0] * Math.sin(tMid);
          const my = c.center[1] + c.u[1] * Math.cos(tMid) + c.v[1] * Math.sin(tMid);
          const dist = Math.hypot(mx - nextX, my - nextY);
          const maxDrift = Math.max(radius * 2.5, Math.max(spanX, spanY) * 0.35);
          if (dist <= maxDrift && (!matched || (nameMatch ? dist * 0.2 : dist) < matched.dist)) {
            matched = { x: mx, y: my, dist: nameMatch ? dist * 0.2 : dist };
          }
        }
      }
      if (matched) {
        nextX = matched.x;
        nextY = matched.y;
      }
    }
  }
  return [Math.round(nextX * 100) / 100, Math.round(nextY * 100) / 100];
}

/**
 * Remaps `details` when the parent view bounding box changes between `prevViews` and `nextViews`
 * (e.g. solid width resized `60 -> 80 mm`), preserving corner/edge offsets and fillet arc tracking.
 */
export function remapDetailsForResizedViews(
  details: readonly DrawingDetail[] | undefined,
  prevViews: DrawingViews | null | undefined,
  nextViews: DrawingViews | null | undefined,
  anchors?: Readonly<Record<string, DetailCropAnchor>>,
): readonly DrawingDetail[] | undefined {
  if (!details?.length || !nextViews) return details;
  let changed = false;
  const next = details.map(d => {
    const prevB = getViewBounds(prevViews, d.view);
    const nextB = getViewBounds(nextViews, d.view);
    if (!nextB) return d;
    const savedAnchor = anchors?.[d.id];
    const boundsChanged = !prevB
      || Math.abs(prevB[0] - nextB[0]) > 1e-3
      || Math.abs(prevB[1] - nextB[1]) > 1e-3
      || Math.abs(prevB[2] - nextB[2]) > 1e-3
      || Math.abs(prevB[3] - nextB[3]) > 1e-3;
    if (!boundsChanged) return d;
    const anchor = (savedAnchor && savedAnchor.view === d.view ? savedAnchor : null)
      ?? (prevViews ? captureDetailCropAnchor(prevViews, d) : null);
    if (!anchor) return d;
    const remapped = resolveDetailCenterFromAnchor(nextViews, anchor, d.radius);
    if (!remapped) return d;
    if (Math.abs(remapped[0] - d.center[0]) <= 1e-3 && Math.abs(remapped[1] - d.center[1]) <= 1e-3) {
      return d;
    }
    changed = true;
    return { ...d, center: remapped };
  });
  return changed ? next : details;
}
