export type SurfaceHintKind = 'offset' | 'sew' | 'patch' | 'extend' | 'thicken';

export function resolveSurfaceHintOnKey(
  activeHint: SurfaceHintKind | null,
  key: string,
): SurfaceHintKind | null {
  if (!activeHint) return null;
  if (key.trim() === 'Escape') {
    return null;
  }
  return activeHint;
}
