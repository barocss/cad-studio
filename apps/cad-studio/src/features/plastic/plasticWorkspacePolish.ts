import { t as studioT, type StudioLocale, type StudioI18nKey } from '../../i18n/studioI18n.ts';

export type PlasticUiLocale = StudioLocale;

export type PlasticSplitSectionKey =
  | 'ribs'
  | 'bosses'
  | 'snapFits'
  | 'vents'
  | 'cutouts'
  | 'connectors'
  | 'textRelief';

const PLASTIC_SPLIT_HEADER_KEYS: Record<PlasticSplitSectionKey, StudioI18nKey> = {
  ribs: 'ribbon.splitSection.plasticRibs',
  bosses: 'ribbon.splitSection.plasticBosses',
  snapFits: 'ribbon.splitSection.plasticSnapFits',
  vents: 'ribbon.splitSection.plasticVents',
  cutouts: 'ribbon.splitSection.plasticCutouts',
  connectors: 'ribbon.splitSection.plasticConnectors',
  textRelief: 'ribbon.splitSection.plasticTextRelief',
};

export type PlasticFloatingLabelKey =
  | 'height'
  | 'beamLength'
  | 'width'
  | 'boreDiameter';

const PLASTIC_FLOATING_LABEL_KEYS: Record<PlasticFloatingLabelKey, StudioI18nKey> = {
  height: 'plastic.floating.height',
  beamLength: 'plastic.floating.beamLength',
  width: 'plastic.floating.width',
  boreDiameter: 'plastic.floating.boreDiameter',
};

export type PlasticFeatureKind = 'rib' | 'boss' | 'snapFit' | 'vent' | 'panelCutout';

const PLASTIC_TREE_LABEL_KEYS: Record<PlasticFeatureKind, StudioI18nKey> = {
  rib: 'plastic.tree.rib',
  boss: 'plastic.tree.boss',
  snapFit: 'plastic.tree.snapFit',
  vent: 'plastic.tree.vent',
  panelCutout: 'plastic.tree.panelCutout',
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
  return studioT(resolveLocale(localeInput), PLASTIC_SPLIT_HEADER_KEYS[key]);
}

export function getPlasticFloatingLabel(
  key: PlasticFloatingLabelKey,
  localeInput?: string,
): string {
  return studioT(resolveLocale(localeInput), PLASTIC_FLOATING_LABEL_KEYS[key]);
}

export function formatPlasticUndoToast(
  kind: PlasticFeatureKind,
  localeInput?: string,
): string {
  const locale = resolveLocale(localeInput);
  const label = studioT(locale, PLASTIC_TREE_LABEL_KEYS[kind]);
  return studioT(locale, 'plastic.undoToast', { label });
}

export function sanitizePlasticTargetLabel(
  rawLabel: string,
  localeInput?: string,
): string {
  const locale = resolveLocale(localeInput);
  return rawLabel
    .replace(/\s*\(b\d+\)\s*/gi, ' ')
    .replace(/\bb\d+\b/gi, '')
    .replace(/\bExtrude\s+(\d+)\b/gi, studioT(locale, 'plastic.extrudeLabel'))
    .replace(/\bTop\s+face\b/gi, studioT(locale, 'plastic.face.top'))
    .replace(/\bBottom\s+face\b/gi, studioT(locale, 'plastic.face.bottom'))
    .replace(/\bFront\s+face\b/gi, studioT(locale, 'plastic.face.front'))
    .replace(/\bBack\s+face\b/gi, studioT(locale, 'plastic.face.back'))
    .replace(/\bLeft\s+face\b/gi, studioT(locale, 'plastic.face.left'))
    .replace(/\bRight\s+face\b/gi, studioT(locale, 'plastic.face.right'))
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

  if (!hasFace) {
    return {
      phase: 'awaitingFace',
      inputOpen: false,
      guidance: studioT(locale, 'plastic.boss.awaitingFace'),
    };
  }
  return {
    phase: 'autoStarted',
    inputOpen: true,
    guidance: studioT(locale, 'plastic.boss.autoStarted'),
  };
}

export function resolveBoreOverlayClearOfViewCube(
  boreRect: Rect2D,
  viewCubeRect: Rect2D,
  marginPx = 16,
): { rect: Rect2D; adjusted: boolean } {
  if (!Number.isFinite(marginPx) || marginPx < 0) {
    throw new RangeError('marginPx must be a finite non-negative number.');
  }

  const overlapsX =
    boreRect.x < viewCubeRect.x + viewCubeRect.width + marginPx &&
    boreRect.x + boreRect.width + marginPx > viewCubeRect.x;
  const overlapsY =
    boreRect.y < viewCubeRect.y + viewCubeRect.height + marginPx &&
    boreRect.y + boreRect.height + marginPx > viewCubeRect.y;

  if (!overlapsX || !overlapsY) {
    return { rect: boreRect, adjusted: false };
  }

  return {
    rect: {
      ...boreRect,
      x: Math.max(0, viewCubeRect.x - boreRect.width - marginPx),
    },
    adjusted: true,
  };
}
