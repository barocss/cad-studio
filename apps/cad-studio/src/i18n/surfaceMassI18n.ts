import type { StudioLocale } from './studioI18n';

const EN_MASS_SEW_MESSAGES = {
  'mass.partialMass': 'Partial mass',
  'mass.centreOfMass': 'Centre of mass',
  'mass.partialSubtotal': 'Partial subtotal ({ratio})',
  'mass.status.unknown': 'Unknown',
  'mass.status.incomplete': 'Incomplete',
  'mass.status.unavailable': 'Unavailable',
  'mass.status.noSolidMass': 'No solid mass',
  'mass.status.excluded': 'Excluded',
  'mass.reason.openSurface': 'Open surface',
  'mass.reason.surface': 'Surface',
  'mass.reason.invalidMaterial': 'Invalid material',
  'mass.reason.unresolvedMaterial': 'Unresolved material',
  'mass.reason.pending': 'Mass pending',
  'mass.hiddenSuffix': ' · hidden',
  'mass.badge.updating': 'UPDATING',
  'mass.badge.stale': 'STALE',
  'mass.badge.pending': 'PENDING',
  'mass.badge.partial': 'PARTIAL',
  'mass.badge.incomplete': 'INCOMPLETE',
  'mass.badge.unavailable': 'UNAVAILABLE',
  'mass.badge.noSolids': 'NO SOLIDS',
  'hud.hint.sew': 'Shift-click two or more open surface bodies to sew.',
} as const;

export type MassSewMessageKey = keyof typeof EN_MASS_SEW_MESSAGES;

const KO_MASS_SEW_MESSAGES: Record<MassSewMessageKey, string> = {
  'mass.partialMass': '부분 질량',
  'mass.centreOfMass': '질량 중심',
  'mass.partialSubtotal': '부분 소계 ({ratio})',
  'mass.status.unknown': '알 수 없음',
  'mass.status.incomplete': '불완전',
  'mass.status.unavailable': '사용 불가',
  'mass.status.noSolidMass': '솔리드 질량 없음',
  'mass.status.excluded': '제외됨',
  'mass.reason.openSurface': '열린 곡면',
  'mass.reason.surface': '곡면',
  'mass.reason.invalidMaterial': '잘못된 재질',
  'mass.reason.unresolvedMaterial': '미확인 재질',
  'mass.reason.pending': '질량 계산 대기',
  'mass.hiddenSuffix': ' · 숨김',
  'mass.badge.updating': '업데이트 중',
  'mass.badge.stale': '오래됨',
  'mass.badge.pending': '대기 중',
  'mass.badge.partial': '부분',
  'mass.badge.incomplete': '불완전',
  'mass.badge.unavailable': '사용 불가',
  'mass.badge.noSolids': '솔리드 없음',
  'hud.hint.sew': '서로 맞닿은 열린 곡면 바디 2개 이상을 Shift+클릭하여 봉합하세요.',
};

export const MASS_SEW_I18N_DICTIONARY: Readonly<Record<StudioLocale, Record<MassSewMessageKey, string>>> = Object.freeze({
  en: EN_MASS_SEW_MESSAGES,
  ko: KO_MASS_SEW_MESSAGES,
});

export function translateMassSew(
  locale: StudioLocale,
  key: MassSewMessageKey,
  params?: Record<string, string | number>,
): string {
  const dict = MASS_SEW_I18N_DICTIONARY[locale] ?? EN_MASS_SEW_MESSAGES;
  let template: string = dict[key] ?? EN_MASS_SEW_MESSAGES[key] ?? key;
  if (params) {
    for (const [paramKey, value] of Object.entries(params)) {
      template = template.replace(new RegExp(`\\{${paramKey}\\}`, 'g'), String(value));
    }
  }
  return template;
}

const MASS_REASON_KEY_MAP: Readonly<Record<string, MassSewMessageKey>> = Object.freeze({
  'Open surface': 'mass.reason.openSurface',
  Surface: 'mass.reason.surface',
  'Invalid material': 'mass.reason.invalidMaterial',
  'Unresolved material': 'mass.reason.unresolvedMaterial',
  'Mass pending': 'mass.reason.pending',
});

export function translateMassReason(locale: StudioLocale, reasonLabel: string): string {
  const key = MASS_REASON_KEY_MAP[reasonLabel];
  return key ? translateMassSew(locale, key) : reasonLabel;
}

const HUD_EXTRA_GUIDANCE_HINT_KEYS: Readonly<Record<string, MassSewMessageKey>> = Object.freeze({
  'Shift-click two or more open surface bodies to sew.': 'hud.hint.sew',
});

export function translateHudExtraGuidanceHint(locale: StudioLocale, hint: string): string | null {
  const key = HUD_EXTRA_GUIDANCE_HINT_KEYS[hint];
  return key ? translateMassSew(locale, key) : null;
}

export function checkMassSewI18nParity(): {
  readonly ok: boolean;
  readonly missingInKo: readonly string[];
  readonly extraInKo: readonly string[];
} {
  const enKeys = Object.keys(EN_MASS_SEW_MESSAGES);
  const koKeys = Object.keys(KO_MASS_SEW_MESSAGES);
  const enSet = new Set(enKeys);
  const koSet = new Set(koKeys);
  const missingInKo = enKeys.filter((k) => !koSet.has(k));
  const extraInKo = koKeys.filter((k) => !enSet.has(k));
  return { ok: missingInKo.length === 0 && extraInKo.length === 0, missingInKo, extraInKo };
}
