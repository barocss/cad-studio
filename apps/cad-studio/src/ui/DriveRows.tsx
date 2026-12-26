// The drive rows (R12c.6b, D161): the person's own chains, belts (timing, V, flat) and couplings — none is built in —
// loaded from a file, listed with their sizes and sources, removed (a row a feature uses stays).
import { useEffect, useState } from 'react';
import type { DriveRow } from '@barocss/cad';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { editDriveRows } from '@barocss/cad-model/engine';
import { STARTER_DRIVE_ROWS } from '../app/starterCatalogs';
import { getPartsSplitHeader } from '../features/parts/partsAndFramesI18n';
import { formatPartsError } from '../features/parts/partsErrorSanitizer';
import { loadStudioLocale, subscribeStudioLocale, t, type StudioLocale } from '../i18n/studioI18n';
import { useStudioLocale } from '../i18n/StudioLocaleContext';
import { Icon } from './atoms';
import { ROW } from './panelStyles';
import { Button } from '@/components/ui/button';
import { RowsEmpty } from './RowsEmpty';

const sizes = (r: DriveRow) => r.kind === 'chain' ? `chain p ${r.pitch}, roller Ø${r.rollerDiameter}` : r.kind === 'timing-belt' ? `timing p ${r.pitch}, u ${r.pitchLineOffset}` : r.kind === 'v-belt' ? `V ${r.angle}°, datum width ${r.datumWidth}` : r.kind === 'flat-belt' ? `flat ${r.width} × ${r.thickness}` : `coupling Ø${r.outside} × ${r.length}, bores Ø${r.bore[0]}/Ø${r.bore[1]}`;

export function DriveRows({ doc, onCommit, onError, locale: localeProp }: { doc: StudioDoc; onCommit(next: StudioDoc): void; onError(title: string, message: string): void; locale?: StudioLocale }) {
  const ctxLocale = useStudioLocale();
  const [savedLocale, setSavedLocale] = useState<StudioLocale>(() => loadStudioLocale());
  useEffect(() => subscribeStudioLocale(setSavedLocale), []);
  const locale = localeProp ?? (ctxLocale !== 'en' ? ctxLocale : savedLocale);
  const rows = doc.drives?.rows ?? [];
  const apply = (add: unknown[], remove: string[] = []) => {
    const r = editDriveRows(doc, add, remove);
    if ('error' in r) {
      onError(t(locale, 'parts.rows.drive.refusedTitle'), formatPartsError(r.error, locale).message);
      return;
    }
    onCommit(r.doc);
  };
  const addFile = async (file: File) => {
    try { const j = JSON.parse(await file.text()) as unknown; apply(Array.isArray(j) ? j : [j]); }
    catch (cause) { onError(t(locale, 'parts.rows.drive.readErrorTitle'), formatPartsError(cause instanceof Error ? cause.message : String(cause), locale).message); }
  };
  return <section aria-label="Drive rows">
    <div className="card-title" style={{ marginTop: 8 }}>{getPartsSplitHeader('drives', locale)}</div>
    {!rows.length && <RowsEmpty none={t(locale, 'parts.rows.drive.emptyNone')} holds={t(locale, 'parts.rows.drive.emptyHolds')} />}
    {rows.map(r => <div key={r.id} className={ROW} aria-label={`Drive row ${r.id}`}>
      <span title={r.source ?? t(locale, 'parts.rows.drive.estimateTooltip')}><b>{r.id}</b> <span className="muted small">{sizes(r)} · {r.source ?? t(locale, 'parts.rows.drive.estimate')}</span></span>
      <Button variant="ghost" aria-label={`Remove drive row ${r.id}`} title={t(locale, 'parts.rows.drive.removeTitle')} onClick={() => apply([], [r.id])}><Icon name="delete" small /></Button>
    </div>)}
    <div className="flex flex-wrap gap-1">
      <Button variant="ghost" aria-label="Load sample drives" title={t(locale, 'parts.rows.drive.loadSampleTitle')} onClick={() => apply([...STARTER_DRIVE_ROWS])}>{t(locale, 'parts.rows.drive.loadSample')}</Button>
      <Button variant="ghost" asChild><label className="file-button">{t(locale, 'parts.rows.drive.addFile')}<input type="file" accept="application/json,.json" aria-label="Drive rows file" hidden onChange={ev => { const f = ev.currentTarget.files?.[0]; if (f) void addFile(f); ev.currentTarget.value = ''; }} /></label></Button>
    </div>
  </section>;
}
