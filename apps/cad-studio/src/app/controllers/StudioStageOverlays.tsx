import { useCallback, useEffect, useMemo, useState } from 'react';
import { refOf } from '@barocss/cad-model/app';
import { saveGuidedTutorialDismissed } from '../guidedTutorial';
import {
  loadStudioLocale,
  saveStudioLocale,
  subscribeStudioLocale,
  type StudioLocale,
} from '../../i18n/studioI18n';
import type { CollaboratorCameraState, SpatialReviewPin } from '../../collab/spatialReviewPins';
import type { StudioSessionController } from './useStudioSessionController';
import { useStageDocumentTabs } from './stageOverlays/useStageDocumentTabs';
import { StageWorkspaceAndChromeOverlays } from './stageOverlays/StageWorkspaceAndChromeOverlays';
import { StageModalPortals } from './stageOverlays/StageModalPortals';
import { StageContextMenusAndInspector } from './stageOverlays/StageContextMenusAndInspector';
import { StageDocksAndNoticesOverlays } from './stageOverlays/StageDocksAndNoticesOverlays';

export { SmartDirectBanner, type SmartDirectBannerProps } from './stageOverlays/SmartDirectBanner';

export function StudioStageOverlays({
  c,
  variantExplorerOpen = false,
  onOpenAgentMcpSetup,
  onOpenVerificationLabs,
  onOpenPlugins,
  reviewPins,
  onChangeReviewPins,
  onJumpToPinCamera,
}: {
  c: StudioSessionController & { hudInInspector?: boolean };
  variantExplorerOpen?: boolean;
  onOpenAgentMcpSetup?: () => void;
  onOpenVerificationLabs?: () => void;
  onOpenPlugins?: () => void;
  reviewPins: readonly SpatialReviewPin[];
  onChangeReviewPins: (updater: (prev: SpatialReviewPin[]) => SpatialReviewPin[]) => void;
  onJumpToPinCamera: (camera: CollaboratorCameraState) => void;
}) {
  const {
    doc, bodies, marker, highlightedReaders, setRowHover, cascade,
  } = c;

  const [studioLocale, setStudioLocale] = useState<StudioLocale>(() => loadStudioLocale());
  useEffect(() => subscribeStudioLocale(setStudioLocale), []);
  const handleChangeStudioLocale = useCallback((next: StudioLocale) => {
    saveStudioLocale(next);
    setStudioLocale(next);
  }, []);

  const [guidedTutorialOpen, setGuidedTutorialOpen] = useState(false);
  const openGuidedTutorial = useCallback(() => {
    saveGuidedTutorialDismissed(false);
    setGuidedTutorialOpen(true);
  }, []);
  const dismissGuidedTutorial = useCallback((remember: boolean) => {
    if (remember) saveGuidedTutorialDismissed(true);
    setGuidedTutorialOpen(false);
  }, []);

  const [dependencyNode, setDependencyNode] = useState<number | null>(null);
  const [dependencyHoverNode, setDependencyHoverNode] = useState<number | null>(null);

  const highlightNodeInViewport = useCallback((nodeIndex: number | null) => {
    if (nodeIndex === null) { setRowHover(null); return; }
    const directIdx = bodies.findIndex(b => refOf(b)?.node === nodeIndex);
    if (directIdx >= 0) { setRowHover(directIdx); return; }
    const fallbackIdx = bodies.length === 1 && nodeIndex < (marker ?? doc.nodes.length) ? 0 : -1;
    setRowHover(fallbackIdx >= 0 ? fallbackIdx : null);
  }, [bodies, doc.nodes.length, marker, setRowHover]);

  const handleDependencyHover = useCallback((nodeIndex: number | null) => {
    setDependencyHoverNode(nodeIndex);
    highlightNodeInViewport(nodeIndex);
  }, [highlightNodeInViewport]);

  const mergedHighlightedNodes = useMemo(() => {
    const base = highlightedReaders?.nodeIndices ?? [];
    const cascadeAll = cascade?.all ?? [];
    if (dependencyHoverNode === null && dependencyNode === null && cascadeAll.length === 0) {
      return highlightedReaders?.nodeIndices;
    }
    const set = new Set<number>(base);
    for (const idx of cascadeAll) set.add(idx);
    if (dependencyNode !== null) set.add(dependencyNode);
    if (dependencyHoverNode !== null) set.add(dependencyHoverNode);
    return [...set];
  }, [cascade?.all, dependencyHoverNode, dependencyNode, highlightedReaders?.nodeIndices]);

  const docTabs = useStageDocumentTabs(c);
  const activeTab = docTabs.documentTabs.tabs.find(tab => tab.id === docTabs.documentTabs.activeTabId);
  const activeDocName =
    c.activeSlotTitleOverride?.title?.trim()
    || activeTab?.title?.trim()
    || c.effectiveTopBarFileName?.trim()
    || c.fileName;

  return (
    <>
      <StageWorkspaceAndChromeOverlays
        c={c}
        activeDocName={activeDocName}
        studioLocale={studioLocale}
        variantExplorerOpen={variantExplorerOpen}
        mergedHighlightedNodes={mergedHighlightedNodes}
        onHighlightNodeInViewport={highlightNodeInViewport}
        onOpenGuidedTutorial={openGuidedTutorial}
        getDrawingRecoveryTargets={docTabs.getDrawingRecoveryTargets}
        onSelectDrawingRecoveryTarget={docTabs.selectDrawingRecoveryTarget}
      />
      <StageModalPortals
        c={c}
        activeDocName={activeDocName}
        studioLocale={studioLocale}
        guidedTutorialOpen={guidedTutorialOpen}
        onOpenGuidedTutorial={openGuidedTutorial}
        onDismissGuidedTutorial={dismissGuidedTutorial}
        onOpenAgentMcpSetup={onOpenAgentMcpSetup}
        onOpenVerificationLabs={onOpenVerificationLabs}
      />
      <StageContextMenusAndInspector
        c={c}
        dependencyNode={dependencyNode}
        onSetDependencyNode={setDependencyNode}
        onDependencyHover={handleDependencyHover}
      />
      <StageDocksAndNoticesOverlays
        c={c}
        studioLocale={studioLocale}
        onChangeStudioLocale={handleChangeStudioLocale}
        docTabs={docTabs}
        onDependencyHover={handleDependencyHover}
        onOpenPlugins={onOpenPlugins}
        reviewPins={reviewPins}
        onChangeReviewPins={onChangeReviewPins}
        onJumpToPinCamera={onJumpToPinCamera}
      />
    </>
  );
}
