/**
 * Always-On 2D Sketch Region Shade, Analytic Area/Perimeter, Nested Hole Hatch +
 * Boss/Hole Toggle & In-Sketch Quick Extrude Preview (#98)
 *
 * Built strictly on top of Studio's canonical `detectSketchRegions`, `getSketchShapes`,
 * `reconcileSelectedRegionIds`, and `withIds(joined)` pipeline — never forks region IDs.
 */
import {
  arcOf,
  isDefaultPlane,
  sampleOutline,
  sketchShapesToTexts,
  withIds,
  type P2,
  type SketchShape,
  type SketchState,
} from '@barocss/cad-model/sketch';
import { commands, type Ctx } from '@barocss/cad-model/app';
import { withNode, type ModelNode, type SketchNode, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { getSketchShapes } from './sketch2dTransform';
import { expandSketchShapesForRegions, reconcileSelectedRegionIds, resolveSmartAutoRegionProfile } from './sketchUxV2';
import { analyzeSketchDiagnostics, type SketchDiagnosticsReport } from './sketchDiagnostics';
import { collectSketchRegions, type VectorNetworkRegion } from './vectorNetworkSketch';

export const SKETCH_REGION_SHADE_STORAGE_KEY = 'studio.sketch.regionShade.v1';

export const SKETCH_REGION_SHADE_DEFAULTS = Object.freeze({
  enabled: true,
  extrudeDepthMm: 12,
  minExtrudeDepthMm: 0.1,
  extrudeOp: 'new' as InSketchExtrudeOp,
  extrudeSymmetric: false,
  degenerateAreaEpsMm2: 1e-3,
});

const EXTRUDE_DEPTH_NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

/** Formats a Quick Extrude depth in mm cleanly without floating-point noise (e.g. 0.5, 12). */
export function formatExtrudeDepthMm(depthMm: number): string {
  const safe = Number.isFinite(depthMm) ? depthMm : SKETCH_REGION_SHADE_DEFAULTS.extrudeDepthMm;
  const rounded = Math.round(safe * 1000) / 1000;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/**
 * Parses an intermediate Quick Extrude depth draft string (allowing "", "0", "0.", ".5", "0.5").
 * Returns a finite depth >= 0.1 mm when ready for live 3D preview updates, or `null` while the
 * user is mid-typing an empty / partial / sub-minimum draft (#239).
 */
export function parseLiveExtrudeDepthDraft(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || !EXTRUDE_DEPTH_NUMBER_RE.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < SKETCH_REGION_SHADE_DEFAULTS.minExtrudeDepthMm) return null;
  return Math.round(parsed * 1000) / 1000;
}

/**
 * Normalizes a Quick Extrude depth draft on blur or Enter (#239):
 * - Valid finite value >= 0.1 mm -> commits & formats cleanly (e.g. "0.5").
 * - Positive finite value < 0.1 mm -> clamps up to 0.1 mm.
 * - Empty, non-numeric, or <= 0 -> restores the last committed fallback depth.
 */
export function normalizeExtrudeDepthDraft(
  raw: string,
  fallbackDepthMm: number,
): { readonly depthMm: number; readonly formatted: string } {
  const minDepth = SKETCH_REGION_SHADE_DEFAULTS.minExtrudeDepthMm;
  const safeFallback =
    Number.isFinite(fallbackDepthMm) && fallbackDepthMm >= minDepth
      ? Math.round(fallbackDepthMm * 1000) / 1000
      : SKETCH_REGION_SHADE_DEFAULTS.extrudeDepthMm;
  const trimmed = raw.trim();
  if (!trimmed || !EXTRUDE_DEPTH_NUMBER_RE.test(trimmed)) {
    return { depthMm: safeFallback, formatted: formatExtrudeDepthMm(safeFallback) };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return { depthMm: safeFallback, formatted: formatExtrudeDepthMm(safeFallback) };
  }
  const clamped = Math.max(minDepth, Math.round(parsed * 1000) / 1000);
  return { depthMm: clamped, formatted: formatExtrudeDepthMm(clamped) };
}

export type InSketchExtrudeOp = 'new' | 'join' | 'cut';

export interface InSketchExtrudePreviewState {
  readonly open: boolean;
  readonly depthMm: number;
  readonly op: InSketchExtrudeOp;
  readonly symmetric: boolean;
}

export interface ExactRegionMetrics {
  readonly areaMm2: number;
  readonly perimeterMm: number;
}

export interface ShadedSketchRegion {
  readonly id: string;
  readonly ring: readonly P2[];
  readonly centroid: P2;
  readonly areaMm2: number;
  readonly perimeterMm: number;
  readonly depth: number;
  readonly isNestedHole: boolean;
  readonly effectiveState: 'solid' | 'hole';
  readonly isExplicitSelection: boolean;
  readonly isHovered: boolean;
  readonly degenerate: boolean;
}

export interface SketchRegionShadeEvaluation {
  readonly regions: readonly ShadedSketchRegion[];
  readonly hoveredRegion: ShadedSketchRegion | null;
  readonly activeSolidIds: readonly string[];
  readonly totalActiveAreaMm2: number;
  readonly hasSelfIntersection: boolean;
}

export interface RegionBossHoleToggleResult {
  readonly next: SketchState;
  readonly regionId: string;
  readonly mode: 'solid' | 'hole';
  readonly activeCount: number;
  readonly totalAreaMm2: number;
  readonly refused?: 'last-solid';
}

export function loadRegionShadeEnabled(): boolean {
  try {
    if (typeof localStorage === 'undefined') return SKETCH_REGION_SHADE_DEFAULTS.enabled;
    const raw = localStorage.getItem(SKETCH_REGION_SHADE_STORAGE_KEY);
    if (raw === 'false') return false;
    if (raw === 'true') return true;
    return SKETCH_REGION_SHADE_DEFAULTS.enabled;
  } catch {
    return SKETCH_REGION_SHADE_DEFAULTS.enabled;
  }
}

export function saveRegionShadeEnabled(enabled: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SKETCH_REGION_SHADE_STORAGE_KEY, enabled ? 'true' : 'false');
    }
  } catch {
    // Ignore private-mode storage errors
  }
}

