// O11: the Variants card — the assembly's named value sets (the master and its variants; part configurations stay in
// the Parameters card, K), its inputs with what each drives, the values being edited and what they leave unmet. Showing
// a variant regenerates it from the master (state/useVariants); nothing is written until the person saves, updates,
// deletes or switches — each through set_variants, the agent's own action, so both write one way.
import { checkValue } from '@barocss/cad-model/assembly/variability';
import { useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { Input, InputValue } from '@barocss/cad-model/engine/schema/variability';
import { runVariabilityTool, variabilityView } from '@barocss/cad-model/chat/variability';
import { MASTER, valueSets, type VariantsState } from '../state/useVariants';
import { Icon } from './atoms';
import { AuditDisclosure } from './AuditDisclosure';
import { InfoTip } from './InfoTip';
import { cadContractAttrs } from './cadContract';
import { DockSection } from '../layout/DockSection';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { CONTROL, FIELD, NUM, TICK } from './panelStyles';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input as TextInput } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

const SOURCE = { master: 'defaults', variant: 'variant' } as const;
const UNIT = { mm: 'mm', deg: '°' } as const;

export function VariantsPanel({ doc, variants, onCommit, onError, onClose }: {
  doc: StudioDoc; variants: VariantsState; onCommit(next: StudioDoc): void; onError(message: string): void; onClose(): void;
}) {
  const t = useStudioT();
  const [saveAs, setSaveAs] = useState('');
  const v = doc.variability, view = variabilityView(v), sets = valueSets(doc), active = v?.active ?? MASTER;
  const { base, working, setWorking, problems, error, showing } = variants;
  const values = { ...base, ...working }, changed = Object.keys(working).filter(k => working[k] !== base[k]);
  const inputErrors = v?.inputs.map(input => checkValue(input, values[input.name])[0]?.message) ?? [];
  /** One set_variants call, committed as one undoable edit (a refusal shown, nothing changed). */
  const write = (args: Record<string, unknown>) => {
    const r = runVariabilityTool(doc, 'set_variants', args);
    if (r.isError) { onError(r.summary); return false; }
    onCommit(r.doc); setWorking({}); return true;
  };
  const show = (name: string) => { if (name === active) { setWorking({}); return; } write({ active: name === MASTER ? null : name }); };
  const set = (input: Input, x: InputValue) => setWorking({ ...working, [input.name]: x });
  // (G12c: a dock section — its header folds it, its chip the set shown; closed from the toolbar or Close.)
  return <aside className="card props" aria-label={t('varPanel.asideAria')}><DockSection id="variants" title={t('varPanel.title')} summary={showing ?? active}>
    {!v && <div className="empty cad-scope-row" role="status" {...cadContractAttrs({ status: 'empty' })}>
      <span>{t('varPanel.empty')}</span>
      <InfoTip title={t('varPanel.emptyTipTitle')} desc={t('varPanel.emptyTipDesc')} auditId="variants-empty-help" />
    </div>}
    {v && <>
      {showing && <div className="mb-2 rounded-md border border-primary bg-primary/10 px-2 py-1.5 text-[11px]" role="status" aria-label={t('varPanel.shownAria')}>
        {t('varPanel.showingPrefix')}<b>{showing}</b>{error ? t('varPanel.showingPreviewSuffix') : t('varPanel.showingRegenSuffix')}{t('varPanel.showingWaitNote')}{' '}
        <Button variant="ghost" size="xs" aria-label={t('varPanel.showMasterAria')} onClick={() => show(MASTER)}>{t('varPanel.showMasterBtn')}</Button></div>}
      <div className="card-title" style={{ marginTop: 4 }}>{t('varPanel.variantsHeading', { count: sets.length })}</div>
      <ul className="m-0 list-none p-0" aria-label={t('varPanel.valueSetsAria')}>{sets.map(s => {
        const on = s.name === active;
        return <li key={s.name} className="flex items-center gap-1.5 py-0.5 text-[11px]" aria-label={t('varPanel.setAria', { name: s.name })} data-active={on || undefined}>
          <span className={'inline-block size-2 shrink-0 rounded-full ' + (on ? 'bg-primary' : 'border border-muted-foreground')} />
          <span className={'min-w-0 flex-1 truncate' + (on ? ' font-semibold' : '')}>{s.name}</span>
          <span className={'shrink-0 rounded-full border px-1.5 text-[10px] leading-4 ' + (on ? 'border-primary text-[var(--studio-accent-text)]' : 'border-border text-muted-foreground')}>{on ? t('varPanel.activeBadge') : t(SOURCE[s.source] === 'defaults' ? 'varPanel.sourceDefaults' : 'varPanel.sourceVariant')}</span>
          {!on && <Button variant="ghost" size="xs" aria-label={t('varPanel.showNameAria', { name: s.name })} onClick={() => show(s.name)}>{t('varPanel.showBtn')}</Button>}
          {s.source === 'variant' && <Button variant="ghost" size="xs" aria-label={t('varPanel.deleteVariantAria', { name: s.name })} onClick={() => write({ variants: { [s.name]: null } })}><Icon name="close" small /></Button>}
        </li>;
      })}</ul>
      <div className="card-title" style={{ marginTop: 8 }}>{t('varPanel.inputsHeading', { count: v.inputs.length })}</div>
      {v.inputs.map((input, k) => {
        const inputError = inputErrors[k], errorId = `variant-input-error-${k}`;
        const x = values[input.name], edited = changed.includes(input.name), drives = view?.inputs[k]?.drives.join(' · ');
        return <div key={input.name} aria-label={t('varPanel.inputAria', { name: input.name })}>
          <label className={FIELD}><span>{input.name}</span>
            {input.type === 'number' ? <span className={NUM}><TextInput type="number" step="any" min={input.min} max={input.max} aria-label={t('varPanel.valueOfAria', { name: input.name })} aria-invalid={!!inputError || undefined} aria-describedby={inputError ? errorId : undefined} className={edited ? 'border-primary' : ''}
                value={String(x)} onChange={e => { const n = Number(e.target.value); if (e.target.value !== '' && Number.isFinite(n)) set(input, n); }} onKeyDown={e => e.stopPropagation()} />{input.unit && <em>{UNIT[input.unit]}</em>}</span>
              : input.type === 'boolean' ? <Checkbox aria-label={t('varPanel.valueOfAria', { name: input.name })} checked={x === true} onCheckedChange={checked => set(input, checked)} />
              : <Select value={String(x)} onValueChange={v => set(input, v)}>
                  <SelectTrigger className={CONTROL + ' w-full' + (edited ? ' border-primary' : '')} aria-label={t('varPanel.valueOfAria', { name: input.name })}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(input.choices ?? []).map(c => <SelectItem key={c.value} value={String(c.value)}>{c.label ?? c.value}</SelectItem>)}
                  </SelectContent>
                </Select>}
          </label>
          {inputError && <div id={errorId} className="hud-error small" role="alert">{t('varPanel.invalidHint', { error: inputError, active })}</div>}
          {drives && <div className="-mt-0.5 mb-1 truncate pl-0.5 text-[10px] text-muted-foreground" title={drives}>{t('varPanel.drivesPrefix', { drives })}</div>}
        </div>;
      })}
      {!!changed.length && <div className="py-0.5 text-[11px] text-muted-foreground" aria-label={t('varPanel.valuesEditedAria')}>{t(changed.length === 1 ? 'varPanel.valuesEditedOne' : 'varPanel.valuesEditedOther', { count: changed.length, active })}</div>}
      <form className="flex items-center gap-1 py-0.5" onSubmit={e => { e.preventDefault(); const name = saveAs.trim(); if (!error && name && write({ variants: { [name]: values }, active: name })) setSaveAs(''); }}>
        <TextInput className="min-w-0 flex-1" aria-label={t('varPanel.variantNameAria')} placeholder={t('varPanel.saveAsPlaceholder')} value={saveAs} onChange={e => setSaveAs(e.target.value)} onKeyDown={e => e.stopPropagation()} />
        <Button type="submit" variant="default" aria-label={t('varPanel.saveVariantAria')} disabled={!!error || !saveAs.trim()}>{t('varPanel.saveBtn')}</Button>
      </form>
      {!!changed.length && <div className="flex flex-wrap gap-1">
        {active !== MASTER && <Button variant="ghost" aria-label={t('varPanel.updateNameAria', { name: active })} disabled={!!error} onClick={() => write({ variants: { [active]: values } })}>{t('varPanel.updateNameBtn', { name: active })}</Button>}
        <Button variant="ghost" aria-label={t('varPanel.resetToAria', { name: active })} onClick={() => setWorking({})}>{t('varPanel.resetToBtn', { name: active })}</Button>
      </div>}
      {error && !inputErrors.some(Boolean) && <div className="hud-error" role="alert">{error}</div>}
      {/* (One line a mate, its reason — often long — behind Details.) */}
      {problems.map(p => <AuditDisclosure key={p.mate} auditId={`variant-mate-${p.mate}`} kind="scope" ariaLabel={t('varPanel.unmetMateAria', { mate: p.mate })} summary={<span className="warn">{t('varPanel.unmetMateSummary', { mate: p.mate })}</span>}>
        <div className="cad-audit-item" role="status">{p.reason}</div>
      </AuditDisclosure>)}
    </>}
    <div className="flex justify-end pt-1"><Button variant="ghost" size="xs" aria-label={t('varPanel.closeAria')} onClick={onClose}>{t('varPanel.closeBtn')}</Button></div>
  </DockSection></aside>;
}
