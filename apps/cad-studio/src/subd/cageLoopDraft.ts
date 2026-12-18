import { edgeRing } from '@barocss/cad';
import { runOp, slideCageSelection, type CageSession } from '@barocss/cad-model/subd/cageEdit';
import type { StudioLocale } from '../i18n/studioI18n';
import { designDomainT, formatDesignDomainError } from '../i18n/designDomainErrorsI18n';

/** Every preview starts at the same accepted cage, never at the previous preview. */
export function previewCageLoop(base: CageSession, value: string, locale: StudioLocale = 'en'): { session: CageSession; error: string | null } {
  const t = value.trim() === '' ? NaN : Number(value);
  if (!Number.isFinite(t) || t <= 0 || t >= 1) {
    return { session: base, error: designDomainT(locale, 'cage.loop.invalidRatio') };
  }
  try {
    const seed = base.sel.edges[0];
    if (seed) for (const [a, b] of edgeRing(base.cage, ...seed)) {
      const length = Math.hypot(...[0, 1, 2].map(i => base.cage.positions[3 * a + i] - base.cage.positions[3 * b + i]));
      if (!Number.isFinite(length) || length === 0) {
        return { session: base, error: designDomainT(locale, 'cage.loop.zeroLengthEdge') };
      }
    }
    return { session: runOp(base, 'insert-loop', 0.01, t), error: null };
  } catch (error) {
    return { session: base, error: formatDesignDomainError(locale, 'subd.error.loopFailed', error) };
  }
}

export function previewCageSlide(base: CageSession, value: string, locale: StudioLocale = 'en'): { session: CageSession; error: string | null } {
  const ratio = value.trim() === '' ? NaN : Number(value);
  if (!Number.isFinite(ratio) || ratio <= -1 || ratio >= 1) {
    return { session: base, error: designDomainT(locale, 'cage.slide.invalidRatio') };
  }
  try {
    return { session: slideCageSelection(base, ratio), error: null };
  } catch (error) {
    return { session: base, error: formatDesignDomainError(locale, 'subd.error.slideFailed', error) };
  }
}
