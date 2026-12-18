const EXTRUDE_REPLACEMENT: Record<'en' | 'ko', string> = { en: 'Extrude $1', ko: '돌출 $1' };
export type PlasticUiLocale = 'en' | 'ko';

export type PlasticSplitSectionKey =
  | 'ribs'
  | 'bosses'
  | 'snapFits'
  | 'vents'
  | 'cutouts'
  | 'connectors'
  | 'textRelief';

export const PLASTIC_SPLIT_HEADERS: Record<
  PlasticUiLocale,
  Record<PlasticSplitSectionKey, string>
> = {
  en: {
    ribs: 'RIBS, WEBS & RESTS',
    bosses: 'BOSSES & LIP / GROOVE',
    snapFits: 'SNAP-FITS',
    vents: 'VENTS & LIVING HINGES',
    cutouts: 'CUTOUTS, KEYHOLES & NUT TRAPS',
    connectors: 'CONNECTORS & O-RING GLANDS',
    textRelief: 'TEXT & PROFILE RELIEF',
  },
  ko: {
    ribs: '리브 · 웹 · 레스트',
    bosses: '보스 · 립/그루브',
    snapFits: '스냅핏',
    vents: '통풍구 · 리빙 힌지',
    cutouts: '컷아웃 · 키홀 · 너트 트랩',
    connectors: '커넥터 · O-링 글랜드',
    textRelief: '텍스트 · 프로파일 양각/음각',
  },
};

export type PlasticFloatingLabelKey =
  | 'height'
  | 'beamLength'
  | 'width'
  | 'boreDiameter';

export const PLASTIC_FLOATING_LABELS: Record<
  PlasticUiLocale,
  Record<PlasticFloatingLabelKey, string>
> = {
  en: {
    height: 'Height',
    beamLength: 'Beam length',
    width: 'Width',
    boreDiameter: 'Bore Ø',
  },
  ko: {
    height: '높이',
    beamLength: '빔 길이',
    width: '너비',
    boreDiameter: '보어 지름(Ø)',
  },
};

export type PlasticFeatureKind = 'rib' | 'boss' | 'snapFit' | 'vent' | 'panelCutout';

export const PLASTIC_TREE_LABELS: Record<
  PlasticUiLocale,
  Record<PlasticFeatureKind, string>
> = {
  en: {
    rib: 'Rib',
    boss: 'Mounting Boss',
    snapFit: 'Snap-Fit',
    vent: 'Vent',
    panelCutout: 'Panel Cutout',
  },
  ko: {
    rib: '리브',
    boss: '보스',
    snapFit: '스냅핏',
    vent: '통풍구',
    panelCutout: '패널 컷아웃',
  },
};

const FACE_DISPLAY_MAP: Record<PlasticUiLocale, Record<string, string>> = {
  en: {
    top: 'Top face',
    bottom: 'Bottom face',
    front: 'Front face',
    back: 'Back face',
    left: 'Left face',
    right: 'Right face',
  },
  ko: {
    top: '윗면',
    bottom: '아랫면',
    front: '앞면',
    back: '뒷면',
    left: '왼쪽 면',
    right: '오른쪽 면',
  },
};

export interface Rect2D {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BossAutoStartState {
  phase: 'awaitingFace' | 'autoStarted' | 'ready';
  inputOpen: boolean;
  guidance: string;
}

function resolveLocale(locale?: string): PlasticUiLocale {
  return locale === 'en' ? 'en' : 'ko';
}

export function getPlasticSplitHeader(
  key: PlasticSplitSectionKey,
  localeInput?: string,
): string {
  return PLASTIC_SPLIT_HEADERS[resolveLocale(localeInput)][key];
}

export function getPlasticFloatingLabel(
  key: PlasticFloatingLabelKey,
  localeInput?: string,
): string {
  return PLASTIC_FLOATING_LABELS[resolveLocale(localeInput)][key];
}

export function formatPlasticUndoToast(
  kind: PlasticFeatureKind,
  localeInput?: string,
): string {
  const locale = resolveLocale(localeInput);
  const label = PLASTIC_TREE_LABELS[locale][kind];
  const templates: Record<PlasticUiLocale, string> = {
    en: `Undid ${label}`,
    ko: `${label} 실행을 취소했습니다`,
  };
  return templates[locale];
}

export function sanitizePlasticTargetLabel(
  rawLabel: string,
  localeInput?: string,
): string {
  const locale = resolveLocale(localeInput);
  const faces = FACE_DISPLAY_MAP[locale];
  return rawLabel
    .replace(/\s*\(b\d+\)\s*/gi, ' ')
    .replace(/\bb\d+\b/gi, '')
    .replace(/\bExtrude\s+(\d+)\b/gi, EXTRUDE_REPLACEMENT[locale])
    .replace(/\bTop\s+face\b/gi, faces.top)
    .replace(/\bBottom\s+face\b/gi, faces.bottom)
    .replace(/\bFront\s+face\b/gi, faces.front)
    .replace(/\bBack\s+face\b/gi, faces.back)
    .replace(/\bLeft\s+face\b/gi, faces.left)
    .replace(/\bRight\s+face\b/gi, faces.right)
    .replace(/·\s*$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function resolveBossAutoStartState(
  selectedFaceId: string | null | undefined,
  localeInput?: string,
): BossAutoStartState {
  const locale = resolveLocale(localeInput);
  const hasFace = typeof selectedFaceId === 'string' && selectedFaceId.trim().length > 0;
  const copy: Record<
    PlasticUiLocale,
    { awaiting: string; started: string }
  > = {
    en: {
      awaiting: 'Select a target face in the viewport to start Mounting Boss automatically.',
      started: 'Target face selected. Adjust Height and apply Mounting Boss.',
    },
    ko: {
      awaiting: '뷰포트에서 대상 면을 선택하면 보스 입력이 자동으로 시작됩니다.',
      started: '대상 면이 선택되었습니다. 높이를 조정하고 보스를 적용하세요.',
    },
  };

  if (!hasFace) {
    return {
      phase: 'awaitingFace',
      inputOpen: false,
      guidance: copy[locale].awaiting,
    };
  }
  return {
    phase: 'autoStarted',
    inputOpen: true,
    guidance: copy[locale].started,
  };
}

export function resolveBoreOverlayClearOfViewCube(
  boreRect: Rect2D,
  viewCubeRect: Rect2D,
  marginPx = 16,
): { rect: Rect2D; adjusted: boolean } {
  const margin = Number.isFinite(marginPx) && marginPx >= 0 ? marginPx : 16;
  const overlapsX =
    boreRect.x < viewCubeRect.x + viewCubeRect.width + margin &&
    boreRect.x + boreRect.width + margin > viewCubeRect.x;
  const overlapsY =
    boreRect.y < viewCubeRect.y + viewCubeRect.height + margin &&
    boreRect.y + boreRect.height + margin > viewCubeRect.y;

  if (!overlapsX || !overlapsY) {
    return { rect: boreRect, adjusted: false };
  }

  return {
    rect: {
      ...boreRect,
      x: Math.max(0, viewCubeRect.x - boreRect.width - margin),
    },
    adjusted: true,
  };
}
