export type CostRenderLocale = 'en' | 'ko';

export type CostRenderI18nKey =
  | 'cost.tab'
  | 'cost.lca'
  | 'cost.quoteHeader'
  | 'cost.minWall'
  | 'render.title'
  | 'render.webgpuNotice'
  | 'render.method'
  | 'render.raster'
  | 'render.pathTracing'
  | 'render.appearance'
  | 'render.lights'
  | 'render.scene';

const EN: Record<CostRenderI18nKey, string> = {
  'cost.tab': 'Cost & DFM',
  'cost.lca': 'Sustainability LCA',
  'cost.quoteHeader': 'DFM & Instant Quote (6-Process)',
  'cost.minWall': 'Min Wall',
  'render.title': 'Render',
  'render.webgpuNotice': 'Rendering, image export, and picking focus need WebGPU. The modelling viewport stays interactive. You can still edit and save render settings.',
  'render.method': 'Render method',
  'render.raster': 'Raster',
  'render.pathTracing': 'Path tracing',
  'render.appearance': 'Appearance',
  'render.lights': 'Lights',
  'render.scene': 'Scene',
};

const KO: Record<CostRenderI18nKey, string> = {
  'cost.tab': '원가 및 DFM',
  'cost.lca': '지속가능성 LCA',
  'cost.quoteHeader': 'DFM 및 즉시 견적 (6공정)',
  'cost.minWall': '최소 벽 두께',
  'render.title': '렌더',
  'render.webgpuNotice': '렌더링, 이미지 내보내기, 피킹 포커스는 WebGPU가 필요합니다. 모델링 뷰포트는 계속 조작할 수 있으며 렌더 설정 편집 및 저장이 가능합니다.',
  'render.method': '렌더 방식',
  'render.raster': '래스터',
  'render.pathTracing': '패스 트레이싱',
  'render.appearance': '재질 외관',
  'render.lights': '조명',
  'render.scene': '장면',
};

const TABLES: Record<CostRenderLocale, Record<CostRenderI18nKey, string>> = {
  en: EN,
  ko: KO,
};

export function costRenderT(locale: CostRenderLocale, key: CostRenderI18nKey): string {
  return TABLES[locale]?.[key] ?? EN[key];
}

export const COST_RENDER_I18N_KEYS: readonly CostRenderI18nKey[] = Object.keys(EN) as CostRenderI18nKey[];
