// DR-5 + D2022: title-block fields, explicit person-entered revision records, and live sheet/zone summary overrides.
import { useState } from 'react';
import { TITLE_FIELDS, checkDrawingMetadata } from '@barocss/cad-model/drawing/metadata';
import { type DrawingRevision, type DrawingTitleBlock } from '@barocss/cad-model/drawing';
import { revisionLocationSummaryMap } from '@barocss/cad-model/drawing/revisionMarkers';
import type { DrawingSettings } from '@barocss/cad-model/drawing';
import { today } from '../useDrawingSheet';
import { formatMassGrams } from './projectionSheetBridge';
import { CONTROL, FIELD, withTable } from './sheetShared';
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
import { useStudioLocale, useStudioT } from '../../i18n/StudioLocaleContext';
import { translateDrawing } from '../../i18n/drawingPanelsI18n';
import type { StudioMessageKey } from '../../i18n/studioI18n';

const TITLE_FIELD_I18N_KEY: Readonly<Record<string, StudioMessageKey>> = Object.freeze({
  organization: 'drawing.meta.field.organization',
  number: 'drawing.meta.field.drawingNumber',
  drawingNumber: 'drawing.meta.field.drawingNumber',
  drawnBy: 'drawing.meta.field.drawnBy',
  material: 'drawing.meta.field.material',
  checkedBy: 'drawing.meta.field.checkedBy',
  approvedBy: 'drawing.meta.field.approvedBy',
  finish: 'drawing.meta.field.finish',
  tolerance: 'drawing.meta.field.tolerance',
  project: 'drawing.meta.field.project',
  notes: 'drawing.meta.field.notes',
});

interface MetadataFieldProps {
  label: string;
  ariaLabel?: string;
  value: string;
  placeholder?: string;
  set(value: string): void;
}

function MetadataField({ label, ariaLabel, value, placeholder, set }: MetadataFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  return <label className={FIELD}><span>{label}</span><Input className={CONTROL} aria-label={ariaLabel ?? label} maxLength={120} placeholder={placeholder} value={draft ?? value}
    onChange={e => setDraft(e.target.value)} onBlur={() => { if (draft !== null) set(draft.trim()); setDraft(null); }}
    onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} /></label>;
}

interface OverrideFieldProps {
  label: string;
  ariaLabel: string;
  resetAriaLabel: string;
  value: string;
  placeholder: string;
  canReset: boolean;
  onCommit(value: string): void;
  onReset(): void;
}

function OverrideField({ label, ariaLabel, resetAriaLabel, value, placeholder, canReset, onCommit, onReset }: OverrideFieldProps) {
  const locale = useStudioLocale();
  const [draft, setDraft] = useState<string | null>(null);
  return <div className={FIELD}>
    <span>{label}</span>
    <Input className={CONTROL} aria-label={ariaLabel} maxLength={60} placeholder={placeholder} value={draft ?? value}
      onChange={e => setDraft(e.target.value)}
      onBlur={() => { if (draft !== null) { onCommit(draft.trim()); setDraft(null); } }}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.preventDefault(); setDraft(null); } }} />
    <Button variant="ghost" size="xs" aria-label={resetAriaLabel} disabled={!canReset} onClick={() => { setDraft(null); onReset(); }}>{translateDrawing(locale, 'meta.reset')}</Button>
  </div>;
}

export interface DrawingMetadataProps {
  settings: DrawingSettings;
  wholeSettings?: DrawingSettings;
  massGrams?: number;
  defaultMaterial?: string;
  onChange(next: DrawingSettings): void;
  onRefused(message: string): void;
}

export const INLINE_TITLE_FIELD_KEYS = ['number', 'material', 'drawnBy', 'organization'] as const;

export function applyInlineTitleBlockField(
  current: DrawingTitleBlock,
  key: (typeof TITLE_FIELDS)[number][0],
  rawValue: string,
): DrawingTitleBlock {
  const value = rawValue.trim();
  const next: DrawingTitleBlock = {
    ...current,
    ...(value ? { template: 'extended' } : {}),
  };
  delete next[key];
  return value ? { ...next, [key]: value } : next;
}