function pointInRing(pt: P2, ring: readonly P2[]): boolean {
  let inside = false;
  const n = ring.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i]![0];
    const yi = ring[i]![1];
    const xj = ring[j]![0];
    const yj = ring[j]![1];
    const intersects = (yi > pt[1]) !== (yj > pt[1])
      && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi + 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function ringPerimeter(ring: readonly P2[]): number {
  let perim = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    perim += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return perim;
}

/**
 * Computes exact analytic area (`mm²`) and perimeter (`mm`) for a single closed `SketchShape`
 * (Circle, Rectangle, Slot, Closed Polygon, and 2-Vertex Curved Loops with circular arc bulges).
 */
export function computeExactShapeMetrics(shape: SketchShape): ExactRegionMetrics | null {
  if (shape.construction) return null;
  if (shape.kind === 'circle') {
    if (!Number.isFinite(shape.c[0]) || !Number.isFinite(shape.c[1]) || !Number.isFinite(shape.r)) return null;
    const r = Math.abs(shape.r);
    return {
      areaMm2: Math.PI * r * r,
      perimeterMm: 2 * Math.PI * r,
    };
  }
  if (shape.kind === 'rectangle') {
    if (
      !Number.isFinite(shape.a[0]) || !Number.isFinite(shape.a[1]) ||
      !Number.isFinite(shape.b[0]) || !Number.isFinite(shape.b[1])
    ) {
      return null;
    }
    const w = Math.abs(shape.b[0] - shape.a[0]);
    const h = Math.abs(shape.b[1] - shape.a[1]);
    return {
      areaMm2: w * h,
      perimeterMm: 2 * (w + h),
    };
  }
  if (shape.kind === 'slot') {
    if (
      !Number.isFinite(shape.a[0]) || !Number.isFinite(shape.a[1]) ||
      !Number.isFinite(shape.b[0]) || !Number.isFinite(shape.b[1]) ||
      !Number.isFinite(shape.r)
    ) {
      return null;
    }
    const L = Math.hypot(shape.b[0] - shape.a[0], shape.b[1] - shape.a[1]);
    const r = Math.abs(shape.r);
    return {
      areaMm2: 2 * r * L + Math.PI * r * r,
      perimeterMm: 2 * L + 2 * Math.PI * r,
    };
  }
  if (shape.kind === 'polygon' && shape.closed && shape.points.length >= 2) {
    const pts = shape.points;
    if (pts.some(p => !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) return null;
    const n = pts.length;
    const hasBulge = Boolean(shape.bulges?.some(b => Math.abs(b) > 1e-6));
    const hasBezier = Boolean(shape.beziers?.some(Boolean));
    if (n === 2 && !hasBulge && !hasBezier) return null;

    let signedArea2 = 0;
    let perimeter = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % n]!;
      const bez = shape.beziers?.[i] ?? null;
      if (bez && bez.cp1.every(Number.isFinite) && bez.cp2.every(Number.isFinite)) {
        const steps = 24;
        let prevX = a[0];
        let prevY = a[1];
        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          const mt = 1 - t;
          const mt2 = mt * mt;
          const t2 = t * t;
          const x = mt2 * mt * a[0] + 3 * mt2 * t * bez.cp1[0] + 3 * mt * t2 * bez.cp2[0] + t2 * t * b[0];
          const y = mt2 * mt * a[1] + 3 * mt2 * t * bez.cp1[1] + 3 * mt * t2 * bez.cp2[1] + t2 * t * b[1];
          signedArea2 += prevX * y - x * prevY;
          perimeter += Math.hypot(x - prevX, y - prevY);
          prevX = x;
          prevY = y;
        }
        continue;
      }
      signedArea2 += a[0] * b[1] - b[0] * a[1];
      const bulge = shape.bulges?.[i] ?? 0;
      const chord = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (Math.abs(bulge) > 1e-6 && chord > 1e-6) {
        const arc = arcOf([a[0], a[1]], [b[0], b[1]], bulge);
        if (Number.isFinite(arc.radius) && arc.radius > 1e-6 && Number.isFinite(arc.sweep)) {
          perimeter += Math.abs(arc.sweep) * arc.radius;
          // Exact signed circular segment area: 0.5 * R^2 * (sweep - sin(sweep))
          signedArea2 += arc.radius * arc.radius * (arc.sweep - Math.sin(arc.sweep));
          continue;
        }
      }
      perimeter += chord;
    }
    const area = Math.abs(0.5 * signedArea2);
    if (!Number.isFinite(area) || !Number.isFinite(perimeter)) return null;
    return { areaMm2: area, perimeterMm: perimeter };
  }
  return null;
}

