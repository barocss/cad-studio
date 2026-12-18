export type SessionGuardLocale = 'en' | 'ko';

export interface ActiveSessionState {
  readonly documentId: string;
  readonly documentName: string;
  readonly workspaceId: string;
  readonly hasUnsavedChanges: boolean;
  readonly activeCommandId: string | null;
  readonly selectionIds: readonly string[];
}

export interface SessionRestoreSnapshot {
  readonly documentId: string;
  readonly documentName: string;
  readonly workspaceId: string;
  readonly selectionIds: readonly string[];
  readonly capturedAtMs: number;
}

export interface AutoReloadDecision {
  readonly allowReload: boolean;
  readonly reason: 'safe-idle' | 'unsaved-changes' | 'active-command' | 'active-document';
  readonly notice: string | null;
}

export const SESSION_RELOAD_NOTICES: Record<
  SessionGuardLocale,
  {
    readonly unsavedChanges: string;
    readonly activeCommand: string;
    readonly activeDocument: string;
  }
> = {
  en: {
    unsavedChanges: 'Auto-reload paused to protect unsaved changes.',
    activeCommand: 'Auto-reload paused while a modeling command is active.',
    activeDocument: 'Auto-reload paused to keep your current document open.',
  },
  ko: {
    unsavedChanges: '저장되지 않은 변경 사항을 보호하기 위해 자동 새로고침을 보류했습니다.',
    activeCommand: '명령을 실행하는 동안 자동 새로고침을 보류했습니다.',
    activeDocument: '작업 중인 문서를 유지하기 위해 자동 새로고침을 보류했습니다.',
  },
};

export function evaluateAutoReloadRequest(
  session: ActiveSessionState | null,
  locale: SessionGuardLocale = 'en',
): AutoReloadDecision {
  if (!session) {
    return {
      allowReload: true,
      reason: 'safe-idle',
      notice: null,
    };
  }
  const notices = SESSION_RELOAD_NOTICES[locale];
  if (session.hasUnsavedChanges) {
    return {
      allowReload: false,
      reason: 'unsaved-changes',
      notice: notices.unsavedChanges,
    };
  }
  if (session.activeCommandId) {
    return {
      allowReload: false,
      reason: 'active-command',
      notice: notices.activeCommand,
    };
  }
  return {
    allowReload: false,
    reason: 'active-document',
    notice: notices.activeDocument,
  };
}

export function captureSessionRestoreSnapshot(
  session: ActiveSessionState,
  nowMs = Date.now(),
): SessionRestoreSnapshot {
  return {
    documentId: session.documentId,
    documentName: session.documentName,
    workspaceId: session.workspaceId,
    selectionIds: [...session.selectionIds],
    capturedAtMs: nowMs,
  };
}

export function restoreSessionAfterReload(
  snapshot: SessionRestoreSnapshot | null,
  fallbackDocumentId = 'default',
): {
  readonly documentId: string;
  readonly workspaceId: string;
  readonly selectionIds: readonly string[];
  readonly restored: boolean;
} {
  if (!snapshot || !snapshot.documentId.trim()) {
    return {
      documentId: fallbackDocumentId,
      workspaceId: 'model',
      selectionIds: [],
      restored: false,
    };
  }
  return {
    documentId: snapshot.documentId,
    workspaceId: snapshot.workspaceId || 'model',
    selectionIds: [...snapshot.selectionIds],
    restored: true,
  };
}
