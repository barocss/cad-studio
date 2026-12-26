import { emptyDoc, type StudioDoc } from '@barocss/cad-model/doc';
import type { Selection } from '@barocss/cad-model/app';
import type { WorkHistory } from '../state/workOwnership';
import type { Active } from './commandState';
import type { DocumentTab, DocumentTabKind, DocumentTabWorkspaceState } from './documentTabs';

/**
 * Root slot owned by the default `Part Studio 1` (`tab-part-1`) tab.
 * `Assembly 1` (`tab-assembly-1`) and all additional Part/Assembly tabs maintain isolated `StudioDoc`
 * slots so switching `Assembly 1 -> Part 1` atomically switches viewport, browser tree, timeline, and ribbon (#1408).
 */
export const ROOT_DOC_SLOT_ID = 'root';

export function isDocOwningTabKind(kind: DocumentTabKind): boolean {
  return kind === 'part' || kind === 'assembly';
}

export function documentSlotForTab(tab: Pick<DocumentTab, 'id' | 'kind'> | null | undefined): string | null {
  if (!tab || !isDocOwningTabKind(tab.kind)) return null;
  if (tab.id === 'tab-part-1') return ROOT_DOC_SLOT_ID;
  return tab.id;
}

export function cloneStudioDoc(doc: StudioDoc): StudioDoc {
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(doc);
    } catch {
      // Fallback below for any non-cloneable transient values
    }
  }
  return JSON.parse(JSON.stringify(doc)) as StudioDoc;
}

export interface DocumentTabDocTransition {
  readonly changed: boolean;
  readonly nextDoc?: StudioDoc;
  readonly previousSlotId: string;
  readonly activeSlotId: string;
  readonly deletedPreviousSlot?: boolean;
}

export type DocumentTabHistoryEntry = WorkHistory<StudioDoc>;

export interface DocumentTabSlotMeta<TBinding = unknown> {
  readonly dirty: boolean;
  readonly projectBinding: TBinding | null;
  readonly savedFileName: string | null;
  readonly undoStack?: readonly DocumentTabHistoryEntry[];
  readonly redoStack?: readonly DocumentTabHistoryEntry[];
  readonly savedActive?: Active | null;
  readonly savedActiveDoc?: StudioDoc | null;
  readonly savedSelection?: Selection | null;
}

export interface TabSlotSaveIdentity {
  readonly slotId: string;
  readonly isRootSlot: boolean;
  readonly effectiveSaveName: string;
  readonly displayLabel: string;
  readonly tabId?: string;
  readonly tabTitle?: string;
}