function shapeCentroidAndBounds(shape: SketchShape): { centroid: P2; radius: number } | null {
  if (shape.kind === 'circle') {
    return { centroid: [shape.c[0], shape.c[1]], radius: Math.abs(shape.r) };
  }
  if (shape.kind === 'rectangle') {
    const cx = (shape.a[0] + shape.b[0]) * 0.5;
    const cy = (shape.a[1] + shape.b[1]) * 0.5;
    return { centroid: [cx, cy], radius: Math.hypot(shape.b[0] - shape.a[0], shape.b[1] - shape.a[1]) * 0.5 };
  }
  if (shape.kind === 'slot') {
    const cx = (shape.a[0] + shape.b[0]) * 0.5;
    const cy = (shape.a[1] + shape.b[1]) * 0.5;
    return { centroid: [cx, cy], radius: Math.hypot(shape.b[0] - shape.a[0], shape.b[1] - shape.a[1]) * 0.5 + shape.r };
  }
  if (shape.kind === 'polygon' && shape.closed && shape.points.length >= 2) {
    const hasCurved = Boolean(shape.bulges?.some(b => Math.abs(b) > 1e-6) || shape.beziers?.some(Boolean));
    const sampled = hasCurved
      ? sampleOutline(shape.points, shape.bulges, true, shape.beziers)
      : shape.points;
    if (sampled.length === 0) return null;
    let sx = 0;
    let sy = 0;
    for (const p of sampled) {
      sx += p[0];
      sy += p[1];
    }
    const cx = sx / sampled.length;
    const cy = sy / sampled.length;
    let maxR = 0;
    for (const p of sampled) {
      maxR = Math.max(maxR, Math.hypot(p[0] - cx, p[1] - cy));
    }
    return { centroid: [cx, cy], radius: maxR };
  }
  return null;
}

/**
 * Computes exact analytic Area (`mm²`) and Perimeter (`mm`) for a detected `SketchRegion`,
 * matching standalone analytic shapes directly (so circles, slots, and curved loops report
 * exact π-based values instead of tessellated chord sums!) and falling back cleanly to ring
 * edge sum for multi-shape Boolean cells.
 */
