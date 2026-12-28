// Edit one dimension-attached or explicitly selected standalone geometric control.
import { nextAttachedFrameId } from './frameIdentity';
import { useState } from 'react';
import { CHARACTERISTICS, checkDrawingFrames, frameProblem, frameRules, readFrames, type AroundModifier, type MaterialModifier } from '@barocss/cad-model/drawing/controls';
import { type DrawingFrame } from '@barocss/cad-model/drawing';
import type { DrawingSettings } from '@barocss/cad-model/drawing';
import { CONTROL, FIELD } from './sheetShared';
import { localizeCharacteristic } from './StandaloneFramesEditor';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useStudioT } from '../../i18n/StudioLocaleContext';

/** Format geometric tolerance values without IEEE-754 float noise (e.g. 0.10000000149011612 -> "0.1"). */
export function formatToleranceValue(value: number): string {
  if (!Number.isFinite(value)) return '';
  if (value === 0) return '0';
  if (Math.abs(value) < 1e-6) return String(value);
  return String(Number(value.toFixed(6)));
}

const SECOND_ROW: readonly string[] = ['position', 'profile-line', 'profile-surface'];
export function FrameEditor({ dim, frameId, settings, allFrames = settings.frames ?? [], onChange, onRefused }: { dim?: string; frameId?: string; settings: DrawingSettings; allFrames?: readonly DrawingFrame[]; onChange(next: DrawingSettings): boolean; onRefused(message: string): void }) {
  const t = useStudioT();
  const [draft, setDraft] = useState<Record<string, string>>({});
  if (!dim && !frameId) return null;
  const frames = settings.frames ?? [], frame = frames.find(f => frameId ? f.dim === undefined && f.id === frameId : f.dim !== undefined && f.dim === dim);
  if (frameId && !frame) return null;
  const profile = frame?.characteristic === 'profile-line' || frame?.characteristic === 'profile-surface', problems = frame ? frameRules(frame) : [];
  const set = (next: DrawingFrame, committedDrafts: readonly string[] = []) => {
    const list = frameId ? frames.map(f => f === frame ? next : f) : [...frames.filter(f => f.dim === undefined || f.dim !== dim), next], why = checkDrawingFrames({ frames: list }, frames)[0];
    // (The editor names what is wrong with this frame; the list-wide contract message is for tools and agents.)
    if (why) { const reason = frameProblem(next) ?? frameRules(next)[0] ?? t('drawWs.frame.invalidChange'); onRefused(committedDrafts.some(key => Object.hasOwn(draft, key)) ? t('drawWs.frame.notApplied', { reason }) : reason); return; }
    if (!onChange({ ...settings, frames: readFrames(list) })) return;
    if (committedDrafts.length) setDraft(current => {
      const nextDraft = { ...current };
      for (const key of committedDrafts) delete nextDraft[key];
      return nextDraft;
    });
  };
  const material = (label: string, value: MaterialModifier | undefined, apply: (value: MaterialModifier | undefined) => void) => <label className={FIELD}><span>{label}</span><Select value={value ?? 'none'} onValueChange={v => apply(v === 'none' ? undefined : v as MaterialModifier)}>
    <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={label}><SelectValue /></SelectTrigger>
    <SelectContent><SelectItem value="none">{t('drawWs.frame.none')}</SelectItem><SelectItem value="maximum">{t('drawWs.frame.maximum')}</SelectItem><SelectItem value="least">{t('drawWs.frame.least')}</SelectItem></SelectContent>
  </Select></label>;
  return <section aria-label={t('drawWs.frame.ariaEditor')} style={{ minWidth: 0, maxWidth: '100%', overflowWrap: 'anywhere' }}>
    <div className="card-title" style={{ marginTop: 8 }}>{t('drawWs.frame.heading')}</div>
    {!frame && dim ? <Button variant="ghost" aria-label={t('drawWs.frame.add')} disabled={allFrames.length >= 200} onClick={() => {
      const id = nextAttachedFrameId(dim, allFrames);
      if (!id) { onRefused(t('drawWs.frame.limitReached')); return; }
      set({ id, dim, characteristic: 'position', value: 0.1, datums: [] });
    }}>{t('drawWs.frame.add')}</Button> : frame && <>
      <label className={FIELD}><span>{t('drawWs.frame.characteristic')}</span><Select value={frame.characteristic} onValueChange={v => {
        const characteristic = v as DrawingFrame['characteristic'];
        if ((frame.composite || frame.stacked) && !SECOND_ROW.includes(characteristic)) { onRefused(t('drawWs.frame.removeSecondFirst')); return; }
        set({ ...frame, characteristic });
      }}>
        <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('drawWs.frame.ariaCharacteristic')}><SelectValue /></SelectTrigger>
        <SelectContent>{CHARACTERISTICS.map(k => <SelectItem key={k} value={k}>{localizeCharacteristic(k, t)}</SelectItem>)}</SelectContent>
      </Select></label>
      <label className={FIELD}><span>{t('drawWs.frame.tolerance')}</span><Input className={CONTROL} type="number" step="any" aria-label={frame.composite ? t('drawWs.frame.ariaFirstTol') : t('drawWs.frame.ariaTol')} value={draft.value ?? formatToleranceValue(frame.value)} onChange={e => setDraft({ ...draft, value: e.target.value })}
        onBlur={() => { if (draft.value !== undefined) set({ ...frame, value: draft.value.trim() ? Number(draft.value) : NaN }, ['value']); }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>
      <label className={FIELD}><span>{t('drawWs.frame.diamZone')}</span><Checkbox aria-label={frame.composite ? t('drawWs.frame.ariaFirstDiam') : t('drawWs.frame.ariaDiam')} checked={frame.diameter ?? frame.characteristic === 'position'} onCheckedChange={checked => set({ ...frame, diameter: checked })} /></label>
      {material(frame.composite ? t('drawWs.frame.firstMaterial') : t('drawWs.frame.material'), frame.material, value => { const next = { ...frame }; delete next.material; set(value ? { ...next, material: value } : next); })}
      <label className={FIELD}><span>{t('drawWs.frame.datumsInOrder')}</span><Input className={CONTROL} aria-label={frame.composite ? t('drawWs.frame.ariaFirstDatums') : t('drawWs.frame.ariaDatums')} placeholder="A, B, C" value={draft.datums ?? frame.datums.join(', ')} onChange={e => setDraft({ ...draft, datums: e.target.value })}
        onBlur={() => { if (draft.datums !== undefined) { const datums = draft.datums.split(',').map(d => d.trim().toUpperCase()).filter(Boolean), next = { ...frame, datums }; delete next.datumModifiers;
          const modifiers = Object.fromEntries(Object.entries(frame.datumModifiers ?? {}).filter(([d]) => datums.includes(d))); set(Object.keys(modifiers).length ? { ...next, datumModifiers: modifiers } : next, ['datums']); } }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>
      {SECOND_ROW.includes(frame.characteristic) && !frame.stacked && (!frame.composite ? <Button variant="ghost" aria-label={t('drawWs.frame.addSecond')} title={t('drawWs.frame.addSecondTitle')} onClick={() => set({ ...frame, composite: {
        value: frame.value, datums: [...frame.datums], ...(frame.diameter !== undefined ? { diameter: frame.diameter } : {}),
        ...(frame.material ? { material: frame.material } : {}), ...(frame.datumModifiers ? { datumModifiers: { ...frame.datumModifiers } } : {}),
      } })}>{t('drawWs.frame.addSecond')}</Button> : <fieldset style={{ minWidth: 0 }}>
        <legend>{t('drawWs.frame.secondSegment')}</legend>
        <label className={FIELD}><span>{t('drawWs.frame.tolerance')}</span><Input className={CONTROL} type="number" step="any" aria-label={t('drawWs.frame.ariaSecondTol')} value={draft.compositeValue ?? formatToleranceValue(frame.composite.value)} onChange={e => setDraft({ ...draft, compositeValue: e.target.value })}
          onBlur={() => { if (draft.compositeValue !== undefined && frame.composite) set({ ...frame, composite: { ...frame.composite, value: draft.compositeValue.trim() ? Number(draft.compositeValue) : NaN } }, ['compositeValue']); }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>
        <label className={FIELD}><span>{t('drawWs.frame.diamZone')}</span><Checkbox aria-label={t('drawWs.frame.ariaSecondDiam')} checked={frame.composite.diameter ?? frame.characteristic === 'position'} onCheckedChange={checked => { if (frame.composite) set({ ...frame, composite: { ...frame.composite, diameter: checked } }); }} /></label>
        {material(t('drawWs.frame.secondMaterial'), frame.composite.material, value => { if (!frame.composite) return; const next = { ...frame.composite }; delete next.material; set({ ...frame, composite: value ? { ...next, material: value } : next }); })}
        <label className={FIELD}><span>{t('drawWs.frame.datumsInOrder')}</span><Input className={CONTROL} aria-label={t('drawWs.frame.ariaSecondDatums')} placeholder="A, B, C" value={draft.compositeDatums ?? frame.composite.datums.join(', ')} onChange={e => setDraft({ ...draft, compositeDatums: e.target.value })}
          onBlur={() => { if (draft.compositeDatums !== undefined && frame.composite) { const datums = draft.compositeDatums.split(',').map(d => d.trim().toUpperCase()).filter(Boolean), next = { ...frame.composite, datums }; delete next.datumModifiers;
            const modifiers = Object.fromEntries(Object.entries(frame.composite.datumModifiers ?? {}).filter(([d]) => datums.includes(d))); set({ ...frame, composite: Object.keys(modifiers).length ? { ...next, datumModifiers: modifiers } : next }, ['compositeDatums']); } }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>
        {frame.composite.datums.map(d => <div key={d}>{material(t('drawWs.frame.secondDatumMod', { d }), frame.composite?.datumModifiers?.[d], value => { if (!frame.composite) return; const next = { ...frame.composite }, mods = { ...frame.composite.datumModifiers }; delete mods[d]; if (value) mods[d] = value; delete next.datumModifiers; set({ ...frame, composite: Object.keys(mods).length ? { ...next, datumModifiers: mods } : next }); })}</div>)}
        <Button variant="ghost" aria-label={t('drawWs.frame.removeSecond')} onClick={() => { const next = { ...frame }; delete next.composite; set(next, ['compositeValue', 'compositeDatums']); }}>{t('drawWs.frame.removeSecond')}</Button>
      </fieldset>)}
      {frame.characteristic === 'position' && <label className={FIELD}><span>{t('drawWs.frame.sphericalZone')}</span><Checkbox aria-label={t('drawWs.frame.ariaSpherical')} checked={!!frame.sphere} onCheckedChange={checked => { const next = { ...frame }; delete next.sphere; set(checked ? { ...next, sphere: true } : next); }} /></label>}
      {profile && <label className={FIELD}><span>{t('drawWs.frame.aroundLabel')}</span><Select value={frame.around ?? 'none'} onValueChange={v => { const next = { ...frame }; delete next.around; set(v === 'none' ? next : { ...next, around: v as AroundModifier }); }}>
        <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('drawWs.frame.ariaAround')}><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="none">{t('drawWs.frame.none')}</SelectItem><SelectItem value="all-around">{t('drawWs.frame.allAround')}</SelectItem><SelectItem value="all-over">{t('drawWs.frame.allOver')}</SelectItem></SelectContent>
      </Select></label>}
      {SECOND_ROW.includes(frame.characteristic) && !frame.composite && (!frame.stacked ? <Button variant="ghost" aria-label={t('drawWs.frame.addStacked')} title={t('drawWs.frame.addStackedTitle')} onClick={() => set({ ...frame, stacked: { value: frame.value, datums: [...frame.datums], ...(frame.diameter !== undefined ? { diameter: frame.diameter } : {}) } })}>{t('drawWs.frame.addStacked')}</Button> : <fieldset style={{ minWidth: 0 }}>
        <legend>{t('drawWs.frame.stackedFrame')}</legend>
        <label className={FIELD}><span>{t('drawWs.frame.tolerance')}</span><Input className={CONTROL} type="number" step="any" aria-label={t('drawWs.frame.ariaStackedTol')} value={draft.stackedValue ?? formatToleranceValue(frame.stacked.value)} onChange={e => setDraft({ ...draft, stackedValue: e.target.value })}
          onBlur={() => { if (draft.stackedValue !== undefined && frame.stacked) set({ ...frame, stacked: { ...frame.stacked, value: draft.stackedValue.trim() ? Number(draft.stackedValue) : NaN } }, ['stackedValue']); }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>
        <label className={FIELD}><span>{t('drawWs.frame.diamZone')}</span><Checkbox aria-label={t('drawWs.frame.ariaStackedDiam')} checked={frame.stacked.diameter ?? frame.characteristic === 'position'} onCheckedChange={checked => { if (frame.stacked) set({ ...frame, stacked: { ...frame.stacked, diameter: checked } }); }} /></label>
        <label className={FIELD}><span>{t('drawWs.frame.datumsInOrder')}</span><Input className={CONTROL} aria-label={t('drawWs.frame.ariaStackedDatums')} placeholder="A, B, C" value={draft.stackedDatums ?? frame.stacked.datums.join(', ')} onChange={e => setDraft({ ...draft, stackedDatums: e.target.value })}
          onBlur={() => { if (draft.stackedDatums !== undefined && frame.stacked) { const datums = draft.stackedDatums.split(',').map(d => d.trim().toUpperCase()).filter(Boolean), next = { ...frame.stacked, datums }; delete next.datumModifiers; set({ ...frame, stacked: next }, ['stackedDatums']); } }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>
        <Button variant="ghost" aria-label={t('drawWs.frame.removeStacked')} onClick={() => { const next = { ...frame }; delete next.stacked; set(next, ['stackedValue', 'stackedDatums']); }}>{t('drawWs.frame.removeStacked')}</Button>
      </fieldset>)}
      <Collapsible aria-label={t('drawWs.frame.ariaDetails')}>
        <CollapsibleTrigger className="w-full cursor-pointer rounded border-0 bg-transparent px-1 py-1 text-left text-xs font-medium transition-colors hover:bg-muted/40 hover:text-foreground">{t('drawWs.frame.details')}</CollapsibleTrigger>
        <CollapsibleContent className="flex flex-col gap-1 pt-1">
        {frame.datums.map(d => <div key={d}>{material(frame.composite ? t('drawWs.frame.firstDatumMod', { d }) : t('drawWs.frame.datumMod', { d }), frame.datumModifiers?.[d], value => { const next = { ...frame }, mods = { ...frame.datumModifiers }; delete mods[d]; if (value) mods[d] = value; delete next.datumModifiers; set(Object.keys(mods).length ? { ...next, datumModifiers: mods } : next); })}</div>)}
        <label className={FIELD}><span>{frame.composite ? t('drawWs.frame.firstProjected') : t('drawWs.frame.projected')}</span><Input className={CONTROL} type="number" step="any" aria-label={frame.composite ? t('drawWs.frame.ariaFirstProjected') : t('drawWs.frame.ariaProjected')} placeholder={t('drawWs.frame.none')} value={draft.projected ?? (frame.projected !== undefined ? formatToleranceValue(frame.projected) : '')} onChange={e => setDraft({ ...draft, projected: e.target.value })}
          onBlur={() => { if (draft.projected !== undefined) { const next = { ...frame }; delete next.projected; set(draft.projected.trim() ? { ...next, projected: Number(draft.projected) } : next, ['projected']); } }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>
        {(['freeState', 'tangentPlane'] as const).map(flag => <label className={FIELD} key={flag}><span>{frame.composite ? (flag === 'freeState' ? t('drawWs.frame.firstFreeState') : t('drawWs.frame.firstTangentPlane')) : (flag === 'freeState' ? t('drawWs.frame.freeState') : t('drawWs.frame.tangentPlane'))}</span><Checkbox aria-label={frame.composite ? (flag === 'freeState' ? t('drawWs.frame.ariaFirstFreeState') : t('drawWs.frame.ariaFirstTangentPlane')) : (flag === 'freeState' ? t('drawWs.frame.ariaFreeState') : t('drawWs.frame.ariaTangentPlane'))} checked={!!frame[flag]} onCheckedChange={checked => { const next = { ...frame }; delete next[flag]; set(checked ? { ...next, [flag]: true } : next); }} /></label>)}
        <label className={FIELD}><span>{t('drawWs.frame.statTol')}</span><Checkbox aria-label={t('drawWs.frame.ariaStatTol')} checked={!!frame.statistical} onCheckedChange={checked => { const next = { ...frame }; delete next.statistical; set(checked ? { ...next, statistical: true } : next); }} /></label>
        {profile && <label className={FIELD}><span>{t('drawWs.frame.unequal')}</span><Input className={CONTROL} type="number" step="any" aria-label={t('drawWs.frame.ariaUnequal')} placeholder={t('drawWs.frame.none')} value={draft.unequal ?? (frame.unequal !== undefined ? formatToleranceValue(frame.unequal) : '')} onChange={e => setDraft({ ...draft, unequal: e.target.value })}
          onBlur={() => { if (draft.unequal !== undefined) { const next = { ...frame }; delete next.unequal; set(draft.unequal.trim() ? { ...next, unequal: Number(draft.unequal) } : next, ['unequal']); } }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>}
        </CollapsibleContent>
      </Collapsible>
      {problems.length > 0 && <div role="alert" aria-label={t('drawWs.frame.ariaProblems')} className="text-[11px]">{problems.map(p => <div key={p}>{p}</div>)}</div>}
      <Button variant="ghost" aria-label={t('drawWs.frame.remove')} onClick={() => { const next = { ...settings }; delete next.frames; const keep = frames.filter(f => frameId ? f !== frame : f.dim === undefined || f.dim !== dim); onChange(keep.length ? { ...next, frames: keep } : next); }}>{t('drawWs.frame.remove')}</Button>
    </>}
  </section>;
}
