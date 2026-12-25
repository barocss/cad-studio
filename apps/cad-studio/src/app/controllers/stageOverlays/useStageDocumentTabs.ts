import { useCallback, useEffect, useRef, useState } from 'react';
import { emptyDoc, type StudioDoc } from '@barocss/cad-model/doc';
import {
  addDocumentTab,
  closeOtherDocumentTabs,
  deleteDocumentTab,
  duplicateDocumentTab,
  loadDocumentTabs,
  renameDocumentTab,
  reorderDocumentTab,
  saveDocumentTabs,
  selectDocumentTab,
  type DocumentTab,
  type DocumentTabKind,
  type DocumentTabWorkspaceState,
} from '../../documentTabs';
import {
  createDocumentTabDocStore,
  documentSlotForTab,
  isDocOwningTabKind,
  resolveTabSlotSaveIdentity,
  ROOT_DOC_SLOT_ID,
  type DocumentTabDocStore,
  type DocumentTabDocTransition,
} from '../../documentTabDocs';
import { inPlaceBlock } from '../../editInPlace';
import { syncAssemblyInstancesWithWorkspaceParts } from '../../../assembly/workspacePartSync';
import { loadStudioLocale, t as studioT } from '../../../i18n/studioI18n';
import type { StudioSessionController } from '../useStudioSessionController';

export interface StageDocumentTabsController {
  readonly documentTabs: DocumentTabWorkspaceState;
  readonly handleSelectDocumentTab: (tab: DocumentTab) => void;
  readonly handleAddDocumentTab: (kind: DocumentTabKind) => void;
  readonly handleRenameDocumentTab: (tabId: string, nextTitle: string) => void;
  readonly handleDuplicateDocumentTab: (tabId: string) => void;
  readonly handleReorderDocumentTab: (fromIndex: number, toIndex: number) => void;
  readonly handleDeleteDocumentTab: (tabId: string) => void;
  readonly handleCloseOtherDocumentTabs: (keepTabId: string) => void;
  readonly getDrawingRecoveryTargets: () => { tabId: string; slotId: string; title: string }[];
  readonly selectDrawingRecoveryTarget: (tabId: string) => void;
}

