export type SketchShapeKind =
  | 'triangle'
  | 'rectangle'
  | 'polygon'
  | 'circle'
  | 'ellipse'
  | 'profile';

export type ShapeTitleLocale = 'en' | 'ko';

const SHAPE_TITLES: Record<ShapeTitleLocale, Record<SketchShapeKind, string>> = {
  en: {
    triangle: 'Triangle',
    rectangle: 'Rectangle',
    polygon: 'Polygon',
    circle: 'Circle',
    ellipse: 'Ellipse',
    profile: 'Profile',
  },
  ko: {
    triangle: '삼각형',
    rectangle: '사각형',
    polygon: '다각형',
    circle: '원',
    ellipse: '타원',
    profile: '프로파일',
  },
};

export function resolveSketchShapeTitle(
  kind: string,
  vertexCount: number,
  locale: ShapeTitleLocale = 'en',
): string {
  const normalized = kind.trim().toLowerCase();
  let resolved: SketchShapeKind = 'profile';
  if (normalized === 'circle') resolved = 'circle';
  else if (normalized === 'ellipse') resolved = 'ellipse';
  else if (vertexCount === 3) resolved = 'triangle';
  else if (vertexCount === 4 && normalized === 'rectangle') resolved = 'rectangle';
  else if (vertexCount >= 3) resolved = 'polygon';
  return SHAPE_TITLES[locale][resolved];
}

export function shouldDismissRecoveryBannerOnNewPart(
  newPartCreated: boolean,
): boolean {
  return newPartCreated;
}
