export type DialogLocale = 'en' | 'ko';

export interface MeshFileDialogCopy {
  open: string;
  cancel: string;
  openAsIs: string;
  removeRepair: string;
  unitsAriaLabel: string;
  unitAriaLabel: string;
}

export interface ProductionSheetCopy {
  title: string;
  liveFormats: string;
  detailViewPrefix: string;
  panelAriaLabel: string;
}

export interface ModelToolsAriaCopy {
  optionsSuffix: string;
  menuSuffix: string;
  constraintPrefix: string;
}

const MESH_DIALOG_COPY: Record<DialogLocale, MeshFileDialogCopy> = {
  en: {
    open: 'Open',
    cancel: 'Cancel',
    openAsIs: 'Open as it is',
    removeRepair: 'Remove the repair',
    unitsAriaLabel: 'Mesh units',
    unitAriaLabel: 'Mesh unit',
  },
  ko: {
    open: '열기',
    cancel: '취소',
    openAsIs: '그대로 열기',
    removeRepair: '복구 제거',
    unitsAriaLabel: '메시 단위 목록',
    unitAriaLabel: '메시 단위',
  },
};

const PRODUCTION_SHEET_COPY: Record<DialogLocale, ProductionSheetCopy> = {
  en: {
    title: 'Production Sheet (ISO 128)',
    liveFormats: 'Live SVG · PDF · DXF',
    detailViewPrefix: 'Detail View',
    panelAriaLabel: 'Production Drawing Sheet Controls',
  },
  ko: {
    title: '제작 도면 시트 (ISO 128)',
    liveFormats: '실시간 SVG · PDF · DXF',
    detailViewPrefix: '상세 뷰',
    panelAriaLabel: '제작 도면 시트 제어',
  },
};

const MODEL_TOOLS_ARIA_COPY: Record<DialogLocale, ModelToolsAriaCopy> = {
  en: {
    optionsSuffix: 'options',
    menuSuffix: 'menu',
    constraintPrefix: 'Constraint',
  },
  ko: {
    optionsSuffix: '옵션',
    menuSuffix: '메뉴',
    constraintPrefix: '구속조건',
  },
};

export function getMeshFileDialogCopy(locale: DialogLocale): MeshFileDialogCopy {
  return MESH_DIALOG_COPY[locale];
}

export function getProductionSheetCopy(locale: DialogLocale): ProductionSheetCopy {
  return PRODUCTION_SHEET_COPY[locale];
}

export function formatDetailViewHeading(locale: DialogLocale, detailId: string): string {
  const copy = PRODUCTION_SHEET_COPY[locale];
  return `${copy.detailViewPrefix} (${detailId})`;
}

export function formatModelToolAriaLabel(
  locale: DialogLocale,
  toolLabel: string,
  kind: 'options' | 'menu',
): string {
  const copy = MODEL_TOOLS_ARIA_COPY[locale];
  const suffix = kind === 'options' ? copy.optionsSuffix : copy.menuSuffix;
  return `${toolLabel} ${suffix}`;
}

export function formatConstraintPresetLabel(locale: DialogLocale, presetLabel: string): string {
  return `${MODEL_TOOLS_ARIA_COPY[locale].constraintPrefix}: ${presetLabel}`;
}
