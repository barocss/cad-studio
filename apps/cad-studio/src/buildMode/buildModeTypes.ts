import type { RenderSettings, StudioDoc } from '@barocss/cad-model/doc';
import type { StudioMessageKey } from '../i18n/studioI18n';
import type {
  BarocadCheck,
  BarocadFlexPipeSpec,
  BarocadGearInstanceSpec,
  BarocadInstanceSpec,
  BarocadMateSpec,
  BarocadParam,
  BarocadParamDimensionType,
  BarocadParamUnit,
  BarocadStudySpec,
} from './barocadCompiler';
import type { FourGateEvaluation } from './buildFourGateEvaluator';
import type { BarocadVisualCriticDefect } from './buildDesignCraftContract';

export type BuildVisualPassPhase =
  | 'pass1-done'
  | 'reviewing'
  | 'patching'
  | 'passed'
  | 'patched'
  | 'reverted';

export interface BuildVisualPassReport {
  readonly phase: BuildVisualPassPhase;
  readonly viewMode: 'four-view' | 'single-view';
  readonly score?: number;
  readonly defects: readonly BarocadVisualCriticDefect[];
  readonly contactSheetUrl?: string;
  readonly patchAppliedCount?: number;
}

export type BuildTab = 'view' | 'try' | 'stress' | 'build' | 'code';

export type BuildChatIntentMode = 'auto' | 'new_model' | 'edit_model' | 'chat_qa';
export type BuildResolvedIntent = Exclude<BuildChatIntentMode, 'auto'>;

export type BuildLookPreset = 'dark-rim' | 'studio-white' | 'matte-black' | 'cad-clay';

export type BuildCameraPreset = 'iso' | 'front' | 'right' | 'top';

export type BuildBarocadEditResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: string };

export type BuildImageMediaType = 'image/png' | 'image/jpeg' | 'image/webp';

export const MAX_BUILD_IMAGE_ATTACHMENTS = 3;

export interface BuildImageAttachment {
  readonly id: string;
  readonly name: string;
  readonly mediaType: BuildImageMediaType;
  readonly base64Data: string;
  readonly previewUrl: string;
}

export interface BuildChatImagePreview {
  readonly id: string;
  readonly name: string;
  readonly mediaType: BuildImageMediaType;
  readonly previewUrl: string;
}

export function resolveSupportedBuildImageMime(
  mimeType: string,
  fileName = '',
): BuildImageMediaType | null {
  const lowerMime = mimeType.trim().toLowerCase();
  if (lowerMime === 'image/png') return 'image/png';
  if (lowerMime === 'image/jpeg' || lowerMime === 'image/jpg') return 'image/jpeg';
  if (lowerMime === 'image/webp') return 'image/webp';
  const lowerName = fileName.trim().toLowerCase();
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg';
  if (lowerName.endsWith('.webp')) return 'image/webp';
  return null;
}

export function parseDataUrlToBuildImage(
  id: string,
  name: string,
  dataUrl: string,
  fallbackMediaType?: BuildImageMediaType,
): BuildImageAttachment | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return null;
  const header = dataUrl.slice(0, commaIdx);
  const rawBase64 = dataUrl.slice(commaIdx + 1).replace(/\s+/g, '');
  if (!rawBase64) return null;
  const headerMimeMatch = header.match(/^data:([^;,]+)/i);
  const mediaType =
    (headerMimeMatch ? resolveSupportedBuildImageMime(headerMimeMatch[1], name) : null)
    ?? fallbackMediaType
    ?? resolveSupportedBuildImageMime('', name);
  if (!mediaType) return null;
  return {
    id,
    name: name.trim() || 'reference.png',
    mediaType,
    base64Data: rawBase64,
    previewUrl: dataUrl,
  };
}

