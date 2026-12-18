export type DrawingPublicLocale = 'en' | 'ko';

export const DRAWING_PUBLIC_LABELS: Record<
  DrawingPublicLocale,
  {
    readonly revisionPrefix: string;
    readonly defaultFaceLabel: string;
    readonly defaultSetupLabel: string;
    readonly faceMap: Readonly<Record<string, string>>;
  }
> = {
  en: {
    revisionPrefix: 'Rev',
    defaultFaceLabel: 'Selected face',
    defaultSetupLabel: 'Setup',
    faceMap: {
      top: 'Top face',
      bottom: 'Bottom face',
      front: 'Front face',
      back: 'Back face',
      left: 'Left face',
      right: 'Right face',
    },
  },
  ko: {
    revisionPrefix: '리비전',
    defaultFaceLabel: '선택 면',
    defaultSetupLabel: '셋업',
    faceMap: {
      top: '윗면',
      bottom: '아랫면',
      front: '앞면',
      back: '뒷면',
      left: '좌측면',
      right: '우측면',
    },
  },
};

export function formatPublicTitleBlockRevision(
  rawLabel: string,
  revisionNumber = 1,
  locale: DrawingPublicLocale = 'en',
): string {
  const safeRevision = Number.isInteger(revisionNumber) && revisionNumber > 0 ? revisionNumber : 1;
  const prefix = DRAWING_PUBLIC_LABELS[locale].revisionPrefix;
  const stripped = rawLabel.replace(/\bSRC\s+[0-9a-fA-F]{6,}\b/g, '').trim();
  if (!stripped) {
    return `${prefix} ${safeRevision}`;
  }
  return stripped;
}

export function sanitizeSurfaceRoughnessToken(
  token: string,
  locale: DrawingPublicLocale = 'en',
): string {
  const labels = DRAWING_PUBLIC_LABELS[locale];
  const trimmed = token.trim();
  if (!trimmed) {
    return labels.defaultFaceLabel;
  }

  const faceMatch = /^face:([a-z0-9_-]+)$/i.exec(trimmed);
  if (faceMatch) {
    const key = faceMatch[1].toLowerCase();
    return labels.faceMap[key] ?? labels.defaultFaceLabel;
  }

  const setupMatch = /^setup-op(\d+)$/i.exec(trimmed);
  if (setupMatch) {
    return `${labels.defaultSetupLabel} ${setupMatch[1]}`;
  }

  return trimmed;
}

export function sanitizeVectorExportSummary(
  rawSummary: string,
): string {
  const parts = rawSummary
    .split('·')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .filter((part) => !/\bedges\b/i.test(part))
    .filter((part) => !/\bSDK\b/i.test(part));

  return parts.join(' · ');
}

export function shouldHideExportSdkBadge(badgeText: string): boolean {
  return badgeText.trim().toUpperCase() === 'SDK';
}
