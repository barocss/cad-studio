export type PluginsLocale = 'en' | 'ko';

export type PluginsModalTabId = 'marketplace' | 'developer-lab';

export type GlobalModalId = 'plugins' | 'library' | null;

export interface PluginTabState {
  readonly id: PluginsModalTabId;
  readonly ariaSelected: boolean;
  readonly hasActiveBorder: boolean;
  readonly label: string;
}

export interface PluginMarketplaceCard {
  readonly id: string;
  readonly displayName: string;
  readonly permissions: readonly string[];
  readonly channel: 'stable' | 'lab' | 'experimental';
}

export const PLUGIN_SPI_VERSION = 'SPI v3';

export const PLUGIN_TAB_LABELS: Record<PluginsLocale, Record<PluginsModalTabId, string>> = {
  en: {
    marketplace: 'Marketplace',
    'developer-lab': 'Plugin Dev · Kernel Lab',
  },
  ko: {
    marketplace: '마켓플레이스',
    'developer-lab': '플러그인 개발 · 커널 랩',
  },
};

export const PLUGIN_PERMISSION_LABELS: Record<
  PluginsLocale,
  Readonly<Record<string, string>>
> = {
  en: {
    'brep:read': 'Read model geometry',
    'brep:write': 'Modify model geometry',
    'doc:read': 'Read document metadata',
  },
  ko: {
    'brep:read': '모델 형상 읽기',
    'brep:write': '모델 형상 수정',
    'doc:read': '문서 정보 읽기',
  },
};

export function getPluginModalTabs(
  activeTab: PluginsModalTabId,
  developerModeEnabled: boolean,
  locale: PluginsLocale = 'en',
): readonly PluginTabState[] {
  const labels = PLUGIN_TAB_LABELS[locale];
  const ids: PluginsModalTabId[] = developerModeEnabled
    ? ['marketplace', 'developer-lab']
    : ['marketplace'];

  return ids.map((id) => ({
    id,
    ariaSelected: id === activeTab,
    hasActiveBorder: id === activeTab,
    label: labels[id],
  }));
}

export function getUnifiedPluginSpiSubtitle(locale: PluginsLocale = 'en'): string {
  const suffix: Record<PluginsLocale, string> = {
    en: `${PLUGIN_SPI_VERSION} · SHA-384 SRI verified`,
    ko: `${PLUGIN_SPI_VERSION} · SHA-384 SRI 검증`,
  };
  return suffix[locale];
}

export function formatPluginPermissionLabel(
  rawPermission: string,
  locale: PluginsLocale = 'en',
): string {
  return PLUGIN_PERMISSION_LABELS[locale][rawPermission] ?? rawPermission;
}

export function toggleExclusiveModal(
  current: GlobalModalId,
  requested: Exclude<GlobalModalId, null>,
): GlobalModalId {
  return current === requested ? null : requested;
}

export function shouldShowDeveloperPluginTools(developerModeEnabled: boolean): boolean {
  return developerModeEnabled;
}