export interface BuildVersionSnapshot {
  readonly id: string;
  readonly versionNumber: number;
  readonly label: string;
  readonly timestamp: number;
  readonly doc: StudioDoc;
  readonly render: RenderSettings;
  readonly barocadSource: string | null;
  readonly bodyCount: number;
  readonly lookPreset?: BuildLookPreset;
  readonly mates?: readonly BarocadMateSpec[];
  readonly studies?: readonly BarocadStudySpec[];
  readonly gears?: readonly BarocadGearInstanceSpec[];
  readonly flexPipes?: readonly BarocadFlexPipeSpec[];
  readonly instances?: readonly BarocadInstanceSpec[];
}

export type BuildPrinterBedPresetId = 'standard-256' | 'mid-250' | 'compact-220';

export interface BuildPrinterBedDimensions {
  readonly widthMm: number;
  readonly depthMm: number;
  readonly heightMm: number;
}

export interface BuildPrinterBedPreset {
  readonly id: BuildPrinterBedPresetId;
  readonly dims: BuildPrinterBedDimensions;
  readonly shortDimsLabel: string;
  readonly labelKey:
    | 'buildMode.build.bedStandard'
    | 'buildMode.build.bedMid'
    | 'buildMode.build.bedCompact';
}

export const BUILD_PRINTER_BED_PRESETS: readonly BuildPrinterBedPreset[] = [
  {
    id: 'standard-256',
    dims: { widthMm: 256, depthMm: 256, heightMm: 256 },
    shortDimsLabel: '256×256×256 mm',
    labelKey: 'buildMode.build.bedStandard',
  },
  {
    id: 'mid-250',
    dims: { widthMm: 250, depthMm: 210, heightMm: 220 },
    shortDimsLabel: '250×210×220 mm',
    labelKey: 'buildMode.build.bedMid',
  },
  {
    id: 'compact-220',
    dims: { widthMm: 220, depthMm: 220, heightMm: 250 },
    shortDimsLabel: '220×220×250 mm',
    labelKey: 'buildMode.build.bedCompact',
  },
];

export function findBuildPrinterBedPreset(
  presetId: BuildPrinterBedPresetId,
): BuildPrinterBedPreset {
  return BUILD_PRINTER_BED_PRESETS.find(p => p.id === presetId) ?? BUILD_PRINTER_BED_PRESETS[0];
}

export interface BuildPin {
  readonly id: string;
  readonly number: number;
  readonly label: string;
  /** Normalized 0..1 viewport screen coordinates for rendering the glowing badge. */
  readonly screenX: number;
  readonly screenY: number;
  readonly worldHint: string;
  readonly createdAt: number;
}

export interface BuildSpecDiff {
  readonly param: string;
  readonly from: string;
  readonly to: string;
  readonly unit?: string;
}

export interface BuildVerificationPill {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly ok: boolean;
}

export type BuildCritiquePatchKind = 'exposure' | 'rim' | 'roughness';

export interface BuildCritiqueItem {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  readonly checked: boolean;
  readonly specDiff: BuildSpecDiff;
  readonly patchKind: BuildCritiquePatchKind;
}

export interface BuildVariantCard {
  readonly id: string;
  readonly key: 'A' | 'B' | 'C';
  readonly title: string;
  readonly subtitle: string;
  readonly lookPreset: BuildLookPreset;
  readonly swatchGradient: string;
  readonly accentHex: string;
  readonly materialId: string;
}

export interface BuildToolStep {
  readonly name: string;
  readonly summary: string;
  readonly isError?: boolean;
}

export interface BuildBarocadPatchSummary {
  readonly appliedCount: number;
  readonly addedOrUpdatedCount: number;
  readonly removedCount: number;
  readonly warningCount: number;
}

export interface BuildBarocadCardData {
  readonly source: string;
  readonly params: readonly BarocadParam[];
  readonly parts: readonly string[];
  readonly checks: readonly BarocadCheck[];
  readonly nodeCount: number;
  readonly warnings?: readonly string[];
  readonly patchSummary?: BuildBarocadPatchSummary;
}

