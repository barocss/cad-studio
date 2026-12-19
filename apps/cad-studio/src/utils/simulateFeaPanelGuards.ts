import {
  loadStudioLocale,
  t as studioT,
  type StudioLocale,
} from '../i18n/studioI18n';

export type SimulateFeaLocale = StudioLocale;

export type FeaPanelSectionId = 'setup' | 'results' | 'advanced';

export type FeaActionButtonId = 'add-fixed-support' | 'add-load' | 'run-fea';

export type FeaShortcutAction = 'run-fea' | 'cancel-edit';

export interface FeaKeyEventLike {
  readonly code?: string;
  readonly key?: string;
  readonly keyCode?: number;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly isComposing?: boolean;
  readonly nativeEvent?: { readonly isComposing?: boolean };
}

export type FeaLoadValidationResult =
  | { readonly ok: true; readonly valueN: number }
  | {
      readonly ok: false;
      readonly code: 'invalid-number' | 'must-be-positive' | 'above-max';
      readonly message: string;
    };

export interface FeaSectionState {
  readonly id: FeaPanelSectionId;
  readonly expanded: boolean;
}

export interface FeaButtonEligibility {
  readonly hasSolidBody: boolean;
  readonly hasSelectedFace: boolean;
  readonly hasFixedSupport: boolean;
  readonly hasLoadCondition: boolean;
}

export const DEFAULT_FEA_SECTIONS: readonly FeaSectionState[] = [
  { id: 'setup', expanded: true },
  { id: 'results', expanded: true },
  { id: 'advanced', expanded: false },
];

const MAX_FEA_LOAD_N = 1_000_000;

function resolveLocale(localeInput?: string): StudioLocale {
  const normalized = localeInput?.trim().toLowerCase();
  if (normalized === 'en' || normalized === 'ko') return normalized;
  return loadStudioLocale();
}

export function getFeaActionDisabledReason(
  action: FeaActionButtonId,
  state: FeaButtonEligibility,
  localeInput?: string,
): string | null {
  const locale = resolveLocale(localeInput);
  if (!state.hasSolidBody) {
    return studioT(locale, 'simulate.fea.tooltip.needSolid');
  }
  if (action === 'add-fixed-support' || action === 'add-load') {
    return state.hasSelectedFace
      ? null
      : studioT(locale, 'simulate.fea.tooltip.needFace');
  }
  if (!state.hasFixedSupport) {
    return studioT(locale, 'simulate.fea.tooltip.needSupport');
  }
  if (!state.hasLoadCondition) {
    return studioT(locale, 'simulate.fea.tooltip.needLoad');
  }
  return null;
}

export function validateFeaLoadMagnitude(
  raw: string | number,
  localeInput?: string,
): FeaLoadValidationResult {
  const locale = resolveLocale(localeInput);
  const parsed =
    typeof raw === 'number'
      ? Number.isFinite(raw)
        ? raw
        : Number.NaN
      : /^-?\d+(\.\d+)?$/.test(raw.trim())
        ? Number(raw.trim())
        : Number.NaN;

  if (!Number.isFinite(parsed)) {
    return {
      ok: false,
      code: 'invalid-number',
      message: studioT(locale, 'simulate.fea.load.invalid'),
    };
  }
  if (parsed <= 0) {
    return {
      ok: false,
      code: 'must-be-positive',
      message: studioT(locale, 'simulate.fea.load.positive'),
    };
  }
  if (parsed > MAX_FEA_LOAD_N) {
    return {
      ok: false,
      code: 'above-max',
      message: studioT(locale, 'simulate.fea.load.max'),
    };
  }
  return { ok: true, valueN: parsed };
}

export function assertValidFeaLoadMagnitude(
  raw: string | number,
  localeInput?: string,
): number {
  const result = validateFeaLoadMagnitude(raw, localeInput);
  if (!result.ok) {
    throw new RangeError(result.message);
  }
  return result.valueN;
}

export function replaceLoadFieldValue(nextValue: string): string {
  return nextValue.trim();
}

export function getFeaResultBasisLabel(
  basis: 'element-peak' | 'nodal-peak',
  localeInput?: string,
): string {
  const locale = resolveLocale(localeInput);
  return studioT(
    locale,
    basis === 'element-peak'
      ? 'simulate.fea.basis.elementPeak'
      : 'simulate.fea.basis.nodalPeak',
  );
}

export function matchFeaShortcut(event: FeaKeyEventLike): FeaShortcutAction | null {
  if (event.nativeEvent?.isComposing || event.isComposing || event.keyCode === 229) {
    return null;
  }
  const code = event.code;
  if (code === 'Escape' || (!code && event.key === 'Escape')) {
    return 'cancel-edit';
  }
  const hasPrimaryModifier = Boolean(event.ctrlKey || event.metaKey);
  if (
    hasPrimaryModifier &&
    (code === 'Enter' || code === 'NumpadEnter' || (!code && event.key === 'Enter'))
  ) {
    return 'run-fea';
  }
  return null;
}
