// DR-6b first slice: explicit face datum features. A missing selection never falls back to another face.
import { useState } from 'react';
import { checkDatumOptions } from '@barocss/cad-model/drawing/datums';
import { withManufacturingDrawing } from '@barocss/cad-model/drawing/options';
import type { DrawingDatum, DrawingSettings, DrawingViews, SectionViewId } from '@barocss/cad-model/drawing';
import { CONTROL, FIELD } from './sheetShared';
import { nextFaceDatumIdentity } from './datumIdentity';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useStudioT } from '../../i18n/StudioLocaleContext';

export function DatumsEditor({ settings, allDatums, availableViews, views, scale, onChange, onRefused }: { settings: DrawingSettings; allDatums: readonly DrawingDatum[]; availableViews: readonly SectionViewId[]; views: DrawingViews | null; scale: number; onChange(next: DrawingSettings): void; onRefused(message: string): void }) {
  const t = useStudioT();
  const [face, setFace] = useState(''), [view, setView] = useState<SectionViewId>('top');
  const datums = settings.datums ?? [], pr = views?.[view];
  const faces = (views?.faces ?? []).filter(f => f.points.length && views!.faces!.filter(other => other.name === f.name).length === 1);
  const viewAvailable = availableViews.includes(view);
  const chosen = faces.find(f => f.name === face), identity = nextFaceDatumIdentity(allDatums);
  const commit = (rows: NonNullable<DrawingSettings['datums']>) => {
    const args = { datums: rows }, why = checkDatumOptions(args)[0];
    if (why) onRefused(why.message); else onChange(withManufacturingDrawing(settings, args));
  };
  return <Collapsible aria-label={t('drawWs.datums.ariaSection')}>
    <CollapsibleTrigger className="w-full cursor-pointer rounded border-0 bg-transparent px-1 py-1 text-left text-xs font-medium transition-colors hover:bg-muted/40 hover:text-foreground">{t('drawWs.datums.heading', { count: datums.length })}</CollapsibleTrigger>
    <CollapsibleContent className="flex flex-col gap-1 pt-1">
    {datums.map((d, index) => <div className={FIELD} key={`${index}:${d.id}`}><span className="min-w-0 break-words">{t('drawWs.datums.item', { letter: d.letter, ref: d.face ? d.face.face : d.edge.edge })}</span><Button variant="ghost" size="xs" aria-label={t('drawWs.datums.ariaRemove', { letter: d.letter })} onClick={() => commit(datums.filter((_, i) => i !== index))}>{t('drawWs.datums.remove')}</Button></div>)}
    <label className={FIELD}><span>{t('drawWs.datums.view')}</span><Select value={view} onValueChange={v => setView(v as SectionViewId)}>
      <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('drawWs.datums.ariaView')}><SelectValue /></SelectTrigger>
      <SelectContent>
        {(['front', 'top', 'right'] as const).map(v => <SelectItem key={v} value={v}>{v}{availableViews.includes(v) ? '' : t('drawWs.datums.notShown')}</SelectItem>)}
      </SelectContent>
    </Select></label>
    <label className={FIELD}><span>{t('drawWs.datums.face')}</span><Select value={chosen?.name ?? '__none__'} onValueChange={v => setFace(v === '__none__' ? '' : v)}>
      <SelectTrigger size="sm" className={`${CONTROL} max-w-40 min-w-0 flex-1`} aria-label={t('drawWs.datums.ariaFace')}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="__none__">{t('drawWs.datums.selectFace')}</SelectItem>
        {faces.map(f => <SelectItem key={f.name} value={f.name}>{f.name}</SelectItem>)}
      </SelectContent>
    </Select></label>
    {!viewAvailable && <p className="text-[11px]" role="status">{t('drawWs.datums.viewUnavailable')}</p>}
    <Button variant="ghost" aria-label={t('drawWs.datums.ariaAdd')} disabled={!chosen || !pr || !identity || !viewAvailable} onClick={() => {
      if (!chosen || !pr || !identity || !viewAvailable) return;
      commit([...datums, { ...identity, view, face: { face: chosen.name, near: [...chosen.points[0]] }, place: [pr.min[0] - 10 / scale, pr.max[1] + 10 / scale] }]);
    }}>{t('drawWs.datums.addBtn', { letter: identity?.letter ?? '' }).trim()}</Button>
    {!!datums.length && <Button variant="ghost" size="xs" aria-label={t('drawWs.datums.clear')} onClick={() => commit([])}>{t('drawWs.datums.clear')}</Button>}
    </CollapsibleContent>
  </Collapsible>;
}
