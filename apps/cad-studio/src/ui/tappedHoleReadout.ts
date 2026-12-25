import type { StudioFastenerSizeRow } from '@barocss/cad-model/engine/fastenerSizeRows';
import { t as studioT, type StudioLocale } from '../i18n/studioI18n';
type Row = Pick<StudioFastenerSizeRow, 'id' | 'pitch' | 'tap'>;

/** Compare only a saved designation's exact loaded row, never infer a tap drill. */
export function tappedHoleReadout(
  thread: string,
  diameter: string | number | undefined,
  rows: readonly Row[] = [],
  locale: StudioLocale = 'en',
) {
  const actual = diameter === undefined || String(diameter).trim() === '' ? NaN : Number(diameter);
  const drill = Number.isFinite(actual)
    ? studioT(locale, 'parts.tappedHole.actualDrill', { actual: String(actual) })
    : studioT(locale, 'parts.tappedHole.actualDrillUnavailable');
  const matching = rows.filter(row => `${row.id}×${row.pitch}` === thread && Number.isFinite(row.tap) && row.tap > 0);
  if (matching.length !== 1) {
    return { drill, comparison: studioT(locale, 'parts.tappedHole.comparisonUnavailable') };
  }
  const tap = matching[0].tap;
  const comparison = !Number.isFinite(actual)
    ? studioT(locale, 'parts.tappedHole.loadedTapDrill', { tap: String(tap) })
    : actual === tap
      ? studioT(locale, 'parts.tappedHole.loadedTapDrillMatches', { tap: String(tap) })
      : studioT(locale, 'parts.tappedHole.loadedTapDrillDiffers', { tap: String(tap) });
  return { drill, comparison };
}
