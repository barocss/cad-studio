import {
  addContactPair,
  disableContactSets,
  enableContactSets,
  listContactSets,
  removeContactPair,
  type ContactPairMutationResult,
  type ContactSetsSummary,
} from '@barocss/cad-model/assembly';
import {
  encodeStudioFile,
  prefixDoc,
  readStudioFileWithCache,
  type DisplayState,
  type DisplayStateEntry,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import {
  MemoryTrustedCacheStore,
  adoptTrustedGeometryCache,
  computeTrustedCacheKey,
  deleteDisplayState,
  isValidCacheSaveMode,
  readTrustedCacheFromStore,
  resolveEffectiveDisplayState,
  switchDisplayState,
  upsertDisplayState,
  type BodyResult,
  type CacheSaveMode,
  type DisplayStateDiagnostic,
  type TrustedGeometryCacheStore,
} from '@barocss/cad-model/engine';

import type { DisplayMode } from '../viewport/viewportSceneShared';

export const CACHE_SAVE_MODE_STORAGE_KEY = 'barocss.studio.cacheSaveMode.v1';

const VALID_DISPLAY_MODES: ReadonlySet<string> = Object.freeze(new Set<DisplayMode>([
  'shaded-with-edges',
  'technical',
  'x-ray',
  'hidden-lines-removed',
  'hidden-lines-dashed',
  'wireframe',
  'matcap-clay',
  'matcap-steel',
  'matcap-ceramic',
  'matcap-anodized',
]));

const DISPLAY_MODE_TAG_RE = /^\[style:([a-z-]+)\]\s*/;

/** Encode shading style cleanly into DisplayState.description so it persists across upsertDisplayState & .bcad save (#466). */
export function encodeDisplayStateDescription(
  displayMode?: DisplayMode,
  userDescription?: string,
): string | undefined {
  const cleanUser = userDescription?.replace(DISPLAY_MODE_TAG_RE, '').trim() ?? '';
  if (displayMode && VALID_DISPLAY_MODES.has(displayMode)) {
    return cleanUser ? `[style:${displayMode}] ${cleanUser}` : `[style:${displayMode}]`;
  }
  return cleanUser || undefined;
}

/** Extract the saved shading style from a DisplayState, if present (#466). */
export function readDisplayModeFromState(state?: DisplayState | null): DisplayMode | undefined {
  if (!state?.description) return undefined;
  const match = DISPLAY_MODE_TAG_RE.exec(state.description);
  if (match && VALID_DISPLAY_MODES.has(match[1])) {
    return match[1] as DisplayMode;
  }
  return undefined;
}

let sessionCacheStore: MemoryTrustedCacheStore | null = null;

export function getSessionTrustedCacheStore(): MemoryTrustedCacheStore {
  if (!sessionCacheStore) sessionCacheStore = new MemoryTrustedCacheStore();
  return sessionCacheStore;
}

export function readCacheSaveMode(storage?: Pick<Storage, 'getItem'> | null): CacheSaveMode {
  try {
    const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    const raw = target?.getItem(CACHE_SAVE_MODE_STORAGE_KEY);
    if (raw && isValidCacheSaveMode(raw)) return raw;
  } catch {
    // Ignore storage denial
  }
  return 'embedded';
}

export function writeCacheSaveMode(
  mode: CacheSaveMode,
  storage?: Pick<Storage, 'setItem'> | null,
): boolean {
  if (!isValidCacheSaveMode(mode)) return false;
  try {
    const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    target?.setItem(CACHE_SAVE_MODE_STORAGE_KEY, mode);
    return true;
  } catch {
    return false;
  }
}

/**
 * Normalize document `outputs` to canonical `prefixDoc` keys (recursing through placed
 * assembly instances) so `encodeDisplayMeshSnapshot`'s `evaluationKey` matches `readStudioDoc`'s
 * canonical round-trip `outputs` on Safe Save verification and reopen (`#560`).
 */
function canonicalizeOutputsForSave(doc: StudioDoc): StudioDoc {
  const canonicalOutputs = prefixDoc(doc, doc.nodes.length).outputs;
  const instances = doc.instances?.length
    ? doc.instances.map(inst => ({ ...inst, doc: canonicalizeOutputsForSave(inst.doc) }))
    : doc.instances;
  return {
    ...doc,
    outputs: canonicalOutputs,
    ...(instances !== undefined ? { instances } : {}),
  };
}

/**
 * Encode a `.bcad` document respecting the user's Trusted Geometry Cache mode (`#3869`):
 * - `'embedded'`: embeds display mesh & trusted B-Rep checkpoints inside `.bcad`
 * - `'store'`: writes exact cached bodies to local content-addressed store, keeping `.bcad` pure JSON
 * - `'none'`: writes clean parametric `.bcad` without cached bodies
 */
export function encodeDocumentWithStudioCache(
  doc: StudioDoc,
  options?: {
    readonly cachedBodies?: readonly BodyResult[];
    readonly mode?: CacheSaveMode;
    readonly cacheStore?: TrustedGeometryCacheStore;
  },
): Uint8Array {
  const mode = options?.mode ?? readCacheSaveMode();
  const normalizedDoc = canonicalizeOutputsForSave(doc);
  if (mode === 'none') {
    return encodeStudioFile(normalizedDoc, { cache: 'none' });
  }
  if (mode === 'store') {
    return encodeStudioFile(normalizedDoc, {
      ...(options?.cachedBodies?.length ? { cachedBodies: options.cachedBodies } : {}),
      cache: 'store',
      cacheStore: options?.cacheStore ?? getSessionTrustedCacheStore(),
    });
  }
  return encodeStudioFile(normalizedDoc, {
    ...(options?.cachedBodies?.length ? { cachedBodies: options.cachedBodies } : {}),
    cache: 'embedded',
  });
}

export type StudioReadCacheSource = 'embedded' | 'store' | 'none';

/**
 * Decode a `.bcad` file and hydrate cached bodies from either embedded container chunks
 * or the session's content-addressed Trusted Geometry Cache store (`#3869`, `#384`).
 */
export async function readDocumentFileWithSessionCache(
  bytes: Uint8Array,
  cacheStore: TrustedGeometryCacheStore = getSessionTrustedCacheStore(),
) {
  const read = await readStudioFileWithCache(bytes);
  if ('error' in read) return read;
  if (read.cachedBodies?.length) {
    return { ...read, cacheSource: 'embedded' as StudioReadCacheSource };
  }
  try {
    const trustKey = computeTrustedCacheKey(read.doc);
    const fromStore = readTrustedCacheFromStore(cacheStore, trustKey);
    if (fromStore) {
      const attempt = adoptTrustedGeometryCache(read.doc, fromStore);
      if (attempt.adopted) {
        return {
          ...read,
          ...(attempt.cachedBodies?.length ? { cachedBodies: attempt.cachedBodies } : {}),
          cacheSource: 'store' as StudioReadCacheSource,
        };
      }
    }
  } catch {
    // Fall back cleanly to uncached document read if cache store lookup fails.
  }
  return { ...read, cacheSource: 'none' as StudioReadCacheSource };
}

// ---------------------------------------------------------------------------
// Named Display States (#3890)
// ---------------------------------------------------------------------------

export interface DocumentDisplayStateSummary {
  readonly states: readonly DisplayState[];
  readonly activeId: string | null;
}

export function listDocumentDisplayStates(doc: StudioDoc): DocumentDisplayStateSummary {
  return {
    states: doc.displayStates ?? [],
    activeId: doc.activeDisplayStateId ?? null,
  };
}

/**
 * Whether a saved display state should be shown as Active for the current viewport shading mode (#644).
 * When the user manually switches shading mode away from the saved state's style, the stale Active
 * badge is cleared so the indicator matches the live viewport mode.
 */
export function isDisplayStateActiveForMode(
  activeId: string | null,
  state: DisplayState,
  currentDisplayMode: DisplayMode,
): boolean {
  if (activeId !== state.id) return false;
  const savedMode = readDisplayModeFromState(state);
  return !savedMode || savedMode === currentDisplayMode;
}

/**
 * Clear only `activeDisplayStateId` when the user manually changes viewport shading mode (#644),
 * preserving existing body visibility/color overrides.
 */
export function clearActiveDisplayStateIdOnly(doc: StudioDoc): StudioDoc {
  if (!doc.activeDisplayStateId) return doc;
  const { activeDisplayStateId: _drop, ...rest } = doc;
  void _drop;
  return rest as StudioDoc;
}

function slugDisplayStateId(name: string, existingIds: ReadonlySet<string>): string {
  const base =
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'display-state';
  if (!existingIds.has(base)) return base;
  let n = 2;
  while (existingIds.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

/** Capture current document body/occurrence visibility, appearance & shading style into a named Display State (`#3890`, `#466`). */
export function saveNamedDisplayStateOnDoc(
  doc: StudioDoc,
  rawName: string,
  options?: { readonly id?: string; readonly description?: string; readonly displayMode?: DisplayMode },
): { readonly doc: StudioDoc; readonly state: DisplayState } {
  const existing = doc.displayStates ?? [];
  const name = rawName.trim() || `State ${existing.length + 1}`;
  const existingIds = new Set(existing.map(s => s.id));
  const id = options?.id?.trim() || slugDisplayStateId(name, existingIds);

  const bodies: Record<string, DisplayStateEntry> = {};
  for (const [bodyKey, look] of Object.entries(doc.bodies ?? {})) {
    const entry: DisplayStateEntry = {
      hidden: Boolean(look.hidden),
    };
    if (typeof look.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(look.color)) entry.color = look.color;
    if (typeof look.opacity === 'number' && look.opacity > 0 && look.opacity <= 1) entry.opacity = look.opacity;
    bodies[bodyKey] = entry;
  }

  const occurrences: Record<string, DisplayStateEntry> = {};
  for (const inst of doc.instances ?? []) {
    occurrences[inst.id] = { hidden: Boolean(inst.hidden) };
  }

  const encodedDescription = encodeDisplayStateDescription(options?.displayMode, options?.description);
  const state: DisplayState = {
    id,
    name,
    ...(encodedDescription ? { description: encodedDescription } : {}),
    ...(Object.keys(bodies).length > 0 ? { bodies } : {}),
    ...(Object.keys(occurrences).length > 0 ? { occurrences } : {}),
  };

  const withUpsert = upsertDisplayState(doc, state);
  const switched = switchDisplayState(withUpsert, state.id);
  return { doc: switched.doc, state };
}

/** Switch the active named Display State and apply its resolved visibility/appearance overrides + shading style (`#3890`, `#381`, `#466`). */
export function activateNamedDisplayStateOnDoc(
  doc: StudioDoc,
  displayStateId: string | null,
): { readonly doc: StudioDoc; readonly diagnostics: readonly DisplayStateDiagnostic[]; readonly displayMode?: DisplayMode } {
  const switched = switchDisplayState(doc, displayStateId);
  const targetState = displayStateId
    ? (switched.doc.displayStates ?? []).find(state => state.id === displayStateId) ?? null
    : null;

  // Unknown displayStateId leaves doc unchanged with structured diagnostic warning.
  if (displayStateId !== null && !targetState) {
    return switched;
  }

  let nextDoc: StudioDoc = switched.doc;

  // Reset stale body display-state overrides (hidden, color, opacity) before applying targetState,
  // preserving non-display-state fields (name, material, physics, etc.).
  const allBodyKeys = new Set<string>([
    ...Object.keys(nextDoc.bodies ?? {}),
    ...Object.keys(targetState?.bodies ?? {}),
  ]);
  if (allBodyKeys.size > 0) {
    const nextBodies: NonNullable<StudioDoc['bodies']> = {};
    for (const bodyKey of allBodyKeys) {
      const prev = nextDoc.bodies?.[bodyKey];
      const baseLook: Record<string, unknown> = {};
      if (prev) {
        for (const [k, v] of Object.entries(prev)) {
          if (k === 'hidden' || k === 'color' || k === 'opacity') continue;
          if (v !== undefined) baseLook[k] = v;
        }
      }
      const entry = targetState?.bodies?.[bodyKey];
      if (entry) {
        if (entry.hidden !== undefined) baseLook.hidden = entry.hidden;
        if (entry.color !== undefined) baseLook.color = entry.color;
        if (entry.opacity !== undefined) baseLook.opacity = entry.opacity;
      }
      if (Object.keys(baseLook).length > 0) {
        nextBodies[bodyKey] = baseLook as NonNullable<StudioDoc['bodies']>[string];
      }
    }
    nextDoc = Object.keys(nextBodies).length > 0
      ? { ...nextDoc, bodies: nextBodies }
      : { ...nextDoc, bodies: undefined };
  }

  // Reset hidden flags on all assembly instances before applying targetState.occurrences,
  // so switching to a state with empty occurrences or clearing to default restores visibility.
  if (nextDoc.instances?.length) {
    nextDoc = {
      ...nextDoc,
      instances: nextDoc.instances.map(inst => {
        const occ = targetState?.occurrences?.[inst.id];
        const hidden = occ?.hidden === true;
        if (hidden) return { ...inst, hidden: true };
        if (inst.hidden !== undefined) {
          const { hidden: _drop, ...rest } = inst;
          void _drop;
          return rest;
        }
        return inst;
      }),
    };
  }

  const resolved = resolveEffectiveDisplayState(nextDoc, {
    displayStateId: displayStateId ?? undefined,
  });

  const savedMode = readDisplayModeFromState(targetState);
  return {
    doc: nextDoc,
    diagnostics: [...switched.diagnostics, ...resolved.diagnostics],
    ...(savedMode ? { displayMode: savedMode } : {}),
  };
}

/** Delete a named Display State immutably from `doc`, clearing stale overrides if it was active (`#3890`, `#391`). */
export function removeNamedDisplayStateOnDoc(doc: StudioDoc, displayStateId: string): StudioDoc {
  const wasActive = doc.activeDisplayStateId === displayStateId;
  const afterDelete = deleteDisplayState(doc, displayStateId);
  if (!wasActive) return afterDelete;
  return activateNamedDisplayStateOnDoc(afterDelete, null).doc;
}

// ---------------------------------------------------------------------------
// Document Contact Sets (#3862)
// ---------------------------------------------------------------------------

export function getDocumentContactSetsSummary(doc: StudioDoc): ContactSetsSummary {
  return listContactSets(doc);
}

export function toggleDocumentContactSets(
  doc: StudioDoc,
  enabled: boolean,
  options?: { readonly allComponents?: boolean; readonly clearanceMm?: number },
): { readonly doc: StudioDoc; readonly summary: ContactSetsSummary } {
  if (!enabled) {
    const next = disableContactSets(doc);
    return { doc: next, summary: listContactSets(next) };
  }
  const current = listContactSets(doc);
  const res = enableContactSets(doc, {
    enabled: true,
    allComponents: options?.allComponents ?? current.allComponents,
    clearanceMm: options?.clearanceMm ?? current.clearanceMm,
  });
  return res.ok ? { doc: res.doc, summary: res.summary } : { doc, summary: current };
}

export function setDocumentContactAllComponents(
  doc: StudioDoc,
  allComponents: boolean,
): { readonly doc: StudioDoc; readonly summary: ContactSetsSummary } {
  const current = listContactSets(doc);
  const res = enableContactSets(doc, {
    enabled: current.enabled || true,
    allComponents,
    clearanceMm: current.clearanceMm,
  });
  return res.ok ? { doc: res.doc, summary: res.summary } : { doc, summary: current };
}

export function addDocumentContactPair(
  doc: StudioDoc,
  occurrenceA: string,
  occurrenceB: string,
): ContactPairMutationResult {
  return addContactPair(doc, occurrenceA, occurrenceB);
}

export function removeDocumentContactPair(
  doc: StudioDoc,
  occurrenceA: string,
  occurrenceB: string,
): ContactPairMutationResult {
  return removeContactPair(doc, occurrenceA, occurrenceB);
}
