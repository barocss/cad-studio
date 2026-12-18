export interface RemapFaceCandidate {
  faceId: string;
  label: string;
  score: number;
}

export function selectTopThreeRemapCandidates(
  candidates: readonly RemapFaceCandidate[],
): RemapFaceCandidate[] {
  return [...candidates]
    .filter((c) => Number.isFinite(c.score) && c.score > 0)
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.faceId.localeCompare(b.faceId)))
    .slice(0, 3);
}
