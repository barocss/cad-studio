import type { StudioDoc } from '@barocss/cad-model/doc';
import { RECOVERY_LIMIT, recoveryText, type Recovery, type RecoveryMeta } from './recovery';
import type { StudioWorkspace } from './workspaceIa';

export const SEAMLESS_RELOAD_HANDOFF_KEY = 'barocss:seamless-reload-handoff';
export const SEAMLESS_RELOAD_TTL_MS = 60_000;

export interface SeamlessReloadHandoff extends Recovery {
  readonly dirty: boolean;
  readonly workspace: StudioWorkspace;
}

const VALID_WORKSPACES = new Set<StudioWorkspace>([
  'Design',
  'Assemble',
  'Draw',
  'Manufacture',
  'Simulate',
  'Render',
]);

/**
 * Synchronously persists the active document, dirty state, workspace, and multi-tab state into
 * `sessionStorage` right before a live deployment stale-chunk reload (`barocss:before-chunk-reload`, #985).
 * Unlike crash recovery, this preserves clean/empty new documents, opened templates, multi-tab slots,
 * and the active workspace so the reload never silently reverts the user to `Bracket-01`.
 */
export function writeSeamlessReloadHandoff(
  input: {
    readonly fileName: string;
    readonly doc: StudioDoc;
    readonly dirty: boolean;
    readonly workspace: StudioWorkspace;
    readonly meta?: RecoveryMeta;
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
    const payload: SeamlessReloadHandoff = {
      ...parsed,
      dirty: Boolean(input.dirty),
      workspace: VALID_WORKSPACES.has(input.workspace) ? input.workspace : 'Design',
    };
    storage.setItem(SEAMLESS_RELOAD_HANDOFF_KEY, JSON.stringify(payload));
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
 * Consumes and removes a fresh (`<= 60s`) seamless reload handoff on Studio startup (#985).
 */
export function consumeSeamlessReloadHandoff(
  storage: Pick<Storage, 'getItem' | 'removeItem'> | null =
    typeof sessionStorage !== 'undefined' ? sessionStorage : null,
  now = Date.now(),
): SeamlessReloadHandoff | null {
  if (!storage) return null;
  let raw: string | null = null;
  try {
    raw = storage.getItem(SEAMLESS_RELOAD_HANDOFF_KEY);
    if (raw !== null) {
      storage.removeItem(SEAMLESS_RELOAD_HANDOFF_KEY);
    }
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
      return null;
    }
    const workspace: StudioWorkspace =
      typeof parsed.workspace === 'string' && VALID_WORKSPACES.has(parsed.workspace as StudioWorkspace)
        ? (parsed.workspace as StudioWorkspace)
        : 'Design';
    return {
      ...(parsed as Recovery),
      dirty: Boolean(parsed.dirty),
      workspace,
    };
  } catch {
    return null;
  }
}
