// The drawing's TOLERANCING suggestions (R14.4; O16, split from DrawingWorkspace): offered with their basis, applied when accepted.
import { applySuggestion, type ToleranceSuggestion } from '@barocss/cad-model/drawing';
import type { DrawingSettings } from '@barocss/cad-model/drawing';
import type { useDrawingSheet } from '../useDrawingSheet';
import { Icon } from '../atoms';
import { FIELD, CONTROL } from './sheetShared';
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

export function localizeToleranceSuggestionMessage(raw: string, t: StudioTranslateFn): string {
  const trimmed = raw.trim();
  const general = /^A general tolerance note: linear ±(.+?), angular ±(.+?) where a dimension says nothing\.?$/i.exec(trimmed);
  if (general) return t('drawWs.tolList.msgGeneralNote', { linear: general[1]!, angular: general[2]! });
  const holePm = /^(.+?): ±(.+?) on (\d+) location dimensions?\.?$/i.exec(trimmed);
  if (holePm) return t('drawWs.tolList.msgHolePm', { dim: holePm[1]!, pm: holePm[2]!, count: Number(holePm[3]) });
  const datum = /^Datum ([A-Z]): the (.+?) \((.+?), the (.+?) flat side\)\.?$/i.exec(trimmed);
  if (datum) return t('drawWs.tolList.msgDatum', { letter: datum[1]!, side: datum[2]!, rank: datum[3]!, size: datum[4]! });
  const pos = /^(.+?): position Ø(.+?) to (.+?); its (\d+) location dimensions? basic\.?$/i.exec(trimmed);
  if (pos) return t('drawWs.tolList.msgPosition', { dim: pos[1]!, value: pos[2]!, datums: pos[3]!, count: Number(pos[4]) });
  return raw;
}

export function localizeToleranceSuggestionBasis(raw: string, t: StudioTranslateFn): string {
  const trimmed = raw.trim();
  if (/^the part[’']s largest flat sides, square to each other, in order of area$/i.test(trimmed)) {
    return t('drawWs.tolList.basisDatums');
  }
  if (/^general workshop tolerance/i.test(trimmed)) {
    return t('drawWs.tolList.basisGeneralEstimate');
  }
  return raw;
}

type Sheet = ReturnType<typeof useDrawingSheet>;
export function TolerancingList({ suggestions, settings, views, onChange, acceptEvery }: {
  suggestions: readonly ToleranceSuggestion[]; settings: DrawingSettings; views: Sheet['views']; onChange(next: DrawingSettings): void; acceptEvery(): void;
}) {
  const t = useStudioT();
  return <>
        <div className="card-title" style={{ marginTop: 8 }}>{t('drawWs.tolList.heading')} <span className="muted" aria-label={t('drawWs.tolList.ariaCount')}>{suggestions.length}</span>
          {suggestions.length > 0 && <Button variant="ghost" onClick={acceptEvery} aria-label={t('drawWs.tolList.ariaAcceptAll')} data-tip={t('drawWs.tolList.acceptAll')} data-tip-desc={t('drawWs.tolList.acceptAllDesc')}>{t('drawWs.tolList.acceptAll')}</Button>}</div>
        <label className={FIELD}><span>{t('drawWs.tolList.mode')}</span><Select value={settings.tolerancing ?? 'plus-minus'} onValueChange={v => { const next = { ...settings }; delete next.tolerancing; onChange(v === 'geometric' ? { ...next, tolerancing: 'geometric' } : next); }}>
          <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('drawWs.tolList.ariaMode')}><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="plus-minus">{t('drawWs.tolList.plusMinus')}</SelectItem><SelectItem value="geometric">{t('drawWs.tolList.geometric')}</SelectItem></SelectContent>
        </Select></label>
        <div className="dw-issues" aria-label={t('drawWs.tolList.ariaSuggestions')}>
          {suggestions.map(x => {
            const localizedMsg = localizeToleranceSuggestionMessage(x.message, t);
            const localizedBasis = localizeToleranceSuggestionBasis(x.basis, t);
            return <div key={x.id} className="dw-issue" title={localizedBasis}>
              {/* (The icon at its own width, the message the rest: legacy's `.dw-issue > span { flex: 1 }` gave each half.) */}
              <Icon name={x.estimate ? 'help' : 'lightbulb'} small className="flex-none" /><span className="min-w-0 flex-1">{localizedMsg}
                {/* (O16: the basis — often long — behind Details; an estimate says so in its summary.) */}
                <Collapsible className="muted">
                  <CollapsibleTrigger className="cursor-pointer select-none rounded border-0 bg-transparent px-1 py-0.5 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground">{x.estimate ? t('drawWs.tolList.estimate') : t('drawWs.tolList.basis')}</CollapsibleTrigger>
                  <CollapsibleContent>{localizedBasis}</CollapsibleContent>
                </Collapsible></span>
              <Button variant="ghost" size="xs" aria-label={t('drawWs.tolList.ariaAccept', { message: localizedMsg })} onClick={() => onChange(applySuggestion(settings, x))}>{t('drawWs.tolList.accept')}</Button>
            </div>;
          })}
          {!suggestions.length && views && <div className="empty">{settings.tolerancing === 'geometric' ? t('drawWs.tolList.emptyGeometric') : t('drawWs.tolList.emptyPlusMinus')}</div>}
        </div>
  </>;
}
