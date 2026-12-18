export interface MateConflictEntry {
  readonly mateId: string;
  readonly reason: string;
}

export interface MateRefusalSummary {
  readonly candidateMateId: string;
  readonly conflicts: readonly MateConflictEntry[];
  readonly hasSelfConflictFiltered: boolean;
  readonly messageKey: 'mate.conflict.existingConflicts' | 'mate.conflict.noExistingConflict';
  readonly messageVars: { readonly details?: string; readonly candidateMateId: string };
  readonly message: string;
}

/**
 * Removes phantom self-references from mate conflict diagnostics so creating or editing
 * a mate only cites existing mates that actually exist in the assembly.
 */
export function filterExistingMateConflicts(
  candidateMateId: string,
  existingMateIds: readonly string[],
  rawConflicts: readonly MateConflictEntry[],
): MateRefusalSummary {
  const existingSet = new Set(existingMateIds);
  let hasSelfConflictFiltered = false;
  const conflicts: MateConflictEntry[] = [];

  for (const entry of rawConflicts) {
    if (entry.mateId === candidateMateId || !existingSet.has(entry.mateId)) {
      hasSelfConflictFiltered = true;
      continue;
    }
    conflicts.push(entry);
  }

  const details = conflicts.map(c => `${c.mateId}: ${c.reason}`).join('; ');
  const messageKey =
    conflicts.length > 0
      ? 'mate.conflict.existingConflicts'
      : 'mate.conflict.noExistingConflict';
  const message =
    conflicts.length > 0
      ? `Conflicts with ${details}`
      : 'No existing conflicting mate found; re-evaluate face alignment.';

  return {
    candidateMateId,
    conflicts,
    hasSelfConflictFiltered,
    messageKey,
    messageVars: conflicts.length > 0 ? { candidateMateId, details } : { candidateMateId },
    message,
  };
}