export function useStageDocumentTabs(
  c: StudioSessionController & { hudInInspector?: boolean },
): StageDocumentTabsController {
  const { fileName, viewport, workspace } = c;
  const docTabKey = fileName || 'untitled';
  const [documentTabs, setDocumentTabs] = useState<DocumentTabWorkspaceState>(() => loadDocumentTabs(docTabKey));
  const documentTabsRef = useRef(documentTabs);
  documentTabsRef.current = documentTabs;
  type ProjectBinding = ReturnType<typeof c.project.documentBinding>;
  const tabDocsRef = useRef<DocumentTabDocStore<ProjectBinding> | null>(null);
  if (!tabDocsRef.current) {
    tabDocsRef.current = createDocumentTabDocStore<ProjectBinding>(documentTabs);
  }
  const restoringTabStateRef = useRef(false);
  const restoredDocTabKeyRef = useRef<string | null>(null);
  const lastDrawableSlotIdRef = useRef<string | null>(null);
  const lastTabIdByKindRef = useRef<Partial<Record<DocumentTabKind, string>>>({});

  c.tabSessionBridgeRef.current = {
    getActiveIdentity(rootName: string) {
      const tabsState = documentTabsRef.current;
      const activeTab = tabsState.tabs.find(t => t.id === tabsState.activeTabId);
      const slotId = documentSlotForTab(activeTab) ?? ROOT_DOC_SLOT_ID;
      const savedName = tabDocsRef.current?.getSlotMeta(slotId).savedFileName ?? null;
      return resolveTabSlotSaveIdentity(rootName, activeTab, savedName);
    },
    buildRecoveryMeta(rootName: string, currentDoc) {
      const store = tabDocsRef.current;
      const tabsState = documentTabsRef.current;
      const activeTab = tabsState.tabs.find(t => t.id === tabsState.activeTabId);
      const slotId = documentSlotForTab(activeTab) ?? ROOT_DOC_SLOT_ID;
      const savedName = store?.getSlotMeta(slotId).savedFileName ?? null;
      const identity = resolveTabSlotSaveIdentity(rootName, activeTab, savedName);
      return {
        slotId: identity.slotId,
        tabId: identity.tabId,
        tabTitle: identity.tabTitle,
        displayLabel: identity.displayLabel,
        tabState: tabsState,
        tabSlots: store?.snapshotAllDocs(currentDoc),
      };
    },
    renameActiveTab(nextTitle: string) {
      const trimmed = nextTitle.trim();
      if (!trimmed) return false;
      const tabsState = documentTabsRef.current;
      const activeTab = tabsState.tabs.find(t => t.id === tabsState.activeTabId);
      const slotId = documentSlotForTab(activeTab) ?? ROOT_DOC_SLOT_ID;
      if (!activeTab || slotId === ROOT_DOC_SLOT_ID) return false;
      tabDocsRef.current?.setSlotMeta(slotId, { savedFileName: trimmed });
      setDocumentTabs(prev => {
        const next = renameDocumentTab(prev, activeTab.id, trimmed);
        saveDocumentTabs(docTabKey, next);
        return next;
      });
      c.setActiveSlotTitleOverride({ slotId, title: trimmed });
      return true;
    },
    listWorkspacePartTabs(currentDoc) {
      const store = tabDocsRef.current;
      const tabsState = documentTabsRef.current;
      const snapshots = store?.snapshotAllDocs(currentDoc) ?? {};
      const out: { readonly tabId: string; readonly title: string; readonly doc: StudioDoc; readonly isActive: boolean }[] = [];
      for (const tab of tabsState.tabs) {
        if (tab.kind !== 'part') continue;
        const isActive = tab.id === tabsState.activeTabId;
        const slotId = documentSlotForTab(tab) ?? ROOT_DOC_SLOT_ID;
        const tabDoc = isActive ? currentDoc : snapshots[slotId];
        if (!tabDoc || tabDoc.nodes.length === 0) continue;
        out.push({
          tabId: tab.id,
          title: tab.title,
          doc: tabDoc,
          isActive,
        });
      }
      return out;
    },
    onActiveSlotSaved(identity, rootName, savedDoc, projectBinding) {
      const store = tabDocsRef.current;
      if (!store) return null;
      store.setSlotMeta(identity.slotId, {
        dirty: false,
        projectBinding,
        savedFileName: identity.effectiveSaveName,
      });
      if (!identity.isRootSlot) {
        c.setActiveSlotTitleOverride({ slotId: identity.slotId, title: identity.effectiveSaveName });
      }
      const otherDirty = store.findOtherDirtySlot(identity.slotId, savedDoc);
      if (!otherDirty) return null;
      const tabsState = documentTabsRef.current;
      const dirtyTab = tabsState.tabs.find(t => documentSlotForTab(t) === otherDirty.slotId);
      const dirtyIdentity = resolveTabSlotSaveIdentity(rootName, dirtyTab, otherDirty.meta.savedFileName);
      return {
        fileName: rootName,
        doc: otherDirty.doc,
        meta: {
          slotId: dirtyIdentity.slotId,
          tabId: dirtyIdentity.tabId,
          tabTitle: dirtyIdentity.tabTitle,
          displayLabel: dirtyIdentity.displayLabel,
          tabState: tabsState,
          tabSlots: store.snapshotAllDocs(savedDoc),
        },
      };
    },
    restoreFromRecovery(offer, options) {
      const store = tabDocsRef.current;
      if (!store) return;
      const restoredKey = offer.fileName || 'untitled';
      restoringTabStateRef.current = true;
      restoredDocTabKeyRef.current = restoredKey;
      const nextTabs = offer.tabState ?? loadDocumentTabs(restoredKey);
      documentTabsRef.current = nextTabs;
      const activeTab = nextTabs.tabs.find(t => t.id === nextTabs.activeTabId);
      if (activeTab) {
        lastTabIdByKindRef.current[activeTab.kind] = activeTab.id;
      }
      setDocumentTabs(nextTabs);
      saveDocumentTabs(restoredKey, nextTabs);
      const activeSlot = documentSlotForTab(activeTab) ?? offer.slotId ?? ROOT_DOC_SLOT_ID;
      if (offer.tabSlots) {
        store.hydrateAllDocs({ ...offer.tabSlots, [activeSlot]: offer.doc }, activeSlot);
      } else {
        store.reset(nextTabs);
        store.hydrateAllDocs({ [activeSlot]: offer.doc }, activeSlot);
      }
      store.setSlotMeta(activeSlot, {
        dirty: offer.kind !== 'saved',
        projectBinding: null,
        undoStack: [...(options?.undoStack ?? [])],
        redoStack: [...(options?.redoStack ?? [])],
      });
      if (!options?.preserveWorkspace && activeTab && activeTab.workspaceTarget !== workspace) {
        c.requestWorkspace(activeTab.workspaceTarget);
      }
    },
  };

  const applyTabDocTransition = useCallback((transition: DocumentTabDocTransition): boolean => {
    const store = tabDocsRef.current;
    if (!transition.changed || !transition.nextDoc || !store) return true;
    let effectiveTransition = transition;
    if ((transition.nextDoc.instances?.length ?? 0) > 0) {
      const snapshots = store.snapshotAllDocs(c.docNow.current);
      const partTabs: { tabId: string; title: string; doc: StudioDoc }[] = [];
      for (const tab of documentTabsRef.current.tabs) {
        if (tab.kind !== 'part') continue;
        const slotId = documentSlotForTab(tab) ?? ROOT_DOC_SLOT_ID;
        const tabDoc = slotId === transition.previousSlotId ? c.docNow.current : snapshots[slotId];
        if (!tabDoc || tabDoc.nodes.length === 0) continue;
        partTabs.push({ tabId: tab.id, title: tab.title, doc: tabDoc });
      }
      const synced = syncAssemblyInstancesWithWorkspaceParts(transition.nextDoc, partTabs);
      if (synced.changed) {
        effectiveTransition = { ...transition, nextDoc: synced.doc };
      }
    }
    const accepted = c.switchDocumentTabSlot(
      effectiveTransition,
      (dirty, binding, undoStack, redoStack, savedActive, savedSelection, savedActiveDoc) =>
        store.setSlotMeta(effectiveTransition.previousSlotId, {
          dirty,
          projectBinding: binding,
          undoStack,
          redoStack,
          savedActive,
          savedActiveDoc: savedActiveDoc ?? null,
          savedSelection,
        }),
      () => store.getSlotMeta(effectiveTransition.activeSlotId),
    );
    if (!accepted) return false;
    viewport.current?.fit();
    return true;
  }, [c, viewport]);
  const applyTabDocTransitionRef = useRef(applyTabDocTransition);
  applyTabDocTransitionRef.current = applyTabDocTransition;

  useEffect(() => {
    const activeTab = documentTabs.tabs.find((t) => t.id === documentTabs.activeTabId);
    if (activeTab) {
      lastTabIdByKindRef.current[activeTab.kind] = activeTab.id;
      const ownedSlot = documentSlotForTab(activeTab);
      if (
        ownedSlot &&
        (c.doc.nodes.length > 0 || (c.doc.instances?.length ?? 0) > 0 || c.bodies.length > 0 || Boolean(c.doc.drawing))
      ) {
        lastDrawableSlotIdRef.current = ownedSlot;
      }
    }
    const slotId = documentSlotForTab(activeTab) ?? ROOT_DOC_SLOT_ID;
    if (!activeTab || slotId === ROOT_DOC_SLOT_ID) {
      c.setActiveSlotTitleOverride(null);
    } else {
      const savedName = tabDocsRef.current?.getSlotMeta(slotId).savedFileName ?? null;
      c.setActiveSlotTitleOverride({
        slotId,
        title: savedName || activeTab.title || slotId,
      });
    }
  }, [c.bodies.length, c.doc.drawing, c.doc.instances?.length, c.doc.nodes.length, c.setActiveSlotTitleOverride, documentTabs.activeTabId, documentTabs.tabs]);

  useEffect(() => {
    if (restoringTabStateRef.current || restoredDocTabKeyRef.current === docTabKey) {
      restoringTabStateRef.current = false;
      if (restoredDocTabKeyRef.current === docTabKey) {
        restoredDocTabKeyRef.current = null;
      }
      return;
    }
    const loaded = loadDocumentTabs(docTabKey);
    documentTabsRef.current = loaded;
    lastTabIdByKindRef.current = {};
    const initialActive = loaded.tabs.find((t) => t.id === loaded.activeTabId);
    if (initialActive) lastTabIdByKindRef.current[initialActive.kind] = initialActive.id;
    setDocumentTabs(loaded);
    tabDocsRef.current?.reset(loaded);
  }, [docTabKey]);

  // Keep bottom DocumentTabStrip active tab synchronized when top workspace mode changes (#452, #747, #996, #1022).
  useEffect(() => {
    // #1624: During in-context Edit Part, the workspace temporarily switches to 'Design' while
    // editing an assembly instance's part doc. Never swap document tabs or overwrite the Assembly
    // tab slot with the temporary in-place part doc.
    if (c.inPlaceNow.current || c.inPlace) return;
    const prev = documentTabsRef.current;
    const current = prev.tabs.find((tab) => tab.id === prev.activeTabId);
    if (current?.kind === 'bom' && (workspace === 'Assemble' || workspace === 'Design')) return;
    // #996: Downstream workspaces (Render, Manufacture, Simulate) operate directly on an active Assembly tab
    // without ejecting the user back to an empty Part Studio or wiping the Undo stack.
    if (
      current?.kind === 'assembly' &&
      (workspace === 'Render' || workspace === 'Manufacture' || workspace === 'Simulate')
    ) {
      return;
    }
    if (current?.workspaceTarget === workspace) return;
    const targetKind: DocumentTabKind | null =
      workspace === 'Draw'
        ? 'drawing'
        : workspace === 'Assemble'
          ? 'assembly'
          : workspace === 'Design' || workspace === 'Render' || workspace === 'Manufacture' || workspace === 'Simulate'
            ? 'part'
            : null;
    if (!targetKind) return;
    const rememberedId = lastTabIdByKindRef.current[targetKind];
    const rememberedMatch = rememberedId
      ? prev.tabs.find((tab) => tab.id === rememberedId && tab.kind === targetKind)
      : undefined;
    const match =
      rememberedMatch
      ?? prev.tabs.find((tab) => tab.kind === targetKind)
      ?? prev.tabs.find((tab) => tab.workspaceTarget === workspace);
    if (!match || match.id === prev.activeTabId) return;
    if (isDocOwningTabKind(match.kind) && tabDocsRef.current) {
      const curDoc = c.docNow.current;
      const targetDoc = tabDocsRef.current.getDocForTab(match, curDoc);
      const isOpenedAssemblyOnly =
        match.kind === 'assembly'
        && current?.kind === 'part'
        && (curDoc.instances?.length ?? 0) > 0
        && curDoc.nodes.length === 0
        && targetDoc.nodes.length === 0
        && !(targetDoc.instances?.length);
      if (isOpenedAssemblyOnly) {
        const targetSlot = documentSlotForTab(match);
        if (targetSlot) {
          tabDocsRef.current.hydrateAllDocs(
            { ...tabDocsRef.current.snapshotAllDocs(emptyDoc()), [ROOT_DOC_SLOT_ID]: emptyDoc(), [targetSlot]: curDoc },
            targetSlot,
          );
        }
      } else if (!applyTabDocTransitionRef.current(tabDocsRef.current.switchToTab(match, curDoc))) {
        return;
      }
    } else if (match.kind === 'drawing' && tabDocsRef.current) {
      const curDoc = c.docNow.current;
      const curIsEmpty = curDoc.nodes.length === 0 && !(curDoc.instances?.length) && !curDoc.drawing;
      if (curIsEmpty) {
        const candidates = tabDocsRef.current.findDrawingCapableSlots(prev.tabs, curDoc, lastDrawableSlotIdRef.current);
        if (candidates.length > 0) {
          applyTabDocTransitionRef.current(tabDocsRef.current.switchToTab(candidates[0].tab, curDoc));
        }
      }
    }
    lastTabIdByKindRef.current[match.kind] = match.id;
    const next = selectDocumentTab(prev, match.id);
    documentTabsRef.current = next;
    saveDocumentTabs(docTabKey, next);
    setDocumentTabs(next);
  }, [c.docNow, c.inPlace, c.inPlaceNow, docTabKey, workspace]);

  const updateDocumentTabs = useCallback((updater: (prev: DocumentTabWorkspaceState) => DocumentTabWorkspaceState) => {
    setDocumentTabs((prev) => {
      const next = updater(prev);
      documentTabsRef.current = next;
      const activeTab = next.tabs.find((t) => t.id === next.activeTabId);
      if (activeTab) lastTabIdByKindRef.current[activeTab.kind] = activeTab.id;
      saveDocumentTabs(docTabKey, next);
      return next;
    });
  }, [docTabKey]);

  const bomOpenedSpecsRef = useRef(false);
  const openBomTabSurface = useCallback(() => {
    c.setToast(null);
    if (c.leftPanelTab !== 'specs') {
      bomOpenedSpecsRef.current = true;
    }
    c.showLeftTab('specs');
    c.interference.close();
    c.setLibraryOpen(false);
    c.setRebuildOpen(false);
    c.setVariantsOpen(false);
    c.setMeasure(null);
    c.setCutDraft(null);
    if (c.assembly.draft) c.assembly.cancel();
    if (c.stepsShown) c.stepsPanel.onClose();
    if (c.previewMode === 'clearance') c.choosePreview('none');
    if (workspace !== 'Assemble' && workspace !== 'Design') {
      c.requestWorkspace('Assemble');
    }
    c.setBomOpen(true);
    c.layout.setDockCollapsed(false);
    if (!c.dockDocked) c.layout.setDockSheet(true);
  }, [c, workspace]);

  const handleSelectDocumentTab = useCallback((tab: DocumentTab) => {
    const activeInPlace = c.inPlaceNow.current ?? c.inPlace;
    if (activeInPlace) {
      const why = inPlaceBlock(activeInPlace, 'switching tabs');
      if (why) c.setToast({ title: studioT(loadStudioLocale(), 'inPlace.notice.editingTitle'), hint: why, detail: '' });
      return;
    }
    const prevActiveTab = documentTabs.tabs.find((t) => t.id === documentTabs.activeTabId);
    if (isDocOwningTabKind(tab.kind) && tabDocsRef.current) {
      if (!applyTabDocTransition(tabDocsRef.current.switchToTab(tab, c.docNow.current))) return;
    } else if (tab.kind === 'drawing' && tabDocsRef.current) {
      const curDoc = c.docNow.current;
      const curIsEmpty = curDoc.nodes.length === 0 && !(curDoc.instances?.length) && !curDoc.drawing;
      if (curIsEmpty) {
        const candidates = tabDocsRef.current.findDrawingCapableSlots(
          documentTabsRef.current.tabs,
          curDoc,
          lastDrawableSlotIdRef.current,
        );
        if (candidates.length > 0) {
          if (!applyTabDocTransition(tabDocsRef.current.switchToTab(candidates[0].tab, curDoc))) return;
        }
      }
    }
    lastTabIdByKindRef.current[tab.kind] = tab.id;
    updateDocumentTabs((prev) => selectDocumentTab(prev, tab.id));
    if (tab.kind === 'bom') {
      openBomTabSurface();
      return;
    }
    if (prevActiveTab?.kind === 'bom' || bomOpenedSpecsRef.current || c.bomOpen) {
      bomOpenedSpecsRef.current = false;
      c.setBomOpen(false);
      c.setToast(null);
      if (c.leftPanelTab === 'specs') {
        c.setLeftPanelTab('tree');
      }
    }
    if (tab.workspaceTarget !== workspace) {
      c.requestWorkspace(tab.workspaceTarget);
    }
  }, [applyTabDocTransition, c, documentTabs.activeTabId, documentTabs.tabs, openBomTabSurface, updateDocumentTabs, workspace]);

  const handleAddDocumentTab = useCallback((kind: DocumentTabKind) => {
    const activeInPlace = c.inPlaceNow.current ?? c.inPlace;
    if (activeInPlace) {
      const why = inPlaceBlock(activeInPlace, 'adding a tab');
      if (why) c.setToast({ title: studioT(loadStudioLocale(), 'inPlace.notice.editingTitle'), hint: why, detail: '' });
      return;
    }
    const next = addDocumentTab(documentTabs, kind);
    const added = next.tabs.find((t) => t.id === next.activeTabId);
    if (added && isDocOwningTabKind(kind) && tabDocsRef.current) {
      if (!applyTabDocTransition(tabDocsRef.current.addTab(added, c.docNow.current, emptyDoc()))) return;
      documentTabsRef.current = next;
      lastTabIdByKindRef.current[added.kind] = added.id;
      setDocumentTabs(next);
      saveDocumentTabs(docTabKey, next);
      if (added.workspaceTarget !== workspace) c.requestWorkspace(added.workspaceTarget);
      return;
    }
    documentTabsRef.current = next;
    if (added) lastTabIdByKindRef.current[added.kind] = added.id;
    setDocumentTabs(next);
    saveDocumentTabs(docTabKey, next);
    if (kind === 'bom') {
      openBomTabSurface();
    } else if (added && added.workspaceTarget !== workspace) {
      c.requestWorkspace(added.workspaceTarget);
    }
  }, [applyTabDocTransition, c, docTabKey, documentTabs, openBomTabSurface, workspace]);

  const handleRenameDocumentTab = useCallback((tabId: string, nextTitle: string) => {
    const trimmed = nextTitle.trim();
    if (!trimmed) return;
    const targetTab = documentTabsRef.current.tabs.find((t) => t.id === tabId);
    updateDocumentTabs((prev) => renameDocumentTab(prev, tabId, trimmed));
    if (!targetTab) return;
    const slotId = documentSlotForTab(targetTab) ?? ROOT_DOC_SLOT_ID;
    tabDocsRef.current?.setSlotMeta(slotId, { savedFileName: trimmed });
    if (tabId === documentTabsRef.current.activeTabId) {
      if (slotId === ROOT_DOC_SLOT_ID) {
        c.setFileName(trimmed);
      } else {
        c.setActiveSlotTitleOverride({ slotId, title: trimmed });
      }
    }
  }, [c, updateDocumentTabs]);

  const handleDuplicateDocumentTab = useCallback((tabId: string) => {
    const sourceTab = documentTabs.tabs.find((t) => t.id === tabId);
    const next = duplicateDocumentTab(documentTabs, tabId);
    const copyTab = next.tabs.find((t) => t.id === next.activeTabId);
    documentTabsRef.current = next;
    if (copyTab) lastTabIdByKindRef.current[copyTab.kind] = copyTab.id;
    setDocumentTabs(next);
    saveDocumentTabs(docTabKey, next);
    if (sourceTab && copyTab && isDocOwningTabKind(sourceTab.kind) && tabDocsRef.current) {
      applyTabDocTransition(tabDocsRef.current.duplicateTab(sourceTab, copyTab, c.docNow.current));
      if (copyTab.workspaceTarget !== workspace) c.requestWorkspace(copyTab.workspaceTarget);
    }
  }, [applyTabDocTransition, c, docTabKey, documentTabs, workspace]);

  const handleReorderDocumentTab = useCallback((fromIndex: number, toIndex: number) => {
    updateDocumentTabs((prev) => reorderDocumentTab(prev, fromIndex, toIndex));
  }, [updateDocumentTabs]);

  const handleDeleteDocumentTab = useCallback((tabId: string) => {
    const deletedTab = documentTabs.tabs.find((t) => t.id === tabId);
    const next = deleteDocumentTab(documentTabs, tabId);
    setDocumentTabs(next);
    saveDocumentTabs(docTabKey, next);
    if (deletedTab && tabDocsRef.current) {
      applyTabDocTransition(tabDocsRef.current.deleteTab(deletedTab, next, c.docNow.current));
      const nextActive = next.tabs.find((t) => t.id === next.activeTabId);
      if (nextActive && isDocOwningTabKind(nextActive.kind) && nextActive.workspaceTarget !== workspace) {
        c.requestWorkspace(nextActive.workspaceTarget);
      }
    }
  }, [applyTabDocTransition, c, docTabKey, documentTabs, workspace]);

  const handleCloseOtherDocumentTabs = useCallback((keepTabId: string) => {
    const prev = documentTabsRef.current;
    const next = closeOtherDocumentTabs(prev, keepTabId);
    if (next === prev) return;
    const removedTabs = prev.tabs.filter((t) => !next.tabs.some((n) => n.id === t.id));
    documentTabsRef.current = next;
    setDocumentTabs(next);
    saveDocumentTabs(docTabKey, next);
    if (tabDocsRef.current) {
      for (const removed of removedTabs) {
        const transition = tabDocsRef.current.deleteTab(removed, next, c.docNow.current);
        if (transition.changed) {
          applyTabDocTransition(transition);
        }
      }
      const nextActive = next.tabs.find((t) => t.id === next.activeTabId);
      if (nextActive && isDocOwningTabKind(nextActive.kind) && nextActive.workspaceTarget !== workspace) {
        c.requestWorkspace(nextActive.workspaceTarget);
      }
    }
  }, [applyTabDocTransition, c, docTabKey, workspace]);

  const getDrawingRecoveryTargets = useCallback(() => {
    return (tabDocsRef.current?.findDrawingCapableSlots(
      documentTabs.tabs,
      c.docNow.current,
      lastDrawableSlotIdRef.current,
    ) ?? []).map(item => ({
      tabId: item.tab.id,
      slotId: item.slotId,
      title: item.tab.title,
    }));
  }, [c.docNow, documentTabs.tabs]);

  const selectDrawingRecoveryTarget = useCallback((tabId: string) => {
    const targetTab = documentTabsRef.current.tabs.find(t => t.id === tabId);
    if (targetTab && isDocOwningTabKind(targetTab.kind) && tabDocsRef.current) {
      lastTabIdByKindRef.current[targetTab.kind] = targetTab.id;
      applyTabDocTransition(tabDocsRef.current.switchToTab(targetTab, c.docNow.current));
    }
  }, [applyTabDocTransition, c.docNow]);

  return {
    documentTabs,
    handleSelectDocumentTab,
    handleAddDocumentTab,
    handleRenameDocumentTab,
    handleDuplicateDocumentTab,
    handleReorderDocumentTab,
    handleDeleteDocumentTab,
    handleCloseOtherDocumentTabs,
    getDrawingRecoveryTargets,
    selectDrawingRecoveryTarget,
  };
}
