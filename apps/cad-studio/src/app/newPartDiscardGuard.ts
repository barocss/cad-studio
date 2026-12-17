export type NewPartTransitionOutcome = 'proceed' | 'confirm-required';

export interface NewPartGuardState {
  readonly isDirty: boolean;
  readonly hasUserContent: boolean;
  readonly activeDocTitle: string;
}

export interface NewPartGuardDecision {
  readonly outcome: NewPartTransitionOutcome;
  readonly promptTitle?: string;
}

/**
 * Prevents "New part" from silently discarding unsaved work by requiring
 * confirmation whenever the active document has unsaved edits or content.
 */
export function guardNewPartTransition(state: NewPartGuardState): NewPartGuardDecision {
  if (state.isDirty || state.hasUserContent) {
    const label = state.activeDocTitle.trim() || 'Untitled';
    return {
      outcome: 'confirm-required',
      promptTitle: `Save changes to ${label} before creating a new part?`,
    };
  }
  return { outcome: 'proceed' };
}
