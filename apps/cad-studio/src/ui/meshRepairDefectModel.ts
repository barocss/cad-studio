import type { MeshDiagnosis, MeshHole, MeshRepairReport, MeshRepairSteps } from '@barocss/cad';

export type MeshDefectCategory =
  | 'holes'
  | 'selfIntersections'
  | 'nonManifold'
  | 'inconsistent'
  | 'degenerate'
  | 'floaters';

export const MESH_DEFECT_CATEGORIES: readonly MeshDefectCategory[] = [
  'holes',
  'selfIntersections',
  'nonManifold',
  'inconsistent',
  'degenerate',
  'floaters',
];

export interface RemainingMeshDefects {
  readonly holes: number;
  readonly selfIntersections: number;
  readonly nonManifold: number;
  readonly inconsistent: number;
  readonly degenerate: number;
  readonly floaters: number;
  readonly totalRemaining: number;
  readonly totalDetected: number;
  readonly byCategory: Readonly<Record<MeshDefectCategory, number>>;
  readonly detectedByCategory: Readonly<Record<MeshDefectCategory, number>>;
}

export interface MeshDefectMarker {
  readonly id: string;
  readonly category: MeshDefectCategory;
  readonly label: string;
  readonly point: readonly [number, number, number];
  readonly repaired: boolean;
  readonly holeIndex?: number;
}

export interface ExtractMeshDefectMarkersOptions {
  readonly holeIndex?: number | null;
}

type ExtendedMeshHole = MeshHole & {
  readonly centroid?: unknown;
  readonly center?: unknown;
  readonly rim?: readonly unknown[];
};

type ExtendedMeshDiagnosis = MeshDiagnosis & {
  readonly selfIntersectionPoints?: readonly unknown[];
  readonly selfIntersectionLocations?: readonly unknown[];
  readonly nonManifoldEdgeMidpoints?: readonly unknown[];
  readonly nonManifoldAt?: readonly unknown[];
  readonly inconsistentEdgeMidpoints?: readonly unknown[];
  readonly inconsistentAt?: readonly unknown[];
  readonly degenerateAt?: readonly unknown[];
  readonly floaterAt?: readonly unknown[];
  readonly floaterCentroids?: readonly unknown[];
};

function clampNonNegative(n: number | undefined): number {
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n);
}

function toPoint3(value: unknown): readonly [number, number, number] | null {
  if (!value || typeof value !== 'object') return null;
  const arr = value as ArrayLike<unknown>;
  if (typeof arr.length !== 'number' || arr.length < 3) return null;
  const x = Number(arr[0]);
  const y = Number(arr[1]);
  const z = Number(arr[2]);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;
  return [x, y, z];
}

function resolveHolePoint(hole: ExtendedMeshHole): readonly [number, number, number] | null {
  const direct = toPoint3(hole.centre) ?? toPoint3(hole.centroid) ?? toPoint3(hole.center);
  if (direct) return direct;
  if (Array.isArray(hole.rim) && hole.rim.length > 0) {
    let sx = 0;
    let sy = 0;
    let sz = 0;
    let count = 0;
    for (const v of hole.rim) {
      const p = toPoint3(v);
      if (!p) continue;
      sx += p[0];
      sy += p[1];
      sz += p[2];
      count += 1;
    }
    if (count > 0) return [sx / count, sy / count, sz / count];
  }
  return null;
}

function resolveSkipSet(steps?: MeshRepairSteps): ReadonlySet<number> {
  if (!steps || typeof steps.fill !== 'object' || steps.fill === null) {
    return new Set();
  }
  return new Set(steps.fill.skip ?? []);
}

/**
 * Computes real-time remaining defect counts per category whenever the user toggles
 * any repair step (`degenerate`, `fins`, `orient`, `fill`, `fill.skip`, `floaters`),
 * reconciled with any checked worker `MeshRepairReport`.
 */
export function estimateRemainingMeshDefects(
  diagnosis: MeshDiagnosis,
  steps: MeshRepairSteps,
  report?: MeshRepairReport | null,
): RemainingMeshDefects {
  const detectedHoles = diagnosis.holes.length;
  const detectedSelfIntersections = clampNonNegative(diagnosis.selfIntersections);
  const detectedNonManifold = clampNonNegative(diagnosis.nonManifoldEdges);
  const detectedInconsistent = clampNonNegative(diagnosis.inconsistentEdges);
  const detectedDegenerate = clampNonNegative(diagnosis.degenerate) + clampNonNegative(diagnosis.duplicates);
  const detectedFloaters = clampNonNegative(diagnosis.floaters);

  const detectedByCategory: Record<MeshDefectCategory, number> = {
    holes: detectedHoles,
    selfIntersections: detectedSelfIntersections,
    nonManifold: detectedNonManifold,
    inconsistent: detectedInconsistent,
    degenerate: detectedDegenerate,
    floaters: detectedFloaters,
  };
  const totalDetected =
    detectedHoles +
    detectedSelfIntersections +
    detectedNonManifold +
    detectedInconsistent +
    detectedDegenerate +
    detectedFloaters;

  const fillDisabled = steps.fill === false;
  const skipSet = resolveSkipSet(steps);
  const skippedHoles = fillDisabled
    ? detectedHoles
    : diagnosis.holes.reduce((count, h) => (skipSet.has(h.index) ? count + 1 : count), 0);
  const holes = report ? Math.max(skippedHoles, clampNonNegative(report.holesLeft)) : skippedHoles;

  // Self-intersections are never auto-repaired by mesh repair steps.
  const selfIntersections = report
    ? clampNonNegative(report.selfIntersections)
    : detectedSelfIntersections;

  const nonManifold = steps.fins === false
    ? (report ? Math.max(detectedNonManifold, clampNonNegative(report.nonManifoldEdgesLeft)) : detectedNonManifold)
    : (report ? clampNonNegative(report.nonManifoldEdgesLeft) : 0);

  const inconsistent = steps.orient === false ? detectedInconsistent : 0;
  const degenerate = steps.degenerate === false ? detectedDegenerate : 0;
  const floaters = steps.floaters === false ? detectedFloaters : 0;

  const byCategory: Record<MeshDefectCategory, number> = {
    holes,
    selfIntersections,
    nonManifold,
    inconsistent,
    degenerate,
    floaters,
  };
  const totalRemaining =
    holes +
    selfIntersections +
    nonManifold +
    inconsistent +
    degenerate +
    floaters;

  return {
    holes,
    selfIntersections,
    nonManifold,
    inconsistent,
    degenerate,
    floaters,
    totalRemaining,
    totalDetected,
    byCategory,
    detectedByCategory,
  };
}