export type BarocadParamDimensionKind = BarocadParamDimensionType;
export type BarocadParamUnitCode = BarocadParamUnit;

export interface BarocadParamDisplayMeta {
  readonly primaryLabel: string;
  readonly codeNameBadge: string | null;
  readonly unitBadge: BarocadParamUnitCode | 'count' | 'ratio' | null;
  readonly dimensionType: BarocadParamDimensionKind | null;
  readonly hasBounds: boolean;
  readonly min?: number;
  readonly max?: number;
  readonly sliderStep: number;
  readonly inputStep: number | 'any';
  readonly allowZeroOrNegative: boolean;
  readonly tooltip: string;
}

/**
 * Resolves human-readable display label, unit badge, slider step, and numeric sign guard
 * from a `BarocadParam` (supporting BaroCAD v11 `label`, `unit`, and `dimensionType` metadata
 * while remaining 100% backwards-compatible with unlabeled legacy parameters).
 */
export function resolveBarocadParamDisplayMeta(param: BarocadParam): BarocadParamDisplayMeta {
  const cleanLabel = typeof param.label === 'string' ? param.label.trim() : '';
  const primaryLabel = cleanLabel.length > 0 ? cleanLabel : param.name;
  const codeNameBadge = cleanLabel.length > 0 && cleanLabel !== param.name ? param.name : null;

  const rawUnit = typeof param.unit === 'string' && param.unit.trim().length > 0 ? param.unit.trim() : null;
  const dimensionType: BarocadParamDimensionKind | null =
    param.dimensionType === 'length'
    || param.dimensionType === 'angle'
    || param.dimensionType === 'count'
    || param.dimensionType === 'ratio'
      ? param.dimensionType
      : null;

  let unitBadge: BarocadParamUnitCode | 'count' | 'ratio' | null = null;
  if (
    rawUnit === 'mm'
    || rawUnit === 'cm'
    || rawUnit === 'm'
    || rawUnit === 'in'
    || rawUnit === 'deg'
    || rawUnit === 'rad'
  ) {
    unitBadge = rawUnit;
  } else if (dimensionType === 'length') {
    unitBadge = 'mm';
  } else if (dimensionType === 'angle') {
    unitBadge = 'deg';
  } else if (dimensionType === 'count') {
    unitBadge = 'count';
  } else if (dimensionType === 'ratio') {
    unitBadge = 'ratio';
  }

  const hasBounds =
    typeof param.min === 'number'
    && typeof param.max === 'number'
    && Number.isFinite(param.min)
    && Number.isFinite(param.max)
    && param.max > param.min;

  const inputStep: number | 'any' = dimensionType === 'count' ? 1 : 'any';
  let sliderStep = 1;
  if (dimensionType === 'count') {
    sliderStep = 1;
  } else if (hasBounds) {
    const span = param.max! - param.min!;
    if (
      Number.isInteger(param.value)
      && Number.isInteger(param.min!)
      && Number.isInteger(param.max!)
      && span >= 10
    ) {
      sliderStep = 1;
    } else if (span <= 5) {
      sliderStep = 0.1;
    } else if (span <= 25) {
      sliderStep = 0.5;
    } else {
      sliderStep = 1;
    }
  }

  const allowZeroOrNegative = Boolean(
    dimensionType === 'angle'
      || (typeof param.min === 'number' && Number.isFinite(param.min) && param.min <= 0),
  );

  const tooltipParts: string[] = [codeNameBadge ? `${primaryLabel} (${param.name})` : param.name];
  if (hasBounds) {
    tooltipParts.push(`[${param.min}..${param.max}]`);
  }
  if (unitBadge) {
    tooltipParts.push(`(${unitBadge})`);
  }

  return {
    primaryLabel,
    codeNameBadge,
    unitBadge,
    dimensionType,
    hasBounds,
    ...(typeof param.min === 'number' && Number.isFinite(param.min) ? { min: param.min } : {}),
    ...(typeof param.max === 'number' && Number.isFinite(param.max) ? { max: param.max } : {}),
    sliderStep,
    inputStep,
    allowZeroOrNegative,
    tooltip: tooltipParts.join(' '),
  };
}

