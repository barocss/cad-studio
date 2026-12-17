export interface PendingPreselectCommand {
  commandId: string;
  originWorkspace: string;
  originTab: string;
  sketchId: string;
}

export interface SketchCompletionReturnPlan {
  shouldReturnToCommand: boolean;
  targetWorkspace: string | null;
  targetTab: string | null;
  commandId: string | null;
  attachedSketchId: string | null;
}

export function createPendingPreselectCommand(
  commandId: string,
  originWorkspace: string,
  originTab: string,
  sketchId: string,
): PendingPreselectCommand {
  return {
    commandId: commandId.trim(),
    originWorkspace: originWorkspace.trim(),
    originTab: originTab.trim(),
    sketchId: sketchId.trim(),
  };
}

export function resolveSketchCompletionReturn(
  pending: PendingPreselectCommand | null | undefined,
  completedSketchId: string,
  cancelled: boolean,
): SketchCompletionReturnPlan {
  if (!pending || cancelled || pending.sketchId !== completedSketchId.trim()) {
    return {
      shouldReturnToCommand: false,
      targetWorkspace: null,
      targetTab: null,
      commandId: null,
      attachedSketchId: null,
    };
  }

  return {
    shouldReturnToCommand: true,
    targetWorkspace: pending.originWorkspace,
    targetTab: pending.originTab,
    commandId: pending.commandId,
    attachedSketchId: completedSketchId.trim(),
  };
}
