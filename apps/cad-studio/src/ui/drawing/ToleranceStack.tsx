import { useLayoutEffect, useRef, useState } from 'react';
import type { Resolved } from '@barocss/cad-model/drawing';
import { dimensionLine } from '@barocss/cad-model/drawing';
import { presetFor } from '@barocss/cad-model/drawing';
import { calculateToleranceStack, linearMeasurementKey } from '@barocss/cad-model/drawing/toleranceStack';
import type { DrawingSettings } from '@barocss/cad-model/drawing';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Icon } from '../atoms';
import { useStudioT } from '../../i18n/StudioLocaleContext';

interface Term {
  key: number;
  id: string;
  measurement?: string;
  sign: 1 | -1;
}

function StackTerms({ dimensions, settings }: { dimensions: readonly Resolved[] | null; settings: DrawingSettings }) {
  const t = useStudioT();
  const [terms, setTerms] = useState<Term[]>([{ key: 0, id: '', sign: 1 }, { key: 1, id: '', sign: -1 }]);
  const nextKey = useRef(2);
  const dimensionControls = useRef(new Map<number, HTMLSelectElement>());
  const focusAfterRemoval = useRef<number | null>(null);
  useLayoutEffect(() => {
    const key = focusAfterRemoval.current;
    if (key === null) return;
    focusAfterRemoval.current = null;
    dimensionControls.current.get(key)?.focus();
  }, [terms]);
  const preset = presetFor(settings);
  const choices = (dimensions ?? []).flatMap(r => r.dim.kind !== 'linear' ? [] : [{
    id: r.dim.id,
    measurement: linearMeasurementKey(r.dim),
    label: `${r.dim.id} · ${r.ok ? dimensionLine(r, preset) : t('drawWs.stack.lostRef')} · ${r.dim.view}`,
  }]);
  const byId = new Map(choices.map(choice => [choice.id, choice]));
  const changed = (term: Term) => byId.has(term.id) && byId.get(term.id)?.measurement !== term.measurement;
  const replaced = terms.find(changed);
  const result = dimensions && terms.every(term => term.id)
    ? replaced ? { ok: false as const, reason: t('drawWs.stack.dimChanged', { id: replaced.id }) }
      : calculateToleranceStack('mm', terms, dimensions)
    : null;
  const edit = (key: number, update: Partial<Omit<Term, 'key'>>) => {
    setTerms(current => current.map(term => term.key === key ? { ...term, ...update } : term));
  };

  if (dimensions && choices.length < 2) return <div role="status" className="py-1 text-[11px] text-muted-foreground">
    {choices.length === 0 ? t('drawWs.stack.needTwo') : t('drawWs.stack.needOneMore')}
  </div>;

  const unitsDisplay = `${preset.units}${preset.dual ? ` [${preset.units === 'mm' ? 'inch' : 'mm'}]` : ''}`;
  return <div className="space-y-1 py-1 text-[11px]">
    <div className="text-muted-foreground">{t('drawWs.stack.summary', { units: unitsDisplay })}</div>
    {terms.map((term, index) => {
      const { key, id, sign } = term;
      return <div key={key} className="flex items-center gap-1">
        <NativeSelect className="w-10 shrink-0" aria-label={t('drawWs.stack.ariaSign', { index: index + 1 })} value={sign}
          onChange={e => edit(key, { sign: e.target.value === '1' ? 1 : -1 })}>
          <option value="1">+</option><option value="-1">−</option>
        </NativeSelect>
        <NativeSelect ref={node => { if (node) dimensionControls.current.set(key, node); else dimensionControls.current.delete(key); }} className="flex-1" aria-label={t('drawWs.stack.ariaDim', { index: index + 1 })} value={changed(term) ? '' : id} disabled={!dimensions}
          onChange={e => edit(key, { id: e.target.value, measurement: byId.get(e.target.value)?.measurement })}>
          <option value="">{t('drawWs.stack.selectDim')}</option>
          {id && !byId.has(id) && <option value={id}>{t('drawWs.stack.unavailable', { id })}</option>}
          {choices.map(choice => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
        </NativeSelect>
        {terms.length > 2 && <Button size="xs" variant="ghost" aria-label={t('drawWs.stack.ariaRemoveTerm', { index: index + 1 })}
          onClick={event => {
            if (event.detail === 0 || document.activeElement === event.currentTarget) {
              focusAfterRemoval.current = (terms[index + 1] ?? terms[index - 1]).key;
            }
            setTerms(current => current.filter(term => term.key !== key));
          }}><Icon name="close" small /></Button>}
      </div>;
    })}
    <Button size="xs" variant="ghost" disabled={!dimensions || terms.length >= choices.length}
      onClick={() => { const key = nextKey.current++; setTerms(current => [...current, { key, id: '', sign: -1 }]); }}>{t('drawWs.stack.addTerm')}</Button>
    <div role="status" aria-label={t('drawWs.stack.ariaResult')}>
      {!dimensions ? <div className="text-muted-foreground">{t('drawWs.stack.dimsUnavailable')}</div>
        : result?.ok ? <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5">
          <dt>{t('drawWs.stack.nominal')}</dt><dd className="break-all font-mono" data-stack-value="nominal">{result.nominal} mm</dd>
          <dt>{t('drawWs.stack.worstMin')}</dt><dd className="break-all font-mono" data-stack-value="minimum">{result.minimum} mm</dd>
          <dt>{t('drawWs.stack.worstMax')}</dt><dd className="break-all font-mono" data-stack-value="maximum">{result.maximum} mm</dd>
        </dl> : result ? <div className="text-[var(--warn)]">{result.reason}</div> : null}
    </div>
  </div>;
}

export function ToleranceStack({ dimensions, settings }: { dimensions: readonly Resolved[] | null; settings: DrawingSettings }) {
  const t = useStudioT();
  const [started, setStarted] = useState(false);
  return <Collapsible aria-label={t('drawWs.stack.title')} className="my-2" onOpenChange={open => { if (open) setStarted(true); }}>
    <CollapsibleTrigger className="w-full cursor-pointer rounded border-0 bg-transparent px-1 py-1 text-left text-xs font-medium transition-colors hover:bg-muted/40 hover:text-foreground">{t('drawWs.stack.title')}</CollapsibleTrigger>
    <CollapsibleContent>
      {started && <StackTerms dimensions={dimensions} settings={settings} />}
    </CollapsibleContent>
  </Collapsible>;
}
