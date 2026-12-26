import { nextSectionId, sectionDepth, type Orientation } from '@barocss/cad-model/drawing';
import { sectionMiddle } from '@barocss/cad-model/drawing';
import type { DrawingSection, DrawingSettings, DrawingViews, SectionViewId } from '@barocss/cad-model/drawing';
import type { BodyResult } from '@barocss/cad-model/engine';

/**
 * Picks the lowest unused section letter across `sectionList`, detail callouts, and reserved letters
 * from other sheets (#2052). Reuses `A` when `section A-A` is unchecked and unreserved rather than
 * silently skipping straight to `B-B`.
 */
export function nextAvailableSectionId(
  sectionList: readonly DrawingSection[],
  wholeSettings: Pick<DrawingSettings, 'details'>,
  reserved: Iterable<string>,
): string {
  const taken = [...(wholeSettings.details ?? []).map(d => d.id), ...reserved];
  return nextSectionId([...sectionList], taken);
}

export interface TitleBlockPropertiesStripRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly splitX: number;
}

/**
 * Places the `MAT / MASS` summary strip strictly above `layout.title[1]` (which already includes
 * `TITLE_EXTRA_HEIGHT` when `titleBlock.template === 'extended'`), guaranteeing zero overlap with
 * `ORGANIZATION`, `DRAWING NUMBER`, `DRAWN BY`, or `DATE` cells (#2052).
 */
export function resolveTitleBlockPropertiesStripRect(
  titleRect: readonly [number, number, number, number],
  stripHeight = 8,
): TitleBlockPropertiesStripRect {
  const [tx0, ty0, tx1] = titleRect;
  const width = Math.max(90, tx1 - tx0);
  const splitX = tx1 - Math.min(40, width * 0.35);
  const height = Math.max(1, stripHeight);
  const y = Math.max(10, ty0 - height);
  return { x: tx0, y, width, height, splitX };
}

export interface SectionDepthBounds {
  /** World axis index (0=X, 1=Y, 2=Z). */
  readonly axis: 0 | 1 | 2;
  /** Direction sign (+1 or -1) along the world axis away from the viewer. */
  readonly sign: 1 | -1;
  /** Combined solid bounds along the world axis [min, max]. */
  readonly worldMin: number;
  readonly worldMax: number;
  /** Combined solid bounds in section `at` coordinates (`sign * world`), ordered [min, max]. */
  readonly atMin: number;
  readonly atMax: number;
}

function roundSectionCoord(value: number): number {
  return Math.round(value * 100) / 100 + 0;
}

/**
 * Computes the 3D solid bounds along a principal section view's depth axis.
 * Handles both positive and negative viewing orientations (e.g. `y-` -> +Y, `y+` -> -Y).
 */
export function sectionBoundsFromBodies(
  bodies: readonly BodyResult[] | null | undefined,
  view: SectionViewId,
  orientation: Orientation = 'y-',
): SectionDepthBounds | null {
  if (!bodies?.length) return null;
  const { k, sign } = sectionDepth(view, orientation);
  let worldMin = Infinity;
  let worldMax = -Infinity;
  for (const body of bodies) {
    const bounds = body?.mesh?.bounds;
    if (!bounds) continue;
    const lo = bounds.min[k];
    const hi = bounds.max[k];
    if (Number.isFinite(lo) && Number.isFinite(hi) && hi > lo) {
      if (lo < worldMin) worldMin = lo;
      if (hi > worldMax) worldMax = hi;
    }
  }
  if (!Number.isFinite(worldMin) || !Number.isFinite(worldMax) || worldMax <= worldMin) {
    return null;
  }
  const a = sign * worldMin;
  const b = sign * worldMax;
  return {
    axis: k,
    sign,
    worldMin,
    worldMax,
    atMin: Math.min(a, b),
    atMax: Math.max(a, b),
  };
}

/**
 * Computes a guaranteed interior default section cut position (`at` along the view depth axis)
 * directly from 3D solid bounds, falling back to `sectionMiddle` only when 3D bounds are absent.
 *
 * When disjoint bodies leave an empty gap at the overall midpoint, selects the midpoint of the
 * body with the largest span along the depth axis so the default cut always intersects material.
 */
export function defaultSectionCutAt(
  views: DrawingViews | null | undefined,
  bodies: readonly BodyResult[] | null | undefined,
  view: SectionViewId,
  orientation: Orientation = 'y-',
): number | null {
  const bounds = sectionBoundsFromBodies(bodies, view, orientation);
  if (bounds && bodies) {
    const { axis: k, sign, worldMin, worldMax } = bounds;
    let worldMid = (worldMin + worldMax) / 2;
    const eps = Math.max(1e-6, (worldMax - worldMin) * 1e-4);
    const hitsAny = bodies.some(body => {
      const b = body?.mesh?.bounds;
      return Boolean(
        b
        && Number.isFinite(b.min[k])
        && Number.isFinite(b.max[k])
        && b.min[k] + eps < worldMid
        && worldMid < b.max[k] - eps,
      );
    });
    if (!hitsAny) {
      let bestSpan = -1;
      for (const body of bodies) {
        const b = body?.mesh?.bounds;
        if (!b || !Number.isFinite(b.min[k]) || !Number.isFinite(b.max[k])) continue;
        const span = b.max[k] - b.min[k];
        if (span > bestSpan) {
          bestSpan = span;
          worldMid = (b.min[k] + b.max[k]) / 2;
        }
      }
    }
    return roundSectionCoord(sign * worldMid);
  }
  return views ? sectionMiddle(views, view, orientation) : null;
}
