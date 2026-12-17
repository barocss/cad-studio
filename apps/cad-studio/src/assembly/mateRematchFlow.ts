export type RematchConfidenceTier = 'high' | 'medium' | 'low';

export const AUTO_REMATCH_CONFIDENCE_THRESHOLD = 0.85;

export interface MateRematchCandidate {
  readonly faceId: string;
  readonly label: string;
  /** Confidence score in `[0, 1]`. */
  readonly confidence: number;
  readonly reason: string;
}

export interface BrokenMateDiagnostic {
  readonly mateId: string;
  readonly side: 'a' | 'b';
  readonly partId: string;
  readonly missingFaceId: string;
  readonly candidates: readonly MateRematchCandidate[];
}

export interface RankedMateRematchCandidate extends MateRematchCandidate {
  readonly tier: RematchConfidenceTier;
  readonly autoApplyEligible: boolean;
}

export function classifyRematchConfidence(confidence: number): RematchConfidenceTier {
  if (confidence >= AUTO_REMATCH_CONFIDENCE_THRESHOLD) return 'high';
  if (confidence >= 0.5) return 'medium';
  return 'low';
}

/** Sorts rematch candidates by descending confidence and annotates tier + auto-apply eligibility. */
export function rankMateRematchCandidates(
  candidates: readonly MateRematchCandidate[],
): RankedMateRematchCandidate[] {
  return [...candidates]
    .map(c => {
      const clamped = Math.max(0, Math.min(1, Number.isFinite(c.confidence) ? c.confidence : 0));
      return {
        ...c,
        confidence: clamped,
        tier: classifyRematchConfidence(clamped),
        autoApplyEligible: clamped >= AUTO_REMATCH_CONFIDENCE_THRESHOLD,
      };
    })
    .sort((a, b) => b.confidence - a.confidence);
}

/** Applies a confirmed rematch candidate face ID onto the broken side of a mate record. */
export function applyMateRematch<
  T extends { readonly id: string; readonly a: { readonly part: string; readonly face: string }; readonly b: { readonly part: string; readonly face: string } },
>(
  mate: T,
  side: 'a' | 'b',
  nextFaceId: string,
): T {
  const trimmed = nextFaceId.trim();
  if (!trimmed) return mate;
  if (side === 'a') {
    return { ...mate, a: { ...mate.a, face: trimmed } };
  }
  return { ...mate, b: { ...mate.b, face: trimmed } };
}
