export const CANONICAL_MATE_KINDS = [
  'fastened',
  'revolute',
  'prismatic',
  'cylindrical',
  'planar',
  'ball',
  'parallel',
  'perpendicular',
  'tangent',
  'concentric',
  'coincident',
  'distance',
  'angle',
  'slot',
  'path',
  'lock',
] as const;

export type CanonicalMateKind = (typeof CANONICAL_MATE_KINDS)[number];

export function normalizeGroundingPartId(partId: string): string {
  const trimmed = partId.trim();
  if (trimmed === 'root' || trimmed === 'base') {
    return 'base';
  }
  return trimmed;
}

export function adaptMateLosslessly(mate: {
  id: string;
  kind: string;
  partA: string;
  partB: string;
}): {
  id: string;
  kind: CanonicalMateKind | null;
  partA: string;
  partB: string;
  supported: boolean;
} {
  const lower = mate.kind.trim().toLowerCase();
  const isKnown = (CANONICAL_MATE_KINDS as readonly string[]).includes(lower);
  return {
    id: mate.id,
    kind: isKnown ? (lower as CanonicalMateKind) : null,
    partA: normalizeGroundingPartId(mate.partA),
    partB: normalizeGroundingPartId(mate.partB),
    supported: isKnown,
  };
}
