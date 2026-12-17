export interface LibraryPartPayload {
  readonly id: string;
  readonly name: string;
  readonly position?: readonly [number, number, number];
}

export interface PlacedPartRecord {
  readonly kind: 'instance';
  readonly instanceId: string;
  readonly partId: string;
  readonly name: string;
  readonly position: readonly [number, number, number];
  readonly rotation: readonly [number, number, number];
}

export interface MateEntryEligibility {
  readonly canEnter: boolean;
  readonly placedCount: number;
  readonly reason?: 'NO_PLACED_INSTANCES';
}

/**
 * Converts a library part insertion into a mate-ready placed instance record
 * rather than inserting an un-mateable standalone body.
 */
export function createLibraryPartInstance(
  payload: LibraryPartPayload,
  nextInstanceId: string,
): PlacedPartRecord {
  const pos = payload.position ?? [0, 0, 0];
  return {
    kind: 'instance',
    instanceId: nextInstanceId,
    partId: payload.id,
    name: payload.name,
    position: [pos[0], pos[1], pos[2]],
    rotation: [0, 0, 0],
  };
}

/**
 * Checks whether the assembly has at least one placed part instance so mate creation can start.
 */
export function canEnterMateCreation(records: readonly { readonly kind: string }[]): MateEntryEligibility {
  const placedCount = records.filter(r => r.kind === 'instance').length;
  if (placedCount === 0) {
    return { canEnter: false, placedCount: 0, reason: 'NO_PLACED_INSTANCES' };
  }
  return { canEnter: true, placedCount };
}
