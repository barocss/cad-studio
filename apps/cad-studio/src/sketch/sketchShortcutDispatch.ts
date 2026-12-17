export type SketchToolShortcutTarget =
  | 'offset'
  | 'mirror'
  | 'dimension'
  | 'arc'
  | 'line'
  | 'rectangle'
  | 'circle';

const SKETCH_SHORTCUT_MAP: Record<string, SketchToolShortcutTarget> = {
  o: 'offset',
  m: 'mirror',
  d: 'dimension',
  a: 'arc',
  l: 'line',
  r: 'rectangle',
  c: 'circle',
};

export function resolveSketchToolShortcut(
  key: string,
  options: { isSketchActive: boolean; isTextInputFocused: boolean; hasModifier: boolean },
): SketchToolShortcutTarget | null {
  if (!options.isSketchActive || options.isTextInputFocused || options.hasModifier) {
    return null;
  }
  const normalized = key.trim().toLowerCase();
  return SKETCH_SHORTCUT_MAP[normalized] ?? null;
}
