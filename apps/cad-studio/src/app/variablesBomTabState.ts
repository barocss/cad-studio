export interface BottomTabPanelVisibility {
  activeTab: 'model' | 'variables-bom' | 'drawing';
  showParametersPanel: boolean;
  showBomPanel: boolean;
}

export function resolveVariablesBomTabPanels(
  tab: BottomTabPanelVisibility['activeTab'],
): BottomTabPanelVisibility {
  if (tab === 'variables-bom') {
    return {
      activeTab: 'variables-bom',
      showParametersPanel: true,
      showBomPanel: true,
    };
  }
  return {
    activeTab: tab,
    showParametersPanel: false,
    showBomPanel: false,
  };
}
