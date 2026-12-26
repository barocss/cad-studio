import { useCallback, useEffect, useMemo, useState } from 'react';
import { isOpenPathSketchNode } from '../../../sketch/openPathSweepBridge';
import { commands, patchValues } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { useAiRuntime } from '../../../chat/useAiRuntime';
import { clearChatAttachments } from '../../../chat/viewportHandoff';
import { workEditRefusal } from '../../../state/workOwnership';
import { createCommandHudActions } from '../../commandHudActions';
import type { Active } from '../../commandState';
import { loadStudioLocale, t as studioT } from '../../../i18n/studioI18n';
import { localizedCommandTooltipLabel } from '../../../ui/commandI18n';
import { loadStarterCatalogKind } from '../../starterCatalogs';
import { createStudioDocumentEntryActions, studioDocHasAuthoredContent } from '../../studioDocumentEntryActions';
import { retireDocumentOpenNotice } from '../../studioNotice';
import { computeVersionRestoreProvenance, type VersionChatRestoreMode } from '../../../storage/versionChatContext';
import type { StudioMessage } from '../../../chat/transport';
import { createStudioVersionActions } from '../../studioVersionActions';
import { useFeatureDiagnostic } from '../../useFeatureDiagnostic';
import { useStudioChatAndHealth } from '../useStudioChatAndHealth';
import type { StudioCoreBootstrap } from './useStudioCoreBootstrap';
import type { StudioDocumentLifecycle } from './useStudioDocumentLifecycle';
import type { StudioEvaluationAndCommits } from './useStudioEvaluationAndCommits';
import type { StudioTnpAndCommands } from './useStudioTnpAndCommands';
import type { StudioSketchAndGestures } from './useStudioSketchAndGestures';
import type { StudioPickingAndDocuments } from './useStudioPickingAndDocuments';
import type { StudioPrintAndKeyboard } from './useStudioPrintAndKeyboard';
import type { StudioViewportAndBrowser } from './useStudioViewportAndBrowser';
import type { StudioSweepAndEdgeActions } from './useStudioSweepAndEdgeActions';

export interface StudioVersionAndHudParams {
  readonly core: StudioCoreBootstrap;
  readonly lifecycle: StudioDocumentLifecycle;
  readonly evalAndCommits: StudioEvaluationAndCommits;
  readonly tnpAndCommands: StudioTnpAndCommands;
  readonly sketchAndGestures: StudioSketchAndGestures;
  readonly pickingAndDocuments: StudioPickingAndDocuments;
  readonly printAndKeyboard: StudioPrintAndKeyboard;
  readonly viewportAndBrowser: StudioViewportAndBrowser;
  readonly sweepAndEdgeActions: StudioSweepAndEdgeActions;
}

/**
 * Version chat restore & provenance sync, command HUD actions, hole fastener sizing, feature diagnostics, AI runtime & chat health, and document entry actions.
 */
