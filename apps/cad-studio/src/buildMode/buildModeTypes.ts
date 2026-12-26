import type { RenderSettings, StudioDoc } from '@barocss/cad-model/doc';
import type { StudioMessageKey } from '../i18n/studioI18n';
import type { BarocadCheck, BarocadParam } from './barocadCompiler';

export type BuildTab = 'view' | 'try' | 'stress' | 'build';

export type BuildLookPreset = 'dark-rim' | 'studio-white' | 'matte-black' | 'cad-clay';

export type BuildCameraPreset = 'iso' | 'front' | 'right' | 'top';

export type BuildBarocadEditResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: string };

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

export interface BuildBarocadCardData {
  readonly source: string;
  readonly params: readonly BarocadParam[];
  readonly parts: readonly string[];
  readonly checks: readonly BarocadCheck[];
  readonly nodeCount: number;
  readonly warnings?: readonly string[];
}

export interface BuildChatMessage {
  readonly id: string;
  readonly role: 'user' | 'assistant';
  readonly text: string;
  readonly isError?: boolean;
  readonly toolSteps?: readonly BuildToolStep[];
  readonly barocad?: BuildBarocadCardData;
  readonly pinRef?: BuildPin;
  readonly verificationPills?: readonly BuildVerificationPill[];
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
  | 'export-stl';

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
}

export type BuildTranslateFn = (
  key: StudioMessageKey,
  vars?: Readonly<Record<string, string | number>>,
) => string;

export const BUILD_MODE_STORAGE_KEY = 'barocss.studio.buildMode';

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
