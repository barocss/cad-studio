import { memo, Profiler, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { lazyNamed } from '../../resilientLazy';
import { domainForCommandId, type DesignRibbonDomainId } from '../../designRibbonDomains';
import { bodyName, lookOf, refOf, selectedBodies, withLook } from '@barocss/cad-model/app';
import { featureLabel, type StudioDoc } from '@barocss/cad-model/doc';
import { useStoreValue, type ValueStore } from '../../../state/valueStore';
import type { HiddenCursorHit } from '../../../viewport/hiddenUnderCursor';
import { useStudioT } from '../../../i18n/StudioLocaleContext';
import { t as studioT, type StudioLocale } from '../../../i18n/studioI18n';
import { formatTreeFeatureLabel } from '../../../i18n/fieldsRibbonI18n';
import { materializeDesignRow, seedDesignTableRows, syncRowsToDocDesignTable } from '../../../ui/designTablePanelModel';
import type { SmartDirectHandleSpec } from '../../../viewport/smartDirectManipulator';
import { onBlockRender } from '../../../devRenders';
import { ContextualActionChips } from '../../../ui/ContextualActionChips';
import { ViewportStatusBar } from '../../../ui/ViewportStatusBar';
import { FeatureHistoryBar } from '../../../ui/FeatureHistoryBar';
import { InPlaceEditStatus } from '../../../ui/InPlaceEditStatus';
import { summarizeEditDiffOverlay } from '../../editChangeDiffHelpers';
import { Icon, Kbd } from '../../../ui/atoms';
import { presetDefinitionOf } from '../../../viewport/navigationPreferences';
import { formatShortcutKbd, type RepeatableTarget } from '../../repeatCommand';
import { PlaybackMetricOverlayHudLive } from '../../../ui/PlaybackMetricOverlayHud';
import { ViewDisplayControls } from '../../../ui/ViewDisplayControls';
import { emptySel } from '../../studioConstants';
import { shouldShow3dStageChrome, shouldShowContextualActionChips } from '../../workspaceIa';
import type { StudioSessionController } from '../useStudioSessionController';
import { Button } from '@/components/ui/button';
import { SmartDirectBanner } from './SmartDirectBanner';

const DrawingWorkspace = lazyNamed(() => import('../../../ui/DrawingWorkspace'), 'DrawingWorkspace');
const FloatingProposalBar = lazyNamed(() => import('../../../ui/FloatingProposalBar'), 'FloatingProposalBar');
const QuickstartOverlay = lazyNamed(() => import('../../../ui/QuickstartOverlay'), 'QuickstartOverlay');
const RenderCompareOverlay = lazyNamed(() => import('../../../ui/RenderCompareOverlay'), 'RenderCompareOverlay');
const RenderShotsStrip = lazyNamed(() => import('../../../ui/RenderShotsStrip'), 'RenderShotsStrip');
const SpatialPinPrompt = lazyNamed(() => import('../../../ui/SpatialPinPrompt'), 'SpatialPinPrompt');
const Timeline = lazyNamed(() => import('../../../ui/Timeline'), 'Timeline');

const ASSEMBLY_ONLY_REPEAT_COMMANDS: ReadonlySet<string> = new Set([
  'interference',
  'check-interference',
  'add-assembly-mate',
  'mate',
  'clearance',
  'explode',
  'assembly-bom',
  'assembly-steps',
  'assembly-motion',
  'place-part',
  'insert-part',
]);

/**
 * Hides domain-specific Repeat Last Command pills (e.g. Mesh `단순화 ⇧R`, Sheet `플랜지 ⇧R`,
 * Surface `패치 ⇧R`, SubD `박스 ⇧R`) and assembly-only commands (`간섭 검사 ⇧R`, mates, #1977)
 * when the user returns to `← 솔리드` / `Design` or switches to a different ribbon domain (#1964).
 */
export function isRepeatableTargetAllowedInDomain(
  target: RepeatableTarget | null,
  activeDesignDomain: DesignRibbonDomainId,
): boolean {
  if (!target) return false;
  if (target.kind !== 'command') return true;
  if (ASSEMBLY_ONLY_REPEAT_COMMANDS.has(target.commandId)) return false;
  const cmdDomain = domainForCommandId(target.commandId);
  if (cmdDomain === null) return true;
  return cmdDomain === activeDesignDomain;
}

const PeekHiddenBanner = memo(function PeekHiddenBanner({
  store,
  active,
  doc,
  bodies,
}: {
  store: ValueStore<HiddenCursorHit | null>;
  active: boolean;
  doc: StudioDoc;
  bodies: StudioSessionController['bodies'];
}) {
  const peekHit = useStoreValue(store);
  if (!peekHit && !active) return null;
  const targetName = peekHit
    ? (peekHit.kind === 'body'
        ? (bodies[peekHit.bodyIndex] ? bodyName(doc, bodies[peekHit.bodyIndex]) : peekHit.bodyKey)
        : (peekHit.name ?? doc.instances?.find(it => it.id === peekHit.instanceId)?.name ?? peekHit.bodyKey))
    : null;
  return (
    <div
      className="peek-banner"
      role="status"
      data-peek-hidden={peekHit ? peekHit.state : 'idle'}
      aria-label={peekHit ? 'Peek hidden target' : 'Peek hidden mode'}
    >
      {peekHit ? `Peek (${peekHit.state}): ${targetName} — Click or Alt+H to restore` : 'Peek hidden active — hover a hidden or ghost body'}
    </div>
  );
});

export interface StageWorkspaceAndChromeOverlaysProps {
  readonly c: StudioSessionController & { hudInInspector?: boolean };
  readonly activeDocName?: string;
  readonly studioLocale?: StudioLocale;
  readonly variantExplorerOpen: boolean;
  readonly mergedHighlightedNodes: readonly number[] | undefined;
  readonly onHighlightNodeInViewport: (nodeIndex: number | null) => void;
  readonly onOpenGuidedTutorial: () => void;
  readonly getDrawingRecoveryTargets: () => {
    tabId: string;
    slotId: string;
    title: string;
    kind: 'part' | 'assembly' | 'drawing' | 'bom' | 'analysis' | 'cam' | 'render';
    annotationCount: number;
    isActive: boolean;
  }[];
  readonly onSelectDrawingRecoveryTarget: (tabId: string) => void;
}

export function StageWorkspaceAndChromeOverlays({
  c,
  activeDocName,
  studioLocale = 'en',
  variantExplorerOpen,
  mergedHighlightedNodes,
  onHighlightNodeInViewport,
  onOpenGuidedTutorial,
  getDrawingRecoveryTargets,
  onSelectDrawingRecoveryTarget,
}: StageWorkspaceAndChromeOverlaysProps) {
  const t = useStudioT();
  const {
    doc, evaluated, bodies, shownBodies, fresh, busy, slow, modelUnavailable,
    meshAssembly, viewportInstances, sceneInstanceBodies, placedBusy,
    workerSession, marker, setMarker, keepLaterOnRollback, setKeepLaterOnRollback, docGeneration, fileName, variants, engine,
    drawing, rendering, sketch, selection, setSelection,
    instanceSel, setToast, clearOwnedNotice,
    commit, commitDrawing, commitRender,
    referencePreview, clearReferencePreview, receiveReferenceLabels,
    hud, render, renderGeometryReady, renderShots, time, setTime, playing, setPlaying, play, videoBusy,
    renderTimeScale, setRenderTimeScale, includeRenderTimeScaleOverlay, setIncludeRenderTimeScaleOverlay,
    assemblyTimeline, commitAssemblyTimeline,
    playbackMetricBindings, setPlaybackMetricBindings, playbackMetricMeasurements, playbackMetricSources, effectiveParameters,
    exportRenderVideo, viewport, historyLayout, editNode, innerSteps, freeSketches,
    pickProfile, openFromHistory, setHistoryMenu, openHistoryFeature, workspaceModeExit,
    inPlace, askDiscard, setAskDiscard, finishInPlaceSession, cancelInPlaceSession,
    stage, stageProgress, evalProgress, stopStage, cancelWork, ortho, lastMs, cursorSink,
    inspection, viewDisplay, clearAnalysisOverlayForDisplayMode, isolatedInstances, setIsolatedInstances, isolationReason,
    isolationSelection, isolatedBodyKeys, setIsolatedBodyKeys, isolationBodySelection,
    isolationContextMode, setIsolationContextMode, peekHiddenActive, peekHitStore,
    togglePeekHidden, toggleIsolateSelection,
    modelWheelZoom, quickMeasurement, sketchSession, ao, setAo, theme, setTheme,
    printing, viewBackend, section, setSection, sectionHatchOn, setSectionHatchOn, sectionOutlineOn, setSectionOutlineOn, sectionOutlineColor, setSectionOutlineColor, sectionOutlineWidth, setSectionOutlineWidth,
    sectionBox, sectionFacePick, setSectionFacePick, sketchSection, cameraEye,
    sectionExclusionControls, sectionVertex, analysis, setAnalysis, mapKind, setMapKind,
    mapLegend, mapUnavailableReason, mapNote, mapScope, mapHoverStore, setMapHover, mouldResult, mouldSpread, setMouldSpread,
    pickFilter, setPickFilter, cyclePickFilter, dragSelectMode, setDragSelectMode, sharpEdgeAngle, setSharpEdgeAngle,
    snapStep, cycleSnapStep, contactStop, robotMotion,
    palette, ctx, start, help,
    navigationPreferences, mouseGesturePreferences, repeatShortcutPref,
    openPreferencesDialog, spacePanActive,
    lastRepeatableTarget, repeatLastCommand, repeatFeedback,
    active, chatRunning, previewBodies, chatAndHealth, aiRuntime,
    showDeveloperLabs, setShowDeveloperLabs,
    quickstartHiddenOnStartup, setQuickstartHiddenOnStartup,
    showQuickstart, setQuickstartDismissed, handleQuickstartPrompt, handleQuickstartCard,
    handleQuickstartDrop,
    proposals, massReady, placedPreviewEnabled, proposalReviewRecovery, editChangeDiff, compareOverlay,
    spatialPinPrompt, attachSelectionToAi, workspace,
    requestSketchWorkspace, smartEdgeMode, setSmartEdgeMode, smartFaceMode, setSmartFaceMode, smartDirectSpecs,
  } = c;

  const readGpuDrivenStats = useCallback(
    () => viewport.current?.meshAssemblyGpuDrivenStats?.() ?? null,
    [viewport],
  );
  const [shotsStripCollapsed, setShotsStripCollapsed] = useState(false);
  const [shotsStripBottom, setShotsStripBottom] = useState(156);
  const [activeDesignDomain, setActiveDesignDomain] = useState<DesignRibbonDomainId>('solid');
  const activeDesignDomainRef = useRef<DesignRibbonDomainId>('solid');
  useEffect(() => {
    const onDomainChanged = (event: Event) => {
      const next = (event as CustomEvent<{ domain?: DesignRibbonDomainId }>).detail?.domain;
      if (!next) return;
      const prev = activeDesignDomainRef.current;
      activeDesignDomainRef.current = next;
      setActiveDesignDomain(next);
      // Reset domain-activated face/edge selection filters and stale domain prerequisite toasts on ← Solid return (#1984, #1985)
      if (prev !== next && next === 'solid') {
        setPickFilter('all');
        setToast(null);
      }
    };
    window.addEventListener('barocss:design-domain-changed', onDomainChanged);
    window.addEventListener('barocss:switch-design-domain', onDomainChanged);
    return () => {
      window.removeEventListener('barocss:design-domain-changed', onDomainChanged);
      window.removeEventListener('barocss:switch-design-domain', onDomainChanged);
    };
  }, [setPickFilter, setToast]);
  const [lastSmartDirectSpecs, setLastSmartDirectSpecs] = useState<readonly SmartDirectHandleSpec[]>([]);
  useEffect(() => {
    if (smartDirectSpecs.length > 0) setLastSmartDirectSpecs(smartDirectSpecs);
    else if (!active) setLastSmartDirectSpecs([]);
  }, [smartDirectSpecs, active]);

  return (
    <>
      {rendering && !sketch && renderShots.compare.active && (
        <Suspense fallback={null}>
          <RenderCompareOverlay
            compare={renderShots.compare}
            shots={renderShots.shots}
            stripCollapsed={shotsStripCollapsed}
            labelsTop={shotsStripBottom + 10}
            onSplitChange={renderShots.setCompareSplit}
            onExit={() => renderShots.toggleCompare(false)}
          />
        </Suspense>
      )}

      {drawing && (
        <Suspense
          fallback={(
            <div
              className="fixed inset-0 z-[18] flex items-center justify-center bg-background/95 text-sm text-muted-foreground"
              role="status"
              data-drawing-loading-skeleton="true"
            >
              <div className="flex flex-col items-center gap-3 rounded-xl border border-border/70 bg-card/90 px-6 py-5 shadow-lg">
                <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" aria-hidden="true" />
                <span>{t('drawWs.loading')}</span>
              </div>
            </div>
          )}
        >
          <DrawingWorkspace
            key={docGeneration}
            engine={engine}
            doc={{ ...evaluated, drawing: doc.drawing, instances: doc.instances, assemblyCuts: doc.assemblyCuts, designTable: doc.designTable }}
            onSelectConfiguration={configName => {
              const rows = seedDesignTableRows(doc);
              const matched = rows.find(r => r.name === configName);
              if (!matched) return;
              const materialized = materializeDesignRow(doc, matched);
              c.commit(syncRowsToDocDesignTable(materialized, rows, matched.name));
            }}
            bodies={bodies}
            settings={doc.drawing}
            modelInput={evaluated}
            workerSession={workerSession}
            sourceCurrent={fresh && !busy && marker === null && !variants.showing}
            fileName={(() => {
              const rawTitle = activeDocName?.trim() || fileName;
              return rawTitle === 'Untitled' ? studioT(studioLocale, 'file.untitled') : rawTitle;
            })()}
            defaultMaterialId={c.material}
            onChange={commitDrawing}
            onToast={setToast}
            onClearToast={clearOwnedNotice}
            referencePreview={referencePreview?.owner === doc && fresh && !busy ? referencePreview : null}
            onClearReferencePreview={clearReferencePreview}
            onReferenceLabels={receiveReferenceLabels}
            onAskDrawingAi={chatAndHealth.askDrawingAi}
            emptyRecoveryTargets={getDrawingRecoveryTargets()}
            onSelectRecoveryTarget={onSelectDrawingRecoveryTarget}
          />
        </Suspense>
      )}

      {!c.hudInInspector && hud}

      {rendering && !sketch && (
        <Suspense fallback={null}>
          <RenderShotsStrip
            controller={renderShots}
            available={Boolean(viewBackend)}
            geometryReady={renderGeometryReady}
            collapsed={shotsStripCollapsed}
            onCollapsedChange={setShotsStripCollapsed}
            onBottomChange={setShotsStripBottom}
          />
        </Suspense>
      )}

      {!sketch && !drawing && playbackMetricBindings.length > 0 && (
        <PlaybackMetricOverlayHudLive
          bindings={playbackMetricBindings}
          parameters={effectiveParameters}
          measurements={playbackMetricMeasurements}
          poseStore={robotMotion.poseStore}
          jointTree={robotMotion.jointTree}
        />
      )}

      {rendering && !sketch && (() => {
        const i = selectedBodies(selection)[0], b = i !== undefined ? bodies[i] : undefined;
        const ref = b ? refOf(b) : null, node = ref ? evaluated.nodes[ref.node] : null;
        return (
          <Suspense fallback={null}>
            <Timeline
              animation={render.animation}
              time={time}
              playing={playing}
              bodyKey={b?.key ?? null}
              bodyLabel={(() => {
                const rawLabel = node && ref ? featureLabel(node, ref.node, evaluated.nodes) : b?.key ?? '';
                if (/^b\d+(_.+)?$/.test(rawLabel)) {
                  const idx = Number(/^b(\d+)/.exec(rawLabel)?.[1] ?? '0');
                  return `${studioT(studioLocale, 'drawAnnot.com.bodyLabel')} ${idx + 1}`;
                }
                return formatTreeFeatureLabel(rawLabel, studioLocale);
              })()}
              onTime={t => { setPlaying(false); setTime(t); }}
              onPlay={play}
              onChange={a => commitRender({ ...render, animation: a })}
              exporting={videoBusy}
              available={viewBackend === 'webgpu'}
              geometryReady={renderGeometryReady}
              onExportVideo={exportRenderVideo}
              timeScale={renderTimeScale}
              onTimeScale={setRenderTimeScale}
              includeTimeScaleOverlay={includeRenderTimeScaleOverlay}
              onIncludeTimeScaleOverlay={setIncludeRenderTimeScaleOverlay}
              metricBindings={playbackMetricBindings}
              onMetricBindingsChange={setPlaybackMetricBindings}
              metricSources={playbackMetricSources}
              assemblyTimeline={assemblyTimeline}
              onAssemblyTimelineChange={commitAssemblyTimeline}
              assemblyMateTargets={playbackMetricSources.joints.map(j => ({ id: j.jointId, label: j.label }))}
            />
          </Suspense>
        );
      })()}

      <Profiler id="history" onRender={onBlockRender}>
        {historyLayout.visible && (
          <FeatureHistoryBar
            busy={historyLayout.busy}
            doc={doc}
            selection={selection}
            editNode={editNode}
            highlightedNodeIndices={mergedHighlightedNodes}
            marker={marker}
            keepLater={keepLaterOnRollback}
            source={{ innerSteps, freeSketches }}
            layout={historyLayout.bar}
            actions={{
              pickProfile,
              openHistorySketch: openFromHistory,
              setMarker,
              setKeepLater: setKeepLaterOnRollback,
              setHistoryMenu,
              openHistoryFeature,
              rememberFocus: workspaceModeExit.rememberFocus,
              takeFocus: workspaceModeExit.takeFocus,
              onHoverNode: onHighlightNodeInViewport,
            }}
          />
        )}
      </Profiler>

      {inPlace && (
        <InPlaceEditStatus
          session={inPlace}
          askDiscard={askDiscard}
          onFinish={finishInPlaceSession}
          onCancel={cancelInPlaceSession}
          onKeepEditing={() => setAskDiscard(false)}
          rememberFocus={workspaceModeExit.rememberFocus}
        />
      )}

      {stage !== null ? (() => {
        const pct = stageProgress && stageProgress.total > 0 ? Math.min(100, Math.max(0, Math.round(stageProgress.fraction * 100))) : null;
        return (
          <div className="card work-bar" role="status" aria-label={t('statusBar.working')}>
            <span className="mono">{t('statusBar.working')} {stage}{pct !== null ? ` (${pct}%)` : ''}</span>
            <progress className="work-progress" max={100} value={pct ?? undefined} aria-label={t('workBar.progressAria')} />
            <Button variant="outline" size="xs" aria-label={t('workBar.cancelAria')} title={t('workBar.cancelStageTitle')} onClick={stopStage}>{t('common.cancel')}</Button>
          </div>
        );
      })() : busy && slow && (() => {
        const pct = evalProgress && evalProgress.total > 0 ? Math.min(100, Math.max(0, Math.round(evalProgress.fraction * 100))) : null;
        return (
          <div className="card work-bar" role="status" aria-label={t('statusBar.working')}>
            <span className="mono">{t('statusBar.working')}{evalProgress?.stage ? ` ${evalProgress.stage}` : ''}{pct !== null ? ` (${pct}%)` : ''}</span>
            <progress className="work-progress" max={100} value={pct ?? undefined} aria-label={t('workBar.progressAria')} />
            <Button variant="outline" size="xs" aria-label={t('workBar.cancelAria')} title={t('workBar.cancelEvalTitle')} onClick={cancelWork}>{t('common.cancel')}</Button>
          </div>
        );
      })()}

      {chatRunning && previewBodies && (
        <div className="ai-preview-pill" role="status" aria-live="polite">
          <span className="ai-runtime-dot tone-accent" aria-hidden="true" />
          <span>Streaming live 3D preview…</span>
        </div>
      )}
      {showQuickstart && (
        <Suspense fallback={null}>
          <QuickstartOverlay
            runtimeSettings={aiRuntime.settings}
            resolvedRuntime={aiRuntime.resolved}
            probingLocal={aiRuntime.probingLocal}
            hideOnStartup={quickstartHiddenOnStartup}
            onHideOnStartupChange={hidden => {
              setQuickstartHiddenOnStartup(hidden);
              if (hidden) setQuickstartDismissed(true);
            }}
            recentBrowserProjects={c.project.browserProjects}
            recentFolderName={c.project.recent}
            onOpenBrowserProject={name => {
              setQuickstartDismissed(true);
              c.showLeftTab('versions');
              void c.project.openInBrowser(name);
            }}
            onReopenFolder={() => {
              setQuickstartDismissed(true);
              c.showLeftTab('versions');
              void c.project.reopen();
            }}
            onUpdateRuntime={aiRuntime.updateSettings}
            onRefreshLocal={() => { void aiRuntime.refreshLocalStatus(); }}
            onSubmitPrompt={handleQuickstartPrompt}
            onSelectCard={handleQuickstartCard}
            onDropFiles={handleQuickstartDrop}
            onStartGuidedTutorial={onOpenGuidedTutorial}
            onDismiss={() => setQuickstartDismissed(true)}
          />
        </Suspense>
      )}
      {!showQuickstart && !proposals.ghost && !compareOverlay && editChangeDiff.overlay && (() => {
        const summary = summarizeEditDiffOverlay(editChangeDiff.overlay);
        if (!summary) return null;
        return (
          <div className="edit-diff-pill" role="status" aria-label="Geometry change diff">
            <span className="edit-diff-title">{t(editChangeDiff.source === 'gizmo' ? 'hud.diff.gizmo' : 'hud.diff.param')}</span>
            {summary.addedText && (
              <span className="edit-diff-chip is-add mono tabular-nums">
                <span className="edit-diff-dot" />
                {summary.addedText}
              </span>
            )}
            {summary.removedText && (
              <span className="edit-diff-chip is-remove mono tabular-nums">
                <span className="edit-diff-dot" />
                {summary.removedText}
              </span>
            )}
            <button
              type="button"
              className={'edit-diff-btn' + (editChangeDiff.pinned ? ' is-pinned' : '')}
              aria-label="Pin change diff"
              aria-pressed={editChangeDiff.pinned}
              title={editChangeDiff.pinned ? 'Unpin diff overlay' : 'Keep diff overlay visible'}
              onClick={editChangeDiff.togglePin}
            >
              {t(editChangeDiff.pinned ? 'hud.diff.pinned' : 'hud.diff.pin')}
            </button>
            <button
              type="button"
              className="edit-diff-btn"
              aria-label="Dismiss change diff"
              title="Clear diff overlay"
              onClick={editChangeDiff.clear}
            >
              <Icon name="close" small />
            </button>
          </div>
        );
      })()}

      {shouldShowContextualActionChips({
        workspace,
        rendering,
        drawing,
        sketching: !!sketch,
        hasActiveCommand: false,
        proposalsGhost: !!proposals.ghost,
        variantExplorerOpen,
        sectionActive: !!section,
      }) && (
        <div className="ctx-chips-fade" data-hidden={active ? 'true' : 'false'} aria-hidden={active ? true : undefined}>
        <ContextualActionChips
          ctx={ctx}
          current={fresh && !busy && !variants.showing && !instanceSel.length && !active}
          skeletonSelection={c.skeletonSel}
          onStart={cmd => start(cmd)}
          onStartSketch={requestSketchWorkspace}
          canQuickDrawOnFace={c.quickDraw.canStart}
          onQuickDrawOnFace={() => { c.quickDraw.start('rectangle'); }}
          onAskAi={() => attachSelectionToAi()}
          onEdgePipe={() => {
            c.createSweepFromSelectedEdges({ profileKind: 'circle', diameterMm: 8, wallMm: 0 });
          }}
          onEdgeSweep={() => {
            c.createSweepFromSelectedEdges({ profileKind: 'rectangle', widthMm: 8, heightMm: 6 });
          }}
          canEditSourceEdgeSketch={Boolean(c.edgeSourceSketch)}
          onEditSourceEdgeSketch={() => {
            c.editSelectedEdgeSourceSketch();
          }}
          canCopyEdgeCurve={Boolean(
            selection.edges.length > 0 &&
            selection.edges.every(e => {
              const ed = bodies[e.body]?.mesh?.edges[e.edge];
              return Boolean(ed && (ed.nativeJoint || ed.straight || ed.nativeCircle));
            }),
          )}
          onCopyEdgeCurve={() => {
            void c.sketchSession.sketchActions.edgesToCurves();
          }}
          onCurvePipe={target => {
            if (target.kind === 'skeleton') {
              c.createSweepFrom3DSkeleton(target.index, { profileKind: 'circle', diameterMm: 8, wallMm: 0 });
            } else {
              c.createOpenPathSweepFromDocSketch(target.index, { profileKind: 'circle', diameterMm: 8, wallMm: 0 });
            }
          }}
          onCurveSweep={target => {
            if (target.kind === 'skeleton') {
              c.createSweepFrom3DSkeleton(target.index, { profileKind: 'rectangle', widthMm: 8, heightMm: 6 });
            } else {
              c.createOpenPathSweepFromDocSketch(target.index, { profileKind: 'rectangle', widthMm: 8, heightMm: 6 });
            }
          }}
          onEditCurvePath={target => {
            if (target.kind === 'skeleton') {
              c.openSkeletonEditor(target.index);
            } else {
              c.sketchSession.sketchActions.editSketch(target.index, doc, { enterPathEdit: true });
            }
          }}
          onVertexStart3DSketch={() => { c.start3DSketchAtSelectedVertex(); }}
          canVertexHole={Boolean(c.vertexPlanarFace)}
          onVertexHole={() => { c.startHoleAtSelectedVertex(); }}
          onVertex3DLine={() => { c.create3DLineFromSelectedVertices(); }}
          onVertex3DPipe={() => { c.create3DPipeFromSelectedVertices(); }}
          onVertexMeasureDistance={() => { c.measureSelectedVerticesDistance(); }}
          onVertexThreePointPlaneSketch={() => { c.createThreePointPlaneAndSketch(); }}
          isolation={{
            canIsolate: !!(isolationSelection?.length || isolationBodySelection?.length),
            active: !!(isolatedInstances?.length || isolatedBodyKeys?.length),
            toggle: toggleIsolateSelection,
          }}
          onHideBodies={() => {
            const picked = selectedBodies(ctx.selection).filter(i => bodies[i]);
            if (!picked.length) return;
            const keep = (i: number) => !picked.includes(i) && !lookOf(doc, bodies[i]).hidden;
            commit(bodies.reduce((d, b, i) => withLook(d, b, { hidden: !keep(i) }), doc));
            setSelection(emptySel);
          }}
        />
        </div>
      )}

      <PeekHiddenBanner store={peekHitStore} active={peekHiddenActive} doc={doc} bodies={bodies} />

      {repeatFeedback && (
        <div
          className="repeat-command-pill"
          role="status"
          aria-live="polite"
          data-repeat-feedback={repeatFeedback.empty ? 'empty' : 'invoked'}
        >
          <Icon name="restart_alt" small />
          <span>
            {repeatFeedback.empty ? repeatFeedback.label : t('statusBar.repeatedCommand', { label: repeatFeedback.label })}
          </span>
          <Kbd>{formatShortcutKbd(repeatFeedback.shortcut)}</Kbd>
        </div>
      )}

      {shouldShow3dStageChrome(drawing) && (
      <ViewportStatusBar
        compactNav
        viewBackend={viewBackend}
        ortho={ortho}
        onToggleOrtho={() => { viewport.current?.toggleOrtho(); }}
        onFitView={() => { viewport.current?.fit(); }}
        showGrid={viewDisplay.controls.showGrid}
        onToggleGrid={() => viewDisplay.controls.setShowGrid(prev => !prev)}
        showRealScaleOverlay={viewDisplay.controls.showRealScaleOverlay}
        onToggleRealScaleOverlay={() => viewDisplay.controls.setShowRealScaleOverlay(prev => !prev)}
        busy={busy}
        slow={slow}
        modelUnavailable={modelUnavailable}
        fresh={fresh}
        doc={doc}
        bodies={bodies}
        shownBodies={shownBodies}
        previewing={Boolean(previewBodies)}
        freeSketchCount={freeSketches.length}
        selection={selection}
        lastMs={lastMs}
        hasInstances={(doc.instances?.length ?? 0) > 0}
        viewportInstances={viewportInstances}
        instanceEntries={sceneInstanceBodies}
        placedBusy={placedBusy}
        meshOccurrences={meshAssembly.count}
        getGpuDrivenStats={readGpuDrivenStats}
        quickMeasurementEnabled={quickMeasurement.enabled}
        hideQuickMeasurement={Boolean(sketch || rendering || drawing)}
        cursorSink={cursorSink}
        navigationControls={{
          navigation: navigationPreferences,
          spacePanActive,
          onOpenPreferences: () => openPreferencesDialog('navigation'),
          onOpenGesturePreferences: () => openPreferencesDialog('gestures'),
          mouseGesturesEnabled: mouseGesturePreferences.preferences.enabled,
        }}
        repeatCommand={{
          target: workspace === 'Design' && !sketch && isRepeatableTargetAllowedInDomain(lastRepeatableTarget, activeDesignDomain)
            ? lastRepeatableTarget
            : null,
          shortcut: repeatShortcutPref.shortcut,
          onRepeat: () => { repeatLastCommand(); },
        }}
      />
      )}

      {shouldShow3dStageChrome(drawing) && (
      <ViewDisplayControls
        inspection={inspection}
        doc={doc}
        onCommitDoc={commit}
        viewport={viewport}
        cornerRight={historyLayout.cornerRight}
        display={{
          ...viewDisplay.controls,
          onClearAnalysisOverlay: viewDisplay.controls.onlyAnalysisOverlayBlocked
            ? clearAnalysisOverlayForDisplayMode
            : undefined,
          isolatedInstances,
          setIsolatedInstances,
          isolationReason,
          isolationSelection,
          isolatedBodyKeys,
          setIsolatedBodyKeys,
          isolationBodySelection,
          isolationContextMode,
          setIsolationContextMode,
          peekHiddenActive,
          onTogglePeekHidden: togglePeekHidden,
        }}
        view={{
          ortho,
          sketching: !!sketch,
          wheelZoom: modelWheelZoom,
          sketchReopenCamera: sketchSession.sketchReopenCamera,
          autoScaleSketchOnFirstDimension: sketchSession.autoScaleSketchOnFirstDimension,
          sketchAlignmentGuides: sketchSession.sketchAlignmentGuides,
          quickMeasurement,
          navigationPreferences: {
            presetLabel: presetDefinitionOf(navigationPreferences.preferences.preset).label,
            open: () => openPreferencesDialog('navigation'),
          },
          mouseGesturePreferences: {
            label: mouseGesturePreferences.preferences.enabled ? `${mouseGesturePreferences.preferences.sectorCount}-slot` : 'Off',
            open: () => openPreferencesDialog('gestures'),
          },
          developerLabs: {
            enabled: showDeveloperLabs,
            set: setShowDeveloperLabs,
          },
          quickstartOnStartup: {
            enabled: !quickstartHiddenOnStartup,
            set: enabled => {
              setQuickstartHiddenOnStartup(!enabled);
              if (enabled) setQuickstartDismissed(false);
            },
          },
          fitActiveSketch: sketchSession.sketchActions.fitActiveSketch,
          ao,
          setAo,
          theme,
          setTheme,
          rendering,
          printing: !!printing,
          viewBackend,
        }}
        section={{
          section,
          documentSession: docGeneration,
          setSection,
          sectionHatchOn,
          setSectionHatchOn,
          sectionOutlineOn,
          setSectionOutlineOn,
          sectionOutlineColor,
          setSectionOutlineColor,
          sectionOutlineWidth,
          setSectionOutlineWidth,
          sectionBox,
          sectionFacePick,
          setSectionFacePick,
          sketchSection,
          cameraEye,
          sectionExclusion: sectionExclusionControls,
          vertexMove: sectionVertex.controls,
        }}
        analysis={{ analysis, setAnalysis, mapKind, setMapKind, mapLegend, mapUnavailableReason, mapNote, mapScope, mapHoverStore, setMapHover, mouldResult, mouldSpread, setMouldSpread }}
        picking={{
          pickFilter,
          setPickFilter,
          cyclePickFilter,
          dragSelectMode,
          setDragSelectMode,
          sharpEdgeAngle,
          setSharpEdgeAngle,
          selectionCtx: ctx,
          hasSelection: selection.faces.length > 0 || selection.edges.length > 0 || selection.bodies.length > 0 || instanceSel.length > 0,
          onRunCommand: start,
          snapStep,
          cycleSnapStep,
          contactStop,
          setSelection,
        }}
        explodeStore={robotMotion.explodeStore}
      />
      )}

      {!rendering && !drawing && !sketch && (
        <Suspense fallback={null}>
          <FloatingProposalBar
            controller={proposals}
            doc={doc}
            bodies={bodies}
            fresh={fresh}
            massReady={massReady}
            placedPreviewEnabled={placedPreviewEnabled}
            reviewRecovery={proposalReviewRecovery}
            shortcutsDisabled={help || palette || spatialPinPrompt.open || !!active || !!sketch || rendering || drawing}
          />
        </Suspense>
      )}
      {(() => {
        const bannerSpecs = smartDirectSpecs.length > 0
          ? smartDirectSpecs
          : (active && active.cmd.id !== 'extrude' && active.cmd.id !== 'thin-extrude' ? lastSmartDirectSpecs : []);
        return !rendering && !drawing && !sketch && !active && bannerSpecs.length > 0 ? (
          <SmartDirectBanner
            specs={bannerSpecs}
            smartEdgeMode={smartEdgeMode}
            setSmartEdgeMode={setSmartEdgeMode}
            smartFaceMode={smartFaceMode}
            setSmartFaceMode={setSmartFaceMode}
            inactive={false}
          />
        ) : null;
      })()}
      {!rendering && !drawing && !active && !sketch && (spatialPinPrompt.open || spatialPinPrompt.pins.length > 0) && (
        <Suspense fallback={null}>
          <SpatialPinPrompt
            open={spatialPinPrompt.open}
            pins={spatialPinPrompt.pins}
            activePin={spatialPinPrompt.activePin}
            canPinSelection={spatialPinPrompt.canPinSelection}
            captureViewportAvailable={!!viewport.current || viewBackend !== null}
            onPinSelection={spatialPinPrompt.pinCurrentSelection}
            onSelectPin={spatialPinPrompt.selectPin}
            onRemovePin={spatialPinPrompt.removePin}
            onClearPins={spatialPinPrompt.clearPins}
            onAttachToChat={spatialPinPrompt.attachPinsToComposer}
            onSubmit={spatialPinPrompt.submit}
            onClose={spatialPinPrompt.close}
          />
        </Suspense>
      )}
    </>
  );
}
