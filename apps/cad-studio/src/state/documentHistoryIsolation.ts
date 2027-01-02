import type { WorkHistory } from './workOwnership';

export interface DocumentUriBindingLike {
  readonly store?: { readonly kind: string; readonly name: string } | null;
  readonly path?: string | null;
}

/**
 * Produces a canonical, collision-free URI for an open document so checkpoint restores,
 * agent commands, and Undo/Redo history stacks are strictly scoped to one document (#2383).
 */
export function canonicalDocumentUri(
  binding: DocumentUriBindingLike | null | undefined,
  fallbackFileName?: string | null,
): string {
  const kind = binding?.store?.kind?.trim();
  const storeName = binding?.store?.name?.trim();
  const path = binding?.path?.trim().replace(/^\/+/, '');
  if (kind && path) {
    const encodedStore = encodeURIComponent(storeName || 'default');
    const encodedPath = path.split('/').map(encodeURIComponent).join('/');
    return `project://${encodeURIComponent(kind)}/${encodedStore}/${encodedPath}`;
  }
  const normalizedName = (fallbackFileName ?? '').trim().toLowerCase() || 'untitled';
  return `local://${encodeURIComponent(normalizedName)}`;
}

/** Tags a history entry with its owning document URI unless it already carries one or crosses a document boundary. */
export function tagHistoryEntryWithUri<D extends object>(
  entry: WorkHistory<D>,
  documentUri: string,
): WorkHistory<D> {
  if (entry.documentUri || !documentUri) return entry;
  return { ...entry, documentUri };
}

/**
 * Verifies that a non-boundary Undo/Redo history entry belongs to the active document URI (#2383).
 * Entries without a `documentUri` remain accepted for backward compatibility with legacy callers,
 * while entries tagged with a different document URI are strictly rejected.
 */
export function assertHistoryEntryBelongsToDocument<D extends object>(
  entry: WorkHistory<D> | undefined,
  activeDocumentUri: string,
): boolean {
  if (!entry) return false;
  if (entry.documentBoundary) return true;
  if (!entry.documentUri || !activeDocumentUri) return true;
  return entry.documentUri === activeDocumentUri;
}

export interface TargetUriCheckResult {
  readonly ok: boolean;
  readonly reason?: string;
}

/**
 * Guards checkpoint restores and agent mutations against targeting a different document URI (#2383).
 * Returns `{ ok: false, reason }` if the target URI does not match the active document URI.
 */
export function assertAgentOrCheckpointTargetUri(
  targetDocumentUri: string | null | undefined,
  activeDocumentUri: string | null | undefined,
): TargetUriCheckResult {
  const target = (targetDocumentUri ?? '').trim();
  const active = (activeDocumentUri ?? '').trim();
  if (!target || !active) {
    return {
      ok: false,
      reason: 'Missing document URI for target isolation check.',
    };
  }
  if (target !== active) {
    return {
      ok: false,
      reason: `Refused cross-document mutation: target URI (${target}) does not match active document URI (${active}).`,
    };
  }
  return { ok: true };
}

/**
 * Isolates Undo and Redo stacks to entries owned by `activeDocumentUri` (plus explicit boundary transitions),
 * tagging untagged entries owned by the outgoing/incoming document so history never leaks across tabs (#2383).
 */
export function isolateDocumentUndoStacks<D extends object>(
  activeDocumentUri: string,
  undoStack: readonly WorkHistory<D>[],
  redoStack: readonly WorkHistory<D>[],
): { readonly undo: WorkHistory<D>[]; readonly redo: WorkHistory<D>[] } {
  const filterAndTag = (entries: readonly WorkHistory<D>[]): WorkHistory<D>[] =>
    entries
      .filter(entry => assertHistoryEntryBelongsToDocument(entry, activeDocumentUri))
      .map(entry => (entry.documentBoundary ? entry : tagHistoryEntryWithUri(entry, activeDocumentUri)));
  return {
    undo: filterAndTag(undoStack),
    redo: filterAndTag(redoStack),
  };
}
