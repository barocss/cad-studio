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
  type DisplayState,
  type DisplayStateEntry,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import {
  MemoryTrustedCacheStore,
  deleteDisplayState,
  isValidCacheSaveMode,
  resolveEffectiveDisplayState,
  switchDisplayState,
  upsertDisplayState,
  type BodyResult,
  type CacheSaveMode,
  type DisplayStateDiagnostic,
  type TrustedGeometryCacheStore,
} from '@barocss/cad-model/engine';

export const CACHE_SAVE_MODE_STORAGE_KEY = 'barocss.studio.cacheSaveMode.v1';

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
  if (mode === 'none') {
    return encodeStudioFile(doc, { cache: 'none' });
  }
  if (mode === 'store') {
    return encodeStudioFile(doc, {
      cache: 'store',
      cacheStore: options?.cacheStore ?? getSessionTrustedCacheStore(),
    });
  }
  return encodeStudioFile(doc, {
    ...(options?.cachedBodies?.length ? { cachedBodies: options.cachedBodies } : {}),
    cache: 'embedded',
  });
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

/** Capture current document body/occurrence visibility & appearance into a named Display State (`#3890`). */
export function saveNamedDisplayStateOnDoc(
  doc: StudioDoc,
  rawName: string,
  options?: { readonly id?: string; readonly description?: string },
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

  const state: DisplayState = {
    id,
    name,
    ...(options?.description ? { description: options.description } : {}),
    ...(Object.keys(bodies).length > 0 ? { bodies } : {}),
    ...(Object.keys(occurrences).length > 0 ? { occurrences } : {}),
  };

  const withUpsert = upsertDisplayState(doc, state);
  const switched = switchDisplayState(withUpsert, state.id);
  return { doc: switched.doc, state };
}

/** Switch the active named Display State and apply its resolved visibility/appearance overrides onto `doc` (`#3890`). */
export function activateNamedDisplayStateOnDoc(
  doc: StudioDoc,
  displayStateId: string | null,
): { readonly doc: StudioDoc; readonly diagnostics: readonly DisplayStateDiagnostic[] } {
  const switched = switchDisplayState(doc, displayStateId);
  if (!displayStateId) return switched;
  const resolved = resolveEffectiveDisplayState(switched.doc, { displayStateId });

  let nextDoc = switched.doc;
  const resolvedBodyKeys = Object.keys(resolved.bodies);
  if (resolvedBodyKeys.length > 0 || (nextDoc.bodies && Object.keys(nextDoc.bodies).length > 0)) {
    const nextBodies = { ...(nextDoc.bodies ?? {}) };
    for (const [bodyKey, look] of Object.entries(nextBodies)) {
      if (look.hidden && !resolved.bodies[bodyKey]) {
        const { hidden: _drop, ...rest } = look;
        void _drop;
        nextBodies[bodyKey] = rest;
      }
    }
    for (const [bodyKey, entry] of Object.entries(resolved.bodies)) {
      const prev = nextBodies[bodyKey] ?? {};
      nextBodies[bodyKey] = {
        ...prev,
        hidden: entry.hidden,
        ...(entry.color !== undefined ? { color: entry.color } : {}),
        ...(entry.opacity !== undefined ? { opacity: entry.opacity } : {}),
      };
    }
    nextDoc = { ...nextDoc, bodies: nextBodies };
  }

  if (nextDoc.instances?.length && Object.keys(resolved.occurrences).length > 0) {
    nextDoc = {
      ...nextDoc,
      instances: nextDoc.instances.map(inst => {
        const occ = resolved.occurrences[inst.id];
        return occ ? { ...inst, hidden: occ.hidden } : { ...inst, hidden: false };
      }),
    };
  }

  return {
    doc: nextDoc,
    diagnostics: [...switched.diagnostics, ...resolved.diagnostics],
  };
}

/** Delete a named Display State immutably from `doc` (`#3890`). */
export function removeNamedDisplayStateOnDoc(doc: StudioDoc, displayStateId: string): StudioDoc {
  return deleteDisplayState(doc, displayStateId);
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
