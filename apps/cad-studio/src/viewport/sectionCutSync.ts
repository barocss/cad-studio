export interface SectionCutSyncState {
  uiSwitchEnabled: boolean;
  hasActiveClipPlane: boolean;
  planeOffsetMm: number | null;
}

export interface ReconciledSectionCut {
  uiSwitchEnabled: boolean;
  shouldApplyClipPlane: boolean;
  planeOffsetMm: number | null;
}

export function reconcileSectionCutState(
  state: SectionCutSyncState,
): ReconciledSectionCut {
  if (typeof state.planeOffsetMm === 'number' && !Number.isFinite(state.planeOffsetMm)) {
    throw new RangeError('sectionSync.invalidOffset: planeOffsetMm must be a finite number');
  }

  if (!state.uiSwitchEnabled) {
    return {
      uiSwitchEnabled: false,
      shouldApplyClipPlane: false,
      planeOffsetMm: null,
    };
  }

  if (state.hasActiveClipPlane && typeof state.planeOffsetMm === 'number') {
    return {
      uiSwitchEnabled: true,
      shouldApplyClipPlane: true,
      planeOffsetMm: state.planeOffsetMm,
    };
  }

  return {
    uiSwitchEnabled: false,
    shouldApplyClipPlane: false,
    planeOffsetMm: null,
  };
}
