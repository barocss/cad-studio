// 11 ④: the drawing's SHEETS — tabs along the bottom of the workspace (one tab a sheet, + adds one), and under a closed
// "Sheets" toggle in the panel: this sheet's name and delete, and for each view, removed section and detail the sheet it is
// drawn on ("Move … to sheet"). The sheets' data and rules are the model's (cad-model drawing/sheets.ts); these only edit them.
import { useState } from 'react';
import { useStudioT, type StudioTranslateFn } from '../../i18n/StudioLocaleContext';
import { nextSheetId, moveToSheet, removeSheet, sheetCount, sheetMap, sheetName, shownViews } from '@barocss/cad-model/drawing';
import { sectionsOf, type DrawingSettings, type SheetViewId } from '@barocss/cad-model/drawing';
import { Icon } from '../atoms';
import { CONTROL, FIELD } from './sheetShared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import type { StudioMessageKey } from '../../i18n/studioI18n';

const VIEW_NAME_KEY: Record<SheetViewId, StudioMessageKey> = {
  front: 'drawWs.sheets.viewFront',
  top: 'drawWs.sheets.viewTop',
  right: 'drawWs.sheets.viewRight',
  iso: 'drawWs.sheets.viewIso',
  dimetric: 'drawWs.sheets.viewDimetric',
  trimetric: 'drawWs.sheets.viewTrimetric',
};

export function localizeSheetTabName(rawName: string, t: StudioTranslateFn): string {
  const m = /^Sheet\s+(\d+)$/i.exec(rawName.trim());
  return m ? t('drawWs.sheets.sheetNumber', { n: Number(m[1]) }) : rawName;
}

/** The tabs: one for each sheet, and + to add one (a new empty sheet, shown at once). */
export function SheetTabs({ whole, current, onSelect, onAdd }: { whole: DrawingSettings; current: number; onSelect(k: number): void; onAdd(): void }) {
  const t = useStudioT();
  return <div className="dw-sheets" role="tablist" aria-label={t('drawWs.sheets.ariaSheets')}>
    {Array.from({ length: sheetCount(whole) }, (_, k) => {
      const label = localizeSheetTabName(sheetName(whole, k), t);
      return <button key={k} role="tab" aria-selected={k === current} className={'dw-sheet-tab' + (k === current ? ' on' : '')} title={`${label}: ${k === 0 ? whole.sheet : whole.sheets?.[k - 1]?.size ?? whole.sheet}`} onClick={() => onSelect(k)}>{label}</button>;
    })}
    <button className="dw-sheet-tab" aria-label={t('drawWs.sheets.ariaAddSheet')} title={t('drawWs.sheets.addSheetTitle')} onClick={onAdd}><Icon name="add" small /></button>
  </div>;
}

/** The list of what can be moved, then this sheet's name and delete: rare things, so closed by default. */
export function SheetsMenu({ whole, current, onChange }: { whole: DrawingSettings; current: number; onChange(next: DrawingSettings, then?: number): void }) {
  const t = useStudioT();
  const [draft, setDraft] = useState<string | null>(null), [note, setNote] = useState<string | null>(null);
  const n = sheetCount(whole), at = sheetMap(whole);
  const sheets = whole.sheets ?? [];
  const rows: { ref: string; name: string }[] = [
    ...shownViews(whole).map(v => ({ ref: v as string, name: t(VIEW_NAME_KEY[v]) })),
    ...sectionsOf(whole).filter(x => x.removed).map(x => ({ ref: `section:${x.id}`, name: t('drawWs.sheets.sectionRow', { id: x.id }) })),
    ...(whole.details ?? []).map(d => ({ ref: `detail:${d.id}`, name: t('drawWs.sheets.detailRow', { id: d.id }) })),
  ];
  const move = (ref: string, to: number) => {
    const next = { ...whole, sheets: moveToSheet(whole, ref, to) };
    // (A detail or removed section nobody lists is on its parent's sheet: it cannot be put on sheet 1 while its view is elsewhere.)
    if (sheetMap(next).get(ref) !== to) {
      setNote(t('drawWs.sheets.staysWithView', {
        name: rows.find(r => r.ref === ref)?.name ?? ref,
        parentSheet: sheetName(whole, sheetMap(next).get(ref) ?? 0),
        targetSheet: sheetName(whole, to),
      }));
      return;
    }
    setNote(null); onChange(next);
  };
  const rename = () => {
    if (draft === null || current === 0) return;
    const name = draft.trim().slice(0, 40);
    onChange({ ...whole, sheets: sheets.map((x, k) => { if (k !== current - 1) return x; const { name: _n, ...rest } = x; void _n; return name && name !== `Sheet ${current + 1}` ? { ...rest, name } : rest; }) });
    setDraft(null);
  };
  const remove = () => {
    if (current === 0) return;
    // (Its notes go back to the first sheet: they stop naming it, so a later sheet with the same id does not take them.)
    const { sheets: _s, notes: _n, ...rest } = whole; void _s; void _n;
    onChange({ ...rest, ...removeSheet(whole, current) }, current - 1);
  };
  return <Collapsible className="dw-sheet-set" aria-label={t('drawWs.sheets.ariaSheets')}>
    <CollapsibleTrigger className="card-title w-full cursor-pointer rounded border-0 bg-transparent px-1 py-1 text-left transition-colors hover:bg-muted/40" style={{ marginTop: 8 }}>{t('drawing.section.sheetsHeading')} <span className="muted">{n}</span></CollapsibleTrigger>
    <CollapsibleContent>
    <label className={FIELD}><span>{t('drawWs.sheets.nameLabel')}</span><Input className={CONTROL} aria-label={t('drawWs.sheets.ariaSheetName')} disabled={current === 0} title={current === 0 ? t('drawWs.sheets.firstSheetTitle') : t('drawWs.sheets.sheetNameTitle')}
      value={draft ?? sheetName(whole, current)} onChange={e => setDraft(e.target.value)} onBlur={rename} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} /></label>
    <div className="dw-actions"><Button variant="ghost" size="xs" disabled={current === 0} aria-label={t('drawWs.sheets.deleteSheet')} title={current === 0 ? t('drawWs.sheets.firstSheetStays') : t('drawWs.sheets.deleteSheetTitle', { name: sheetName(whole, current) })} onClick={remove}><Icon name="delete" small /> {t('drawWs.sheets.deleteSheet')}</Button></div>
    {rows.map(r => <label key={r.ref} className={FIELD}><span>{r.name}</span>
      <Select value={String((at.get(r.ref) ?? 0) + 1)} onValueChange={v => move(r.ref, Number(v) - 1)}>
        <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('drawWs.sheets.ariaMoveToSheet', { name: r.name })} title={t('drawWs.sheets.moveToSheetTitle')}><SelectValue /></SelectTrigger>
        <SelectContent>{Array.from({ length: n }, (_, k) => <SelectItem key={k} value={String(k + 1)}>{localizeSheetTabName(sheetName(whole, k), t)}</SelectItem>)}</SelectContent>
      </Select></label>)}
    {note && <div className="empty" role="status" aria-label={t('drawWs.sheets.ariaMoveNote')} style={{ color: 'var(--warn)' }}>{note}</div>}
    <div className="empty">{t('drawWs.sheets.footerNote')}</div>
    </CollapsibleContent>
  </Collapsible>;
}

export const newSheetId = (whole: DrawingSettings) => nextSheetId(whole);
