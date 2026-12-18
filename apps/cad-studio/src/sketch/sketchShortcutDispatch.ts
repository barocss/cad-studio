export type SketchToolShortcutTarget =
  | 'offset'
  | 'mirror'
  | 'dimension'
  | 'arc'
  | 'line'
  | 'rectangle'
  | 'circle';

const SKETCH_SHORTCUT_CODE_MAP: Record<string, SketchToolShortcutTarget> = {
  KeyO: 'offset',
  KeyM: 'mirror',
  KeyD: 'dimension',
  KeyA: 'arc',
  KeyL: 'line',
  KeyR: 'rectangle',
  KeyC: 'circle',
};

export interface SketchShortcutKeyEventLike {
  code: string;
  isComposing?: boolean;
  keyCode?: number;
}

export interface SketchShortcutOptions {
  isSketchActive: boolean;
  isTextInputFocused: boolean;
  hasModifier: boolean;
  isComposing?: boolean;
}

export function resolveSketchToolShortcut(
  eventOrCode: string | SketchShortcutKeyEventLike,
  options: SketchShortcutOptions,
): SketchToolShortcutTarget | null {
  if (
    !options.isSketchActive ||
    options.isTextInputFocused ||
    options.hasModifier ||
    options.isComposing
  ) {
    return null;
  }

  if (typeof eventOrCode !== 'string') {
    if (eventOrCode.isComposing || eventOrCode.keyCode === 229) {
      return null;
    }
    const code = eventOrCode.code.trim();
    return SKETCH_SHORTCUT_CODE_MAP[code] ?? null;
  }

  const code = eventOrCode.trim();
  return SKETCH_SHORTCUT_CODE_MAP[code] ?? null;
}
