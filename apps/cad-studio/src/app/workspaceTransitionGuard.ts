export interface WorkspaceTransitionInput {
  fromWorkspace: string;
  toWorkspace: string;
  hasPendingUndoCommit: boolean;
  hasInMemoryDocument: boolean;
  documentRevision: number;
  lastSavedRevision: number;
}

export interface WorkspaceTransitionPlan {
  shouldFlushHistoryBeforeSwitch: boolean;
  shouldAllowPageReload: boolean;
  shouldShowRecoveryDialog: boolean;
  transitionToken: string;
}

export function planWorkspaceTransition(
  input: WorkspaceTransitionInput,
): WorkspaceTransitionPlan {
  const isDifferentWorkspace = input.fromWorkspace !== input.toWorkspace;
  const shouldFlushHistoryBeforeSwitch =
    isDifferentWorkspace && input.hasPendingUndoCommit;
  const shouldAllowPageReload = !input.hasInMemoryDocument;
  const shouldShowRecoveryDialog =
    !input.hasInMemoryDocument && input.documentRevision > input.lastSavedRevision;

  return {
    shouldFlushHistoryBeforeSwitch,
    shouldAllowPageReload,
    shouldShowRecoveryDialog,
    transitionToken: `${input.fromWorkspace}->${input.toWorkspace}@r${input.documentRevision}`,
  };
}

export function shouldSuppressPostSwitchRecoveryPrompt(
  hasInMemoryDocument: boolean,
  completedCleanSwitch: boolean,
): boolean {
  return hasInMemoryDocument && completedCleanSwitch;
}
