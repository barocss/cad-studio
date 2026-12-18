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
  readonly messageKey: 'library.insert.noPlacedInstances' | 'library.insert.placedReady';
}

/**
 * Converts a library part insertion into a mate-ready placed instance record
 * rather than inserting an un-mateable standalone body.
 * Rejects empty identifiers/names and non-finite coordinates.
 */
export function createLibraryPartInstance(
  payload: LibraryPartPayload,
  nextInstanceId: string,
): PlacedPartRecord {
  const partId = payload.id.trim();
  const name = payload.name.trim();
  const instanceId = nextInstanceId.trim();
  if (!partId) throw new RangeError('Library part id must be a non-empty string.');
  if (!name) throw new RangeError('Library part name must be a non-empty string.');
  if (!instanceId) throw new RangeError('nextInstanceId must be a non-empty string.');

  const pos = payload.position ?? [0, 0, 0];
  if (!Number.isFinite(pos[0]) || !Number.isFinite(pos[1]) || !Number.isFinite(pos[2])) {
    throw new RangeError('Library part position coordinates must be finite numbers.');
  }

  return {
    kind: 'instance',
    instanceId,
    partId,
    name,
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
    return {
      canEnter: false,
      placedCount: 0,
      reason: 'NO_PLACED_INSTANCES',
      messageKey: 'library.insert.noPlacedInstances',
    };
  }
  return {
    canEnter: true,
    placedCount,
    messageKey: 'library.insert.placedReady',
  };
}
