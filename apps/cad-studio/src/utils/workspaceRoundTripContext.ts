export type WorkspaceId = 'design' | 'assembly' | 'simulate' | 'render' | 'manufacture' | 'drawing';

export type SimulationStudyType = 'static' | 'modal' | 'buckling' | 'thermal';

export type RenderPanelTab = 'appearance' | 'lights' | 'scene' | 'camera';

export interface WorkspaceEditContextSnapshot {
  readonly documentId: string;
  readonly selectedIds: readonly string[];
  readonly activeInspectorTab: string | null;
  readonly simulationStudyType?: SimulationStudyType;
  readonly simulationLoadDirection?: 'x' | 'y' | 'z' | 'normal';
  readonly renderTab?: RenderPanelTab;
  readonly renderPresetId?: string | null;
}

export type WorkspaceContextStore = Readonly<Partial<Record<WorkspaceId, WorkspaceEditContextSnapshot>>>;

export interface WorkspaceTransitionResult {
  readonly nextWorkspace: WorkspaceId;
  readonly restoredContext: WorkspaceEditContextSnapshot | null;
  readonly shouldClearForeignInspector: boolean;
  readonly store: WorkspaceContextStore;
}

export function saveWorkspaceContext(
  store: WorkspaceContextStore,
  workspace: WorkspaceId,
  snapshot: WorkspaceEditContextSnapshot,
): WorkspaceContextStore {
  return {
    ...store,
    [workspace]: {
      ...snapshot,
      selectedIds: [...snapshot.selectedIds],
    },
  };
}

export function transitionWorkspaceContext(params: {
  readonly store: WorkspaceContextStore;
  readonly from: WorkspaceId;
  readonly to: WorkspaceId;
  readonly currentSnapshot: WorkspaceEditContextSnapshot;
}): WorkspaceTransitionResult {
  const updatedStore = saveWorkspaceContext(params.store, params.from, params.currentSnapshot);
  const restored = updatedStore[params.to] ?? null;

  return {
    nextWorkspace: params.to,
    restoredContext: restored
      ? {
          ...restored,
          selectedIds: [...restored.selectedIds],
        }
      : null,
    shouldClearForeignInspector: restored === null && params.from !== params.to,
    store: updatedStore,
  };
}
