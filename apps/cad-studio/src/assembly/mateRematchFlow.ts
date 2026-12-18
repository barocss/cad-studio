import { selectTopThreeRemapCandidates } from './mateRemapCandidates';

export type RematchConfidenceTier = 'high' | 'medium' | 'low';

export const AUTO_REMATCH_CONFIDENCE_THRESHOLD = 0.85;

const CYLINDER_MATE_KINDS = new Set(['concentric', 'cylindrical', 'gear', 'screw']);
const PLANAR_MATE_KINDS = new Set(['coincident', 'distance', 'angle', 'fastened']);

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

export interface MateLike {
  readonly id: string;
  readonly kind: string;
  readonly a: { readonly part: string; readonly face: string };
  readonly b: { readonly part: string; readonly face: string };
}

export interface FaceInfoLike {
  readonly kind?: string;
}

export interface RematchReasonLabels {
  readonly sameName: string;
  readonly sideMatch: string;
  readonly compatibleGeometry: string;
  readonly availableFace: string;
}

function faceTail(faceId: string): string {
  return faceId.split('|')[0]?.split('.').pop() ?? faceId;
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

/**
 * Inspects assembly mates against live face tables and builds ranked rematch diagnostics
 * for any mate reference whose face ID is missing from its part's current face table.
 */
export function buildBrokenMateDiagnostics(
  mates: readonly MateLike[],
  tableFor: (partId: string) => Readonly<Record<string, FaceInfoLike | undefined>> | undefined,
  options: {
    readonly labelOf: (faceId: string, table: Readonly<Record<string, FaceInfoLike | undefined>>) => string;
    readonly reasons: RematchReasonLabels;
    readonly maxCandidates?: number;
  },
): BrokenMateDiagnostic[] {
  const maxCandidates = options.maxCandidates ?? 5;
  const diagnostics: BrokenMateDiagnostic[] = [];

  for (const mate of mates) {
    for (const side of ['a', 'b'] as const) {
      const ref = mate[side];
      if (!ref.face) continue;
      const table = tableFor(ref.part);
      if (!table || Object.hasOwn(table, ref.face)) continue;

      const missingTail = faceTail(ref.face);
      const missingIsSide = /^side/i.test(missingTail);
      const rawCandidates: MateRematchCandidate[] = [];

      for (const [faceId, info] of Object.entries(table)) {
        if (!info) continue;
        const candidateTail = faceTail(faceId);
        let confidence = 0.35;
        let reason = options.reasons.availableFace;

        if (candidateTail === missingTail) {
          confidence = 0.9;
          reason = options.reasons.sameName;
        } else if (missingIsSide && /^side/i.test(candidateTail)) {
          confidence = 0.68;
          reason = options.reasons.sideMatch;
        } else if (CYLINDER_MATE_KINDS.has(mate.kind) && info.kind === 'cylinder') {
          confidence = 0.72;
          reason = options.reasons.compatibleGeometry;
        } else if (PLANAR_MATE_KINDS.has(mate.kind) && (info.kind === 'plane' || faceId.startsWith('origin:'))) {
          confidence = 0.62;
          reason = options.reasons.compatibleGeometry;
        }

        rawCandidates.push({
          faceId,
          label: options.labelOf(faceId, table),
          confidence,
          reason,
        });
      }

      diagnostics.push({
        mateId: mate.id,
        side,
        partId: ref.part,
        missingFaceId: ref.face,
        candidates: rankMateRematchCandidates(rawCandidates).slice(0, maxCandidates),
      });
    }
  }

  return diagnostics;
}

/** Returns the top 3 ranked rematch candidates using canonical score/ID ordering. */
export function selectTopThreeMateRematchCandidates(
  candidates: readonly MateRematchCandidate[],
): RankedMateRematchCandidate[] {
  const ranked = rankMateRematchCandidates(candidates);
  const byId = new Map(ranked.map((c) => [c.faceId, c]));
  return selectTopThreeRemapCandidates(
    ranked.map((c) => ({ faceId: c.faceId, label: c.label, score: c.confidence })),
  )
    .map((item) => byId.get(item.faceId))
    .filter((item): item is RankedMateRematchCandidate => item !== undefined);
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
