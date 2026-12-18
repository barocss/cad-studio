export type ManufactureUiLocale = 'en' | 'ko';

export interface LatticeFillActionState {
  readonly disabled: boolean;
  readonly tooltip: string | null;
}

export interface SheetPanelLayoutPolicy {
  readonly allowHorizontalOverflow: false;
  readonly wrapButtonLabels: boolean;
  readonly headerClassName: string;
}

export const LATTICE_DISABLED_TOOLTIP: Record<ManufactureUiLocale, string> = {
  en: 'Select a closed solid body to enable lattice infill.',
  ko: '격자 채우기를 사용하려면 닫힌 솔리드 바디를 선택하세요.',
};

export const MANUFACTURE_NOWRAP_LABELS: Record<ManufactureUiLocale, readonly string[]> = {
  en: ['Speed', 'BATCH', '6-Process'],
  ko: ['배속', 'BATCH', '6-Process'],
};

const DOCUMENT_LANG_MAP: Readonly<Record<string, ManufactureUiLocale>> = {
  ko: 'ko',
  en: 'en',
};

export function resolveLatticeFillActionState(
  hasClosedSolidBody: boolean,
  locale: ManufactureUiLocale = 'en',
): LatticeFillActionState {
  if (hasClosedSolidBody) {
    return {
      disabled: false,
      tooltip: null,
    };
  }
  return {
    disabled: true,
    tooltip: LATTICE_DISABLED_TOOLTIP[locale],
  };
}

export function getSyncedToolbarAndPanelLatticeState(
  hasClosedSolidBody: boolean,
  locale: ManufactureUiLocale = 'en',
): {
  readonly toolbar: LatticeFillActionState;
  readonly panel: LatticeFillActionState;
} {
  const shared = resolveLatticeFillActionState(hasClosedSolidBody, locale);
  return {
    toolbar: shared,
    panel: shared,
  };
}

export function computeSheetPanelWrapPolicy(viewportWidthPx: number): SheetPanelLayoutPolicy {
  const compact = Number.isFinite(viewportWidthPx) && viewportWidthPx <= 1280;
  return {
    allowHorizontalOverflow: false,
    wrapButtonLabels: compact,
    headerClassName: compact
      ? 'flex flex-wrap items-center gap-1.5 min-w-0 max-w-full overflow-x-hidden'
      : 'flex items-center gap-2 min-w-0 max-w-full overflow-x-hidden',
  };
}

export function resolveDocumentLang(locale: string | null | undefined): ManufactureUiLocale {
  if (!locale) return 'en';
  return DOCUMENT_LANG_MAP[locale] ?? 'en';
}
