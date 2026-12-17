export type ChainDirection = '+X' | '-X' | '+Y' | '-Y' | '+Z' | '-Z';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ChainSegment {
  id: string;
  direction: ChainDirection;
  length: number;
  start: Vec3;
  end: Vec3;
  elbowAfter: boolean;
}

export interface ChainSessionState {
  active: boolean;
  profileId: string;
  nominalSize: string;
  origin: Vec3;
  segments: ChainSegment[];
  editingSegmentId: string | null;
  previewLength: number | null;
}

const DIRECTION_VECTORS: Record<ChainDirection, Vec3> = {
  '+X': { x: 1, y: 0, z: 0 },
  '-X': { x: -1, y: 0, z: 0 },
  '+Y': { x: 0, y: 1, z: 0 },
  '-Y': { x: 0, y: -1, z: 0 },
  '+Z': { x: 0, y: 0, z: 1 },
  '-Z': { x: 0, y: 0, z: -1 },
};

function stepPoint(origin: Vec3, direction: ChainDirection, length: number): Vec3 {
  const dir = DIRECTION_VECTORS[direction];
  return {
    x: origin.x + dir.x * length,
    y: origin.y + dir.y * length,
    z: origin.z + dir.z * length,
  };
}

function recomputeSegments(origin: Vec3, specs: Array<{ id: string; direction: ChainDirection; length: number }>): ChainSegment[] {
  const result: ChainSegment[] = [];
  let cursor = { ...origin };
  for (let i = 0; i < specs.length; i += 1) {
    const spec = specs[i];
    const start = { ...cursor };
    const end = stepPoint(start, spec.direction, spec.length);
    const next = specs[i + 1];
    const elbowAfter = next !== undefined && next.direction !== spec.direction;
    result.push({
      id: spec.id,
      direction: spec.direction,
      length: spec.length,
      start,
      end,
      elbowAfter,
    });
    cursor = end;
  }
  return result;
}

export function createChainSession(options: {
  profileId: string;
  nominalSize: string;
  origin?: Vec3;
}): ChainSessionState {
  return {
    active: true,
    profileId: options.profileId,
    nominalSize: options.nominalSize,
    origin: options.origin ? { ...options.origin } : { x: 0, y: 0, z: 0 },
    segments: [],
    editingSegmentId: null,
    previewLength: null,
  };
}

export function appendChainSegment(
  state: ChainSessionState,
  direction: ChainDirection,
  length: number,
): ChainSessionState {
  if (!state.active || !Number.isFinite(length) || length <= 0) {
    return state;
  }
  const id = `seg-${state.segments.length + 1}`;
  const specs = [
    ...state.segments.map((seg) => ({ id: seg.id, direction: seg.direction, length: seg.length })),
    { id, direction, length },
  ];
  return {
    ...state,
    segments: recomputeSegments(state.origin, specs),
  };
}

export function previewChainSegmentLength(
  state: ChainSessionState,
  segmentId: string,
  nextLength: number,
): { segments: ChainSegment[]; state: ChainSessionState } {
  if (!Number.isFinite(nextLength) || nextLength <= 0) {
    return { segments: state.segments, state };
  }
  const exists = state.segments.some((seg) => seg.id === segmentId);
  if (!exists) {
    return { segments: state.segments, state };
  }
  const specs = state.segments.map((seg) => ({
    id: seg.id,
    direction: seg.direction,
    length: seg.id === segmentId ? nextLength : seg.length,
  }));
  const previewSegments = recomputeSegments(state.origin, specs);
  return {
    segments: previewSegments,
    state: {
      ...state,
      editingSegmentId: segmentId,
      previewLength: nextLength,
    },
  };
}

export function commitChainSegmentLength(
  state: ChainSessionState,
  segmentId: string,
  nextLength: number,
): ChainSessionState {
  if (!Number.isFinite(nextLength) || nextLength <= 0) {
    return {
      ...state,
      editingSegmentId: null,
      previewLength: null,
    };
  }
  const exists = state.segments.some((seg) => seg.id === segmentId);
  if (!exists) {
    return state;
  }
  const specs = state.segments.map((seg) => ({
    id: seg.id,
    direction: seg.direction,
    length: seg.id === segmentId ? nextLength : seg.length,
  }));
  return {
    ...state,
    segments: recomputeSegments(state.origin, specs),
    editingSegmentId: null,
    previewLength: null,
  };
}

export function handleChainSessionKey(
  state: ChainSessionState,
  key: string,
  pending?: { direction: ChainDirection; length: number },
): ChainSessionState {
  if (key === 'Escape') {
    return {
      ...state,
      active: false,
      editingSegmentId: null,
      previewLength: null,
    };
  }
  if (key === 'Enter' && state.active) {
    if (state.editingSegmentId && state.previewLength !== null) {
      return commitChainSegmentLength(state, state.editingSegmentId, state.previewLength);
    }
    if (pending) {
      return appendChainSegment(state, pending.direction, pending.length);
    }
  }
  return state;
}

export function countChainElbows(state: ChainSessionState): number {
  return state.segments.filter((seg) => seg.elbowAfter).length;
}
