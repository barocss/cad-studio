export type ViewCubeFace = 'TOP' | 'BOTTOM' | 'FRONT' | 'BACK' | 'LEFT' | 'RIGHT';

export interface CanonicalCameraBasis {
  direction: [number, number, number];
  up: [number, number, number];
}

const CANONICAL_BASIS: Record<ViewCubeFace, CanonicalCameraBasis> = {
  TOP: { direction: [0, 0, -1], up: [0, 1, 0] },
  BOTTOM: { direction: [0, 0, 1], up: [0, -1, 0] },
  FRONT: { direction: [0, 1, 0], up: [0, 0, 1] },
  BACK: { direction: [0, -1, 0], up: [0, 0, 1] },
  LEFT: { direction: [1, 0, 0], up: [0, 0, 1] },
  RIGHT: { direction: [-1, 0, 0], up: [0, 0, 1] },
};

export function getCanonicalViewCubeBasis(face: ViewCubeFace): CanonicalCameraBasis {
  const basis = CANONICAL_BASIS[face];
  return {
    direction: [...basis.direction],
    up: [...basis.up],
  };
}
