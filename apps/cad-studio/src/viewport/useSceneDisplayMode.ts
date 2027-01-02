import { useCallback, useRef, useState } from 'react';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../i18n/studioI18n';
import { useStudioLocale } from '../i18n/StudioLocaleContext';
import type { DisplayMode, DisplayModeStatus } from './renderer';
import type { RealScaleReferenceId } from './realScaleOverlayModel';
import type { ViewportProps } from './Viewport';

export type SceneDisplayMode = Pick<
  ViewportProps,
  | 'displayMode'
  | 'requestedDisplayMode'
  | 'displayModeReason'
  | 'onDisplayModeStatus'
  | 'showMeshWireframe'
  | 'showGrid'
  | 'showRealScaleOverlay'
  | 'realScaleReference'
>;

export interface SceneDisplayScope {
  draggingInstance: boolean;
  assemblyEdit: boolean;
  outsideModel: boolean;
  analysisOverlay: boolean;
  directOverlay: boolean;
  editorActive: boolean;
  sectionClipped: boolean;
  hasInstances: boolean;
}

export function scopeReason(scope: SceneDisplayScope, locale: StudioLocale = loadStudioLocale()): string | undefined {
  if (scope.draggingInstance) return studioT(locale, 'viewport.display.reasonDragging');
  if (scope.assemblyEdit) return studioT(locale, 'viewport.display.reasonAssemblyEdit');
  if (scope.outsideModel) return studioT(locale, 'viewport.display.reasonOutsideModel');
  if (scope.analysisOverlay) return studioT(locale, 'viewport.display.reasonAnalysisOverlay');
  if (scope.directOverlay) return studioT(locale, 'viewport.display.reasonDirectOverlay');
  if (scope.editorActive) return studioT(locale, 'viewport.display.reasonEditorActive');
}

/** True when an Analysis / Mould overlay is the ONLY condition blocking CAD display modes. */
export function isOnlyAnalysisOverlayBlocked(scope: SceneDisplayScope): boolean {
  return (
    scope.analysisOverlay &&
    !scope.draggingInstance &&
    !scope.assemblyEdit &&
    !scope.outsideModel &&
    !scope.directOverlay &&
    !scope.editorActive
  );
}

/** Keep the session request and renderer feedback in step with the current display scope. */
export function useSceneDisplayMode(scope: SceneDisplayScope) {
  const locale = useStudioLocale();
  const [displayMode, setDisplayMode] = useState<DisplayMode>('shaded-with-edges');
  const [displayOpen, setDisplayOpen] = useState(false);
  const [showMeshWireframe, setShowMeshWireframe] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [showRealScaleOverlay, setShowRealScaleOverlay] = useState(false);
  const [realScaleReference, setRealScaleReference] = useState<RealScaleReferenceId>('none');
  const [failure, setFailure] = useState<{ requested: DisplayMode; reason: string; context: string } | null>(null);
  const displayScopeReason = scopeReason(scope, locale);
  const onlyAnalysisOverlayBlocked = isOnlyAnalysisOverlayBlocked(scope);
  const context = JSON.stringify([displayScopeReason ?? null, scope.sectionClipped, scope.hasInstances]);
  const currentContext = useRef(context);
  currentContext.current = context;
  const onDisplayModeStatus = useCallback(({ supported, requested, reason }: DisplayModeStatus) => {
    if (supported || requested === 'shaded-with-edges' || !reason) return;
    setFailure(previous => previous?.requested === requested && previous.reason === reason && previous.context === currentContext.current
      ? previous : { requested, reason, context: currentContext.current });
  }, []);
  const displayModeReason = displayScopeReason
    ?? (failure?.requested === displayMode && failure.context === context ? failure.reason : undefined);
  const effectiveDisplayMode: DisplayMode = displayModeReason ? 'shaded-with-edges' : displayMode;
  const viewport: SceneDisplayMode = {
    displayMode: effectiveDisplayMode,
    requestedDisplayMode: displayMode,
    displayModeReason,
    onDisplayModeStatus,
    showMeshWireframe,
    showGrid,
    showRealScaleOverlay,
    realScaleReference,
  };
  return {
    viewport,
    controls: {
      displayOpen, setDisplayOpen, displayMode, setDisplayMode, effectiveDisplayMode, displayScopeReason, displayModeReason,
      onlyAnalysisOverlayBlocked,
      displayModeNotice: displayModeReason,
      clearDisplayModeFailure: () => setFailure(null),
      showMeshWireframe,
      setShowMeshWireframe,
      showGrid,
      setShowGrid,
      showRealScaleOverlay,
      setShowRealScaleOverlay,
      realScaleReference,
      setRealScaleReference,
    },
  };
}