export function computeExactRegionMetrics(
  region: VectorNetworkRegion,
  shapes: readonly SketchShape[],
): ExactRegionMetrics {
  const approxArea = Math.abs(region.area);
  for (const sh of shapes) {
    const exact = computeExactShapeMetrics(sh);
    if (!exact) continue;
    const info = shapeCentroidAndBounds(sh);
    if (!info) continue;
    const centroidDist = Math.hypot(region.centroid[0] - info.centroid[0], region.centroid[1] - info.centroid[1]);
    const areaRelDiff = Math.abs(exact.areaMm2 - approxArea) / Math.max(1, exact.areaMm2);
    if (centroidDist <= Math.max(0.5, info.radius * 0.08) && areaRelDiff <= 0.03) {
      return exact;
    }
  }
  return {
    areaMm2: approxArea,
    perimeterMm: ringPerimeter(region.ring),
  };
}

export function formatRegionHoverLabel(areaMm2: number, perimeterMm: number): string {
  const safeArea = Number.isFinite(areaMm2) ? Math.max(0, areaMm2) : 0;
  const safePerim = Number.isFinite(perimeterMm) ? Math.max(0, perimeterMm) : 0;
  return `${safeArea.toFixed(1)} mm² · ${safePerim.toFixed(1)} mm`;
}

/**
 * Classifies every detected closed region in `sketch` for always-on shading:
 * - Nesting depth (odd depth = nested inner hole hatched by default; even depth = solid boss)
 * - Explicit `selectedRegionIds` overrides (clicking a nested hole promotes it to Boss!)
 * - Hover hit detection (smallest enclosing region wins so nested holes are effortlessly hovered!)
 * - Exact analytic Area (`mm²`) & Perimeter (`mm`) + degenerate/self-intersecting flag
 */
export function classifySketchRegionsForShade(
  sketch: SketchState | null,
  hoverWorld: P2 | null,
  precomputedDiagnostics?: SketchDiagnosticsReport | null,
): SketchRegionShadeEvaluation {
  if (!sketch) {
    return { regions: [], hoveredRegion: null, activeSolidIds: [], totalActiveAreaMm2: 0, hasSelfIntersection: false };
  }
  const allShapes = getSketchShapes(sketch);
  const eligible = expandSketchShapesForRegions(allShapes);
  if (eligible.length === 0) {
    return { regions: [], hoveredRegion: null, activeSolidIds: [], totalActiveAreaMm2: 0, hasSelfIntersection: false };
  }

  const rawRegions = collectSketchRegions(eligible);
  if (rawRegions.length === 0) {
    return { regions: [], hoveredRegion: null, activeSolidIds: [], totalActiveAreaMm2: 0, hasSelfIntersection: false };
  }

  const diag = precomputedDiagnostics ?? analyzeSketchDiagnostics(sketch);
  const hasSelfIntersection = diag.selfIntersections.length > 0;
  const rawIdSet = new Set(rawRegions.map(r => r.id));
  const validExplicitIds = (sketch.selectedRegionIds ?? []).filter(id => rawIdSet.has(id));
  const hasExplicitSelection = validExplicitIds.length > 0;
  const explicitSet = new Set(validExplicitIds);

  // Compute nesting depth for every region (how many strictly larger regions enclose this region's centroid)
  const depths = rawRegions.map((reg, i) => {
    let depth = 0;
    for (let j = 0; j < rawRegions.length; j++) {
      if (i === j) continue;
      const outer = rawRegions[j]!;
      if (outer.area <= reg.area + 1e-3) continue;
      if (pointInRing(reg.centroid, outer.ring)) {
        depth += 1;
      }
    }
    return depth;
  });

  // Find smallest region containing `hoverWorld` so nested holes are hovered cleanly over their parent plate
  let hoveredId: string | null = null;
  if (hoverWorld) {
    let bestArea = Infinity;
    for (const reg of rawRegions) {
      if (reg.area < bestArea && pointInRing(hoverWorld, reg.ring)) {
        bestArea = reg.area;
        hoveredId = reg.id;
      }
    }
  }

  const shaded: ShadedSketchRegion[] = rawRegions.map((reg, idx) => {
    const depth = depths[idx] ?? 0;
    const isNestedHole = depth % 2 === 1;
    const effectiveState: 'solid' | 'hole' = hasExplicitSelection
      ? (explicitSet.has(reg.id) ? 'solid' : 'hole')
      : (isNestedHole ? 'hole' : 'solid');
    const metrics = computeExactRegionMetrics(reg, eligible);
    const degenerate =
      metrics.areaMm2 < SKETCH_REGION_SHADE_DEFAULTS.degenerateAreaEpsMm2
      || diag.selfIntersections.some(si => pointInRing(si.point, reg.ring));
    return {
      id: reg.id,
      ring: reg.ring,
      centroid: reg.centroid,
      areaMm2: metrics.areaMm2,
      perimeterMm: metrics.perimeterMm,
      depth,
      isNestedHole,
      effectiveState,
      isExplicitSelection: hasExplicitSelection && explicitSet.has(reg.id),
      isHovered: reg.id === hoveredId,
      degenerate,
    };
  });

  // Sort larger outer regions first so smaller nested holes paint cleanly on top in SVG order
  shaded.sort((a, b) => b.areaMm2 - a.areaMm2);

  const activeSolids = shaded.filter(r => r.effectiveState === 'solid');
  const hoveredRegion = shaded.find(r => r.isHovered) ?? null;

  return {
    regions: shaded,
    hoveredRegion,
    activeSolidIds: activeSolids.map(r => r.id),
    totalActiveAreaMm2: activeSolids.reduce((sum, r) => sum + r.areaMm2, 0),
    hasSelfIntersection,
  };
}

