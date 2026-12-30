import type { StudioDoc } from '@barocss/cad-model/doc';
import type { WorkHistory } from '../state/workOwnership';
import { DEFAULT_SURFACE_ANALYSIS_SETTINGS, type SurfaceAnalysisSettings } from '../viewport/analysis';
import { RECOVERY_LIMIT, recoveryText, type Recovery, type RecoveryMeta } from './recovery';
import type { StudioWorkspace } from './workspaceIa';

export const SEAMLESS_RELOAD_HANDOFF_KEY = 'barocss:seamless-reload-handoff';
export const SEAMLESS_RELOAD_TTL_MS = 60_000;
const MAX_HANDOFF_HISTORY_ENTRIES = 12;
const MAX_HANDOFF_LABEL_LENGTH = 256;
const MAX_HANDOFF_ID_LENGTH = 128;

function sanitizeBoundedString(raw: unknown, maxLen: number): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

export type SeamlessReloadAnalysisMode = 'zebra' | 'draft' | 'curvature' | 'overhang' | null;

export interface SeamlessReloadHandoff extends Recovery {
  readonly dirty: boolean;
  readonly workspace: StudioWorkspace;
  readonly designDomain?: string;
  readonly analysis?: SeamlessReloadAnalysisMode;
  readonly surfaceAnalysisSettings?: SurfaceAnalysisSettings;
  readonly dockCollapsed?: boolean;
  readonly dockSheet?: boolean;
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

const VALID_ANALYSIS_MODES = new Set<Exclude<SeamlessReloadAnalysisMode, null>>([
  'zebra',
  'draft',
  'curvature',
  'overhang',
]);

const VALID_ZEBRA_AXES = new Set<SurfaceAnalysisSettings['zebraAxis']>(['horizontal', 'vertical']);
const VALID_PULL_AXES = new Set<SurfaceAnalysisSettings['draftPullAxis']>(['x', 'y', 'z', '-x', '-y', '-z']);
const VALID_CURVATURE_METRICS = new Set<SurfaceAnalysisSettings['curvatureMetric']>(['mean', 'gaussian', 'radius']);

function sanitizeAnalysisMode(raw: unknown): SeamlessReloadAnalysisMode | undefined {
  if (raw === null) return null;
  if (typeof raw === 'string' && VALID_ANALYSIS_MODES.has(raw as Exclude<SeamlessReloadAnalysisMode, null>)) {
    return raw as Exclude<SeamlessReloadAnalysisMode, null>;
  }
  return undefined;
}

function sanitizeSurfaceAnalysisSettings(raw: unknown): SurfaceAnalysisSettings | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const zebraAxis = typeof r.zebraAxis === 'string' && VALID_ZEBRA_AXES.has(r.zebraAxis as SurfaceAnalysisSettings['zebraAxis'])
    ? (r.zebraAxis as SurfaceAnalysisSettings['zebraAxis'])
    : DEFAULT_SURFACE_ANALYSIS_SETTINGS.zebraAxis;
  const zebraStripes = typeof r.zebraStripes === 'number' && Number.isFinite(r.zebraStripes) && r.zebraStripes > 0
    ? r.zebraStripes
    : DEFAULT_SURFACE_ANALYSIS_SETTINGS.zebraStripes;
  const draftPullAxis = typeof r.draftPullAxis === 'string' && VALID_PULL_AXES.has(r.draftPullAxis as SurfaceAnalysisSettings['draftPullAxis'])
    ? (r.draftPullAxis as SurfaceAnalysisSettings['draftPullAxis'])
    : DEFAULT_SURFACE_ANALYSIS_SETTINGS.draftPullAxis;
  const draftAngle = typeof r.draftAngle === 'number' && Number.isFinite(r.draftAngle) && r.draftAngle >= 0
    ? r.draftAngle
    : DEFAULT_SURFACE_ANALYSIS_SETTINGS.draftAngle;
  const curvatureScale = typeof r.curvatureScale === 'number' && Number.isFinite(r.curvatureScale) && r.curvatureScale > 0
    ? r.curvatureScale
    : DEFAULT_SURFACE_ANALYSIS_SETTINGS.curvatureScale;
  const curvatureMetric = typeof r.curvatureMetric === 'string' && VALID_CURVATURE_METRICS.has(r.curvatureMetric as SurfaceAnalysisSettings['curvatureMetric'])
    ? (r.curvatureMetric as SurfaceAnalysisSettings['curvatureMetric'])
    : DEFAULT_SURFACE_ANALYSIS_SETTINGS.curvatureMetric;
  return {
    zebraAxis,
    zebraStripes,
    draftPullAxis,
    draftAngle,
    curvatureScale,
    curvatureMetric,
  };
}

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
    readonly analysis?: SeamlessReloadAnalysisMode;
    readonly surfaceAnalysisSettings?: SurfaceAnalysisSettings;
    readonly dockCollapsed?: boolean;
    readonly dockSheet?: boolean;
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
    const trimmedDisplay = sanitizeBoundedString(input.displayLabel, MAX_HANDOFF_LABEL_LENGTH);
    const trimmedDomain = sanitizeBoundedString(input.designDomain, MAX_HANDOFF_ID_LENGTH);
    const sanitizedAnalysis = sanitizeAnalysisMode(input.analysis);
    const sanitizedAnalysisSettings = sanitizeSurfaceAnalysisSettings(input.surfaceAnalysisSettings);
    const basePayload: SeamlessReloadHandoff = {
      ...parsed,
      ...(trimmedDisplay ? { displayLabel: trimmedDisplay } : {}),
      ...(trimmedDomain ? { designDomain: trimmedDomain } : {}),
      ...(sanitizedAnalysis !== undefined ? { analysis: sanitizedAnalysis } : {}),
      ...(sanitizedAnalysisSettings ? { surfaceAnalysisSettings: sanitizedAnalysisSettings } : {}),
      ...(typeof input.dockCollapsed === 'boolean' ? { dockCollapsed: input.dockCollapsed } : {}),
      ...(typeof input.dockSheet === 'boolean' ? { dockSheet: input.dockSheet } : {}),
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
    const fileName = sanitizeBoundedString(parsed.fileName, MAX_HANDOFF_LABEL_LENGTH) ?? 'Untitled';
    const displayLabel = sanitizeBoundedString(parsed.displayLabel, MAX_HANDOFF_LABEL_LENGTH);
    const tabTitle = sanitizeBoundedString(parsed.tabTitle, MAX_HANDOFF_LABEL_LENGTH);
    const slotId = sanitizeBoundedString(parsed.slotId, MAX_HANDOFF_ID_LENGTH);
    const tabId = sanitizeBoundedString(parsed.tabId, MAX_HANDOFF_ID_LENGTH);
    const kind = parsed.kind === 'saved' || parsed.kind === 'unsaved' ? parsed.kind : undefined;
    const tabState = parsed.tabState && typeof parsed.tabState === 'object' ? parsed.tabState : undefined;
    const tabSlots = parsed.tabSlots && typeof parsed.tabSlots === 'object' ? parsed.tabSlots : undefined;
    const undoStack = sanitizeHandoffHistory(parsed.undoStack);
    const redoStack = sanitizeHandoffHistory(parsed.redoStack);
    const designDomain = sanitizeBoundedString(parsed.designDomain, MAX_HANDOFF_ID_LENGTH);
    const analysis = sanitizeAnalysisMode(parsed.analysis);
    const surfaceAnalysisSettings = sanitizeSurfaceAnalysisSettings(parsed.surfaceAnalysisSettings);
    const dockCollapsed = typeof parsed.dockCollapsed === 'boolean' ? parsed.dockCollapsed : undefined;
    const dockSheet = typeof parsed.dockSheet === 'boolean' ? parsed.dockSheet : undefined;
    return {
      fileName,
      savedAt: parsed.savedAt,
      doc: parsed.doc,
      ...(kind ? { kind } : {}),
      ...(slotId ? { slotId } : {}),
      ...(tabId ? { tabId } : {}),
      ...(tabTitle ? { tabTitle } : {}),
      ...(displayLabel ? { displayLabel } : {}),
      ...(tabState ? { tabState } : {}),
      ...(tabSlots ? { tabSlots } : {}),
      ...(designDomain ? { designDomain } : {}),
      ...(analysis !== undefined ? { analysis } : {}),
      ...(surfaceAnalysisSettings ? { surfaceAnalysisSettings } : {}),
      ...(dockCollapsed !== undefined ? { dockCollapsed } : {}),
      ...(dockSheet !== undefined ? { dockSheet } : {}),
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
