export type OnboardingLocale = 'en' | 'ko';

export type OnboardingEntrySurface =
  | 'template-gallery-modal'
  | 'quickstart-overlay'
  | 'ai-starter-parts';

export type TemplateCategoryId =
  | 'all'
  | 'parametric-parts'
  | 'assemblies'
  | 'samples-robots'
  | 'starters-saved';

export type QuickstartCardId =
  | 'nema17-motor-bracket'
  | 'sensor-board-enclosure'
  | 'import-cad-file'
  | 'blank-sketch';

export interface LocalizedText {
  readonly title: string;
  readonly description: string;
}

export interface UnifiedOnboardingLaunchTarget {
  readonly surface: OnboardingEntrySurface;
  readonly route: 'templates';
  readonly initialCategory: TemplateCategoryId;
  readonly openAsDialog: true;
  readonly role: 'dialog';
  readonly ariaModal: true;
  readonly closeOnEscape: true;
}

export const TEMPLATE_CATEGORY_LABELS: Readonly<
  Record<OnboardingLocale, Readonly<Record<TemplateCategoryId, string>>>
> = {
  en: {
    all: 'All',
    'parametric-parts': 'Parametric Parts',
    assemblies: 'Assemblies',
    'samples-robots': 'Samples · Robots',
    'starters-saved': 'Starters & Saved',
  },
  ko: {
    all: '전체',
    'parametric-parts': '파라메트릭 부품',
    assemblies: '어셈블리',
    'samples-robots': '샘플 · 로봇',
    'starters-saved': '스타터 및 저장됨',
  },
};

export const QUICKSTART_CARD_LABELS: Readonly<
  Record<OnboardingLocale, Readonly<Record<QuickstartCardId, LocalizedText>>>
> = {
  en: {
    'nema17-motor-bracket': {
      title: 'NEMA-17 Motor Bracket',
      description: 'Mounting bracket with slotted bolt holes and gussets.',
    },
    'sensor-board-enclosure': {
      title: 'Sensor Board Enclosure',
      description: 'Snap-fit housing with standoffs and cable cutout.',
    },
    'import-cad-file': {
      title: 'Import STEP / DXF / IGES',
      description: 'Bring an existing 2D or 3D CAD file into the studio.',
    },
    'blank-sketch': {
      title: 'Blank Sketch',
      description: 'Start from an empty canvas and sketch your profile.',
    },
  },
  ko: {
    'nema17-motor-bracket': {
      title: 'NEMA-17 모터 브래킷',
      description: '장공 볼트 홀과 보강 리브가 포함된 마운팅 브래킷입니다.',
    },
    'sensor-board-enclosure': {
      title: '센서 보드 인클로저',
      description: '스탠드오프와 케이블 개구부가 있는 스냅핏 케이스입니다.',
    },
    'import-cad-file': {
      title: 'STEP / DXF / IGES 가져오기',
      description: '기존 2D 또는 3D CAD 파일을 스튜디오로 불러옵니다.',
    },
    'blank-sketch': {
      title: '빈 스케치',
      description: '빈 캔버스에서 새 프로파일 스케치를 시작합니다.',
    },
  },
};

const SURFACE_DEFAULT_CATEGORY: Readonly<Record<OnboardingEntrySurface, TemplateCategoryId>> = {
  'template-gallery-modal': 'all',
  'quickstart-overlay': 'starters-saved',
  'ai-starter-parts': 'parametric-parts',
};

export function resolveOnboardingLaunchTarget(
  surface: OnboardingEntrySurface,
  overrideCategory?: TemplateCategoryId,
): UnifiedOnboardingLaunchTarget {
  return {
    surface,
    route: 'templates',
    initialCategory: overrideCategory ?? SURFACE_DEFAULT_CATEGORY[surface],
    openAsDialog: true,
    role: 'dialog',
    ariaModal: true,
    closeOnEscape: true,
  };
}

export function getTemplateCategoryLabel(
  category: TemplateCategoryId,
  locale: OnboardingLocale,
): string {
  return TEMPLATE_CATEGORY_LABELS[locale][category];
}

export function getQuickstartCardLabel(
  cardId: QuickstartCardId,
  locale: OnboardingLocale,
): LocalizedText {
  return QUICKSTART_CARD_LABELS[locale][cardId];
}

export function handleOnboardingDialogKeyDown(
  key: string,
  onClose: () => void,
): boolean {
  if (key === 'Escape') {
    onClose();
    return true;
  }
  return false;
}
