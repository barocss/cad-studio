import enJson from './locales/en.json';
import koJson from './locales/ko.json';

export type StudioLocale = 'en' | 'ko';

const RECOVERY_RETURN_EN = {
  'recovery.savedTitle': 'Last saved document ({time})',
  'recovery.savedHint': 'Return to your last saved working document ({fileName}).',
  'recovery.reopen': 'Return to document',
} as const;

const RECOVERY_RETURN_KO: Record<keyof typeof RECOVERY_RETURN_EN, string> = {
  'recovery.savedTitle': '최근 저장 문서 ({time})',
  'recovery.savedHint': '직전에 저장한 작업 문서({fileName})로 바로 복귀할 수 있습니다.',
  'recovery.reopen': '문서로 복귀',
};

export type StudioMessageKey = keyof typeof enJson | keyof typeof RECOVERY_RETURN_EN;
export type StudioI18nKey = StudioMessageKey;

const EN_MESSAGES: Record<StudioMessageKey, string> = {
  ...enJson,
  ...RECOVERY_RETURN_EN,
};
const KO_MESSAGES: Record<StudioMessageKey, string> = {
  ...koJson,
  ...RECOVERY_RETURN_KO,
};

export const STUDIO_I18N_DICTIONARY: Record<StudioLocale, Record<StudioMessageKey, string>> = Object.freeze({
  en: EN_MESSAGES,
  ko: KO_MESSAGES,
});

export const STUDIO_LOCALE_STORAGE_KEY = 'barocss.studio.locale.v1';

const localeListeners = new Set<(locale: StudioLocale) => void>();

export function isMacRuntimePlatform(): boolean {
  if (typeof navigator === 'undefined') return true;
  const plat = (navigator as { userAgentData?: { platform?: string }; platform?: string }).userAgentData?.platform
    ?? navigator.platform
    ?? navigator.userAgent
    ?? '';
  return /mac|iphone|ipad|ipod/i.test(plat);
}

/**
 * Replaces macOS modifier glyphs (`⌘`, `⌥`, `⇧`, `⌃`, `↵`, `⌫`) with crisp ASCII key labels
 * on Linux / Windows so fonts without Apple-glyph coverage never show tofu (`⊠`) (#538).
 */
export function adaptShortcutGlyphsForPlatform(text: string, isMac: boolean = isMacRuntimePlatform()): string {
  if (isMac || !/[⌘⌥⇧⌃↵⌫]/.test(text)) return text;
  return text
    .replace(/⇧⌘([A-Za-z0-9])/g, 'Ctrl+Shift+$1')
    .replace(/⌥⌘([A-Za-z0-9])/g, 'Ctrl+Alt+$1')
    .replace(/⌥\+⌘\+/g, 'Ctrl+Alt+')
    .replace(/⌘↵/g, 'Ctrl+Enter')
    .replace(/⇧⌫/g, 'Shift+Del')
    .replace(/⌘([A-Za-z0-9])/g, 'Ctrl+$1')
    .replace(/⌥([A-Za-z0-9])/g, 'Alt+$1')
    .replace(/⇧([A-Za-z0-9])/g, 'Shift+$1')
    .replace(/⌃([A-Za-z0-9])/g, 'Ctrl+$1')
    .replace(/⌘/g, 'Ctrl')
    .replace(/⌥/g, 'Alt')
    .replace(/⇧/g, 'Shift')
    .replace(/⌃/g, 'Ctrl')
    .replace(/↵/g, 'Enter')
    .replace(/⌫/g, 'Del');
}

export function t(
  locale: StudioLocale,
  key: StudioMessageKey,
  params?: Record<string, string | number>,
): string {
  const dict = STUDIO_I18N_DICTIONARY[locale] ?? STUDIO_I18N_DICTIONARY.en;
  let template = dict[key] ?? STUDIO_I18N_DICTIONARY.en[key] ?? key;
  if (params) {
    for (const [paramKey, value] of Object.entries(params)) {
      template = template.replace(new RegExp(`\\{${paramKey}\\}`, 'g'), String(value));
    }
  }
  return adaptShortcutGlyphsForPlatform(template);
}

const DIAGNOSTIC_CODE_MAP: Readonly<Record<string, StudioMessageKey>> = Object.freeze({
  NON_MANIFOLD: 'diag.nonManifold',
  SELF_INTERSECTION: 'diag.selfIntersection',
  ZERO_THICKNESS: 'diag.zeroThickness',
  OPEN_PROFILE: 'diag.openProfile',
  OVER_CONSTRAINED: 'diag.overConstrained',
  UNDER_CONSTRAINED: 'diag.underConstrained',
  FILLET_RADIUS_TOO_LARGE: 'diag.filletRadiusTooLarge',
  SHELL_FAILED: 'diag.shellFailed',
  BOOLEAN_FAILED: 'diag.booleanFailed',
  MATE_CONFLICT: 'diag.mateConflict',
  MISSING_REFERENCE: 'diag.missingReference',
  REBUILD_FAILED: 'diag.rebuildFailed',
});

export function formatKernelDiagnostic(
  locale: StudioLocale,
  code: string,
  params?: Record<string, string | number>,
  fallbackMessage?: string,
): string {
  const normalized = code.trim().toUpperCase().replace(/[\s-]+/g, '_');
  const key = DIAGNOSTIC_CODE_MAP[normalized];
  if (key) {
    return t(locale, key, params);
  }
  if (fallbackMessage) return fallbackMessage;
  return t(locale, 'diag.rebuildFailed', { detail: code });
}

export interface I18nParityReport {
  readonly baseLocale: StudioLocale;
  readonly targetLocale: StudioLocale;
  readonly missingInTarget: readonly string[];
  readonly extraInTarget: readonly string[];
  readonly emptyInTarget: readonly string[];
  readonly ok: boolean;
}

export function findMissingI18nKeys(
  baseLocale: StudioLocale = 'en',
  targetLocale: StudioLocale = 'ko',
): I18nParityReport {
  const baseDict = STUDIO_I18N_DICTIONARY[baseLocale];
  const targetDict = STUDIO_I18N_DICTIONARY[targetLocale];
  const baseKeys = Object.keys(baseDict);
  const targetKeys = Object.keys(targetDict);
  const baseSet = new Set(baseKeys);
  const targetSet = new Set(targetKeys);

  const missingInTarget = baseKeys.filter((k) => !targetSet.has(k));
  const extraInTarget = targetKeys.filter((k) => !baseSet.has(k));
  const emptyInTarget = targetKeys.filter(
    (k) => String((targetDict as Record<string, string>)[k] ?? '').trim().length === 0,
  );

  return {
    baseLocale,
    targetLocale,
    missingInTarget,
    extraInTarget,
    emptyInTarget,
    ok: missingInTarget.length === 0 && extraInTarget.length === 0 && emptyInTarget.length === 0,
  };
}

export function loadStudioLocale(): StudioLocale {
  if (typeof window === 'undefined' || !window.localStorage) return 'en';
  try {
    const saved = window.localStorage.getItem(STUDIO_LOCALE_STORAGE_KEY);
    if (saved === 'ko' || saved === 'en') return saved;
  } catch {
    // ignore storage errors
  }
  return 'en';
}

export function saveStudioLocale(locale: StudioLocale): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(STUDIO_LOCALE_STORAGE_KEY, locale);
    } catch {
      // ignore storage errors
    }
  }
  for (const listener of localeListeners) {
    listener(locale);
  }
}

export function subscribeStudioLocale(listener: (locale: StudioLocale) => void): () => void {
  localeListeners.add(listener);
  return () => {
    localeListeners.delete(listener);
  };
}