export interface BuildFailedBarocadDraft {
  readonly source: string;
  readonly error: string;
}

export interface BuildChatMessage {
  readonly id: string;
  readonly role: 'user' | 'assistant';
  readonly text: string;
  readonly isError?: boolean;
  readonly isOfflineGuidance?: boolean;
  readonly isInterrupted?: boolean;
  readonly failedBarocad?: BuildFailedBarocadDraft;
  readonly architectSpec?: string;
  readonly architectStreaming?: boolean;
  readonly resolvedIntent?: BuildResolvedIntent;
  readonly imageAttachments?: readonly BuildChatImagePreview[];
  readonly toolSteps?: readonly BuildToolStep[];
  readonly barocad?: BuildBarocadCardData;
  readonly pinRef?: BuildPin;
  readonly verificationPills?: readonly BuildVerificationPill[];
  readonly fourGates?: FourGateEvaluation;
  readonly visualPass?: BuildVisualPassReport;
  readonly specDiffs?: readonly BuildSpecDiff[];
  readonly variants?: readonly BuildVariantCard[];
  readonly activeVariantId?: string;
  readonly critiqueItems?: readonly BuildCritiqueItem[];
  readonly critiqueApplied?: boolean;
  readonly timestamp: number;
}

export type BuildTriggerAction =
  | 'play-gravity'
  | 'run-fea'
  | 'export-step'
  | 'export-3mf'
  | 'export-stl'
  | 'export-dxf';

export interface BuildRunResult {
  readonly assistantMessage: BuildChatMessage;
  readonly nextDoc?: StudioDoc;
  readonly nextRender?: RenderSettings;
  readonly nextLookPreset?: BuildLookPreset;
  readonly nextTab?: BuildTab;
  readonly triggerAction?: BuildTriggerAction;
  readonly captureBeforeSnapshot?: boolean;
}

export interface BuildStabilitySummary {
  readonly hasBodies: boolean;
  readonly stable: boolean;
  readonly massGrams: number;
  readonly comZMm: number;
  readonly baseMarginPct: number;
}

export interface BuildPlateSummary {
  readonly partCount: number;
  readonly estMassGrams: number;
  readonly estMinutes: number;
  readonly hasOverhangRisk: boolean;
  readonly modelSpanMm: readonly [number, number, number];
  readonly bedDims: BuildPrinterBedDimensions;
  readonly fitsBed: boolean;
}

export type BuildTranslateFn = (
  key: StudioMessageKey,
  vars?: Readonly<Record<string, string | number>>,
) => string;

export const BUILD_MODE_STORAGE_KEY = 'barocss.studio.buildMode';

/** Returns true when a completed stress result no longer matches the active model source/geometry. */
export function computeStressIsStale(
  hasStressResult: boolean,
  stressEvaluatedSource: string | null | undefined,
  activeSource: string | null | undefined,
  manualStale = false,
): boolean {
  if (!hasStressResult) return false;
  if (manualStale) return true;
  if (!stressEvaluatedSource) return false;
  return stressEvaluatedSource !== activeSource;
}

export function resolveInitialBuildMode(
  search: string,
  storedValue: string | null,
): boolean {
  try {
    const params = new URLSearchParams(search);
    const mode = params.get('mode')?.trim().toLowerCase();
    if (mode === 'build') return true;
    if (mode === 'cad' || mode === 'pro') return false;
  } catch {
    // Ignore malformed query string
  }
  return storedValue === '1' || storedValue === 'true';
}

export function persistBuildModePreference(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BUILD_MODE_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Private browsing or storage quota exceeded
  }
}
