export interface DrawingPartScopeCandidate {
  id: string;
  bodyCount: number;
}

export type ResolvedDrawingScope =
  | { kind: 'part'; partId: string }
  | { kind: 'assembly' }
  | { kind: 'empty' };

export function resolveDrawingInitialScope(
  defaultPartId: string | null,
  parts: readonly DrawingPartScopeCandidate[],
): ResolvedDrawingScope {
  const defaultPart = parts.find((p) => p.id === defaultPartId && p.bodyCount > 0);
  if (defaultPart) {
    return { kind: 'part', partId: defaultPart.id };
  }
  const nonEmptyParts = parts.filter((p) => p.bodyCount > 0);
  if (nonEmptyParts.length > 1) {
    return { kind: 'assembly' };
  }
  if (nonEmptyParts.length === 1) {
    return { kind: 'part', partId: nonEmptyParts[0].id };
  }
  return { kind: 'empty' };
}
