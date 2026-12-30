import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { applyBeforeUnloadDirtyGuard, formatDocumentWindowTitle } from '../../documentDirtyGuard';
import { saveRecoveryBlobs, type StudioDoc } from '@barocss/cad-model/doc';
import { isLocalTaskRunHost } from '../../../chat/taskRunOffer';
import { useApprovalEvidenceAttachment } from '../../../chat/useApprovalEvidenceAttachment';
import type { ChatContextAttachment } from '../../../chat/viewportHandoff';
import type { WorkHistory } from '../../../state/workOwnership';
import { useProject } from '../../../storage/useProject';
import { loadStudioLocale, t as studioT } from '../../../i18n/studioI18n';
import { openAccepted } from '../../editInPlace';
import { parseEmbedUrl } from '../../embedMode';
import { hasRecoverableContent, keepRecovery, writeRecovery, type Recovery, type RecoveryMeta } from '../../recovery';
import { writeSeamlessReloadHandoff } from '../../seamlessReloadHandoff';
import type { TabSlotSaveIdentity } from '../../documentTabDocs';
import { createStudioProjectCallbacks } from '../../studioProjectCallbacks';
import type { VersionChatRestoreProvenance, VersionChatRestoreReceipt } from '../../../storage/versionChatContext';
import type { StudioMessage } from '../../../chat/transport';
import { useStudioRecoveryOffer } from '../../studioRecoveryActions';
import type { StudioSessionOptions, StudioLateBridgeRef } from './studioSessionTypes';
import type { StudioCoreBootstrap } from './useStudioCoreBootstrap';

export interface StudioDocumentLifecycleParams {
  readonly options?: StudioSessionOptions;
  readonly core: StudioCoreBootstrap;
  readonly lateRefs: StudioLateBridgeRef;
}

/**
 * Document lifecycle: project storage callbacks, recovery offer, version-chat session state, approval attachments, embed config, tab-session bridge, and beforeunload dirty guard.
 */
