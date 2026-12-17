import type { DrawingDatumTarget } from '@barocss/cad-model/drawing/datumTargets';

/** Reserve identities from every sheet, including held legacy targets. New targets keep the existing A-series policy. */
export function nextDatumTargetIdentity(all: readonly DrawingDatumTarget[] = []): { id: string; letter: string; number: number } | null {
  if (all.length >= 200) return null;
  let number = 1;
  while (all.some(t => t.letter === 'A' && t.number === number)) number++;
  if (number > 99) return null;
  const ids = new Set(all.map(t => t.id));
  let id = 'target-1', k = 2;
  while (ids.has(id)) id = `target-${k++}`;
  return { id, letter: 'A', number };
}

/** Uppercased datum-target tag strings (e.g. `A1`, `A2`) reserved by datum targets on the sheet. */
export function datumTargetTagSet(targets: readonly Pick<DrawingDatumTarget, 'letter' | 'number'>[] = []): Set<string> {
  return new Set(targets.map(t => `${t.letter}${t.number}`.toUpperCase()));
}

/** Returns hole-table tags that collide with datum-target identities (case-insensitive). */
export function holeTableDatumTagCollisions(
  holeTableTags: readonly string[],
  targets: readonly Pick<DrawingDatumTarget, 'letter' | 'number'>[] = [],
): string[] {
  const reserved = datumTargetTagSet(targets);
  if (!reserved.size) return [];
  const collisions: string[] = [];
  const seen = new Set<string>();
  for (const raw of holeTableTags) {
    const key = raw.trim().toUpperCase();
    if (key && reserved.has(key) && !seen.has(key)) {
      seen.add(key);
      collisions.push(raw.trim());
    }
  }
  return collisions;
}

/**
 * Allocates the next hole-table tag outside the datum-target namespace.
 * Defaults to `H1, H2, ...` when datum targets exist (avoiding `A1` collisions) and otherwise skips reserved tags.
 */
export function nextNonCollidingHoleTableTag(
  existingTags: readonly string[] = [],
  targets: readonly Pick<DrawingDatumTarget, 'letter' | 'number'>[] = [],
): string {
  const used = new Set(existingTags.map(t => t.trim().toUpperCase()));
  const reserved = datumTargetTagSet(targets);
  const prefix = reserved.size > 0 ? 'H' : 'A';
  for (let i = 1; i <= 999; i++) {
    const candidate = `${prefix}${i}`;
    if (!used.has(candidate) && !reserved.has(candidate)) return candidate;
  }
  return `${prefix}${existingTags.length + 1}`;
}