export function useStudioVersionAndHud({ core, lifecycle, evalAndCommits, tnpAndCommands, sketchAndGestures, pickingAndDocuments, printAndKeyboard, viewportAndBrowser, sweepAndEdgeActions }: StudioVersionAndHudParams) {
  const {
    sketch, doc, docNow, busy, workOwnership, acceptanceScope, workCompletion, docState, pendingSketchLaunch, setPendingSketchLaunch, setToast, pendingBlankSketchDoc, setPendingBlankSketchDoc, bodies, openIntent, marker, cutDraft, setChat, setDirty, viewport, activeStore, canChangeDocument, hudValues, commandApply, setActive, drawing, rendering, setSelection, setChatOutbox, instanceBodies, active, editNode, inPlace, viewBackend, selection, instanceSel, directSel, workerFailure, chatSelection, setInstanceSel, setDirectSel, fileName, setFileName, workspaceModeExit, commandDraft, nodeEditorDraft, versionsOpen, setVersionsOpen, store, fileNameNow,
  } = core;
  const {
    stagedVersionRestoreMapRef, liveChatMirrorRef, pendingRestoredAttachmentsRef, setVersionChatSyncState, versionChatSyncState, project, approvalAttachmentsEnabled, approvalAttachments, refProblems, dismissRecovery, activeSlotTitleOverride, tabSessionBridgeRef,
  } = lifecycle;
  const {
    fresh, evaluated, cancel, shownDoc, evaluateVersion, setCompareBase, commit, commandDoc, commandPreview, lastTyped, handleDrag, smartAutoCommitRef, quickstartHiddenOnStartup, modelUnavailable, section, sectionLive, sectionExactShown, excludedSectionInstances, rebuildStore, assembly, interference, cageEdRef,
  } = evalAndCommits;
  const {
    apply,
  } = tnpAndCommands;
  const {
    sketchSession,
  } = sketchAndGestures;
  const {
    startRef, replaceDoc, spec, specRunning, specStale, undoNow, sessionBlocked, cancelLocalCandidateReview,
  } = pickingAndDocuments;
  const {
    setChatAttachments, applyHudRef,
  } = printAndKeyboard;
  const {
    effectiveDisplayMode, printWarnings,
  } = viewportAndBrowser;
  const {
    pendingOpenPathSweep, setPendingOpenPathSweep, editOpenPathSweepSection, createOpenPathSweepFromDocSketch,
  } = sweepAndEdgeActions;

  useEffect(() => {
    if (!pendingOpenPathSweep || sketch || doc !== pendingOpenPathSweep.expectedDoc || doc !== docNow.current) return;
    if (!fresh || busy) return;
    if (workEditRefusal(workOwnership.current, acceptanceScope, workCompletion.current)) return;
    const pending = pendingOpenPathSweep;
    setPendingOpenPathSweep(null);
    if (pending.existingSweepIndex !== undefined) {
      editOpenPathSweepSection(pending.existingSweepIndex, {
        profileKind: pending.opts.profileKind === 'rectangle' ? 'rectangle' : 'circle',
        diameterMm: pending.opts.diameterMm,
        wallMm: pending.opts.wallMm,
        widthMm: pending.opts.widthMm,
        heightMm: pending.opts.heightMm,
      });
      return;
    }
    createOpenPathSweepFromDocSketch(pending.sketchIndex, pending.opts);
  }, [pendingOpenPathSweep, sketch, doc, fresh, busy, acceptanceScope, docState.workCompletionVersion, workOwnership, workCompletion, docNow, createOpenPathSweepFromDocSketch, editOpenPathSweepSection]);

  useEffect(() => {
    if (!pendingSketchLaunch || sketch || doc !== pendingSketchLaunch.expectedDoc || doc !== docNow.current) return;
    if (!pendingSketchLaunch.empty && (!fresh || busy || evaluated !== doc)) return;
    if (workEditRefusal(workOwnership.current, acceptanceScope, workCompletion.current)) return;
    const pending = pendingSketchLaunch;
    setPendingSketchLaunch(null);
    if (
      !pending.empty &&
      pending.sketchIndex !== undefined &&
      (pending.cmd.id === 'sweep-curve' || pending.cmd.id === 'pipe') &&
      isOpenPathSketchNode(doc.nodes[pending.sketchIndex])
    ) {
      createOpenPathSweepFromDocSketch(pending.sketchIndex, {
        profileKind: 'circle',
        diameterMm: 8,
        wallMm: 0,
      });
      return;
    }
    const launched = startRef.current(pending.cmd, pending.initial);
    const locale = loadStudioLocale();
    const pendingCmdLabel = localizedCommandTooltipLabel(pending.cmd, (k, vars) => studioT(locale, k, vars));
    if (pending.empty) {
      setToast({
        title: studioT(locale, 'sessionToast.emptySketchDiscardedTitle'),
        hint: studioT(locale, launched ? 'sessionToast.cmdStartedHint' : 'sessionToast.cmdNotStartedNoProfileHint', { label: pendingCmdLabel }),
        detail: '',
      });
      return;
    }
    if (pending.sketchIndex !== undefined) {
      const idx = pending.sketchIndex;
      setToast({
        title: launched
          ? studioT(locale, 'sessionToast.sketchAutoFinishedWithCmd', { index: idx + 1, label: pendingCmdLabel })
          : studioT(locale, 'sessionToast.sketchAutoFinished', { index: idx + 1 }),
        hint: launched
          ? studioT(locale, 'sessionToast.sketchAutoFinishedHint')
          : studioT(locale, 'sessionToast.sketchNeedsMoreHint', { label: pendingCmdLabel }),
        detail: '',
        action: {
          label: studioT(locale, 'sessionToast.editSketchAction'),
          run: () => {
            setToast(null);
            cancel();
            sketchSession.sketchActions.editSketch(idx, docNow.current);
          },
        },
      });
    }
  }, [pendingSketchLaunch, sketch, doc, evaluated, fresh, busy, acceptanceScope, docState.workCompletionVersion, workOwnership, workCompletion, cancel, docNow, sketchSession.sketchActions, setToast, createOpenPathSweepFromDocSketch]);
  useEffect(() => {
    if (!pendingBlankSketchDoc) return;
    if (sketch || doc !== pendingBlankSketchDoc) {
      setPendingBlankSketchDoc(null);
      return;
    }
    if (doc !== docNow.current || !fresh || busy) return;
    if (workEditRefusal(workOwnership.current, acceptanceScope, workCompletion.current)) return;
    setPendingBlankSketchDoc(null);
    const sketchCmd = commands.find(command => command.id === 'sketch');
    if (sketchCmd) startRef.current(sketchCmd);
  }, [pendingBlankSketchDoc, sketch, doc, fresh, busy, acceptanceScope, docState.workCompletionVersion, workOwnership, workCompletion, docNow]);
  const applyAcceptedVersionChatRestore = useCallback((beforeDoc: StudioDoc, restoredDoc: StudioDoc) => {
    const receipt = stagedVersionRestoreMapRef.current.get(restoredDoc);
    if (!receipt) return;
    stagedVersionRestoreMapRef.current.delete(restoredDoc);
    const resolved = computeVersionRestoreProvenance({
      receipt,
      beforeDoc,
      restoredDoc,
      beforeTurnsCount: liveChatMirrorRef.current.turns.length,
    });
    liveChatMirrorRef.current = {
      messages: resolved.nextMessages,
      turns: resolved.nextTurns,
      sessionId: undefined,
    };
    pendingRestoredAttachmentsRef.current = resolved.nextAttachments;
    setChatAttachments([...resolved.nextAttachments]);
    setVersionChatSyncState(prev => ({
      revision: prev.revision + 1,
      messages: resolved.nextMessages,
      turns: resolved.nextTurns,
      provenance: resolved.provenance,
    }));
  }, []);

  const switchRestoredChatMode = useCallback((nextMode: VersionChatRestoreMode) => {
    setVersionChatSyncState(prev => {
      const prov = prev.provenance;
      if (!prov) return prev;
      if (nextMode === 'branch') {
        liveChatMirrorRef.current = { messages: [], turns: [], sessionId: undefined };
        setChatAttachments(clearChatAttachments());
        return {
          revision: prev.revision + 1,
          messages: [],
          turns: [],
          provenance: {
            ...prov,
            chatMode: 'branched-fresh',
            firstTurnPending: true,
          },
        };
      }
      if (!prov.savedSnapshot) return prev;
      liveChatMirrorRef.current = {
        messages: prov.savedSnapshot.messages,
        turns: prov.savedSnapshot.turns,
        sessionId: undefined,
      };
      setChatAttachments([...prov.savedSnapshot.attachments]);
      return {
        revision: prev.revision + 1,
        messages: prov.savedSnapshot.messages,
        turns: prov.savedSnapshot.turns,
        provenance: {
          ...prov,
          chatMode: 'restored-context',
          firstTurnPending: true,
        },
      };
    });
  }, []);

  const versionChatSync = useMemo(() => ({
    revision: versionChatSyncState.revision,
    messages: versionChatSyncState.messages,
    turns: versionChatSyncState.turns,
    provenance: versionChatSyncState.provenance,
    onSync: (state: { readonly messages: readonly StudioMessage[]; readonly turns: readonly string[]; readonly sessionId?: string }) => {
      liveChatMirrorRef.current = state;
    },
    onReset: () => {
      liveChatMirrorRef.current = { messages: [], turns: [], sessionId: undefined };
      setVersionChatSyncState(prev => (prev.provenance ? { ...prev, provenance: null } : prev));
    },
    onSwitchRestoreChatMode: switchRestoredChatMode,
    onDismissProvenance: () => {
      setVersionChatSyncState(prev => (prev.provenance ? { ...prev, provenance: null } : prev));
    },
    onConsumeFirstTurnProvenance: () => {
      setVersionChatSyncState(prev =>
        prev.provenance?.firstTurnPending
          ? { ...prev, provenance: { ...prev.provenance, firstTurnPending: false } }
          : prev,
      );
    },
  }), [versionChatSyncState, switchRestoredChatMode]);

  const versionActions = createStudioVersionActions({
    bodies, owner: { doc: docNow, open: openIntent, projectOpening: project.opening },
    review: { canPrepareFace: marker === null && shownDoc === doc && !cutDraft, attach: approvalAttachmentsEnabled ? approvalAttachments.attach : undefined, openChat: () => setChat(true), evaluate: evaluateVersion },
    restore: { replace: replaceDoc, clearComparison: () => setCompareBase(null), setDirty, fit: () => viewport.current?.fit(), onVersionAccepted: applyAcceptedVersionChatRestore },
    commit,
  });
  const {
    applyHoleOptions,
    applyBoxPreset,
    changeHudValue: rawChangeHudValue,
    patchHudValues: rawPatchHudValues,
    dragHudSlider: rawDragHudSlider,
    setHudExpressionDraft,
    applyHud,
  } = createCommandHudActions({
    commandDoc, activeStore, canChangeDocument, apply,
    preview: {
      retire: commandPreview.retire,
      typed: () => { lastTyped.current = Date.now(); handleDrag.current = null; },
      sliderDrag: (key, nextValue, step, done) => {
        lastTyped.current = 0;
        const cur = activeStore.get();
        const curVal = Number(cur?.values[key]);
        let hd = handleDrag.current;
        if (!hd || hd.key !== key || !hd.dragging) {
          const knownLastOk = cur ? commandPreview.lastGoodValue(cur.cmd, cur.ctx, key) : null;
          const curIsOk = Boolean(cur && cur.preview === 'ok' && Number.isFinite(curVal));
          const startOk = curIsOk || knownLastOk !== null;
          hd = handleDrag.current = {
            key,
            lastOk: curIsOk ? curVal : (knownLastOk ?? nextValue),
            hasOk: startOk,
            wall: 0,
            bad: null,
            want: nextValue,
            step: Math.max(0.01, step),
            dragging: true,
          };
        }
        hd.want = nextValue;
        let clamped = nextValue;
        if (hd.hasOk !== false && hd.bad !== null && (nextValue - hd.bad) * hd.wall >= 0) {
          clamped =
            Number.isFinite(curVal) && (curVal - hd.lastOk) * hd.wall > 0 && (hd.bad - curVal) * hd.wall > 0
              ? curVal
              : hd.lastOk;
        }
        if (done) hd.dragging = false;
        return clamped;
      },
      publishValues: values => { hudValues.current = values; },
    },
    pending: commandApply, onNotice: setToast,
  });
  applyHudRef.current = applyHud;
  const changeHudValue: typeof rawChangeHudValue = (...args) => {
    smartAutoCommitRef.current = null;
    rawChangeHudValue(...args);
  };
  const patchHudValues: typeof rawPatchHudValues = (...args) => {
    smartAutoCommitRef.current = null;
    rawPatchHudValues(...args);
  };
  const dragHudSlider: typeof rawDragHudSlider = (...args) => {
    smartAutoCommitRef.current = null;
    rawDragHudSlider(...args);
  };

  useEffect(() => {
    const checkAutoCommit = () => {
      const pending = smartAutoCommitRef.current;
      const cur = activeStore.get();
      if (!pending || !cur) return;
      if (cur.cmd.id !== pending.cmdId) {
        smartAutoCommitRef.current = null;
        return;
      }
      const hd = handleDrag.current;
      const bisectSettled =
        !hd ||
        hd.key !== pending.valueKey ||
        (!hd.dragging && (hd.bad === null || Math.abs(hd.bad - hd.lastOk) <= hd.step * (1 + 1e-6)));
      const curVal = Number(cur.values[pending.valueKey]);
      const matchesTarget =
        curVal === pending.value ||
        Boolean(
          pending.allowWallClamp &&
            hd?.key === pending.valueKey &&
            hd.hasOk === true &&
            curVal === hd.lastOk &&
            Math.abs(curVal - pending.initialValue) >= 1e-4,
        );
      if (cur.preview === 'ok' && bisectSettled && matchesTarget) {
        smartAutoCommitRef.current = null;
        applyHud(cur);
      } else if (cur.preview !== 'busy' && cur.preview !== 'ok') {
        smartAutoCommitRef.current = null;
      }
    };
    checkAutoCommit();
    return activeStore.subscribe(checkAutoCommit);
  }, [activeStore, applyHud]);

  const loadHoleFastenerSizes = (owner: Active) => {
    const current = activeStore.get();
    if (!current || current.cmd !== owner.cmd || current.ctx !== owner.ctx || current.cmd.id !== 'hole' || !canChangeDocument()) return;
    const res = loadStarterCatalogKind(docNow.current, 'fastener-sizes');
    if ('error' in res) {
      setToast({ title: studioT(loadStudioLocale(), 'sessionToast.starterRowsFailed'), hint: res.error, detail: '' });
      return;
    }
    commandApply.clearApply();
    commandPreview.retire();
    commit(res.doc);
    const nextCtx = { ...current.ctx, doc: res.doc };
    const nextValues = patchValues(current.cmd, nextCtx, current.values, { type: 'tapped' });
    hudValues.current = nextValues;
    setActive({ ...current, ctx: nextCtx, values: nextValues, preview: 'busy', error: undefined });
  };

  const featureDiagnostic = useFeatureDiagnostic({
    activeStore,
    doc,
    bodies,
    disabled: drawing || rendering,
    onChangeHudValue: changeHudValue,
    onSelect: setSelection,
    onOpenChat: () => setChat(true),
    onSendOutbox: setChatOutbox,
    onNotice: message => setToast({ title: message, hint: '', detail: '' }),
  });

  const aiRuntime = useAiRuntime();
  const [quickstartDismissed, setQuickstartDismissed] = useState<boolean>(() => quickstartHiddenOnStartup);
  const [surfacedParams, setSurfacedParams] = useState<string[]>([]);
  const [chatPreviewDoc, setChatPreviewDoc] = useState<StudioDoc | null>(null);

  const chatAndHealth = useStudioChatAndHealth({
    doc, evaluated, bodies, instanceBodies, fresh, busy, modelUnavailable,
    sketch, drawing, rendering, active, readActive: activeStore.get, editNode,
    sketchIssue: sketchSession.sketchIssue, inPlace: !!inPlace, marker,
    viewport, viewBackend, effectiveDisplayMode, section, sectionLive, sectionExactShown,
    excludedSectionInstances, selection, instanceSel, directSel, workerFailure,
    rebuildStore, assemblyProblems: assembly.problems, refProblems,
    spec, specRunning, specStale, interferenceResult: interference.result, printWarnings,
    chatSelectionRef: chatSelection, undoNowRef: undoNow,
    commit, setSelection, setInstanceSel, setDirectSel, setChat, setChatOutbox, setToast,
    fileName, setFileName,
    versionRestore: versionChatSyncState.provenance?.firstTurnPending
      ? {
          versionId: versionChatSyncState.provenance.versionId,
          versionLabel: versionChatSyncState.provenance.versionLabel,
          chatMode: versionChatSyncState.provenance.chatMode,
          discardedTurns: versionChatSyncState.provenance.discardedTurns,
          discardedSummary: versionChatSyncState.provenance.discardedSummary,
        }
      : null,
    onParametersSurfaced: (added, nextParameters) => {
      setSurfacedParams(prev => [...new Set([...added, ...prev])].filter(name => name in nextParameters));
    },
  });

  const documentEntry = createStudioDocumentEntryActions({
    sessionBlocked, switchWhenReady: workspaceModeExit.switchWhenReady, replace: replaceDoc,
    drafts: { cage: () => cageEdRef.current?.session ?? null, feature: () => commandDraft() ?? nodeEditorDraft.current },
    template: { setFileName, fit: () => viewport.current?.fit() },
    versions: { open: versionsOpen, toggle: () => setVersionsOpen(v => !v), cancelCandidateReview: cancelLocalCandidateReview },
    beforeNewPart: () => {
      const currentNotice = store.command.store.get().notice;
      // Never carry over transient/feature/inputPick toasts (e.g. "3D Sweep created") from the previous document (#1847).
      const preserveNotice =
        currentNotice
        && !currentNotice.bodyCopy
        && !currentNotice.documentOpen
        && !currentNotice.inputPick
        && !currentNotice.autoDismissMs
        && Boolean(currentNotice.detail || currentNotice.action)
          ? currentNotice
          : null;
      return {
        hadContent: studioDocHasAuthoredContent(docNow.current),
        fileName: activeSlotTitleOverride?.title || fileNameNow.current || 'Untitled',
        preserveNotice,
      };
    },
    onNewPartReplaced: prev => {
      // Dismiss any lingering crash-recovery offer once the user explicitly starts a New Part (#583).
      dismissRecovery();
      // Reset all workspace document tabs (Part Studio, Assembly, Drawing) when starting a new document (#1733).
      tabSessionBridgeRef.current?.onNewPartResetTabs?.();
      if (prev.preserveNotice) {
        setToast(prev.preserveNotice);
        return;
      }
      if (!prev.hadContent) return;
      const locale = loadStudioLocale();
      setToast({
        title: studioT(locale, 'doc.newPartRecovery.title'),
        hint: studioT(locale, 'doc.newPartRecovery.hint', { name: prev.fileName }),
        detail: '',
        documentOpen: true,
        action: {
          label: studioT(locale, 'doc.newPartRecovery.restore'),
          run: () => {
            setToast(retireDocumentOpenNotice);
            undoNow.current();
          },
        },
      });
    },
  });

  return {
    setQuickstartDismissed, documentEntry, setSurfacedParams, quickstartDismissed, surfacedParams, chatPreviewDoc, setChatPreviewDoc, applyHoleOptions, loadHoleFastenerSizes, applyBoxPreset, changeHudValue, patchHudValues, dragHudSlider, setHudExpressionDraft, applyHud, versionActions, chatAndHealth, versionChatSync, featureDiagnostic, aiRuntime,
  };
}

export type StudioVersionAndHud = ReturnType<typeof useStudioVersionAndHud>;
