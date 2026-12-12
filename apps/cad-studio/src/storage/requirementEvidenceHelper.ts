import type { Evaluate, RequirementEvidence, requirementEvidenceOf } from '@barocss/cad-model/chat';
import type { StudioDoc } from '@barocss/cad-model/doc';

export type { RequirementEvidence };

/**
 * Pure zero-dependency predicate matching `@barocss/cad-model/chat`'s
 * `isCurrentRequirement` without pulling the full kernel/evidence evaluator into initial cold boot.
 */
export function isCurrentRequirement(
  row: RequirementEvidence['evidence'][number],
  part: string,
  revision: string,
): boolean {
  const { result, requirement, freshness } = row;
  return (
    result.kind === 'requirement' &&
    (result.part ?? 'base') === part &&
    result.run === revision &&
    result.subject === requirement?.id &&
    !result.late &&
    result.status === 'ok' &&
    freshness.state === 'current' &&
    (result.number === null || Number.isFinite(result.number))
  );
}

/** Lazily loads and invokes `requirementEvidenceOf` on demand (never on initial page boot). */
export async function loadRequirementEvidenceOf(
  doc: StudioDoc,
  part: string,
  evaluate: Evaluate,
  expectedRevision?: string,
): ReturnType<typeof requirementEvidenceOf> {
  const mod = await import('../chat/chatToolsRuntime');
  return mod.requirementEvidenceOf(doc, part, evaluate, expectedRevision);
}
