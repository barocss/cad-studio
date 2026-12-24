import { tappedHoleReadout } from './tappedHoleReadout';
import type { ModelNode, StudioDoc } from '@barocss/cad-model/doc';
import { namedHoleEntry } from '@barocss/cad-model/app/holeEntry';
import { humanizeFaceName } from '../app/humanizeEntityIds';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { translateHudStepText } from '../i18n/fieldsRibbonI18n';

type Hole = Extract<ModelNode, { kind: 'hole' }>;

export function HoleHistoryInputs({ hole, doc, index, drillDiameter, editableEnds = false }: { hole: Hole; doc?: StudioDoc; index: number; drillDiameter?: string | number; editableEnds?: boolean }) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const axis = (hole.axis ?? 'z').toUpperCase();
  const side = hole.side ?? (hole.face ? doc && namedHoleEntry(doc, index)?.side : 'max');
  const thread = hole.thread ? tappedHoleReadout(hole.thread, drillDiameter, doc?.fastenerSizes?.rows) : null;
  const humanizedFace = hole.face ? humanizeFaceName(hole.face, doc) : null;
  const entryLabel = humanizedFace
    ? translateHudStepText(locale, humanizedFace)
    : t('hud.holeHistory.bodyEnd', { dir: `${side === 'min' ? '−' : '+'}${axis}` });
  return <div role="group" aria-label={t('hud.holeHistory.groupAria')}>
    <div className="field"><span>{t('hud.holeHistory.entryFace')}</span><span>{entryLabel}</span></div>
    <div className="field"><span>{t('hud.holeHistory.drillDirection')}</span><span>{side === undefined ? t('hud.holeHistory.alongFromEntry', { axis }) : (side === 'min' ? '+' : '−') + axis}</span></div>
    {!editableEnds && <div className="field"><span>{t('hud.holeHistory.ends')}</span><span>{hole.depth === undefined ? t('hud.holeHistory.through') : t('hud.holeHistory.toDepth')}</span></div>}
    {editableEnds && <p className="small" role="note">End changes are available for this final ordinary hole with numeric dimensions. Switching to a depth starts at 6 mm; check Depth before Apply.</p>}
    {hole.thread && <p className="small">Selecting a different Thread also sets Diameter to its loaded tap drill. A bound Diameter must be unbound first. The thread remains cosmetic.</p>}
    {hole.thread && <div className="field"><span>Thread</span><span>{hole.thread} · Cosmetic{thread && <><br /><span>{thread.drill}</span><br /><span>{thread.comparison}</span></>}</span></div>}
  </div>;
}
