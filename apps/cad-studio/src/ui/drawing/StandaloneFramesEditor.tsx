// Standalone frames are annotations in an explicitly selected view, not measured geometry.
import { useState, type CSSProperties } from 'react';
import type { DrawingFrame } from '@barocss/cad-model/drawing';
import type { DimView, DrawingSettings } from '@barocss/cad-model/drawing';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useStudioT, type StudioTranslateFn } from '../../i18n/StudioLocaleContext';

const STANDALONE_VIEW_KEY: Readonly<Record<string, Parameters<StudioTranslateFn>[0]>> = Object.freeze({
  front: 'drawWs.viewName.front',
  back: 'drawWs.viewName.back',
  top: 'drawWs.viewName.top',
  bottom: 'drawWs.viewName.bottom',
  left: 'drawWs.viewName.left',
  right: 'drawWs.viewName.right',
  iso: 'drawWs.viewName.iso',
});

function localizeDimViewName(id: string, t: StudioTranslateFn): string {
  const key = STANDALONE_VIEW_KEY[id.toLowerCase()];
  return key ? t(key) : id;
}

const STANDALONE_CHAR_KEY: Readonly<Record<string, Parameters<StudioTranslateFn>[0]>> = Object.freeze({
  position: 'drawWs.gdt.char.position',
  straightness: 'drawWs.gdt.char.straightness',
  flatness: 'drawWs.gdt.char.flatness',
  circularity: 'drawWs.gdt.char.circularity',
  cylindricity: 'drawWs.gdt.char.cylindricity',
  'profile-line': 'drawWs.gdt.char.profile-line',
  'profile-surface': 'drawWs.gdt.char.profile-surface',
  parallelism: 'drawWs.gdt.char.parallelism',
  perpendicularity: 'drawWs.gdt.char.perpendicularity',
  angularity: 'drawWs.gdt.char.angularity',
  concentricity: 'drawWs.gdt.char.concentricity',
  symmetry: 'drawWs.gdt.char.symmetry',
  'circular-runout': 'drawWs.gdt.char.circular-runout',
  'total-runout': 'drawWs.gdt.char.total-runout',
});

export function localizeCharacteristic(characteristic: string, t: StudioTranslateFn): string {
  const key = STANDALONE_CHAR_KEY[characteristic];
  return key ? t(key) : characteristic.replaceAll('-', ' ');
}

const WRAP: CSSProperties = { minWidth: 0, maxWidth: '100%', whiteSpace: 'normal', overflowWrap: 'anywhere', boxSizing: 'border-box' };

export function StandaloneFramesEditor({ settings, availableViews, selected, ready, onSelect, onAdd, onMove, onRemove }: {
  settings: DrawingSettings; availableViews: readonly DimView[]; selected: string | null; ready: boolean;
  onSelect(id: string): void; onAdd(view: DimView): void; onMove(frame: DrawingFrame): void; onRemove(frame: DrawingFrame): void;
}) {
  const t = useStudioT();
  const [view, setView] = useState<DimView>('front');
  const frames = (settings.frames ?? []).filter((f): f is Extract<DrawingFrame, { view: DimView }> => f.dim === undefined);
  return <Collapsible defaultOpen data-drawing-section="standalone-frames" aria-label={t('drawWs.standalone.ariaSection')} style={WRAP}>
    <CollapsibleTrigger className="w-full cursor-pointer rounded border-0 bg-transparent px-1 py-1 text-left text-xs font-medium transition-colors hover:bg-muted/40 hover:text-foreground">{t('drawWs.standalone.heading', { count: frames.length })}</CollapsibleTrigger>
    <CollapsibleContent className="flex flex-col gap-1 pt-1">
    <Collapsible className="text-[11px]" style={WRAP}>
      <CollapsibleTrigger className="cursor-pointer rounded border-0 bg-transparent px-1 py-0.5 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground">{t('drawWs.standalone.help')}</CollapsibleTrigger>
      <CollapsibleContent><p>{t('drawWs.standalone.helpBody')}</p></CollapsibleContent>
    </Collapsible>
    <label style={{ ...WRAP, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 4 }}>{t('drawWs.standalone.viewLabel')}
      <Select value={view} onValueChange={v => setView(v as DimView)}>
        <SelectTrigger size="sm" className="min-w-0 flex-1 max-w-full" aria-label={t('drawWs.standalone.ariaView')}><SelectValue /></SelectTrigger>
        <SelectContent>{Array.from(new Set([view, ...availableViews])).map(id => <SelectItem key={id} value={id}>{localizeDimViewName(id, t)}{availableViews.includes(id) ? '' : t('drawWs.standalone.notShown')}</SelectItem>)}</SelectContent>
      </Select>
    </label>
    <Button variant="outline" size="sm" style={{ ...WRAP, height: 'auto' }} disabled={!ready || !availableViews.includes(view) || (settings.frames?.length ?? 0) >= 200} onClick={() => onAdd(view)}>{t('drawWs.standalone.add')}</Button>
    {frames.map((frame, index) => <div key={frame.id} className={selected === frame.id ? 'dw-dim sel' : 'dw-dim'} style={{ ...WRAP, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', width: '100%', alignItems: 'stretch' }}>
      <Button variant="ghost" size="xs" style={{ ...WRAP, height: 'auto', justifyContent: 'flex-start', textAlign: 'left' }} aria-pressed={selected === frame.id} onClick={() => onSelect(frame.id)}>{t('drawWs.standalone.rowLabel', { index: index + 1, characteristic: localizeCharacteristic(frame.characteristic, t), view: localizeDimViewName(frame.view, t) })}</Button>
      {!availableViews.includes(frame.view) && <div role="status" className="text-[11px]">{t('drawWs.standalone.viewNotShown')}</div>}
      <Collapsible className="text-[11px]" style={WRAP}>
        <CollapsibleTrigger className="cursor-pointer rounded border-0 bg-transparent px-1 py-0.5 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground">{t('drawWs.standalone.details')}</CollapsibleTrigger>
        <CollapsibleContent><div>ID: {frame.id}</div><div>{t('drawWs.standalone.position', { place: frame.place.join(', ') })}</div></CollapsibleContent>
      </Collapsible>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, minWidth: 0 }}>
        <Button variant="ghost" size="xs" style={{ ...WRAP, height: 'auto' }} disabled={!ready || !availableViews.includes(frame.view)} aria-label={t('drawWs.standalone.ariaMove', { index: index + 1 })} onClick={() => onMove(frame)}>{t('drawWs.standalone.move')}</Button>
        <Button variant="ghost" size="xs" style={{ ...WRAP, height: 'auto' }} aria-label={t('drawWs.standalone.ariaRemove', { index: index + 1 })} onClick={() => onRemove(frame)}>{t('drawWs.standalone.remove')}</Button>
      </div>
    </div>)}
    </CollapsibleContent>
  </Collapsible>;
}