/**
 * Toggles a single region between Boss (`solid`) and Hole (`hole`) in `sketch.selectedRegionIds`.
 * Seeds from the current default solid/hole classification when `selectedRegionIds` is unset,
 * so clicking a nested inner hole cleanly promotes it to a Boss while preserving the outer plate!
 */
export function toggleSketchRegionBossHole(
  sketch: SketchState,
  regionId: string,
  precomputedDiagnostics?: SketchDiagnosticsReport | null,
): RegionBossHoleToggleResult | null {
  const evalRes = classifySketchRegionsForShade(sketch, null, precomputedDiagnostics);
  const target = evalRes.regions.find(r => r.id === regionId);
  if (!target) return null;

  const nextSet = new Set(evalRes.activeSolidIds);
  if (nextSet.has(regionId) && nextSet.size <= 1) {
    // Refuse excluding the last active solid profile cleanly (zero state mutation & zero no-op Undo step — #241).
    return {
      next: sketch,
      regionId,
      mode: 'solid',
      activeCount: nextSet.size,
      totalAreaMm2: evalRes.totalActiveAreaMm2,
      refused: 'last-solid',
    };
  }

  let mode: 'solid' | 'hole';
  if (nextSet.has(regionId)) {
    nextSet.delete(regionId);
    mode = 'hole';
  } else {
    nextSet.add(regionId);
    mode = 'solid';
  }

  const nextIds = [...nextSet];
  const totalAreaMm2 = evalRes.regions
    .filter(r => nextSet.has(r.id))
    .reduce((sum, r) => sum + r.areaMm2, 0);

  return {
    next: {
      ...sketch,
      selectedRegionIds: nextIds,
    },
    regionId,
    mode,
    activeCount: nextIds.length,
    totalAreaMm2,
  };
}

export type InSketchExtrudeErrorKey =
  | 'sketch.extrudePreview.errorInvalidDepth'
  | 'sketch.extrudePreview.errorNoClosedRegion'
  | 'sketch.extrudePreview.errorResolveProfile'
  | 'sketch.extrudePreview.errorCommandUnavailable';

/**
 * Builds an atomic `StudioDoc` containing the finished sketch (preserving `selectedRegionIds`
 * via `withIds(rawShapes)` + `reconcileSelectedRegionIds`) AND the live 3D Extrude feature
 * (supporting `New / Join / Cut` and `Symmetric` direction) for both live translucent WebGPU
 * preview AND 1-click commit (`Apply Extrude`) with clean 1-step `⌘Z` Undo / `⌘⇧Z` Redo.
 */
