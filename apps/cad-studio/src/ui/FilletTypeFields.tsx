import type { FilletSection } from '@barocss/cad-model/doc';
import { FILLET_TYPES, type FilletType, type RadiusMode } from '../app/filletFamily';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const FILLET_TYPE_KEYS = Object.freeze({
  edge: 'tierA.fillet.typeEdge',
  face: 'tierA.fillet.typeFace',
  'full-round': 'tierA.fillet.typeFullRound',
} as const satisfies Record<FilletType, 'tierA.fillet.typeEdge' | 'tierA.fillet.typeFace' | 'tierA.fillet.typeFullRound'>);

export function FilletTypeFields({ type, mode, section, continuity, fixed = false, hideSection = false, hideMode = false, onType, onMode }: { type: FilletType; mode?: RadiusMode; section?: FilletSection; continuity?: 'tangent' | 'g1' | 'curvature' | 'g2'; fixed?: boolean; hideSection?: boolean; hideMode?: boolean; onType?(type: FilletType): void; onMode?(mode: RadiusMode): void }) {
  const t = useStudioT();
  const typeLabel = t(FILLET_TYPE_KEYS[type]);
  const modeLabel = mode === 'varying' ? t('tierA.fillet.varying') : t('tierA.fillet.constant');
  const sectionLabel = section?.kind === 'conic'
    ? t('tierA.fillet.sectionConic')
    : (section?.kind === 'g2' || continuity === 'g2' || continuity === 'curvature')
      ? t('tierA.fillet.sectionG2')
      : t('tierA.fillet.sectionCircular');

  if (fixed) return <>
    <div className="field" role="group" aria-label={t('tierA.fillet.ariaType')}><span>{t('tierA.fillet.type')}</span><span>{typeLabel}</span></div>
    {type === 'edge' && mode && !hideMode && <div className="field" role="group" aria-label={t('tierA.fillet.ariaRadiusMode')}><span>{t('tierA.fillet.radiusMode')}</span><span>{modeLabel}</span></div>}
    {type === 'edge' && !hideSection && <div className="field" role="group" aria-label={t('tierA.fillet.ariaSection')}><span>{t('tierA.fillet.section')}</span><span>{sectionLabel}</span></div>}
  </>;
  return <>
    <label className="field"><span>{t('tierA.fillet.type')}</span>
      <Select value={type} disabled={fixed} onValueChange={next => onType?.(next as FilletType)}>
        <SelectTrigger aria-label={t('tierA.fillet.ariaType')} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}>
          <SelectValue>{typeLabel}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {FILLET_TYPES.map(item => <SelectItem key={item.value} value={item.value}>{t(FILLET_TYPE_KEYS[item.value])}</SelectItem>)}
        </SelectContent>
      </Select>
    </label>
    {type === 'edge' && mode && <label className="field"><span>{t('tierA.fillet.radiusMode')}</span>
      <Select value={mode} disabled={fixed} onValueChange={next => onMode?.(next as RadiusMode)}>
        <SelectTrigger aria-label={t('tierA.fillet.ariaRadiusMode')} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}>
          <SelectValue>{modeLabel}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="constant">{t('tierA.fillet.constant')}</SelectItem>
          <SelectItem value="varying">{t('tierA.fillet.varying')}</SelectItem>
        </SelectContent>
      </Select>
    </label>}
  </>;
}
