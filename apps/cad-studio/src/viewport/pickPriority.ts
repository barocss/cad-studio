export type PickCandidateKind = 'face' | 'edge' | 'vertex' | 'sketch-curve';

export interface PickCandidate {
  readonly id: string;
  readonly kind: PickCandidateKind;
  readonly depth: number;
}

const FACE_PRIORITY_TOOLS = new Set(['draft', 'fillet', 'chamfer', 'shell', 'offset-face']);

/**
 * Selects the best pick candidate for the active tool. When a face-requiring tool
 * (such as Draft) is active, solid faces take precedence over occluding sketch curves.
 */
export function resolvePreferredPick(
  activeTool: string,
  candidates: readonly PickCandidate[],
): PickCandidate | null {
  if (candidates.length === 0) return null;
  const tool = activeTool.trim().toLowerCase();
  const preferFace = FACE_PRIORITY_TOOLS.has(tool);

  const sorted = [...candidates].sort((a, b) => {
    if (preferFace) {
      const aFace = a.kind === 'face' ? 0 : 1;
      const bFace = b.kind === 'face' ? 0 : 1;
      if (aFace !== bFace) return aFace - bFace;
    }
    return a.depth - b.depth;
  });

  return sorted[0] ?? null;
}
