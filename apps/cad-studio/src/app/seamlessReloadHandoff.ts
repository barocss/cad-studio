import type { StudioDoc } from '@barocss/cad-model/doc';
import type { WorkHistory } from '../state/workOwnership';
import { RECOVERY_LIMIT, recoveryText, type Recovery, type RecoveryMeta } from './recovery';
import type { StudioWorkspace } from './workspaceIa';

export const SEAMLESS_RELOAD_HANDOFF_KEY = 'barocss:seamless-reload-handoff';
export const SEAMLESS_RELOAD_TTL_MS = 60_000;
const MAX_HANDOFF_HISTORY_ENTRIES = 12;

export interface SeamlessReloadHandoff extends Recovery {
  readonly dirty: boolean;
  readonly workspace: StudioWorkspace;
  readonly designDomain?: string;
  readonly undoStack?: readonly WorkHistory<StudioDoc>[];
  readonly redoStack?: readonly WorkHistory<StudioDoc>[];
}

const VALID_WORKSPACES = new Set<StudioWorkspace>([
  'Design',
  'Assemble',
  'Draw',
  'Manufacture',
  'Simulate',
  'Render',
]);

function sanitizeHandoffHistory(
  entries: readonly WorkHistory<StudioDoc>[] | undefined,
): WorkHistory<StudioDoc>[] | undefined {
  if (!Array.isArray(entries) || entries.length === 0) return undefined;
  const out: WorkHistory<StudioDoc>[] = [];
  for (const item of entries.slice(-MAX_HANDOFF_HISTORY_ENTRIES)) {
    if (!item || item.documentBoundary) continue;
    if (item.doc?.format !== 'barocss-cad-model' || !Array.isArray(item.doc.nodes)) continue;
    const marker = typeof item.marker === 'number' && Number.isFinite(item.marker) ? item.marker : null;
    out.push({ doc: item.doc, marker });
  }
  return out.length > 0 ? out : undefined;
}

/**
 * Synchronously persists the active document, dirty state, workspace, and multi-tab state into
 * `sessionStorage` right before a live deployment stale-chunk reload (`barocss:before-chunk-reload`, #985).
 * Unlike crash recovery, this preserves clean/empty new documents, opened templates, multi-tab slots,
 * active Undo/Redo stacks (when within budget), and the active workspace so the reload never silently
 * reverts the user to `Bracket-01`.
 */
export function writeSeamlessReloadHandoff(
  input: {
    readonly fileName: string;
    readonly displayLabel?: string;
    readonly designDomain?: string;
    readonly doc: StudioDoc;
    readonly dirty: boolean;
    readonly workspace: StudioWorkspace;
    readonly meta?: RecoveryMeta;
    readonly undoStack?: readonly WorkHistory<StudioDoc>[];
    readonly redoStack?: readonly WorkHistory<StudioDoc>[];
    readonly now?: number;
  },
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null =
    typeof sessionStorage !== 'undefined' ? sessionStorage : null,
): 'ok' | 'too-large' | 'refused' {
  if (!storage) return 'refused';
  const savedAt = input.now ?? Date.now();
  const baseText = recoveryText(input.fileName, savedAt, input.doc, RECOVERY_LIMIT, input.meta);
  if (baseText === null) {
    try {
      storage.removeItem(SEAMLESS_RELOAD_HANDOFF_KEY);
    } catch {
      // Ignore storage errors.
    }
    return 'too-large';
  }
  try {
    const parsed = JSON.parse(baseText) as Recovery;
    const trimmedDisplay = typeof input.displayLabel === 'string' ? input.displayLabel.trim() : '';
    const trimmedDomain = typeof input.designDomain === 'string' ? input.designDomain.trim() : '';
    const basePayload: SeamlessReloadHandoff = {
      ...parsed,
      ...(trimmedDisplay ? { displayLabel: trimmedDisplay } : {}),
      ...(trimmedDomain ? { designDomain: trimmedDomain } : {}),
      dirty: Boolean(input.dirty),
      workspace: VALID_WORKSPACES.has(input.workspace) ? input.workspace : 'Design',
    };
    const undoStack = sanitizeHandoffHistory(input.undoStack);
    const redoStack = sanitizeHandoffHistory(input.redoStack);
    const withHistory: SeamlessReloadHandoff = {
      ...basePayload,
      ...(undoStack ? { undoStack } : {}),
      ...(redoStack ? { redoStack } : {}),
    };
    const withHistoryJson = JSON.stringify(withHistory);
    const serialized = withHistoryJson.length <= RECOVERY_LIMIT
      ? withHistoryJson
      : JSON.stringify(basePayload);
    storage.setItem(SEAMLESS_RELOAD_HANDOFF_KEY, serialized);
    return 'ok';
  } catch {
    try {
      storage.removeItem(SEAMLESS_RELOAD_HANDOFF_KEY);
    } catch {
      // Ignore storage errors.
    }
    return 'refused';
  }
}

