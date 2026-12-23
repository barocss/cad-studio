// The drawing's TOLERANCING suggestions (R14.4; O16, split from DrawingWorkspace): offered with their basis, applied when accepted.
import { applySuggestion, type ToleranceSuggestion } from '@barocss/cad-model/drawing';
import type { DrawingSettings } from '@barocss/cad-model/drawing';
import type { useDrawingSheet } from '../useDrawingSheet';
import { Icon } from '../atoms';
import { FIELD, CONTROL } from './sheetShared';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useStudioT } from '../../i18n/StudioLocaleContext';

type Sheet = ReturnType<typeof useDrawingSheet>;
export function TolerancingList({ suggestions, settings, views, onChange, acceptEvery }: {
  suggestions: readonly ToleranceSuggestion[]; settings: DrawingSettings; views: Sheet['views']; onChange(next: DrawingSettings): void; acceptEvery(): void;
}) {
  const t = useStudioT();
  return <>
        <div className="card-title" style={{ marginTop: 8 }}>{t('drawWs.tolList.heading')} <span className="muted" aria-label={t('drawWs.tolList.ariaCount')}>{suggestions.length}</span>
          {suggestions.length > 0 && <Button variant="ghost" onClick={acceptEvery} aria-label={t('drawWs.tolList.ariaAcceptAll')} data-tip={t('drawWs.tolList.acceptAll')} data-tip-desc={t('drawWs.tolList.acceptAllDesc')}>{t('drawWs.tolList.acceptAll')}</Button>}</div>
        <label className={FIELD}><span>{t('drawWs.tolList.mode')}</span><NativeSelect className={CONTROL} aria-label={t('drawWs.tolList.ariaMode')} value={settings.tolerancing ?? 'plus-minus'} onChange={e => { const next = { ...settings }; delete next.tolerancing; onChange(e.target.value === 'geometric' ? { ...next, tolerancing: 'geometric' } : next); }}>
          <option value="plus-minus">{t('drawWs.tolList.plusMinus')}</option><option value="geometric">{t('drawWs.tolList.geometric')}</option></NativeSelect></label>
        <div className="dw-issues" aria-label={t('drawWs.tolList.ariaSuggestions')}>
          {suggestions.map(x => <div key={x.id} className="dw-issue" title={x.basis}>
            {/* (The icon at its own width, the message the rest: legacy's `.dw-issue > span { flex: 1 }` gave each half.) */}
            <Icon name={x.estimate ? 'help' : 'lightbulb'} small className="flex-none" /><span className="min-w-0 flex-1">{x.message}
              {/* (O16: the basis — often long — behind Details; an estimate says so in its summary.) */}
              <Collapsible className="muted">
                <CollapsibleTrigger className="cursor-pointer select-none text-left">{x.estimate ? t('drawWs.tolList.estimate') : t('drawWs.tolList.basis')}</CollapsibleTrigger>
                <CollapsibleContent>{x.basis}</CollapsibleContent>
              </Collapsible></span>
            <Button variant="ghost" size="xs" aria-label={t('drawWs.tolList.ariaAccept', { message: x.message })} onClick={() => onChange(applySuggestion(settings, x))}>{t('drawWs.tolList.accept')}</Button>
          </div>)}
          {!suggestions.length && views && <div className="empty">{settings.tolerancing === 'geometric' ? t('drawWs.tolList.emptyGeometric') : t('drawWs.tolList.emptyPlusMinus')}</div>}
        </div>
  </>;
}
