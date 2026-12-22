// DR-5 + D2022: title-block fields, explicit person-entered revision records, and live sheet/zone summary overrides.
import { useState } from 'react';
import { TITLE_FIELDS, checkDrawingMetadata } from '@barocss/cad-model/drawing/metadata';
import { type DrawingRevision, type DrawingTitleBlock } from '@barocss/cad-model/drawing';
import { revisionLocationSummaryMap } from '@barocss/cad-model/drawing/revisionMarkers';
import type { DrawingSettings } from '@barocss/cad-model/drawing';
import { today } from '../useDrawingSheet';
import { formatMassGrams } from './projectionSheetBridge';
import { CONTROL, FIELD, TICK, withTable } from './sheetShared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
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
  set(value: string): void;
}

function MetadataField({ label, ariaLabel, value, set }: MetadataFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  return <label className={FIELD}><span>{label}</span><Input className={CONTROL} aria-label={ariaLabel ?? label} maxLength={120} value={draft ?? value}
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

export function DrawingMetadata({ settings, wholeSettings = settings, massGrams, onChange, onRefused }: DrawingMetadataProps) {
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
    <label className={FIELD}><span>{translateDrawing(locale, 'meta.titleBlock')}</span><NativeSelect className={CONTROL} aria-label="Title block template" value={block.template} onChange={e => setBlock({ ...block, template: e.target.value as DrawingTitleBlock['template'] })}>
      <option value="basic">{translateDrawing(locale, 'meta.templateBasic')}</option><option value="extended">{translateDrawing(locale, 'meta.templateExtended')}</option>
    </NativeSelect></label>
    <div
      data-title-block-inline-fields
      className="flex flex-col gap-1 rounded-md border border-border/60 bg-background/40 p-2"
    >
      <div className="flex items-center justify-between gap-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
        <span>{translateDrawing(locale, 'meta.titleBlockFields')}</span>
        {massDisplay && <span className="mono font-medium normal-case text-foreground/80" data-title-block-mass>{translateDrawing(locale, 'meta.massPrefix')} {massDisplay}</span>}
      </div>
      {inlineFields.map(([key, label]) => (
        <MetadataField key={key} label={fieldLabel(key, label)} ariaLabel={label} value={block[key] ?? ''} set={value => commitField(key, value)} />
      ))}
      <details aria-label="Title block fields">
        <summary className="text-[11px] text-muted-foreground">{translateDrawing(locale, 'meta.moreFields')}</summary>
        <div className="mt-1 flex flex-col gap-1">
          {extraFields.map(([key, label]) => (
            <MetadataField key={key} label={fieldLabel(key, label)} ariaLabel={label} value={block[key] ?? ''} set={value => commitField(key, value)} />
          ))}
        </div>
      </details>
    </div>
    <details aria-label="Revision history"><summary>{translateDrawing(locale, 'meta.revisionHistory', { count: rows.length })}</summary>
      <label className={FIELD}><span>{translateDrawing(locale, 'meta.revisionTable')}</span><input className={TICK} type="checkbox" aria-label="Revision table" checked={!!settings.tables?.some(t => t.from === 'revisions')} onChange={e => onChange(withTable(settings, 'revisions', e.target.checked))} /></label>
      {rows.map(r => {
        const loc = summaries.get(r.revision);
        return <div key={r.revision} style={{ display: 'flex', flexDirection: 'column', gap: 2, paddingBottom: 4, borderBottom: '1px solid var(--border)' }} aria-label={`Revision record ${r.revision}`}>
          <div className={FIELD}>
            <span className="min-w-0 break-words" style={{ flex: '1 1 0%' }}>{r.revision}{r.eco ? ` · ECO ${r.eco}` : ''} · {r.date} · {r.description}{r.by ? ` · ${r.by}` : ''}</span>
            <Button variant="ghost" size="xs" aria-label={`Remove revision record ${r.revision}`} onClick={() => { const { revisions: _r, ...rest } = settings; void _r; const keep = rows.filter(x => x !== r); onChange(keep.length ? { ...rest, revisions: keep } : rest); }}>{translateDrawing(locale, 'meta.remove')}</Button>
          </div>
          <div className="empty" aria-label={`Revision ${r.revision} location summary`}>
            Sheets: {loc?.sheets ?? '—'} · Zones: {loc?.zones ?? '—'} ({loc?.markerCount ?? 0} marker{(loc?.markerCount ?? 0) === 1 ? '' : 's'})
          </div>
          <label className={FIELD}><span>{translateDrawing(locale, 'meta.autoSheets')}</span><input className={TICK} type="checkbox" aria-label={`Auto sheets ${r.revision}`} checked={r.autoSheets !== false}
            onChange={e => updateRevision(r.revision, row => {
              const { autoSheets: _a, ...rest } = row; void _a;
              return e.target.checked ? rest : { ...rest, autoSheets: false };
            })} /></label>
          <label className={FIELD}><span>{translateDrawing(locale, 'meta.autoZones')}</span><input className={TICK} type="checkbox" aria-label={`Auto zones ${r.revision}`} checked={r.autoZones !== false}
            onChange={e => updateRevision(r.revision, row => {
              const { autoZones: _a, ...rest } = row; void _a;
              return e.target.checked ? rest : { ...rest, autoZones: false };
            })} /></label>
          <OverrideField
            label={translateDrawing(locale, 'meta.manualSheets')}
            ariaLabel={`Manual sheets ${r.revision}`}
            resetAriaLabel={`Reset sheets ${r.revision}`}
            value={r.manualSheets ?? ''}
            placeholder={loc?.autoSheetsText ?? 'Auto'}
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
            ariaLabel={`Manual zones ${r.revision}`}
            resetAriaLabel={`Reset zones ${r.revision}`}
            value={r.manualZones ?? ''}
            placeholder={loc?.autoZonesText ?? 'Auto'}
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
      <div className="empty">Record the current revision: {settings.revision || 'set Revision first'}.</div>
      <label className={FIELD}><span>{translateDrawing(locale, 'meta.date')}</span><Input className={CONTROL} type="date" aria-label="Revision date" value={date} onChange={e => setDate(e.target.value)} /></label>
      <label className={FIELD}><span>{translateDrawing(locale, 'meta.change')}</span><Input className={CONTROL} aria-label="Revision description" maxLength={120} value={description} onChange={e => setDescription(e.target.value)} /></label>
      <label className={FIELD}><span>{translateDrawing(locale, 'meta.by')}</span><Input className={CONTROL} aria-label="Revision by" maxLength={60} value={by} onChange={e => setBy(e.target.value)} /></label>
      <label className={FIELD}><span>ECO</span><Input className={CONTROL} aria-label="Revision ECO" title="Optional engineering change order identifier, up to 20 characters. This records a reference, not approval." maxLength={20} value={eco} onChange={e => setEco(e.target.value)} /></label>
      <Button variant="ghost" aria-label="Record revision" disabled={!settings.revision || !description.trim() || !date || rows.some(r => r.revision === settings.revision) || rows.length >= 50} onClick={record}>{translateDrawing(locale, 'meta.recordRevision')}</Button>
    </details>
  </>;
}