export function buildInSketchExtrudeDoc(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  sketch: SketchState,
  params: {
    readonly depthMm: number;
    readonly op: InSketchExtrudeOp;
    readonly symmetric: boolean;
  },
): { readonly ok: true; readonly doc: StudioDoc; readonly sketchIndex: number }
 | { readonly ok: false; readonly error: string; readonly errorKey?: InSketchExtrudeErrorKey } {
  const depth = Math.abs(params.depthMm);
  if (!Number.isFinite(depth) || depth < 0.1) {
    return {
      ok: false,
      error: 'Enter a positive depth (>= 0.1 mm).',
      errorKey: 'sketch.extrudePreview.errorInvalidDepth',
    };
  }
  const rawShapes = getSketchShapes(sketch);
  const shadeEval = classifySketchRegionsForShade(sketch, null);
  if (shadeEval.regions.length === 0) {
    return {
      ok: false,
      error: 'Close at least one sketch profile region first.',
      errorKey: 'sketch.extrudePreview.errorNoClosedRegion',
    };
  }
  const shapes = withIds(rawShapes);
  const textItems = sketchShapesToTexts(shapes);
  const hasGeometry = shapes.some(x => !x.construction && x.kind !== 'bezier' && x.kind !== 'text');
  let baseProfileNode: SketchNode;
  if (!hasGeometry && textItems.length > 0) {
    baseProfileNode = { kind: 'sketch', profile: 'text', texts: textItems } as SketchNode;
  } else {
    const liveRegionIdSet = new Set(shadeEval.regions.map(r => r.id));
    const validSelectedRegionIds = (sketch.selectedRegionIds ?? []).filter(id => liveRegionIdSet.has(id));
    const reconciledRegionIds = validSelectedRegionIds.length > 0
      ? reconcileSelectedRegionIds(rawShapes, shapes, validSelectedRegionIds)
      : undefined;
    const smart = resolveSmartAutoRegionProfile(shapes, doc.parameters, {
      allowNested: true,
      selectedRegionIds: reconciledRegionIds,
    });
    if (!smart.ok) {
      return {
        ok: false,
        error: smart.error ?? 'Could not resolve closed profile from sketch.',
        ...(smart.error ? {} : { errorKey: 'sketch.extrudePreview.errorResolveProfile' as const }),
      };
    }
    baseProfileNode = textItems.length > 0
      ? ({ ...smart.node, texts: textItems } as SketchNode)
      : smart.node;
  }

  const plane = sketch.plane;
  const placedSketch: ModelNode = {
    ...baseProfileNode,
    ...(isDefaultPlane(plane)
      ? {}
      : {
          plane: {
            origin: [...plane.origin],
            normal: [...plane.normal],
            xAxis: [...plane.xAxis],
          },
        }),
    ...(sketch.base ? { on: sketch.base } : {}),
  } as SketchNode;

  const withSketchDoc = withNode(doc, placedSketch);
  const sketchIndex = withSketchDoc.nodes.length - 1;
  const sketchCtx: Ctx = {
    doc: withSketchDoc,
    bodies: [...bodies],
    selection: { bodies: [], faces: [], edges: [], sketches: [sketchIndex] },
  };

  const extrudeCmd = commands.find(c => c.id === 'extrude');
  if (!extrudeCmd?.build) {
    return {
      ok: false,
      error: 'Extrude command unavailable.',
      errorKey: 'sketch.extrudePreview.errorCommandUnavailable',
    };
  }

  const defaults = extrudeCmd.defaults?.(sketchCtx) ?? {};
  const canCutOrJoin = bodies.length > 0;
  let effectiveOp: string = params.op;
  if (params.op === 'join') {
    effectiveOp = sketch.base ? 'join' : (canCutOrJoin ? (typeof defaults.op === 'string' ? defaults.op : 'new') : 'new');
  } else if (params.op === 'cut' && !canCutOrJoin) {
    effectiveOp = 'new';
  }

  try {
    const buildValues: Record<string, string | number> = {
      ...defaults,
      h: depth,
      op: effectiveOp,
    };
    if (params.symmetric) {
      if (effectiveOp === 'cut') {
        buildValues.from = -depth * 0.5;
      } else {
        buildValues.direction = 'symmetric';
      }
    }
    const solidDoc = extrudeCmd.build(sketchCtx, buildValues);
    return { ok: true, doc: solidDoc, sketchIndex };
  } catch (err) {
    // Graceful fallback if explicit join had no overlap with existing body
    if (effectiveOp !== 'new') {
      try {
        const fallbackDoc = extrudeCmd.build(sketchCtx, {
          ...defaults,
          h: depth,
          op: 'new',
          ...(params.symmetric ? { direction: 'symmetric' } : {}),
        });
        return { ok: true, doc: fallbackDoc, sketchIndex };
      } catch {
        // Fall through to structured error
      }
    }
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
