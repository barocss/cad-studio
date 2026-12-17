import { emptyDoc, type StudioDoc } from '@barocss/cad-model/doc';
import type { DocumentTab, DocumentTabKind, DocumentTabWorkspaceState } from './documentTabs';

/**
 * Shared root slot used by the default `Part Studio 1` (`tab-part-1`) and `Assembly 1` (`tab-assembly-1`)
 * pair of an opened `.bcad` file so switching between Design and Assemble on the primary file
 * keeps the single-file model intact while additional Part/Assembly tabs maintain fully isolated StudioDocs.
 */
export const ROOT_DOC_SLOT_ID = 'root';

export function isDocOwningTabKind(kind: DocumentTabKind): boolean {
  return kind === 'part' || kind === 'assembly';
}

export function documentSlotForTab(tab: Pick<DocumentTab, 'id' | 'kind'> | null | undefined): string | null {
  if (!tab || !isDocOwningTabKind(tab.kind)) return null;
  if (tab.id === 'tab-part-1' || tab.id === 'tab-assembly-1') return ROOT_DOC_SLOT_ID;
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
  readonly activeSlotId: string;
}

export interface DocumentTabDocStore {
  readonly activeSlotId: string;
  reset(state: DocumentTabWorkspaceState): void;
  getDocForTab(tab: Pick<DocumentTab, 'id' | 'kind'>, currentDoc: StudioDoc): StudioDoc;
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

/**
 * Isolated document store for multi-tab Part Studios and Assemblies (#747 / ASM-08).
 * Each newly added or duplicated Part or Assembly tab owns an independent `StudioDoc` slot
 * with zero cross-contamination when switching, editing, duplicating, or deleting tabs.
 */
export function createDocumentTabDocStore(initialState: DocumentTabWorkspaceState): DocumentTabDocStore {
  let docs = new Map<string, StudioDoc>();
  let activeSlotId = initialSlotForState(initialState);

  const switchToTab = (
    tab: Pick<DocumentTab, 'id' | 'kind'>,
    currentDoc: StudioDoc,
    fallbackDoc?: StudioDoc,
  ): DocumentTabDocTransition => {
    const targetSlot = documentSlotForTab(tab);
    if (!targetSlot || targetSlot === activeSlotId) {
      return { changed: false, activeSlotId };
    }
    docs.set(activeSlotId, currentDoc);
    const nextDoc = docs.get(targetSlot) ?? fallbackDoc ?? emptyDoc();
    docs.set(targetSlot, nextDoc);
    activeSlotId = targetSlot;
    return { changed: true, nextDoc, activeSlotId };
  };

  return {
    get activeSlotId() {
      return activeSlotId;
    },

    reset(state) {
      docs = new Map<string, StudioDoc>();
      activeSlotId = initialSlotForState(state);
    },

    getDocForTab(tab, currentDoc) {
      const slot = documentSlotForTab(tab);
      if (!slot || slot === activeSlotId) return currentDoc;
      return docs.get(slot) ?? emptyDoc();
    },

    switchToTab,

    addTab(newTab, currentDoc, initialDoc) {
      const targetSlot = documentSlotForTab(newTab);
      if (!targetSlot) return { changed: false, activeSlotId };
      return switchToTab(newTab, currentDoc, initialDoc ?? emptyDoc());
    },

    duplicateTab(sourceTab, copyTab, currentDoc) {
      const sourceSlot = documentSlotForTab(sourceTab);
      const copySlot = documentSlotForTab(copyTab);
      if (!sourceSlot || !copySlot) return { changed: false, activeSlotId };
      const sourceDoc = sourceSlot === activeSlotId ? currentDoc : (docs.get(sourceSlot) ?? emptyDoc());
      return switchToTab(copyTab, currentDoc, cloneStudioDoc(sourceDoc));
    },

    deleteTab(deletedTab, nextState, _currentDoc) {
      const deletedSlot = documentSlotForTab(deletedTab);
      if (!deletedSlot) return { changed: false, activeSlotId };

      const stillReferenced = nextState.tabs.some(t => documentSlotForTab(t) === deletedSlot);
      if (!stillReferenced) {
        docs.delete(deletedSlot);
      }

      if (deletedSlot !== activeSlotId || stillReferenced) {
        return { changed: false, activeSlotId };
      }

      const nextActiveTab = nextState.tabs.find(t => t.id === nextState.activeTabId);
      const nextSlot =
        documentSlotForTab(nextActiveTab)
        ?? documentSlotForTab(nextState.tabs.find(t => isDocOwningTabKind(t.kind)))
        ?? ROOT_DOC_SLOT_ID;
      const nextDoc = docs.get(nextSlot) ?? emptyDoc();
      docs.set(nextSlot, nextDoc);
      activeSlotId = nextSlot;
      return { changed: true, nextDoc, activeSlotId };
    },
  };
}
