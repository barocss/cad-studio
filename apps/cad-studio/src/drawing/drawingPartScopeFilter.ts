export type DrawingTargetScope = 'part' | 'assembly';

export interface DrawingCandidateBody {
  id: string;
  partId: string;
  kind: 'solid' | 'subd' | 'mesh' | 'surface';
  visible?: boolean;
}

export interface FilteredDrawingBodies {
  scope: DrawingTargetScope;
  bodies: DrawingCandidateBody[];
  excludedCount: number;
}

export function filterBodiesForDrawingScope(
  bodies: readonly DrawingCandidateBody[],
  scope: DrawingTargetScope,
  activePartId: string | null | undefined,
): FilteredDrawingBodies {
  const visibleBodies = bodies.filter((b) => b.visible !== false);

  if (scope === 'assembly') {
    return {
      scope,
      bodies: visibleBodies,
      excludedCount: bodies.length - visibleBodies.length,
    };
  }

  const targetPartId =
    typeof activePartId === 'string' && activePartId.trim().length > 0
      ? activePartId.trim()
      : visibleBodies.find((b) => b.kind === 'solid')?.partId ??
        visibleBodies[0]?.partId ??
        null;

  if (!targetPartId) {
    return {
      scope,
      bodies: [],
      excludedCount: bodies.length,
    };
  }

  const matched = visibleBodies.filter((b) => b.partId === targetPartId);
  return {
    scope,
    bodies: matched,
    excludedCount: bodies.length - matched.length,
  };
}
