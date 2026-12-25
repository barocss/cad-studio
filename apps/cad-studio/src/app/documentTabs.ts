export type DocumentTabKind = 'part' | 'assembly' | 'drawing' | 'bom';

export type DocumentTabWorkspaceTarget = 'Design' | 'Assemble' | 'Draw';

export interface DocumentTab {
  readonly id: string;
  readonly kind: DocumentTabKind;
  readonly title: string;
  readonly workspaceTarget: DocumentTabWorkspaceTarget;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface DocumentTabWorkspaceState {
  readonly activeTabId: string;
  readonly tabs: readonly DocumentTab[];
}

const STORAGE_PREFIX = 'barocss.studio.documentTabs.v1:';

function normalizeDocKey(docKey: string): string {
  const cleaned = docKey.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '_');
  return cleaned || 'untitled';
}

function makeTabId(kind: DocumentTabKind): string {
  return `tab-${kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function workspaceTargetForTabKind(kind: DocumentTabKind): DocumentTabWorkspaceTarget {
  switch (kind) {
    case 'assembly':
      return 'Assemble';
    case 'drawing':
      return 'Draw';
    case 'part':
    case 'bom':
    default:
      return 'Design';
  }
}

export function defaultTabTitleForKind(kind: DocumentTabKind, index: number): string {
  switch (kind) {
    case 'part':
      return `Part Studio ${index}`;
    case 'assembly':
      return `Assembly ${index}`;
    case 'drawing':
      return `Drawing ${index}`;
    case 'bom':
      return index === 1 ? 'Variables & BOM' : `Variables & BOM ${index}`;
  }
}

export function createDefaultDocumentTabs(nowIso = new Date().toISOString()): DocumentTabWorkspaceState {
  const tabs: DocumentTab[] = [
    {
      id: 'tab-part-1',
      kind: 'part',
      title: 'Part Studio 1',
      workspaceTarget: 'Design',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'tab-assembly-1',
      kind: 'assembly',
      title: 'Assembly 1',
      workspaceTarget: 'Assemble',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'tab-drawing-1',
      kind: 'drawing',
      title: 'Drawing 1',
      workspaceTarget: 'Draw',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'tab-bom-1',
      kind: 'bom',
      title: 'Variables & BOM',
      workspaceTarget: 'Design',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
  return { activeTabId: tabs[0].id, tabs };
}

export function addDocumentTab(
  state: DocumentTabWorkspaceState,
  kind: DocumentTabKind,
  customTitle?: string,
  nowIso = new Date().toISOString(),
): DocumentTabWorkspaceState {
  const sameKindCount = state.tabs.filter((t) => t.kind === kind).length;
  const title = customTitle?.trim() || defaultTabTitleForKind(kind, sameKindCount + 1);
  const nextTab: DocumentTab = {
    id: makeTabId(kind),
    kind,
    title,
    workspaceTarget: workspaceTargetForTabKind(kind),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  return {
    activeTabId: nextTab.id,
    tabs: [...state.tabs, nextTab],
  };
}

export function renameDocumentTab(
  state: DocumentTabWorkspaceState,
  tabId: string,
  nextTitle: string,
  nowIso = new Date().toISOString(),
): DocumentTabWorkspaceState {
  const trimmed = nextTitle.trim();
  if (!trimmed) return state;
  return {
    ...state,
    tabs: state.tabs.map((tab) =>
      tab.id === tabId ? { ...tab, title: trimmed, updatedAt: nowIso } : tab,
    ),
  };
}

export function duplicateDocumentTab(
  state: DocumentTabWorkspaceState,
  tabId: string,
  nowIso = new Date().toISOString(),
  copySuffix = 'Copy',
): DocumentTabWorkspaceState {
  const idx = state.tabs.findIndex((t) => t.id === tabId);
  if (idx < 0) return state;
  const source = state.tabs[idx];
  const suffix = copySuffix.trim() || 'Copy';
  const copy: DocumentTab = {
    ...source,
    id: makeTabId(source.kind),
    title: `${source.title} ${suffix}`,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const nextTabs = [...state.tabs];
  nextTabs.splice(idx + 1, 0, copy);
  return {
    activeTabId: copy.id,
    tabs: nextTabs,
  };
}

export function reorderDocumentTab(
  state: DocumentTabWorkspaceState,
  fromIndex: number,
  toIndex: number,
): DocumentTabWorkspaceState {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= state.tabs.length ||
    toIndex >= state.tabs.length ||
    fromIndex === toIndex
  ) {
    return state;
  }
  const nextTabs = [...state.tabs];
  const [moved] = nextTabs.splice(fromIndex, 1);
  nextTabs.splice(toIndex, 0, moved);
  return {
    ...state,
    tabs: nextTabs,
  };
}

export function isDocumentTabClosable(
  state: DocumentTabWorkspaceState,
  tabId: string,
): boolean {
  if (state.tabs.length <= 1) return false;
  const tab = state.tabs.find((t) => t.id === tabId);
  if (!tab) return false;
  if (tab.kind === 'part') {
    const partCount = state.tabs.filter((t) => t.kind === 'part').length;
    if (partCount <= 1) return false;
  }
  return true;
}

export function closeOtherDocumentTabs(
  state: DocumentTabWorkspaceState,
  keepTabId: string,
): DocumentTabWorkspaceState {
  const keep = state.tabs.find((t) => t.id === keepTabId);
  if (!keep) return state;
  const firstPartId = state.tabs.find((t) => t.kind === 'part')?.id;
  const nextTabs = state.tabs.filter((t) => {
    if (t.id === keepTabId) return true;
    if (keep.kind !== 'part' && t.id === firstPartId) return true;
    return false;
  });
  if (nextTabs.length === state.tabs.length) return state;
  const activeTabId = nextTabs.some((t) => t.id === state.activeTabId) ? state.activeTabId : keepTabId;
  return { activeTabId, tabs: nextTabs };
}

export function deleteDocumentTab(
  state: DocumentTabWorkspaceState,
  tabId: string,
): DocumentTabWorkspaceState {
  if (state.tabs.length <= 1) return state;
  const idx = state.tabs.findIndex((t) => t.id === tabId);
  if (idx < 0) return state;
  const nextTabs = state.tabs.filter((t) => t.id !== tabId);
  const activeTabId =
    state.activeTabId === tabId
      ? nextTabs[Math.max(0, idx - 1)].id
      : state.activeTabId;
  return {
    activeTabId,
    tabs: nextTabs,
  };
}

export function selectDocumentTab(
  state: DocumentTabWorkspaceState,
  tabId: string,
): DocumentTabWorkspaceState {
  if (!state.tabs.some((t) => t.id === tabId)) return state;
  return { ...state, activeTabId: tabId };
}

export function loadDocumentTabs(docKey: string): DocumentTabWorkspaceState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createDefaultDocumentTabs();
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + normalizeDocKey(docKey));
    if (!raw) return createDefaultDocumentTabs();
    const parsed = JSON.parse(raw) as Partial<DocumentTabWorkspaceState>;
    if (!Array.isArray(parsed.tabs) || parsed.tabs.length === 0) {
      return createDefaultDocumentTabs();
    }
    const activeTabId =
      typeof parsed.activeTabId === 'string' && parsed.tabs.some((t) => t.id === parsed.activeTabId)
        ? parsed.activeTabId
        : parsed.tabs[0].id;
    return { activeTabId, tabs: parsed.tabs };
  } catch {
    return createDefaultDocumentTabs();
  }
}

export function saveDocumentTabs(docKey: string, state: DocumentTabWorkspaceState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      STORAGE_PREFIX + normalizeDocKey(docKey),
      JSON.stringify(state),
    );
  } catch {
    // ignore storage errors
  }
}

export interface ActiveDocumentTabContext {
  readonly documentName: string;
  readonly activeTab: DocumentTab;
  readonly isWorkspaceAligned: boolean;
  readonly recommendedTabId: string;
}

/**
 * Reconciles the top document name, bottom document tab strip, and current workspace
 * (`Design` / `Assemble` / `Draw`) so BOM/inspector surfaces always reflect the active document (#1031).
 */
export function resolveActiveDocumentTabContext(
  state: DocumentTabWorkspaceState,
  activeDocName: string | undefined,
  workspace: string,
  untitledFallback = 'Untitled',
): ActiveDocumentTabContext {
  const documentName = (activeDocName ?? '').trim() || untitledFallback;
  const activeTab = state.tabs.find(tab => tab.id === state.activeTabId) ?? state.tabs[0]!;
  const target: DocumentTabWorkspaceTarget =
    workspace === 'Assemble' ? 'Assemble' : workspace === 'Draw' ? 'Draw' : 'Design';
  const isWorkspaceAligned = activeTab.workspaceTarget === target;
  const recommended = isWorkspaceAligned
    ? activeTab
    : (state.tabs.find(tab => tab.workspaceTarget === target) ?? activeTab);
  return {
    documentName,
    activeTab,
    isWorkspaceAligned,
    recommendedTabId: recommended.id,
  };
}