function collectExtraPoints(lists: readonly (readonly unknown[] | undefined)[]): readonly (readonly [number, number, number])[] {
  const points: (readonly [number, number, number])[] = [];
  for (const list of lists) {
    if (!list) continue;
    for (const item of list) {
      const p = toPoint3(item);
      if (p) points.push(p);
    }
    if (points.length > 0) break;
  }
  return points;
}

/**
 * Extracts 3D defect marker coordinates for the selected defect category (or specific hole)
 * from `MeshDiagnosis`, tagged with whether current repair steps will resolve each defect.
 */
export function extractMeshDefectMarkers(
  diagnosis: MeshDiagnosis,
  activeCategory: MeshDefectCategory | null,
  steps?: MeshRepairSteps,
  report?: MeshRepairReport | null,
  options?: ExtractMeshDefectMarkersOptions,
): readonly MeshDefectMarker[] {
  const effectiveCategory: MeshDefectCategory | null =
    activeCategory ?? (options?.holeIndex != null ? 'holes' : null);
  if (!effectiveCategory) return [];

  const ext = diagnosis as ExtendedMeshDiagnosis;

  if (effectiveCategory === 'holes') {
    const fillEnabled = steps ? steps.fill !== false : false;
    const skipSet = resolveSkipSet(steps);
    const markers: MeshDefectMarker[] = [];
    for (const rawHole of diagnosis.holes) {
      const hole = rawHole as ExtendedMeshHole;
      if (options?.holeIndex != null && hole.index !== options.holeIndex) continue;
      const point = resolveHolePoint(hole);
      if (!point) continue;
      const isSkipped = !fillEnabled || skipSet.has(hole.index);
      const reportLeftUnfilled = Boolean(report && report.holesLeft > 0 && report.holesFilled === 0);
      const repaired = Boolean(steps) && !isSkipped && !reportLeftUnfilled;
      markers.push({
        id: `hole-${hole.index}`,
        category: 'holes',
        label: `#${hole.index + 1}`,
        point,
        repaired,
        holeIndex: hole.index,
      });
    }
    return markers;
  }

  if (effectiveCategory === 'selfIntersections') {
    const points = collectExtraPoints([
      diagnosis.selfIntersectionAt,
      ext.selfIntersectionPoints,
      ext.selfIntersectionLocations,
    ]);
    return points.map((point, index) => ({
      id: `self-intersection-${index}`,
      category: 'selfIntersections',
      label: `#${index + 1}`,
      point,
      repaired: false,
    }));
  }

  if (effectiveCategory === 'nonManifold') {
    const points = collectExtraPoints([ext.nonManifoldEdgeMidpoints, ext.nonManifoldAt]);
    const repaired = Boolean(steps) && steps?.fins !== false && !(report && report.nonManifoldEdgesLeft > 0);
    return points.map((point, index) => ({
      id: `non-manifold-${index}`,
      category: 'nonManifold',
      label: `#${index + 1}`,
      point,
      repaired,
    }));
  }

  if (effectiveCategory === 'inconsistent') {
    const points = collectExtraPoints([ext.inconsistentEdgeMidpoints, ext.inconsistentAt]);
    const repaired = Boolean(steps) && steps?.orient !== false;
    return points.map((point, index) => ({
      id: `inconsistent-${index}`,
      category: 'inconsistent',
      label: `#${index + 1}`,
      point,
      repaired,
    }));
  }

  if (effectiveCategory === 'degenerate') {
    const points = collectExtraPoints([ext.degenerateAt]);
    const repaired = Boolean(steps) && steps?.degenerate !== false;
    return points.map((point, index) => ({
      id: `degenerate-${index}`,
      category: 'degenerate',
      label: `#${index + 1}`,
      point,
      repaired,
    }));
  }

  const floaterPoints = collectExtraPoints([ext.floaterAt, ext.floaterCentroids]);
  const floatersRepaired = Boolean(steps) && steps?.floaters !== false;
  return floaterPoints.map((point, index) => ({
    id: `floater-${index}`,
    category: 'floaters',
    label: `#${index + 1}`,
    point,
    repaired: floatersRepaired,
  }));
}
