import { useState } from 'react';
import { SCALES, scaleLabel } from '@barocss/cad-model/drawing';
/** Standard engineering scales including 4:1 for detail & drawing views (#1413). */
export const SHEET_SCALE_PRESETS: readonly number[] = [...new Set([...SCALES, 4])].sort((a, b) => b - a);
import { parseDrawingScale } from '@barocss/cad-projection/pdf';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useStudioT } from '../../i18n/StudioLocaleContext';
import { CONTROL, FIELD } from './sheetShared';

/** Paper : model ratio. Bound the result to the existing continuation-sheet file contract. */
export function sheetRatioScale(paper: string, model: string): number | null {
  if (!paper.trim() || !model.trim()) return null;
  const p = Number(paper), m = Number(model), scale = p / m;
  return Number.isFinite(p) && Number.isFinite(m) && p > 0 && m > 0 && Number.isFinite(scale) && scale > 0 && scale <= 1000 ? scale : null;
}

/**
 * Parse flexible engineering scale expressions (`"1:4"`, `"1/4"`, `"2:1"`, `"0.5"`) via
 * `@barocss/cad-projection`'s `parseDrawingScale`, bounded to `(0, 1000]`.
 */
export function parseFlexibleDrawingScale(expression: string): number | null {
  const trimmed = expression.trim();
  if (!trimmed) return null;
  try {
    const parsed = parseDrawingScale(trimmed);
    return Number.isFinite(parsed) && parsed > 0 && parsed <= 1000 ? parsed : null;
  } catch {
    return null;
  }
}

/** Applies a manual sheet scale change, clearing stale auto-layout `room` margins from a previous scale. */
export function applySheetScaleChange<T extends { scale?: number; room?: unknown }>(
  settings: T,
  scale: number | undefined,
): T {
  const { scale: _old, room: _room, ...rest } = settings;
  void _old;
  void _room;
  return (scale === undefined ? rest : { ...rest, scale }) as T;
}

/** A draft is owned by the actual document/sheet settings, never its displayed numeric value. */
export function SheetScaleControl({ owner, value, automatic, onChange, label = 'Scale', displayLabel, target = 'sheet', automaticValue = 'auto', automaticLabel }: { automaticValue?: string; automaticLabel?: string; label?: string; displayLabel?: string; target?: string; owner: object; value?: number; automatic?: number; onChange(scale: number | undefined): boolean }) {
  const t = useStudioT();
  const shownLabel = displayLabel ?? (label === 'Scale' ? t('drawing.scale.label') : label);
  const shownAuto = automaticLabel ?? t('drawing.scale.auto');
  const [draft, setDraft] = useState<{ owner: object; expr: string; paper: string; model: string; mode: 'expr' | 'ratio'; error: boolean } | null>(null);
  const current = draft?.owner === owner ? draft : null;
  const apply = () => {
    if (!current) return;
    const scale = current.mode === 'expr' && current.expr.trim()
      ? parseFlexibleDrawingScale(current.expr)
      : sheetRatioScale(current.paper, current.model);
    if (scale === null) { setDraft({ ...current, error: true }); return; }
    if (scale === value || onChange(scale)) setDraft(null);
  };
  return <>
    <label className={FIELD}><span>{shownLabel}</span><Select value={value !== undefined ? String(value) : automaticValue} onValueChange={v => { if (onChange(v === automaticValue ? undefined : Number(v))) setDraft(null); }}>
      <SelectTrigger size="sm" className={`${CONTROL} min-w-[116px] shrink-0`} aria-label={shownLabel}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={automaticValue}>{shownAuto}{automatic !== undefined && value === undefined ? ` (${scaleLabel(automatic)})` : ''}</SelectItem>
        {value !== undefined && !SHEET_SCALE_PRESETS.includes(value) && <SelectItem value={String(value)}>{scaleLabel(value)} {t('drawWs.scale.customSuffix')}</SelectItem>}
        {SHEET_SCALE_PRESETS.map(s => <SelectItem key={s} value={String(s)}>{scaleLabel(s)}</SelectItem>)}
      </SelectContent>
    </Select></label>
    {!current ? <Button size="xs" variant="outline" className="self-start" aria-label={t('drawWs.scale.setCustomAria')} onClick={() => { const s = value ?? automatic ?? 1; setDraft({ owner, expr: scaleLabel(s), paper: String(s), model: '1', mode: 'ratio', error: false }); }}>{t('drawing.scale.customBtn')}</Button>
      : <div aria-label={t('drawWs.scale.customGroupAria')} className="flex flex-col gap-1" onKeyDown={e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setDraft(null); }
        if (e.key === 'Enter') { e.preventDefault(); apply(); }
      }}>
        <div className="text-[11px]">{t('drawWs.scale.customHint')}</div>
        <Input
          className="h-6 font-mono text-[11px]"
          type="text"
          aria-label={t('drawWs.scale.exprAria')}
          data-scale-expression
          placeholder={t('drawWs.scale.customPlaceholder')}
          value={current.expr}
          aria-invalid={current.error}
          onChange={e => {
            const expr = e.target.value;
            const parsed = parseFlexibleDrawingScale(expr);
            setDraft({
              ...current,
              expr,
              mode: 'expr',
              ...(parsed !== null ? { paper: String(parsed), model: '1' } : {}),
              error: false,
            });
          }}
        />
        <div className="flex items-center gap-1">
          <Input className="min-w-0 w-20" type="text" inputMode="decimal" aria-label={t('drawWs.scale.paperRatioAria')} value={current.paper} aria-invalid={current.error} onChange={e => setDraft({ ...current, paper: e.target.value, mode: 'ratio', error: false })} />
          <span>:</span><Input className="min-w-0 w-20" type="text" inputMode="decimal" aria-label={t('drawWs.scale.modelRatioAria')} value={current.model} aria-invalid={current.error} onChange={e => setDraft({ ...current, model: e.target.value, mode: 'ratio', error: false })} />
        </div>
        <div className="flex gap-1"><Button size="xs" aria-label={t('drawWs.scale.applyAria')} onClick={apply}>{t('drawWs.scale.apply')}</Button><Button size="xs" variant="ghost" aria-label={t('drawWs.scale.cancelAria')} onClick={() => setDraft(null)}>{t('drawWs.scale.cancel')}</Button></div>
        {current.error && <div role="status">{t('drawWs.scale.invalidError')}</div>}
      </div>}
  </>;
}
