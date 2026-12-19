export type KernelPluginLocale = 'en' | 'ko';

export type KernelPluginExposureState = 'built-in' | 'optional-plugin' | 'planned';

export interface KernelPluginEntry {
  readonly id: 'convergent-mesh' | 'mold-plastics' | 'vcarve-text';
  readonly exposure: KernelPluginExposureState;
  readonly enabledByDefault: boolean;
  readonly labels: Readonly<Record<KernelPluginLocale, string>>;
  readonly disabledReason: Readonly<Record<KernelPluginLocale, string>>;
}

export const UNWIRED_KERNEL_PLUGIN_CATALOG: readonly KernelPluginEntry[] = [
  {
    id: 'convergent-mesh',
    exposure: 'optional-plugin',
    enabledByDefault: false,
    labels: {
      en: 'Convergent Mesh',
      ko: '컨버전트 메시',
    },
    disabledReason: {
      en: 'Enable the Convergent Mesh plugin in Plugins settings to use mixed mesh/B-Rep tools.',
      ko: '혼합 메시/B-Rep 도구를 사용하려면 플러그인 설정에서 컨버전트 메시를 활성화하세요.',
    },
  },
  {
    id: 'mold-plastics',
    exposure: 'optional-plugin',
    enabledByDefault: false,
    labels: {
      en: 'Mold & Plastics',
      ko: '금형 · 플라스틱',
    },
    disabledReason: {
      en: 'Enable the Mold & Plastics plugin to access draft, parting, and cavity helpers.',
      ko: '구배, 파팅라인, 캐비티 도구를 사용하려면 금형 · 플라스틱 플러그인을 활성화하세요.',
    },
  },
  {
    id: 'vcarve-text',
    exposure: 'planned',
    enabledByDefault: false,
    labels: {
      en: 'V-Carve Text',
      ko: 'V-카브 텍스트',
    },
    disabledReason: {
      en: 'V-Carve Text kernel integration is planned for an upcoming release.',
      ko: 'V-카브 텍스트 커널 연동은 추후 릴리즈에서 제공될 예정입니다.',
    },
  },
];

export function listKernelPluginCatalog(): readonly KernelPluginEntry[] {
  return UNWIRED_KERNEL_PLUGIN_CATALOG;
}

export function getKernelPluginEntry(
  pluginId: KernelPluginEntry['id'],
): KernelPluginEntry | undefined {
  return UNWIRED_KERNEL_PLUGIN_CATALOG.find((entry) => entry.id === pluginId);
}

export function resolveKernelPluginPresentation(
  pluginId: KernelPluginEntry['id'],
  locale: KernelPluginLocale,
  installedPluginIds: ReadonlySet<string> = new Set(),
): {
  readonly id: KernelPluginEntry['id'];
  readonly label: string;
  readonly exposure: KernelPluginExposureState;
  readonly enabled: boolean;
  readonly tooltip: string | null;
} | null {
  const entry = getKernelPluginEntry(pluginId);
  if (!entry) return null;

  const isEnabled = entry.exposure !== 'planned' && installedPluginIds.has(entry.id);
  return {
    id: entry.id,
    label: entry.labels[locale],
    exposure: entry.exposure,
    enabled: isEnabled,
    tooltip: isEnabled ? null : entry.disabledReason[locale],
  };
}
