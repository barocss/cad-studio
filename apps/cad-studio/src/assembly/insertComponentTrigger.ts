export interface InsertComponentTriggerInput {
  workspace: string;
  hasActiveDocument: boolean;
  catalogCount: number;
  isModalOpen: boolean;
}

export type InsertComponentAction =
  | { type: 'open-picker'; tab: 'library' | 'file' }
  | { type: 'show-guidance'; reason: 'no-document' | 'empty-catalog' }
  | { type: 'noop'; reason: 'already-open' | 'wrong-workspace' };

export function resolveInsertComponentTrigger(
  input: InsertComponentTriggerInput,
): InsertComponentAction {
  if (input.workspace !== 'assembly') {
    return { type: 'noop', reason: 'wrong-workspace' };
  }
  if (input.isModalOpen) {
    return { type: 'noop', reason: 'already-open' };
  }
  if (!input.hasActiveDocument) {
    return { type: 'show-guidance', reason: 'no-document' };
  }
  if (input.catalogCount <= 0) {
    return { type: 'open-picker', tab: 'file' };
  }
  return { type: 'open-picker', tab: 'library' };
}
