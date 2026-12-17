export type KernelSurfaceType =
  | 'Plane'
  | 'Cylinder'
  | 'Cone'
  | 'Sphere'
  | 'Torus'
  | 'BSpline'
  | 'Revolved'
  | 'Sweep';

export interface SectionPlaneSpec {
  id: string;
  normal: [number, number, number];
  offsetMm: number;
  visible: boolean;
  flipped: boolean;
  hatchAngleDeg: number;
}

export interface SavedSectionSet {
  id: string;
  name: string;
  planes: SectionPlaneSpec[];
}

export const MAX_SECTION_PLANES = 6;
const HATCH_ANGLES_DEG = [45, 135, 30, 60, 120, 150];

const SURFACE_TYPE_COLORS: Record<KernelSurfaceType, string> = {
  Plane: '#9ca3af',
  Cylinder: '#3b82f6',
  Cone: '#14b8a6',
  Sphere: '#22c55e',
  Torus: '#f59e0b',
  BSpline: '#ef4444',
  Revolved: '#8b5cf6',
  Sweep: '#ec4899',
};

export function getSurfaceTypeColor(type: KernelSurfaceType): string {
  return SURFACE_TYPE_COLORS[type];
}

export function buildSurfaceTypeLegend(
  presentTypes: KernelSurfaceType[],
): Array<{ type: KernelSurfaceType; color: string }> {
  const unique = Array.from(new Set(presentTypes));
  return unique.map((type) => ({
    type,
    color: SURFACE_TYPE_COLORS[type],
  }));
}

export function addSectionPlane(
  planes: SectionPlaneSpec[],
  input: { id: string; normal: [number, number, number]; offsetMm: number },
): { planes: SectionPlaneSpec[]; added: boolean; recordsGeometryUndo: false } {
  if (planes.length >= MAX_SECTION_PLANES) {
    return { planes, added: false, recordsGeometryUndo: false };
  }
  const hatchAngleDeg = HATCH_ANGLES_DEG[planes.length % HATCH_ANGLES_DEG.length];
  return {
    planes: [
      ...planes,
      {
        id: input.id,
        normal: [...input.normal] as [number, number, number],
        offsetMm: input.offsetMm,
        visible: true,
        flipped: false,
        hatchAngleDeg,
      },
    ],
    added: true,
    recordsGeometryUndo: false,
  };
}

export function flipSectionPlane(planes: SectionPlaneSpec[], planeId: string): SectionPlaneSpec[] {
  return planes.map((plane) =>
    plane.id === planeId
      ? {
          ...plane,
          flipped: !plane.flipped,
          normal: [-plane.normal[0], -plane.normal[1], -plane.normal[2]] as [number, number, number],
        }
      : plane,
  );
}

export function serializeSavedSectionSets(sets: SavedSectionSet[]): string {
  return JSON.stringify(sets);
}

export function deserializeSavedSectionSets(raw: string | null | undefined): SavedSectionSet[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .filter((entry): entry is SavedSectionSet => Boolean(entry && typeof entry.id === 'string' && Array.isArray(entry.planes)))
      .map((entry) => ({
        id: entry.id,
        name: typeof entry.name === 'string' ? entry.name : entry.id,
        planes: entry.planes.slice(0, MAX_SECTION_PLANES),
      }));
  } catch {
    return [];
  }
}
