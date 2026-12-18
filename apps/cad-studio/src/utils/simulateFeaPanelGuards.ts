export type SimulateFeaLocale = 'en' | 'ko';

export type FeaPanelSectionId = 'setup' | 'results' | 'advanced';

export type FeaActionButtonId = 'add-fixed-support' | 'add-load' | 'run-fea';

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

const FEA_DISABLED_TOOLTIPS: Record<
  SimulateFeaLocale,
  Record<
    'need-solid' | 'need-face' | 'need-support' | 'need-load',
    string
  >
> = {
  en: {
    'need-solid': 'Create or open a closed solid body first.',
    'need-face': 'Select a face on the model to assign this boundary condition.',
    'need-support': 'Add at least one fixed support before running FEA.',
    'need-load': 'Add at least one load condition before running FEA.',
  },
  ko: {
    'need-solid': '먼저 닫힌 솔리드 바디를 생성하거나 여세요.',
    'need-face': '경계 조건을 적용할 면을 모델에서 선택하세요.',
    'need-support': 'FEA 해석을 실행하려면 고정 지지를 1개 이상 추가하세요.',
    'need-load': 'FEA 해석을 실행하려면 하중 조건을 1개 이상 추가하세요.',
  },
};

const FEA_RESULT_BASIS_LABELS: Record<
  SimulateFeaLocale,
  Record<'element-peak' | 'nodal-peak', string>
> = {
  en: {
    'element-peak': 'Element-averaged peak stress',
    'nodal-peak': 'Nodal interpolated peak stress',
  },
  ko: {
    'element-peak': '요소 평균 기준 최대 응력',
    'nodal-peak': '노드 보간 기준 최대 응력',
  },
};

const FEA_LOAD_MESSAGES: Record<
  SimulateFeaLocale,
  {
    readonly invalid: string;
    readonly positive: string;
    readonly max: string;
  }
> = {
  en: {
    invalid: 'Enter a valid numeric load in Newtons (N).',
    positive: 'Load magnitude must be greater than 0 N.',
    max: 'Load magnitude exceeds the supported limit.',
  },
  ko: {
    invalid: '유효한 하중 숫자(N)를 입력하세요.',
    positive: '하중 크기는 0 N보다 커야 합니다.',
    max: '하중 크기가 허용 상한을 초과했습니다.',
  },
};

const MAX_FEA_LOAD_N = 1_000_000;

export function getFeaActionDisabledReason(
  action: FeaActionButtonId,
  state: FeaButtonEligibility,
  locale: SimulateFeaLocale = 'en',
): string | null {
  const dict = FEA_DISABLED_TOOLTIPS[locale];
  if (!state.hasSolidBody) {
    return dict['need-solid'];
  }
  if (action === 'add-fixed-support' || action === 'add-load') {
    return state.hasSelectedFace ? null : dict['need-face'];
  }
  if (!state.hasFixedSupport) {
    return dict['need-support'];
  }
  if (!state.hasLoadCondition) {
    return dict['need-load'];
  }
  return null;
}

export function validateFeaLoadMagnitude(
  raw: string | number,
  locale: SimulateFeaLocale = 'en',
): FeaLoadValidationResult {
  const msg = FEA_LOAD_MESSAGES[locale];
  const parsed =
    typeof raw === 'number'
      ? Number.isFinite(raw)
        ? raw
        : Number.NaN
      : /^-?\d+(\.\d+)?$/.test(raw.trim())
        ? Number(raw.trim())
        : Number.NaN;

  if (!Number.isFinite(parsed)) {
    return { ok: false, code: 'invalid-number', message: msg.invalid };
  }
  if (parsed <= 0) {
    return { ok: false, code: 'must-be-positive', message: msg.positive };
  }
  if (parsed > MAX_FEA_LOAD_N) {
    return { ok: false, code: 'above-max', message: msg.max };
  }
  return { ok: true, valueN: parsed };
}

export function replaceLoadFieldValue(nextValue: string): string {
  return nextValue.trim();
}

export function getFeaResultBasisLabel(
  basis: 'element-peak' | 'nodal-peak',
  locale: SimulateFeaLocale = 'en',
): string {
  return FEA_RESULT_BASIS_LABELS[locale][basis];
}
