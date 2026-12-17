export interface ScreenBox2D {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type BoxSelectDirection = 'ltr-window' | 'rtl-crossing';

export const BOX_SELECT_RULE_I18N: Record<'en' | 'ko', Record<BoxSelectDirection, string>> = {
  en: {
    'ltr-window': 'Left→Right selects items fully enclosed inside the box.',
    'rtl-crossing': 'Right→Left selects items intersecting or inside the box.',
  },
  ko: {
    'ltr-window': '좌→우 드래그는 박스 안에 완전히 포함된 대상을 선택합니다.',
    'rtl-crossing': '우→좌 드래그는 박스와 교차하거나 포함된 대상을 선택합니다.',
  },
};

export function doesBoxSelectSurface(
  dragBox: ScreenBox2D,
  surfaceBounds: ScreenBox2D,
  direction: BoxSelectDirection,
): boolean {
  const fullyEnclosed =
    surfaceBounds.minX >= dragBox.minX &&
    surfaceBounds.maxX <= dragBox.maxX &&
    surfaceBounds.minY >= dragBox.minY &&
    surfaceBounds.maxY <= dragBox.maxY;

  if (direction === 'ltr-window') {
    return fullyEnclosed;
  }

  return (
    surfaceBounds.maxX >= dragBox.minX &&
    surfaceBounds.minX <= dragBox.maxX &&
    surfaceBounds.maxY >= dragBox.minY &&
    surfaceBounds.minY <= dragBox.maxY
  );
}
