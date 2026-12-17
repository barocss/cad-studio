export interface BoundingBox3D {
  min: [number, number, number];
  max: [number, number, number];
}

export interface InterferencePairInput {
  pairId: string;
  exactState: 'clear' | 'interference' | 'pending' | 'error';
  exactVolumeMm3?: number | null;
  boxA: BoundingBox3D;
  boxB: BoundingBox3D;
}

export interface InterferenceVerdict {
  pairId: string;
  status: 'clear' | 'interference' | 'error';
  source: 'exact' | 'aabb-fallback';
  volumeMm3: number;
}

function computeAabbOverlapVolume(a: BoundingBox3D, b: BoundingBox3D): number {
  const ox = Math.max(0, Math.min(a.max[0], b.max[0]) - Math.max(a.min[0], b.min[0]));
  const oy = Math.max(0, Math.min(a.max[1], b.max[1]) - Math.max(a.min[1], b.min[1]));
  const oz = Math.max(0, Math.min(a.max[2], b.max[2]) - Math.max(a.min[2], b.min[2]));
  return ox * oy * oz;
}

export function resolveInterferenceVerdict(
  input: InterferencePairInput,
): InterferenceVerdict {
  if (input.exactState === 'clear') {
    return { pairId: input.pairId, status: 'clear', source: 'exact', volumeMm3: 0 };
  }
  if (input.exactState === 'interference') {
    return {
      pairId: input.pairId,
      status: 'interference',
      source: 'exact',
      volumeMm3: Math.max(0, Number.isFinite(input.exactVolumeMm3) ? input.exactVolumeMm3! : 0),
    };
  }

  const overlap = computeAabbOverlapVolume(input.boxA, input.boxB);
  if (overlap > 1e-6) {
    return {
      pairId: input.pairId,
      status: 'interference',
      source: 'aabb-fallback',
      volumeMm3: overlap,
    };
  }

  return {
    pairId: input.pairId,
    status: input.exactState === 'error' ? 'error' : 'clear',
    source: 'aabb-fallback',
    volumeMm3: 0,
  };
}
