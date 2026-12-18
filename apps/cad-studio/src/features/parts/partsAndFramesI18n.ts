import enParts from '../../i18n/locales/en/parts.json';
import koParts from '../../i18n/locales/ko/parts.json';

export type PartsUiLocale = 'en' | 'ko';

export type PartsSplitSectionKey = 'gears' | 'drives' | 'bearingsAndPins';

export type PartsDomainKey = keyof typeof enParts;

const PARTS_MESSAGES: Record<PartsUiLocale, Record<PartsDomainKey, string>> = {
  en: enParts,
  ko: koParts,
};

function resolveLocale(locale?: string): PartsUiLocale {
  return locale === 'en' ? 'en' : 'ko';
}

function formatPartsMessage(
  locale: PartsUiLocale,
  key: PartsDomainKey,
  params?: Record<string, string | number>,
): string {
  let template = PARTS_MESSAGES[locale][key];
  if (params) {
    for (const [paramKey, value] of Object.entries(params)) {
      template = template.replaceAll(`{${paramKey}}`, String(value));
    }
  }
  return template;
}

export const PARTS_SPLIT_HEADERS: Record<
  PartsUiLocale,
  Record<PartsSplitSectionKey, string>
> = {
  en: {
    gears: enParts['parts.header.gears'],
    drives: enParts['parts.header.drives'],
    bearingsAndPins: enParts['parts.header.bearingsAndPins'],
  },
  ko: {
    gears: koParts['parts.header.gears'],
    drives: koParts['parts.header.drives'],
    bearingsAndPins: koParts['parts.header.bearingsAndPins'],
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

function buildFieldLabels(locale: PartsUiLocale): PartsFieldLabels {
  const dict = PARTS_MESSAGES[locale];
  return {
    axialModule: dict['parts.field.axialModule'],
    beltRow: dict['parts.field.beltRow'],
    datumDiameter: dict['parts.field.datumDiameter'],
    shoulderFillets: dict['parts.field.shoulderFillets'],
    bearingRow: dict['parts.field.bearingRow'],
    driveHand: dict['parts.field.driveHand'],
    fastenerTerm: dict['parts.field.fastenerTerm'],
    loadSampleFasteners: dict['parts.field.loadSampleFasteners'],
  };
}

export const PARTS_FIELD_LABELS: Record<PartsUiLocale, PartsFieldLabels> = {
  en: buildFieldLabels('en'),
  ko: buildFieldLabels('ko'),
};

export type FrameGuidanceKind = 'member' | 'gusset' | 'lug' | 'clamp' | 'splice';

function buildFramesGuidance(locale: PartsUiLocale): Record<FrameGuidanceKind, string> {
  const dict = PARTS_MESSAGES[locale];
  return {
    member: dict['parts.frames.guidance.member'],
    gusset: dict['parts.frames.guidance.gusset'],
    lug: dict['parts.frames.guidance.lug'],
    clamp: dict['parts.frames.guidance.clamp'],
    splice: dict['parts.frames.guidance.splice'],
  };
}

export const FRAMES_GUIDANCE_I18N: Record<
  PartsUiLocale,
  Record<FrameGuidanceKind, string>
> = {
  en: buildFramesGuidance('en'),
  ko: buildFramesGuidance('ko'),
};

export const POPOVER_WORD_BREAK_STYLE = 'keep-all' as const;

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
  return formatPartsMessage(resolveLocale(localeInput), 'parts.toast.sampleDrivesLoaded');
}

export function formatPartsBodyTitle(
  kind: 'pulley' | 'shaft' | 'rack',
  detail: { profile?: string; diameter?: number; steps?: number; module?: number; teeth?: number },
  localeInput?: string,
): string {
  const locale = resolveLocale(localeInput);
  if (kind === 'pulley') {
    return formatPartsMessage(locale, 'parts.body.pulley', {
      profile: (detail.profile ?? 'spz').toUpperCase(),
      diameter: detail.diameter ?? 80,
    });
  }
  if (kind === 'shaft') {
    return formatPartsMessage(locale, 'parts.body.shaft', {
      steps: detail.steps ?? 3,
    });
  }
  return formatPartsMessage(locale, 'parts.body.rack', {
    module: detail.module ?? 2,
    teeth: detail.teeth ?? 15,
  });
}
