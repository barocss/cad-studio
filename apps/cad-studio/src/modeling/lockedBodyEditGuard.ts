export type BodyMutationCommand =
  | 'delete'
  | 'hole'
  | 'extrude'
  | 'fillet'
  | 'chamfer'
  | 'draft'
  | 'move'
  | 'scale'
  | 'rotate';

export type LockedBodyCheckResult =
  | { allowed: true }
  | {
      allowed: false;
      code: 'BODY_LOCKED';
      blockedBodyIds: string[];
      hintKey: 'tree.unlockBeforeEdit';
    };

export function checkBodyMutationAllowed(
  command: BodyMutationCommand,
  targetBodyIds: readonly string[],
  lockedBodyIds: ReadonlySet<string>,
): LockedBodyCheckResult {
  const blocked = Array.from(
    new Set(targetBodyIds.filter((id) => lockedBodyIds.has(id))),
  );

  if (blocked.length > 0 && command.length > 0) {
    return {
      allowed: false,
      code: 'BODY_LOCKED',
      blockedBodyIds: blocked,
      hintKey: 'tree.unlockBeforeEdit',
    };
  }

  return { allowed: true };
}
