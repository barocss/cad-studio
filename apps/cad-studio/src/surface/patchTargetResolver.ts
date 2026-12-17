export interface PatchSelectionInput {
  readonly closedEdgeLoopIds: readonly string[];
  readonly selectedFaceIds: readonly string[];
}

export interface PatchTargetResolution {
  readonly canStart: boolean;
  readonly mode: 'edge-loop' | 'face-boundary' | 'none';
  readonly targetIds: readonly string[];
}

/**
 * Resolves valid entry targets for the Surface Patch command, supporting either a
 * closed boundary loop (2+ edges) or a selected face so behavior matches UI guidance.
 */
export function resolvePatchTarget(input: PatchSelectionInput): PatchTargetResolution {
  const edges = input.closedEdgeLoopIds.map(id => id.trim()).filter(id => id.length > 0);
  if (edges.length >= 2) {
    return { canStart: true, mode: 'edge-loop', targetIds: edges };
  }

  const faces = input.selectedFaceIds.map(id => id.trim()).filter(id => id.length > 0);
  if (faces.length >= 1) {
    return { canStart: true, mode: 'face-boundary', targetIds: faces };
  }

  return { canStart: false, mode: 'none', targetIds: [] };
}
