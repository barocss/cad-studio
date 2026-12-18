// The command palette's list for a query (kept out of the component so it can be tested: D157's fix), ranked by
// ui/paletteRank.ts (O134): a command's own label before any keyword or id match, those available here first only
// within a rank.
import { commands as all, type Command, type Ctx } from '@barocss/cad-model/app/commands';
import { studioCommandAvailability } from '../app/starterCatalogs';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../i18n/studioI18n';
import { localizedCommandTooltipLabel, localizedRibbonLabel } from './commandI18n';
import { paletteOrder } from './paletteRank';
import { ELLIPSE_TOOL_ENTRY, matchesEllipseCommandQuery } from '../sketch/ellipseToolRegistration';

const AUTO_FINISH_SKETCH_LAUNCH = new Set(['extrude', 'thin-extrude', 'surface-extrude', 'revolve', 'loft', 'sweep-curve', 'pipe']);
const PALETTE_OK = { ok: true as const };
const PALETTE_NO_SKETCH_TEXT = { ok: false as const, reason: 'Add sketch text first.' };

export function paletteList(
  q: string,
  ctx: Ctx,
  commands: readonly Command[] = all,
  autoFinishSketch?: { hasGeometry: boolean; hasText?: boolean },
  locale: StudioLocale = loadStudioLocale(),
): { c: Command; a: ReturnType<Command['available']> }[] {
  const tr = ((key: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) => studioT(locale, key, vars)) as Parameters<typeof localizedCommandTooltipLabel>[1];
  const trKo = locale === 'en'
    ? (((key: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) => studioT('ko', key, vars)) as Parameters<typeof localizedCommandTooltipLabel>[1])
    : null;
  const av = new Map(commands.map(c => {
    const base = studioCommandAvailability(c, ctx);
    if (c.id === 'explode-text' && autoFinishSketch) {
      return [c, autoFinishSketch.hasText ? PALETTE_OK : PALETTE_NO_SKETCH_TEXT] as const;
    }
    if (base.ok || !autoFinishSketch || c.action === 'sketch' || c.id === 'sketch' || c.id === 'sketch3d') {
      return [c, base] as const;
    }
    if (AUTO_FINISH_SKETCH_LAUNCH.has(c.id)) {
      return [c, PALETTE_OK] as const;
    }
    return [c, base] as const;
  }));
  return paletteOrder(
    commands.map(c => {
      const tipLabel = localizedCommandTooltipLabel(c, tr);
      const shortLabel = localizedRibbonLabel(c, tr);
      const koTipLabel = trKo ? localizedCommandTooltipLabel(c, trKo) : '';
      const extraLabels: string[] = [];
      if (tipLabel && tipLabel !== c.label) extraLabels.push(tipLabel);
      if (shortLabel && shortLabel !== c.label && shortLabel !== tipLabel) extraLabels.push(shortLabel);
      if (koTipLabel && koTipLabel !== c.label && !extraLabels.includes(koTipLabel)) extraLabels.push(koTipLabel);
      if (c.id === ELLIPSE_TOOL_ENTRY.id || c.id === 'sketch-ellipse') {
        for (const kw of ELLIPSE_TOOL_ENTRY.searchKeywords) {
          if (!extraLabels.includes(kw)) extraLabels.push(kw);
        }
        if (matchesEllipseCommandQuery(q) && q.trim() && !extraLabels.includes(q.trim())) {
          extraLabels.push(q.trim());
        }
      }
      return { c, ok: av.get(c)!.ok, ...(extraLabels.length > 0 ? { extraLabels } : {}) };
    }),
    q,
  ).map(({ c }) => ({ c, a: av.get(c)! }));
}
