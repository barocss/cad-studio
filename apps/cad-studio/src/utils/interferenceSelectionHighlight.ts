export interface InterferenceResultItem {
  readonly id: string;
  readonly firstPartId: string;
  readonly secondPartId: string;
  readonly overlapVolumeMm3: number;
  readonly label: string;
}

export interface InterferenceSelectionState {
  readonly selectedResultId: string | null;
  readonly highlightedPartIds: readonly string[];
  readonly overlapRegionTargetId: string | null;
  readonly keepResultsPanelOpen: boolean;
  readonly activePanel: 'interference';
}

export function selectInterferenceResult(
  item: InterferenceResultItem,
): InterferenceSelectionState {
  return {
    selectedResultId: item.id,
    highlightedPartIds: [item.firstPartId, item.secondPartId],
    overlapRegionTargetId: `overlap:${item.id}`,
    keepResultsPanelOpen: true,
    activePanel: 'interference',
  };
}

export function clearInterferenceSelection(): InterferenceSelectionState {
  return {
    selectedResultId: null,
    highlightedPartIds: [],
    overlapRegionTargetId: null,
    keepResultsPanelOpen: true,
    activePanel: 'interference',
  };
}