function sanitizeTabFileSegment(raw: string, fallback: string): string {
  const cleaned = raw
    .replace(/\.bcad$/i, '')
    .replace(/[/\\:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || fallback;
}

/**
 * Resolves a guaranteed-distinct save/version/share/recovery identity per document slot (#1117):
 * - Root slot (`tab-part-1` / `tab-assembly-1`): saves under `rootFileName` (e.g. `Bracket-01`).
 * - Extra Part/Assembly tab slots (`tab-assembly-2`, `tab-part-2`, duplicates, etc.): saves under
 *   `<rootFileName> - <TabTitle>` (guaranteed `!== rootFileName`) so saving an extra tab NEVER
 *   overwrites the root part file or collides with root version/recovery entries.
 */
export function resolveTabSlotSaveIdentity(
  rootFileName: string,
  activeTab: Pick<DocumentTab, 'id' | 'kind' | 'title'> | null | undefined,
  savedFileName?: string | null,
): TabSlotSaveIdentity {
  const baseRoot = rootFileName.replace(/\.bcad$/i, '').trim() || 'Untitled';
  const slotId = documentSlotForTab(activeTab) ?? ROOT_DOC_SLOT_ID;
  if (slotId === ROOT_DOC_SLOT_ID) {
    return {
      slotId: ROOT_DOC_SLOT_ID,
      isRootSlot: true,
      effectiveSaveName: baseRoot,
      displayLabel: baseRoot,
      tabId: activeTab?.id,
      tabTitle: activeTab?.title,
    };
  }
  const safeTab = sanitizeTabFileSegment(activeTab?.title ?? '', slotId);
  const preferred =
    savedFileName && savedFileName.trim().length > 0 && savedFileName.trim().toLowerCase() !== baseRoot.toLowerCase()
      ? savedFileName.replace(/\.bcad$/i, '').trim()
      : `${baseRoot} - ${safeTab}`;
  const effectiveSaveName =
    preferred.toLowerCase() === baseRoot.toLowerCase() ? `${baseRoot} (${slotId})` : preferred;
  return {
    slotId,
    isRootSlot: false,
    effectiveSaveName,
    displayLabel: `${baseRoot} · ${activeTab?.title?.trim() || slotId}`,
    tabId: activeTab?.id,
    tabTitle: activeTab?.title,
  };
}

export interface DocumentTabDocStore<TBinding = unknown> {
  readonly activeSlotId: string;
  reset(state: DocumentTabWorkspaceState): void;
  getDocForTab(tab: Pick<DocumentTab, 'id' | 'kind'>, currentDoc: StudioDoc): StudioDoc;
  getSlotMeta(slotId?: string): DocumentTabSlotMeta<TBinding>;
  setSlotMeta(slotId: string, patch: Partial<DocumentTabSlotMeta<TBinding>>): void;
  snapshotAllDocs(currentDoc: StudioDoc): Record<string, StudioDoc>;
  hydrateAllDocs(slotDocs: Readonly<Record<string, StudioDoc>>, nextActiveSlot?: string): void;
  findOtherDirtySlot(
    excludeSlotId: string,
    currentDoc: StudioDoc,
  ): { readonly slotId: string; readonly doc: StudioDoc; readonly meta: DocumentTabSlotMeta<TBinding> } | null;
  findDrawingCapableSlots(
    tabs: readonly DocumentTab[],
    currentDoc: StudioDoc,
    preferredSlotId?: string | null,
  ): readonly {
    readonly tab: DocumentTab;
    readonly slotId: string;
    readonly doc: StudioDoc;
    readonly hasAuthoredDrawing: boolean;
    readonly annotationCount: number;
  }[];
  switchToTab(tab: Pick<DocumentTab, 'id' | 'kind'>, currentDoc: StudioDoc, fallbackDoc?: StudioDoc): DocumentTabDocTransition;
  addTab(newTab: Pick<DocumentTab, 'id' | 'kind'>, currentDoc: StudioDoc, initialDoc?: StudioDoc): DocumentTabDocTransition;
  duplicateTab(
    sourceTab: Pick<DocumentTab, 'id' | 'kind'>,
    copyTab: Pick<DocumentTab, 'id' | 'kind'>,
    currentDoc: StudioDoc,
  ): DocumentTabDocTransition;
  deleteTab(
    deletedTab: Pick<DocumentTab, 'id' | 'kind'>,
    nextState: DocumentTabWorkspaceState,
    currentDoc: StudioDoc,
  ): DocumentTabDocTransition;
}

function initialSlotForState(state: DocumentTabWorkspaceState): string {
  const active = state.tabs.find(t => t.id === state.activeTabId);
  const activeSlot = documentSlotForTab(active);
  if (activeSlot) return activeSlot;
  const firstDocTab = state.tabs.find(t => isDocOwningTabKind(t.kind));
  return documentSlotForTab(firstDocTab) ?? ROOT_DOC_SLOT_ID;
}

const DEFAULT_SLOT_META: DocumentTabSlotMeta<never> = Object.freeze({
  dirty: false,
  projectBinding: null,
  savedFileName: null,
  undoStack: Object.freeze([]),
  redoStack: Object.freeze([]),
  savedActive: null,
  savedActiveDoc: null,
  savedSelection: null,
});

function docHasDrawableGeometry(doc: StudioDoc | null | undefined): boolean {
  if (!doc) return false;
  if ((doc.instances?.length ?? 0) > 0) return true;
  return doc.nodes.some(
    node =>
      node.kind !== 'sketch' &&
      node.kind !== 'skeleton' &&
      !(node as { suppressed?: boolean }).suppressed,
  );
}

function countAuthoredDrawingAnnotations(doc: StudioDoc | null | undefined): number {
  if (!doc?.drawing) return 0;
  const d = doc.drawing as {
    sections?: unknown[];
    dimensions?: unknown[];
    frames?: unknown[];
    notes?: unknown[];
    datumTargets?: unknown[];
    tables?: unknown[];
    balloons?: boolean;
    sheets?: {
      sections?: unknown[];
      dimensions?: unknown[];
      frames?: unknown[];
      notes?: unknown[];
      datumTargets?: unknown[];
      tables?: unknown[];
      balloons?: boolean;
    }[];
  };
  let count =
    (d.sections?.length ?? 0)
    + (d.dimensions?.length ?? 0)
    + (d.frames?.length ?? 0)
    + (d.notes?.length ?? 0)
    + (d.datumTargets?.length ?? 0)
    + (d.tables?.length ?? 0)
    + (d.balloons ? 1 : 0);
  if (Array.isArray(d.sheets)) {
    for (const s of d.sheets) {
      count +=
        (s?.sections?.length ?? 0)
        + (s?.dimensions?.length ?? 0)
        + (s?.frames?.length ?? 0)
        + (s?.notes?.length ?? 0)
        + (s?.datumTargets?.length ?? 0)
        + (s?.tables?.length ?? 0)
        + (s?.balloons ? 1 : 0);
    }
  }
  return count;
}

function docHasAuthoredDrawing(doc: StudioDoc | null | undefined): boolean {
  if (!doc?.drawing) return false;
  if (countAuthoredDrawingAnnotations(doc) > 0) return true;
  const d = doc.drawing as { sheets?: unknown[]; views?: unknown[] };
  return Boolean((d.sheets?.length ?? 0) > 0 || (d.views?.length ?? 0) > 0);
}

/**
 * Isolated document store for multi-tab Part Studios and Assemblies (#747 / ASM-08 / #1117).
 * Each newly added or duplicated Part or Assembly tab owns an independent `StudioDoc` slot
 * AND independent per-slot `{ dirty, projectBinding, savedFileName }` metadata with zero
 * cross-contamination when switching, saving, versioning, or recovering tabs.
 */
export function createDocumentTabDocStore<TBinding = unknown>(
  initialState: DocumentTabWorkspaceState,
): DocumentTabDocStore<TBinding> {
  let docs = new Map<string, StudioDoc>();
  let slotMeta = new Map<string, DocumentTabSlotMeta<TBinding>>();
  let activeSlotId = initialSlotForState(initialState);

  const readMeta = (slotId: string): DocumentTabSlotMeta<TBinding> =>
    slotMeta.get(slotId) ?? (DEFAULT_SLOT_META as DocumentTabSlotMeta<TBinding>);

  const writeMeta = (slotId: string, patch: Partial<DocumentTabSlotMeta<TBinding>>) => {
    const prev = readMeta(slotId);
    slotMeta.set(slotId, {
      dirty: patch.dirty !== undefined ? patch.dirty : prev.dirty,
      projectBinding: patch.projectBinding !== undefined ? patch.projectBinding : prev.projectBinding,
      savedFileName: patch.savedFileName !== undefined ? patch.savedFileName : prev.savedFileName,
      undoStack: patch.undoStack !== undefined ? patch.undoStack : prev.undoStack,
      redoStack: patch.redoStack !== undefined ? patch.redoStack : prev.redoStack,
      savedActive: patch.savedActive !== undefined ? patch.savedActive : prev.savedActive,
      savedActiveDoc: patch.savedActiveDoc !== undefined ? patch.savedActiveDoc : prev.savedActiveDoc,
      savedSelection: patch.savedSelection !== undefined ? patch.savedSelection : prev.savedSelection,
    });
  };

  const switchToTab = (
    tab: Pick<DocumentTab, 'id' | 'kind'>,
    currentDoc: StudioDoc,
    fallbackDoc?: StudioDoc,
  ): DocumentTabDocTransition => {
    const previousSlotId = activeSlotId;
    const targetSlot = documentSlotForTab(tab);
    if (!targetSlot || targetSlot === activeSlotId) {
      return { changed: false, previousSlotId, activeSlotId };
    }
    docs.set(activeSlotId, currentDoc);
    const nextDoc = docs.get(targetSlot) ?? fallbackDoc ?? emptyDoc();
    docs.set(targetSlot, nextDoc);
    activeSlotId = targetSlot;
    return { changed: true, nextDoc, previousSlotId, activeSlotId };
  };

  return {
    get activeSlotId() {
      return activeSlotId;
    },

    reset(state) {
      docs = new Map<string, StudioDoc>();
      slotMeta = new Map<string, DocumentTabSlotMeta<TBinding>>();
      activeSlotId = initialSlotForState(state);
    },

    getDocForTab(tab, currentDoc) {
      const slot = documentSlotForTab(tab);
      if (!slot || slot === activeSlotId) return currentDoc;
      return docs.get(slot) ?? emptyDoc();
    },

    getSlotMeta(slotId = activeSlotId) {
      return readMeta(slotId);
    },

    setSlotMeta(slotId, patch) {
      writeMeta(slotId, patch);
    },

    snapshotAllDocs(currentDoc) {
      const out: Record<string, StudioDoc> = {};
      for (const [k, v] of docs.entries()) {
        out[k] = v;
      }
      out[activeSlotId] = currentDoc;
      return out;
    },

    hydrateAllDocs(slotDocs, nextActiveSlot) {
      docs = new Map<string, StudioDoc>();
      for (const [k, v] of Object.entries(slotDocs)) {
        if (v && v.format === 'barocss-cad-model' && Array.isArray(v.nodes)) {
          docs.set(k, cloneStudioDoc(v));
        }
      }
      if (nextActiveSlot) {
        activeSlotId = nextActiveSlot;
      }
    },

    findOtherDirtySlot(excludeSlotId, currentDoc) {
      docs.set(activeSlotId, currentDoc);
      for (const [slotId, doc] of docs.entries()) {
        if (slotId === excludeSlotId) continue;
        const m = readMeta(slotId);
        if (m.dirty) {
          return { slotId, doc, meta: m };
        }
      }
      return null;
    },

    findDrawingCapableSlots(tabs, currentDoc, preferredSlotId) {
      docs.set(activeSlotId, currentDoc);
      const seenSlots = new Set<string>();
      const candidates: { tab: DocumentTab; slotId: string; doc: StudioDoc; hasAuthoredDrawing: boolean; annotationCount: number }[] = [];
      for (const tab of tabs) {
        if (!isDocOwningTabKind(tab.kind)) continue;
        const slotId = documentSlotForTab(tab);
        if (!slotId || seenSlots.has(slotId)) continue;
        seenSlots.add(slotId);
        const slotDoc = slotId === activeSlotId ? currentDoc : (docs.get(slotId) ?? emptyDoc());
        if (!docHasDrawableGeometry(slotDoc) && !docHasAuthoredDrawing(slotDoc)) continue;
        candidates.push({
          tab,
          slotId,
          doc: slotDoc,
          hasAuthoredDrawing: docHasAuthoredDrawing(slotDoc),
          annotationCount: countAuthoredDrawingAnnotations(slotDoc),
        });
      }
      candidates.sort((a, b) => {
        const aPref = preferredSlotId && a.slotId === preferredSlotId ? 1 : 0;
        const bPref = preferredSlotId && b.slotId === preferredSlotId ? 1 : 0;
        if (aPref !== bPref) return bPref - aPref;
        if (a.annotationCount !== b.annotationCount) return b.annotationCount - a.annotationCount;
        if (a.hasAuthoredDrawing !== b.hasAuthoredDrawing) return Number(b.hasAuthoredDrawing) - Number(a.hasAuthoredDrawing);
        return 0;
      });
      return candidates;
    },

    switchToTab,

    addTab(newTab, currentDoc, initialDoc) {
      const targetSlot = documentSlotForTab(newTab);
      if (!targetSlot) return { changed: false, previousSlotId: activeSlotId, activeSlotId };
      writeMeta(targetSlot, { dirty: false, projectBinding: null, savedFileName: null, undoStack: [], redoStack: [] });
      return switchToTab(newTab, currentDoc, initialDoc ?? emptyDoc());
    },

    duplicateTab(sourceTab, copyTab, currentDoc) {
      const sourceSlot = documentSlotForTab(sourceTab);
      const copySlot = documentSlotForTab(copyTab);
      if (!sourceSlot || !copySlot) return { changed: false, previousSlotId: activeSlotId, activeSlotId };
      const sourceDoc = sourceSlot === activeSlotId ? currentDoc : (docs.get(sourceSlot) ?? emptyDoc());
      writeMeta(copySlot, { dirty: true, projectBinding: null, savedFileName: null, undoStack: [], redoStack: [] });
      return switchToTab(copyTab, currentDoc, cloneStudioDoc(sourceDoc));
    },

    deleteTab(deletedTab, nextState, _currentDoc) {
      const previousSlotId = activeSlotId;
      const deletedSlot = documentSlotForTab(deletedTab);
      if (!deletedSlot) return { changed: false, previousSlotId, activeSlotId };

      const stillReferenced = nextState.tabs.some(t => documentSlotForTab(t) === deletedSlot);
      if (!stillReferenced) {
        docs.delete(deletedSlot);
        slotMeta.delete(deletedSlot);
      }

      if (deletedSlot !== activeSlotId || stillReferenced) {
        return { changed: false, previousSlotId, activeSlotId };
      }

      const nextActiveTab = nextState.tabs.find(t => t.id === nextState.activeTabId);
      const nextSlot =
        documentSlotForTab(nextActiveTab)
        ?? documentSlotForTab(nextState.tabs.find(t => isDocOwningTabKind(t.kind)))
        ?? ROOT_DOC_SLOT_ID;
      const nextDoc = docs.get(nextSlot) ?? emptyDoc();
      docs.set(nextSlot, nextDoc);
      activeSlotId = nextSlot;
      return { changed: true, nextDoc, previousSlotId, activeSlotId, deletedPreviousSlot: true };
    },
  };
}
