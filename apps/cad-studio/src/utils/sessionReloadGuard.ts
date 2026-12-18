import { t as studioT, type StudioLocale } from '../i18n/studioI18n';

export type SessionGuardLocale = StudioLocale;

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
  if (!session.documentId.trim()) {
    throw new RangeError('session.documentId must be a non-empty string.');
  }
  if (session.hasUnsavedChanges) {
    return {
      allowReload: false,
      reason: 'unsaved-changes',
      notice: studioT(locale, 'sessionReload.unsavedChanges'),
    };
  }
  if (session.activeCommandId) {
    return {
      allowReload: false,
      reason: 'active-command',
      notice: studioT(locale, 'sessionReload.activeCommand'),
    };
  }
  return {
    allowReload: false,
    reason: 'active-document',
    notice: studioT(locale, 'sessionReload.activeDocument'),
  };
}

export function captureSessionRestoreSnapshot(
  session: ActiveSessionState,
  nowMs = Date.now(),
): SessionRestoreSnapshot {
  if (!session.documentId.trim()) {
    throw new RangeError('session.documentId must be a non-empty string.');
  }
  if (!Number.isFinite(nowMs) || nowMs < 0) {
    throw new RangeError('nowMs must be a non-negative finite timestamp.');
  }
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
  if (!fallbackDocumentId.trim()) {
    throw new RangeError('fallbackDocumentId must be a non-empty string.');
  }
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
    workspaceId: snapshot.workspaceId.trim() || 'model',
    selectionIds: [...snapshot.selectionIds],
    restored: true,
  };
}
