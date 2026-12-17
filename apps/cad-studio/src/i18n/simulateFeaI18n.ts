export type SimulateLocale = 'en' | 'ko';

export interface SimulateFeaCopy {
  fatigue: string;
  stress: string;
  plates: string;
  loadCasePresetAria: string;
  elementFormulation: string;
  workgroupSize: string;
  isometricView: string;
  sideXzView: string;
  loadHistorySpectrum: string;
  enduranceLimitLabel: string;
}

const SIMULATE_COPY: Record<SimulateLocale, SimulateFeaCopy> = {
  en: {
    fatigue: 'Fatigue',
    stress: 'Stress',
    plates: 'Plates',
    loadCasePresetAria: '3D Stress Load Case Preset',
    elementFormulation: 'Element Formulation',
    workgroupSize: 'Workgroup Size',
    isometricView: 'Isometric View',
    sideXzView: 'Side X-Z View',
    loadHistorySpectrum: 'Load History Spectrum',
    enduranceLimitLabel: 'Se (MPa)',
  },
  ko: {
    fatigue: '피로',
    stress: '응력',
    plates: '플레이트',
    loadCasePresetAria: '3D 응력 하중 케이스 프리셋',
    elementFormulation: '요소 정식화',
    workgroupSize: '워크그룹 크기',
    isometricView: '등각 투영 뷰',
    sideXzView: '측면 X-Z 뷰',
    loadHistorySpectrum: '하중 이력 스펙트럼',
    enduranceLimitLabel: 'Se (MPa)',
  },
};

export function getSimulateFeaCopy(locale: SimulateLocale): SimulateFeaCopy {
  return SIMULATE_COPY[locale];
}
