export type PartsUiLocale = 'en' | 'ko';

export type PartsSplitSectionKey = 'gears' | 'drives' | 'bearingsAndPins';

export const PARTS_SPLIT_HEADERS: Record<
  PartsUiLocale,
  Record<PartsSplitSectionKey, string>
> = {
  en: {
    gears: 'GEARS',
    drives: 'DRIVES',
    bearingsAndPins: 'BEARINGS & PINS',
  },
  ko: {
    gears: '기어',
    drives: '구동계',
    bearingsAndPins: '베어링 · 핀',
  },
};

export interface PartsFieldLabels {
  axialModule: string;
  beltRow: string;
  datumDiameter: string;
  shoulderFillets: string;
  bearingRow: string;
  driveHand: string;
  fastenerTerm: string;
  loadSampleFasteners: string;
}

export const PARTS_FIELD_LABELS: Record<PartsUiLocale, PartsFieldLabels> = {
  en: {
    axialModule: 'Axial module',
    beltRow: 'Belt row',
    datumDiameter: 'Datum Ø',
    shoulderFillets: 'Shoulder fillets',
    bearingRow: 'Bearing row',
    driveHand: 'Drive hand',
    fastenerTerm: 'Bolts & Nuts',
    loadSampleFasteners: 'Load sample bolt & nut sizes',
  },
  ko: {
    axialModule: '축방향 모듈',
    beltRow: '벨트 규격 행',
    datumDiameter: '기준 지름(Ø)',
    shoulderFillets: '어깨 필렛',
    bearingRow: '베어링 규격 행',
    driveHand: '구동 방향',
    fastenerTerm: '볼트·너트',
    loadSampleFasteners: '샘플 볼트·너트 규격 불러오기',
  },
};

export type FrameGuidanceKind = 'member' | 'gusset' | 'lug' | 'clamp' | 'splice';

export const FRAMES_GUIDANCE_I18N: Record<
  PartsUiLocale,
  Record<FrameGuidanceKind, string>
> = {
  en: {
    member: 'Select a skeleton line segment to place a structural member.',
    gusset: 'Select two meeting frame members to place a gusset plate.',
    lug: 'Select a frame face or edge to start the mounting lug automatically.',
    clamp: 'Select a cylindrical tube member to attach a tube clamp.',
    splice: 'Select a butt joint between two members to add a splice plate.',
  },
  ko: {
    member: '골격 선분을 선택하면 구조 부재가 배치됩니다.',
    gusset: '맞닿는 두 프레임 부재를 선택하면 거싯 플레이트가 생성됩니다.',
    lug: '프레임 면 또는 모서리를 선택하면 마운팅 러그 입력이 자동으로 시작됩니다.',
    clamp: '원통형 튜브 부재를 선택하면 튜브 클램프가 장착됩니다.',
    splice: '두 부재의 맞대기 접합부를 선택하면 연결 플레이트가 추가됩니다.',
  },
};

export const POPOVER_WORD_BREAK_STYLE = 'keep-all' as const;

function resolveLocale(locale?: string): PartsUiLocale {
  return locale === 'en' ? 'en' : 'ko';
}

export function getPartsSplitHeader(
  key: PartsSplitSectionKey,
  localeInput?: string,
): string {
  return PARTS_SPLIT_HEADERS[resolveLocale(localeInput)][key];
}

export function getPartsFieldLabels(localeInput?: string): PartsFieldLabels {
  return PARTS_FIELD_LABELS[resolveLocale(localeInput)];
}

export function getFrameGuidance(
  kind: FrameGuidanceKind,
  localeInput?: string,
): { text: string; wordBreak: typeof POPOVER_WORD_BREAK_STYLE } {
  return {
    text: FRAMES_GUIDANCE_I18N[resolveLocale(localeInput)][kind],
    wordBreak: POPOVER_WORD_BREAK_STYLE,
  };
}

export function formatSampleDrivesLoadedToast(localeInput?: string): string {
  const templates: Record<PartsUiLocale, string> = {
    en: 'Loaded sample drives',
    ko: '샘플 구동계 데이터를 불러왔습니다',
  };
  return templates[resolveLocale(localeInput)];
}

export function formatPartsBodyTitle(
  kind: 'pulley' | 'shaft' | 'rack',
  detail: { profile?: string; diameter?: number; steps?: number; module?: number; teeth?: number },
  localeInput?: string,
): string {
  const locale = resolveLocale(localeInput);
  if (kind === 'pulley') {
    const profile = (detail.profile ?? 'spz').toUpperCase();
    const d = detail.diameter ?? 80;
    const templates: Record<PartsUiLocale, string> = {
      en: `Pulley for ${profile} Ø${d}`,
      ko: `풀리 (${profile} Ø${d})`,
    };
    return templates[locale];
  }
  if (kind === 'shaft') {
    const steps = detail.steps ?? 3;
    const templates: Record<PartsUiLocale, string> = {
      en: `Shaft (${steps} steps)`,
      ko: `샤프트 (${steps}단)`,
    };
    return templates[locale];
  }
  const m = detail.module ?? 2;
  const teeth = detail.teeth ?? 15;
  const templates: Record<PartsUiLocale, string> = {
    en: `Rack m${m} × ${teeth}`,
    ko: `랙 기어 (모듈 ${m} × ${teeth}치)`,
  };
  return templates[locale];
}