export function useStudioDocumentLifecycle({ options, core, lateRefs }: StudioDocumentLifecycleParams) {
  const {
    referenceProblems, doc, fileNameNow, dirtyNow, beginOpenIntent, currentOpenScope, isOpenCurrent, engine, revision, inPlaceNow, setFileName, setDirty, workspaceModeExit, viewport, setToast, inPlace, undo, redo, undoStackNow, redoStackNow, fileName, recoveryOff, docNow, workspace, dirty, studioLocale, analysis, surfaceAnalysisSettings, layout,
  } = core;

  const refProblems = referenceProblems.current.get(doc) ?? [];
  const currentDocumentIdentity = useCallback(() => ({ fileName: fileNameNow.current, dirty: dirtyNow.current }), [fileNameNow, dirtyNow]);
  const { offer: recovery, pending: recoveryRequest, dismiss: dismissRecovery } = useStudioRecoveryOffer();

  const liveChatMirrorRef = useRef<{
    messages: readonly StudioMessage[];
    turns: readonly string[];
    sessionId?: string;
  }>({ messages: [], turns: [] });
  const chatAttachmentsRef = useRef<readonly ChatContextAttachment[]>([]);
  const pendingRestoredAttachmentsRef = useRef<readonly ChatContextAttachment[] | null>(null);
  const stagedVersionRestoreMapRef = useRef<WeakMap<StudioDoc, VersionChatRestoreReceipt>>(new WeakMap());
  const [versionChatSyncState, setVersionChatSyncState] = useState<{
    readonly revision: number;
    readonly messages: readonly StudioMessage[];
    readonly turns: readonly string[];
    readonly provenance: VersionChatRestoreProvenance | null;
  }>({
    revision: 0,
    messages: [],
    turns: [],
    provenance: null,
  });

  const resetVersionChatSession = useCallback(() => {
    liveChatMirrorRef.current = { messages: [], turns: [] };
    pendingRestoredAttachmentsRef.current = null;
    setVersionChatSyncState(prev => ({
      revision: prev.revision + 1,
      messages: [],
      turns: [],
      provenance: null,
    }));
  }, []);

  const project = useProject(createStudioProjectCallbacks({
    owner: { onOpenIntent: beginOpenIntent, currentOpenScope, isOpenCurrent },
    evaluation: { part: (next, mode) => engine.part(next, revision.current++, mode), insets: next => engine.verifyStoredInsets(next) },
    document: {
      canReplace: () => openAccepted(inPlaceNow.current), replace: next => lateRefs.current.replaceDoc(next, 'project-open'),
      recordProblems: (next, problems) => referenceProblems.current.set(next, problems),
      clearReferenceChoices: () => lateRefs.current.clearReferenceChoices(), clearComparison: () => lateRefs.current.setCompareBase(null),
      setFileName, setDirty, commitLinkedParts: next => lateRefs.current.commitParts(next),
    },
    switchWhenReady: workspaceModeExit.switchWhenReady, fit: () => viewport.current?.fit(), notice: setToast,
    versionChat: {
      captureChatContext: () => ({
        messages: liveChatMirrorRef.current.messages,
        turns: liveChatMirrorRef.current.turns,
        attachments: chatAttachmentsRef.current,
        sessionId: liveChatMirrorRef.current.sessionId,
      }),
      onChatContextSaveFailed: (_versionLabel, reason) => {
        const locale = loadStudioLocale();
        setToast({
          title: studioT(locale, 'versionChat.saveFailedTitle'),
          hint: studioT(locale, 'versionChat.saveFailedHint', { reason }),
          detail: '',
        });
      },
      onStageVersionChatRestore: (restoredDoc, receipt) => {
        stagedVersionRestoreMapRef.current.set(restoredDoc, receipt);
      },
    },
  }));
  const approvalAttachmentsEnabled = !inPlace && isLocalTaskRunHost(window.location.hostname);
  const approvalAttachments = useApprovalEvidenceAttachment(approvalAttachmentsEnabled,
    () => (project.opening() ? undefined : project.taskSourceKey()));
  const embedConfig = useMemo(() => parseEmbedUrl(typeof window !== 'undefined' ? window.location.search : ''), []);
  useEffect(() => { if (!embedConfig.embed) void project.loadRecent(); }, [embedConfig.embed]);
  const [activeSlotTitleOverride, setActiveSlotTitleOverride] = useState<{
    readonly slotId: string;
    readonly title: string;
  } | null>(null);
  const [labsDemoOrigin, setLabsDemoOrigin] = useState<{
    readonly fileName: string;
    readonly doc: StudioDoc;
    readonly dirty: boolean;
    readonly projectBinding: ReturnType<typeof project.documentBinding>;
    readonly undo: typeof undo;
    readonly redo: typeof redo;
    readonly activeSlotTitleOverride: { readonly slotId: string; readonly title: string } | null;
    readonly originSnapshotJson?: string;
  } | null>(null);
  const labsDemoOriginNow = useRef(labsDemoOrigin);
  labsDemoOriginNow.current = labsDemoOrigin;
  const restoreFromLabsDemoRef = useRef<() => boolean>(() => false);
  const undoStackNowRef = undoStackNow;
  const redoStackNowRef = redoStackNow;
  const effectiveTopBarFileName = activeSlotTitleOverride ? activeSlotTitleOverride.title : fileName;
  const effectiveTopBarFileNameNow = useRef(effectiveTopBarFileName);
  effectiveTopBarFileNameNow.current = effectiveTopBarFileName;
  const analysisNowRef = useRef(analysis);
  analysisNowRef.current = analysis;
  const surfaceAnalysisSettingsNowRef = useRef(surfaceAnalysisSettings);
  surfaceAnalysisSettingsNowRef.current = surfaceAnalysisSettings;
  const dockCollapsedNowRef = useRef(layout.dockCollapsed);
  dockCollapsedNowRef.current = layout.dockCollapsed;
  const dockSheetNowRef = useRef(layout.dockSheet);
  dockSheetNowRef.current = layout.dockSheet;

  const tabSessionBridgeRef = useRef<{
    getActiveIdentity(rootFileName: string): TabSlotSaveIdentity;
    buildRecoveryMeta(rootFileName: string, currentDoc: StudioDoc): RecoveryMeta | undefined;
    onDocumentOpened?(openedDoc: StudioDoc, openedName: string): void;
    onNewPartResetTabs?(): void;
    renameActiveTab?(nextTitle: string): boolean;
    listWorkspacePartTabs?(currentDoc: StudioDoc): readonly { readonly tabId: string; readonly title: string; readonly doc: StudioDoc; readonly isActive: boolean }[];
    createPartTabWithDoc?(nextDoc: StudioDoc, title?: string): { readonly tabId: string; readonly title: string } | null;
    onActiveSlotSaved(
      identity: TabSlotSaveIdentity,
      rootFileName: string,
      savedDoc: StudioDoc,
      projectBinding: ReturnType<typeof project.documentBinding>,
    ): { readonly fileName: string; readonly doc: StudioDoc; readonly meta?: RecoveryMeta } | null;
    restoreFromRecovery(
      offer: Recovery,
      options?: {
        readonly preserveWorkspace?: boolean;
        readonly undoStack?: readonly WorkHistory<StudioDoc>[];
        readonly redoStack?: readonly WorkHistory<StudioDoc>[];
      },
    ): void;
  } | null>(null);
  const seamlessChunkReloadInFlightRef = useRef(false);

  const persistLocalRecovery = useCallback((targetFileName: string, targetDoc: StudioDoc, wanted: () => boolean, explicitMeta?: RecoveryMeta) => {
    const meta = explicitMeta ?? tabSessionBridgeRef.current?.buildRecoveryMeta(targetFileName, targetDoc);
    void keepRecovery(targetFileName, targetDoc, saveRecoveryBlobs, wanted, meta).then(kept => {
      if (kept === 'overtaken') return;
      if (kept === 'ok') { recoveryOff.current = null; return; }
      if (recoveryOff.current === targetFileName) return;
      recoveryOff.current = targetFileName;
      const locale = loadStudioLocale();
      setToast(kept === 'too-large'
        ? { title: studioT(locale, 'sessionToast.recoveryTooLargeTitle'), hint: studioT(locale, 'sessionToast.recoveryTooLargeHint'), detail: '' }
        : { title: studioT(locale, 'sessionToast.noRecoveryTitle'), hint: studioT(locale, 'sessionToast.noRecoveryHint'), detail: '' });
    });
  }, [recoveryOff, setToast]);
  useEffect(() => {
    const flushSyncRecovery = () => {
      if (!dirtyNow.current || inPlaceNow.current || embedConfig.embed || labsDemoOriginNow.current) return;
      if (hasRecoverableContent(docNow.current)) {
        const meta = tabSessionBridgeRef.current?.buildRecoveryMeta(fileNameNow.current, docNow.current);
        writeRecovery(fileNameNow.current, docNow.current, meta);
      }
      persistLocalRecovery(fileNameNow.current, docNow.current, () => true);
    };
    let reloadBypassResetTimer: ReturnType<typeof setTimeout> | null = null;
    const handleBeforeChunkReload = () => {
      if (!embedConfig.embed) {
        const meta = tabSessionBridgeRef.current?.buildRecoveryMeta(fileNameNow.current, docNow.current);
        const activeDisplayLabel = (
          effectiveTopBarFileNameNow.current
          || meta?.displayLabel
          || meta?.tabTitle
          || fileNameNow.current
        ).trim();
        let activeDesignDomain: string | undefined;
        try {
          activeDesignDomain = document
            ?.querySelector<HTMLElement>('[data-design-domain]')
            ?.getAttribute('data-design-domain') ?? undefined;
        } catch {
          // Ignore DOM access issues outside browser context.
        }
        const handoffStatus = writeSeamlessReloadHandoff({
          fileName: fileNameNow.current,
          displayLabel: activeDisplayLabel || undefined,
          designDomain: activeDesignDomain,
          analysis: analysisNowRef.current,
          surfaceAnalysisSettings: surfaceAnalysisSettingsNowRef.current,
          dockCollapsed: dockCollapsedNowRef.current,
          dockSheet: dockSheetNowRef.current,
          doc: docNow.current,
          dirty: dirtyNow.current || Boolean(inPlaceNow.current),
          workspace: workspaceNowRef.current,
          meta,
          undoStack: undoStackNowRef.current,
          redoStack: redoStackNowRef.current,
        });
        // Bypass the browser's native `beforeunload` ("Reload site?") prompt ONLY when the active
        // session was synchronously persisted to sessionStorage for seamless reload restoration (#1345).
        if (handoffStatus === 'ok') {
          seamlessChunkReloadInFlightRef.current = true;
          if (reloadBypassResetTimer !== null) clearTimeout(reloadBypassResetTimer);
          reloadBypassResetTimer = setTimeout(() => {
            seamlessChunkReloadInFlightRef.current = false;
            reloadBypassResetTimer = null;
          }, 5_000);
        }
      }
      if (!embedConfig.embed && !inPlaceNow.current && !labsDemoOriginNow.current && hasRecoverableContent(docNow.current)) {
        const meta = tabSessionBridgeRef.current?.buildRecoveryMeta(fileNameNow.current, docNow.current);
        writeRecovery(fileNameNow.current, docNow.current, meta);
      }
      flushSyncRecovery();
    };
    window.addEventListener('barocss:before-chunk-reload', handleBeforeChunkReload);
    window.addEventListener('pagehide', flushSyncRecovery);
    return () => {
      if (reloadBypassResetTimer !== null) clearTimeout(reloadBypassResetTimer);
      window.removeEventListener('barocss:before-chunk-reload', handleBeforeChunkReload);
      window.removeEventListener('pagehide', flushSyncRecovery);
    };
  }, [docNow, dirtyNow, fileNameNow, inPlaceNow, embedConfig.embed, persistLocalRecovery]);

  const workspaceNowRef = useRef(workspace);
  workspaceNowRef.current = workspace;
  useEffect(() => {
    if (!dirty || inPlace || embedConfig.embed || labsDemoOrigin) return;
    if (project.view.part) {
      const current = () => docNow.current === doc && dirtyNow.current && !inPlaceNow.current && !labsDemoOriginNow.current;
      const t = setTimeout(() => { if (current()) void project.autosave(doc, current); }, 800);
      return () => clearTimeout(t);
    }
    if (!hasRecoverableContent(doc)) return;
    let live = true;
    const t = setTimeout(() => persistLocalRecovery(fileName, doc, () => live && !labsDemoOriginNow.current), 800);
    return () => { live = false; clearTimeout(t); };
  }, [doc, fileName, dirty, project.view.part, inPlace, embedConfig.embed, labsDemoOrigin, persistLocalRecovery]);
  useEffect(() => {
    if (embedConfig.embed || typeof document === 'undefined') return;
    const rawName = effectiveTopBarFileName.trim();
    const partMatch = /^Part Studio\s+(\d+)$/.exec(rawName);
    const asmMatch = /^Assembly\s+(\d+)$/.exec(rawName);
    const dwgMatch = /^Drawing\s+(\d+)$/.exec(rawName);
    const localizedName = partMatch
      ? studioT(studioLocale, 'tabs.default.partStudio', { n: partMatch[1]! })
      : asmMatch
        ? studioT(studioLocale, 'tabs.default.assembly', { n: asmMatch[1]! })
        : dwgMatch
          ? studioT(studioLocale, 'tabs.default.drawing', { n: dwgMatch[1]! })
          : rawName === 'Variables & BOM'
            ? studioT(studioLocale, 'tabs.default.variablesBom')
            : !rawName || rawName === 'Untitled'
              ? studioT(studioLocale, 'file.untitled')
              : rawName;
    document.title = formatDocumentWindowTitle(localizedName, dirty || Boolean(inPlace));
  }, [dirty, effectiveTopBarFileName, embedConfig.embed, inPlace, studioLocale]);
  useEffect(() => {
    if (embedConfig.embed) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (seamlessChunkReloadInFlightRef.current) return;
      applyBeforeUnloadDirtyGuard(e, dirty || Boolean(inPlaceNow.current));
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, embedConfig.embed]);

  return {
    project, embedConfig, tabSessionBridgeRef, refProblems, currentDocumentIdentity, setLabsDemoOrigin, resetVersionChatSession, recovery, persistLocalRecovery, dismissRecovery, chatAttachmentsRef, pendingRestoredAttachmentsRef, approvalAttachmentsEnabled, stagedVersionRestoreMapRef, liveChatMirrorRef, setVersionChatSyncState, versionChatSyncState, approvalAttachments, undoStackNowRef, redoStackNowRef, labsDemoOriginNow, restoreFromLabsDemoRef, activeSlotTitleOverride, setActiveSlotTitleOverride, recoveryRequest, labsDemoOrigin, effectiveTopBarFileName, effectiveTopBarFileNameNow,
  };
}

export type StudioDocumentLifecycle = ReturnType<typeof useStudioDocumentLifecycle>;
