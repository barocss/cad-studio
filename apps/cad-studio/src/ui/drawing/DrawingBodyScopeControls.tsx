import { useRef, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { DrawingSettings } from '@barocss/cad-model/drawing';
import { changeDrawingScope, checkDrawingBodyOwner } from '@barocss/cad-model/drawing';
import type { DrawingBodyChoices } from './bodyScopeChoices';
import { AuditDisclosure } from '../AuditDisclosure';
import { InfoTip } from '../InfoTip';
import { cadContractAttrs } from '../cadContract';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useStudioLocale, useStudioT } from '../../i18n/StudioLocaleContext';
import { translateDrawing } from '../../i18n/drawingPanelsI18n';

export function DrawingBodyScopeControls({ state, sourceDoc, settings, onChange, onRefused, onChanged }: {
  state: DrawingBodyChoices; sourceDoc: StudioDoc; settings: DrawingSettings;
  onChange(next: DrawingSettings): boolean; onRefused(why: string): void; onChanged(): void;
}) {
  const [choice, setChoice] = useState<{ owner: object; doc: StudioDoc; settings: DrawingSettings; key: string } | null>(null);
  const live = useRef({ state, sourceDoc, settings }); live.current = { state, sourceDoc, settings };
  const current = choice?.owner === state.owner && choice.doc === sourceDoc && choice.settings === settings ? choice : null;
  const locale = useStudioLocale();
  const t = useStudioT();
  const selected = settings.scope?.kind === 'part' ? settings.scope.body : undefined;
  const ready = state.ready && state.doc === sourceDoc;
  return <AuditDisclosure auditId="drawing-body-scope" kind="scope" ariaLabel={t('drawing.scope.bodyScopeSummary')} summary={t('drawing.scope.bodyScopeSummary')}>
    <div className="cad-scope-row" role="status" {...cadContractAttrs({ scope: selected ? `body:${selected.key}` : 'whole-part', status: ready ? 'ready' : 'busy' })}>
      <span>{selected ? translateDrawing(locale, 'bodyScope.selected', { key: selected.key, feature: selected.feature, kind: selected.kind }) : translateDrawing(locale, 'bodyScope.whole')}{!ready && translateDrawing(locale, 'bodyScope.updating')}</span>
      <InfoTip
        title={translateDrawing(locale, 'bodyScope.helpTitle')}
        desc={translateDrawing(locale, 'bodyScope.helpDesc')}
        auditId="drawing-body-scope-help"
      />
    </div>
    {selected && <Button variant="ghost" onClick={() => {
      const now = live.current;
      if (now.sourceDoc !== sourceDoc || now.settings !== settings) { onRefused('The drawing source changed. Try again.'); return; }
      try { if (onChange(changeDrawingScope(now.settings, { kind: 'part' }))) { setChoice(null); onChanged(); } }
      catch (cause) { onRefused(cause instanceof Error ? cause.message : String(cause)); }
    }}>{translateDrawing(locale, 'bodyScope.useWhole')}</Button>}
    <label>{translateDrawing(locale, 'bodyScope.nativeBody')}<Select disabled={!ready} value={current?.key || '__none__'} onValueChange={v => setChoice({ owner: state.owner, doc: sourceDoc, settings, key: v === '__none__' ? '' : v })}>
      <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label={translateDrawing(locale, 'bodyScope.nativeBody')}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="__none__">{translateDrawing(locale, 'bodyScope.chooseOutput')}</SelectItem>
        {state.choices.map(body => <SelectItem key={body.key} value={body.key}>{body.key} — {body.feature} ({body.kind})</SelectItem>)}
      </SelectContent>
    </Select></label>
    <Button variant="ghost" disabled={!ready || !current?.key} onClick={() => {
      const now = live.current;
      if (!current || !now.state.ready || now.state.owner !== current.owner || now.sourceDoc !== current.doc || now.settings !== current.settings || now.state.doc !== now.sourceDoc) { onRefused('The drawing source changed. Choose a body from the current outputs.'); return; }
      const candidates = now.state.choices.filter(x => x.key === current.key);
      if (candidates.length !== 1) { onRefused('This native output is no longer uniquely available. Choose a current body.'); return; }
      try {
        const body = candidates[0], problem = checkDrawingBodyOwner(now.sourceDoc, body)[0];
        if (problem) { onRefused(problem.message); return; }
        const next = changeDrawingScope(now.settings, { kind: 'part', body });
        if (onChange(next)) { setChoice(null); onChanged(); }
      } catch (cause) { onRefused(cause instanceof Error ? cause.message : String(cause)); }
    }}>{translateDrawing(locale, 'bodyScope.useBody')}</Button>
  </AuditDisclosure>;
}
