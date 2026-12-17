export type StudioLocale = 'en' | 'ko';
export type SurfaceToolId = 'fill-patch-n-sided' | 'untrim-face' | 'extend-surface' | 'match-surface';

export interface LaserDxfLayerPlan {
  scale: '1:1';
  includeTitleBlock: false;
  layers: ['CUT', 'BEND'];
}

export interface StepHealSummary {
  beforeIssues: number;
  afterIssues: number;
  healedCount: number;
  improved: boolean;
}

export interface ConfigurationVariant {
  id: string;
  name: string;
  dimensionOverrides: Record<string, number>;
  suppressedFeatureIds: string[];
}

const SURFACE_TOOL_LABELS: Record<StudioLocale, Record<SurfaceToolId, string>> = {
  en: {
    'fill-patch-n-sided': 'N-Sided Fill Patch (G1/G2)',
    'untrim-face': 'Untrim Face',
    'extend-surface': 'Extend Surface',
    'match-surface': 'Match Surface',
  },
  ko: {
    'fill-patch-n-sided': 'N변 채움 패치 (G1/G2)',
    'untrim-face': '언트림 면',
    'extend-surface': '서피스 연장',
    'match-surface': '서피스 매치',
  },
};

export function createLaserDxfPlan(): LaserDxfLayerPlan {
  return {
    scale: '1:1',
    includeTitleBlock: false,
    layers: ['CUT', 'BEND'],
  };
}

export function summarizeStepAutoHeal(beforeIssues: number, afterIssues: number): StepHealSummary {
  const safeBefore = Math.max(0, beforeIssues);
  const safeAfter = Math.max(0, afterIssues);
  const healedCount = Math.max(0, safeBefore - safeAfter);
  return {
    beforeIssues: safeBefore,
    afterIssues: safeAfter,
    healedCount,
    improved: safeAfter < safeBefore,
  };
}

export function resolveConfigurationState(
  variants: ConfigurationVariant[],
  activeVariantId: string,
  baseDimensions: Record<string, number>,
): { dimensions: Record<string, number>; suppressedFeatureIds: string[] } {
  const active = variants.find((v) => v.id === activeVariantId);
  if (!active) {
    return { dimensions: { ...baseDimensions }, suppressedFeatureIds: [] };
  }
  return {
    dimensions: {
      ...baseDimensions,
      ...active.dimensionOverrides,
    },
    suppressedFeatureIds: [...active.suppressedFeatureIds],
  };
}

export function getClassASurfaceToolLabel(locale: StudioLocale, toolId: SurfaceToolId): string {
  return SURFACE_TOOL_LABELS[locale][toolId];
}
