export type RightDockLocale = 'en' | 'ko';

export type RightDockTabId = 'properties' | 'display' | 'labs';

export type PropertySectionId =
  | 'overview'
  | 'dimensions'
  | 'appearance'
  | 'diagnostic-info'
  | 'inertia-detail'
  | 'cots-proxy'
  | 'ghost-pass-through'
  | 'test-point';

const DEVELOPER_ONLY_SECTIONS: readonly PropertySectionId[] = [
  'diagnostic-info',
  'inertia-detail',
  'cots-proxy',
  'ghost-pass-through',
  'test-point',
];

export const RIGHT_DOCK_LABELS: Record<
  RightDockLocale,
  {
    readonly loadingLabs: string;
    readonly properties: string;
    readonly display: string;
    readonly labs: string;
  }
> = {
  en: {
    loadingLabs: 'Loading tools...',
    properties: 'Properties',
    display: 'Display',
    labs: 'Labs',
  },
  ko: {
    loadingLabs: '도구 불러오는 중...',
    properties: '속성',
    display: '표시',
    labs: '실험실',
  },
};

export function shouldAutoExpandPropertiesDock(selectionCount: number): boolean {
  return Number.isFinite(selectionCount) && selectionCount > 0;
}

export function getVisibleRightDockTabs(developerModeEnabled: boolean): readonly RightDockTabId[] {
  return developerModeEnabled ? ['properties', 'labs'] : ['properties'];
}

export function filterVisiblePropertySections(
  sections: readonly PropertySectionId[],
  developerModeEnabled: boolean,
): readonly PropertySectionId[] {
  if (developerModeEnabled) {
    return [...sections];
  }
  const hidden = new Set<PropertySectionId>(DEVELOPER_ONLY_SECTIONS);
  return sections.filter((section) => !hidden.has(section));
}

export function resolveQuickActionsHost(
  selectionCount: number,
): 'context-chips' | 'properties-panel' {
  return selectionCount > 0 ? 'properties-panel' : 'context-chips';
}
