// The bearing rows (R12c.4, D158): the person's own catalogue rows — none is built in — loaded from a file, listed with
// their sizes and sources, removed (a row a bearing uses stays).
import { useEffect, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { editBearingRows } from '@barocss/cad-model/engine';
import { STARTER_BEARING_ROWS } from '../app/starterCatalogs';
import { getPartsSplitHeader } from '../features/parts/partsAndFramesI18n';
import { formatPartsError } from '../features/parts/partsErrorSanitizer';
import { loadStudioLocale, subscribeStudioLocale, t, type StudioLocale } from '../i18n/studioI18n';
import { useStudioLocale } from '../i18n/StudioLocaleContext';
import { Icon } from './atoms';
import { ROW } from './panelStyles';
import { Button } from '@/components/ui/button';
import { RowsEmpty } from './RowsEmpty';

export function BearingRows({ doc, onCommit, onError, locale: localeProp }: { doc: StudioDoc; onCommit(next: StudioDoc): void; onError(title: string, message: string): void; locale?: StudioLocale }) {
  const ctxLocale = useStudioLocale();
  const [savedLocale, setSavedLocale] = useState<StudioLocale>(() => loadStudioLocale());
  useEffect(() => subscribeStudioLocale(setSavedLocale), []);
  const locale = localeProp ?? (ctxLocale !== 'en' ? ctxLocale : savedLocale);
  const rows = doc.bearings?.rows ?? [];
  const apply = (add: unknown[], remove: string[] = []) => {
    const r = editBearingRows(doc, add, remove);
    if ('error' in r) {
      onError(t(locale, 'parts.rows.bearing.refusedTitle'), formatPartsError(r.error, locale).message);
      return;
    }
    onCommit(r.doc);
  };
  const addFile = async (file: File) => {
    try { const j = JSON.parse(await file.text()) as unknown; apply(Array.isArray(j) ? j : [j]); }
    catch (cause) { onError(t(locale, 'parts.rows.bearing.readErrorTitle'), formatPartsError(cause instanceof Error ? cause.message : String(cause), locale).message); }
  };
  return <section aria-label="Bearing rows">
    <div className="card-title" style={{ marginTop: 8 }}>{getPartsSplitHeader('bearingsAndPins', locale)}</div>
    {!rows.length && <RowsEmpty none={t(locale, 'parts.rows.bearing.emptyNone')} holds={t(locale, 'parts.rows.bearing.emptyHolds')} />}
    {rows.map(r => <div key={r.id} className={ROW} aria-label={`Bearing row ${r.id}`}>
      <span title={r.source ?? t(locale, 'parts.rows.bearing.estimateTooltip')}><b>{r.designation ?? r.id}</b> <span className="muted small">Ø{r.bore} × Ø{r.outside} × {r.width} · {r.source ?? t(locale, 'parts.rows.bearing.estimate')}</span></span>
      <Button variant="ghost" aria-label={`Remove bearing row ${r.id}`} title={t(locale, 'parts.rows.bearing.removeTitle')} onClick={() => apply([], [r.id])}><Icon name="delete" small /></Button>
    </div>)}
    <div className="flex flex-wrap gap-1">
      <Button variant="ghost" aria-label="Load sample bearings" title={t(locale, 'parts.rows.bearing.loadSampleTitle')} onClick={() => apply([...STARTER_BEARING_ROWS])}>{t(locale, 'parts.rows.bearing.loadSample')}</Button>
      <Button variant="ghost" asChild><label className="file-button">{t(locale, 'parts.rows.bearing.addFile')}<input type="file" accept="application/json,.json" aria-label="Bearing rows file" hidden onChange={ev => { const f = ev.currentTarget.files?.[0]; if (f) void addFile(f); ev.currentTarget.value = ''; }} /></label></Button>
    </div>
  </section>;
}