/**
 * Reads a fresh (`<= 60s`) seamless reload handoff without deleting it yet so the caller can
 * remove it only after the document and Undo stack are safely restored (#1433).
 */
export function peekSeamlessReloadHandoff(
  storage: Pick<Storage, 'getItem' | 'removeItem'> | null =
    typeof sessionStorage !== 'undefined' ? sessionStorage : null,
  now = Date.now(),
): SeamlessReloadHandoff | null {
  if (!storage) return null;
  let raw: string | null = null;
  try {
    raw = storage.getItem(SEAMLESS_RELOAD_HANDOFF_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SeamlessReloadHandoff>;
    if (
      !parsed ||
      typeof parsed.fileName !== 'string' ||
      typeof parsed.savedAt !== 'number' ||
      !Number.isFinite(parsed.savedAt) ||
      now - parsed.savedAt > SEAMLESS_RELOAD_TTL_MS ||
      now - parsed.savedAt < -5_000 ||
      parsed.doc?.format !== 'barocss-cad-model' ||
      !Array.isArray(parsed.doc.nodes)
    ) {
      try { storage.removeItem(SEAMLESS_RELOAD_HANDOFF_KEY); } catch { /* ignore */ }
      return null;
    }
    const workspace: StudioWorkspace =
      typeof parsed.workspace === 'string' && VALID_WORKSPACES.has(parsed.workspace as StudioWorkspace)
        ? (parsed.workspace as StudioWorkspace)
        : 'Design';
    const undoStack = sanitizeHandoffHistory(parsed.undoStack);
    const redoStack = sanitizeHandoffHistory(parsed.redoStack);
    const designDomain = typeof parsed.designDomain === 'string' && parsed.designDomain.trim()
      ? parsed.designDomain.trim()
      : undefined;
    return {
      ...(parsed as Recovery),
      ...(designDomain ? { designDomain } : {}),
      dirty: Boolean(parsed.dirty),
      workspace,
      ...(undoStack ? { undoStack } : {}),
      ...(redoStack ? { redoStack } : {}),
    };
  } catch {
    try { storage.removeItem(SEAMLESS_RELOAD_HANDOFF_KEY); } catch { /* ignore */ }
    return null;
  }
}

/** Clears the seamless reload handoff entry after restoration succeeds (#1433). */
export function clearSeamlessReloadHandoff(
  storage: Pick<Storage, 'removeItem'> | null =
    typeof sessionStorage !== 'undefined' ? sessionStorage : null,
): void {
  if (!storage) return;
  try {
    storage.removeItem(SEAMLESS_RELOAD_HANDOFF_KEY);
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Consumes and removes a fresh (`<= 60s`) seamless reload handoff on Studio startup (#985).
 */
export function consumeSeamlessReloadHandoff(
  storage: Pick<Storage, 'getItem' | 'removeItem'> | null =
    typeof sessionStorage !== 'undefined' ? sessionStorage : null,
  now = Date.now(),
): SeamlessReloadHandoff | null {
  const handoff = peekSeamlessReloadHandoff(storage, now);
  clearSeamlessReloadHandoff(storage);
  return handoff;
}
