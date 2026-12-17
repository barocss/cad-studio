export interface HoleTargetPoint {
  holeId: string;
  position: readonly [number, number, number];
}

export interface FastenerPlacement {
  id: string;
  holeId: string;
  fastenerPartId: string;
  position: [number, number, number];
}

export function planReplicatedFasteners(
  fastenerPartId: string,
  holes: readonly HoleTargetPoint[],
): FastenerPlacement[] {
  return holes.map((hole, idx) => ({
    id: `fastener-${idx + 1}-${hole.holeId}`,
    holeId: hole.holeId,
    fastenerPartId,
    position: [hole.position[0], hole.position[1], hole.position[2]],
  }));
}

export function applyDisplayStateImmediate<T extends { id: string }>(
  states: readonly T[],
  targetId: string,
): T | null {
  return states.find((state) => state.id === targetId) ?? null;
}