export function DrawingMetadata({ settings, wholeSettings = settings, massGrams, defaultMaterial, onChange, onRefused }: DrawingMetadataProps) {
  const locale = useStudioLocale();
  const massDisplay = formatMassGrams(massGrams);
  const block = settings.titleBlock ?? { template: 'basic' }, rows = settings.revisions ?? [];
  const summaries = revisionLocationSummaryMap(wholeSettings);
  const [date, setDate] = useState(today), [description, setDescription] = useState(''), [by, setBy] = useState(''), [eco, setEco] = useState('');
  const setBlock = (titleBlock: DrawingTitleBlock) => {
    const why = checkDrawingMetadata({ titleBlock })[0];
    if (why) onRefused(why.message); else onChange({ ...settings, titleBlock });
  };
  const updateRevision = (revision: string, updater: (row: DrawingRevision) => DrawingRevision) => {
    const revisions = rows.map(row => row.revision === revision ? updater(row) : row);
    const why = checkDrawingMetadata({ revisions })[0];
    if (why) { onRefused(why.message); return; }
    onChange({ ...settings, revisions });
  };
  const record = () => {
    const revisions = [...rows, { revision: settings.revision ?? '', date, description: description.trim(), ...(by.trim() ? { by: by.trim() } : {}), ...(eco.trim() ? { eco: eco.trim() } : {}) }];
    const why = checkDrawingMetadata({ revisions })[0];
    if (why) { onRefused(why.message); return; }
    const next = { ...settings, revisions };
    onChange(settings.tables?.some(t => t.from === 'revisions') ? next : withTable(next, 'revisions', true)); setDescription(''); setEco('');
  };
  const inlineFields = TITLE_FIELDS.filter(([key]) => (INLINE_TITLE_FIELD_KEYS as readonly string[]).includes(key));
  const extraFields = TITLE_FIELDS.filter(([key]) => !(INLINE_TITLE_FIELD_KEYS as readonly string[]).includes(key));
  const t = useStudioT();
  const fieldLabel = (key: string, fallback: string) => {
    const k = TITLE_FIELD_I18N_KEY[key];
    return k ? t(k) : fallback;
  };
  const commitField = (key: (typeof TITLE_FIELDS)[number][0], value: string) => {
    setBlock(applyInlineTitleBlockField(block, key, value));
  };
  return <>
    <label className={FIELD}><span>{translateDrawing(locale, 'meta.titleBlock')}</span><Select value={block.template} onValueChange={v => setBlock({ ...block, template: v as DrawingTitleBlock['template'] })}>
      <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('drawWs.meta.ariaTemplate')}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="basic">{translateDrawing(locale, 'meta.templateBasic')}</SelectItem>
        <SelectItem value="extended">{translateDrawing(locale, 'meta.templateExtended')}</SelectItem>
      </SelectContent>
    </Select></label>
    <div
      data-title-block-inline-fields
      className="flex flex-col gap-1 rounded-md border border-border/60 bg-background/40 p-2"
    >
      <div className="flex items-center justify-between gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
        <span>{translateDrawing(locale, 'meta.titleBlockFields')}</span>
        {massDisplay && <span className="mono font-medium normal-case text-foreground/80" data-title-block-mass>{translateDrawing(locale, 'meta.massPrefix')} {massDisplay}</span>}
      </div>
      {inlineFields.map(([key, label]) => (
        <MetadataField
          key={key}
          label={fieldLabel(key, label)}
          ariaLabel={fieldLabel(key, label)}
          value={block[key] ?? (key === 'material' ? (defaultMaterial ?? '') : '')}
          placeholder={key === 'material' ? defaultMaterial : undefined}
          set={value => commitField(key, value)}
        />
      ))}
      <Collapsible aria-label={t('drawWs.meta.ariaFields')}>
        <CollapsibleTrigger className="w-full cursor-pointer rounded border-0 bg-transparent px-1 py-1 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground">{translateDrawing(locale, 'meta.moreFields')}</CollapsibleTrigger>
        <CollapsibleContent className="mt-1 flex flex-col gap-1">
          {extraFields.map(([key, label]) => (
            <MetadataField key={key} label={fieldLabel(key, label)} ariaLabel={fieldLabel(key, label)} value={block[key] ?? ''} set={value => commitField(key, value)} />
          ))}
        </CollapsibleContent>
      </Collapsible>
    </div>
    <Collapsible aria-label={t('drawWs.meta.ariaRevisionHistory')}>
      <CollapsibleTrigger className="w-full cursor-pointer rounded border-0 bg-transparent px-1 py-1 text-left text-xs font-medium transition-colors hover:bg-muted/40 hover:text-foreground">{translateDrawing(locale, 'meta.revisionHistory', { count: rows.length })}</CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-1 pt-1">
      <label className={FIELD}><span>{translateDrawing(locale, 'meta.revisionTable')}</span><Checkbox aria-label={t('drawWs.meta.ariaRevisionTable')} checked={!!settings.tables?.some(tb => tb.from === 'revisions')} onCheckedChange={checked => onChange(withTable(settings, 'revisions', checked))} /></label>
      {rows.map(r => {
        const loc = summaries.get(r.revision);
        return <div key={r.revision} style={{ display: 'flex', flexDirection: 'column', gap: 2, paddingBottom: 4, borderBottom: '1px solid var(--border)' }} aria-label={t('drawWs.meta.ariaRevisionRecord', { rev: r.revision })}>
          <div className={FIELD}>
            <span className="min-w-0 break-words" style={{ flex: '1 1 0%' }}>{r.revision}{r.eco ? ` · ECO ${r.eco}` : ''} · {r.date} · {r.description}{r.by ? ` · ${r.by}` : ''}</span>
            <Button variant="ghost" size="xs" aria-label={t('drawWs.meta.ariaRemoveRevision', { rev: r.revision })} onClick={() => { const { revisions: _r, ...rest } = settings; void _r; const keep = rows.filter(x => x !== r); onChange(keep.length ? { ...rest, revisions: keep } : rest); }}>{translateDrawing(locale, 'meta.remove')}</Button>
          </div>
          <div className="empty" aria-label={t('drawWs.meta.ariaLocationSummary', { rev: r.revision })}>
            {t('drawWs.meta.locationSummary', { sheets: loc?.sheets ?? '—', zones: loc?.zones ?? '—', count: loc?.markerCount ?? 0 })}
          </div>
          <label className={FIELD}><span>{translateDrawing(locale, 'meta.autoSheets')}</span><Checkbox aria-label={t('drawWs.meta.ariaAutoSheets', { rev: r.revision })} checked={r.autoSheets !== false}
            onCheckedChange={checked => updateRevision(r.revision, row => {
              const { autoSheets: _a, ...rest } = row; void _a;
              return checked ? rest : { ...rest, autoSheets: false };
            })} /></label>
          <label className={FIELD}><span>{translateDrawing(locale, 'meta.autoZones')}</span><Checkbox aria-label={t('drawWs.meta.ariaAutoZones', { rev: r.revision })} checked={r.autoZones !== false}
            onCheckedChange={checked => updateRevision(r.revision, row => {
              const { autoZones: _a, ...rest } = row; void _a;
              return checked ? rest : { ...rest, autoZones: false };
            })} /></label>
          <OverrideField
            label={translateDrawing(locale, 'meta.manualSheets')}
            ariaLabel={t('drawWs.meta.ariaManualSheets', { rev: r.revision })}
            resetAriaLabel={t('drawWs.meta.ariaResetSheets', { rev: r.revision })}
            value={r.manualSheets ?? ''}
            placeholder={loc?.autoSheetsText ?? t('drawWs.meta.auto')}
            canReset={r.manualSheets !== undefined || r.autoSheets === false}
            onCommit={value => updateRevision(r.revision, row => {
              const { manualSheets: _m, ...rest } = row; void _m;
              return value ? { ...rest, manualSheets: value } : rest;
            })}
            onReset={() => updateRevision(r.revision, row => {
              const { manualSheets: _m, autoSheets: _a, ...rest } = row; void _m; void _a;
              return rest;
            })}
          />
          <OverrideField
            label={translateDrawing(locale, 'meta.manualZones')}
            ariaLabel={t('drawWs.meta.ariaManualZones', { rev: r.revision })}
            resetAriaLabel={t('drawWs.meta.ariaResetZones', { rev: r.revision })}
            value={r.manualZones ?? ''}
            placeholder={loc?.autoZonesText ?? t('drawWs.meta.auto')}
            canReset={r.manualZones !== undefined || r.autoZones === false}
            onCommit={value => updateRevision(r.revision, row => {
              const { manualZones: _m, ...rest } = row; void _m;
              return value ? { ...rest, manualZones: value } : rest;
            })}
            onReset={() => updateRevision(r.revision, row => {
              const { manualZones: _m, autoZones: _a, ...rest } = row; void _m; void _a;
              return rest;
            })}
          />
        </div>;
      })}
      <div className="empty">{t('drawWs.meta.recordCurrentPrompt', { rev: settings.revision || t('drawWs.meta.setRevisionFirst') })}</div>
      <label className={FIELD}><span>{translateDrawing(locale, 'meta.date')}</span><Input className={CONTROL} type="date" aria-label={t('drawWs.meta.ariaRevDate')} value={date} onChange={e => setDate(e.target.value)} /></label>
      <label className={FIELD}><span>{translateDrawing(locale, 'meta.change')}</span><Input className={CONTROL} aria-label={t('drawWs.meta.ariaRevDesc')} maxLength={120} value={description} onChange={e => setDescription(e.target.value)} /></label>
      <label className={FIELD}><span>{translateDrawing(locale, 'meta.by')}</span><Input className={CONTROL} aria-label={t('drawWs.meta.ariaRevBy')} maxLength={60} value={by} onChange={e => setBy(e.target.value)} /></label>
      <label className={FIELD}><span>ECO</span><Input className={CONTROL} aria-label={t('drawWs.meta.ariaRevEco')} title={t('drawWs.meta.ecoTitle')} maxLength={20} value={eco} onChange={e => setEco(e.target.value)} /></label>
      <Button variant="ghost" aria-label={t('drawWs.meta.ariaRecordRevision')} disabled={!settings.revision || !description.trim() || !date || rows.some(r => r.revision === settings.revision) || rows.length >= 50} onClick={record}>{translateDrawing(locale, 'meta.recordRevision')}</Button>
      </CollapsibleContent>
    </Collapsible>
  </>;
}
