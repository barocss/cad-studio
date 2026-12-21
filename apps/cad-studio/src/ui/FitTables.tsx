// The fit tables (R12c.2, D155): the person's own rows of tolerance limits — none is built in (the owner: "끼워맞춤 표는
// 사용자가 불러오고") — loaded from a file, listed with their classes and sources, removed; and the faces given classes
// and the pairs declared (Fit class, Fit pair).
import type { StudioDoc } from '@barocss/cad-model/doc';
import { editFitTables } from '@barocss/cad-model/engine/fits';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { Icon } from './atoms';
import { ROW } from './panelStyles';
import { Button } from '@/components/ui/button';
import { RowsEmpty } from './RowsEmpty';

export const SAMPLE_ESTIMATE_FIT_TABLE = Object.freeze({
  id: 'sample-fits-estimate',
  rows: [
    { class: 'H7', over: 0, upTo: 6, upper: 0.012, lower: 0, estimate: true },
    { class: 'H7', over: 6, upTo: 10, upper: 0.015, lower: 0, estimate: true },
    { class: 'H7', over: 10, upTo: 18, upper: 0.018, lower: 0, estimate: true },
    { class: 'H7', over: 18, upTo: 30, upper: 0.021, lower: 0, estimate: true },
    { class: 'H7', over: 30, upTo: 50, upper: 0.025, lower: 0, estimate: true },
    { class: 'H7', over: 50, upTo: 120, upper: 0.035, lower: 0, estimate: true },
    { class: 'H8', over: 0, upTo: 6, upper: 0.018, lower: 0, estimate: true },
    { class: 'H8', over: 6, upTo: 18, upper: 0.027, lower: 0, estimate: true },
    { class: 'H8', over: 18, upTo: 50, upper: 0.039, lower: 0, estimate: true },
    { class: 'H8', over: 50, upTo: 120, upper: 0.054, lower: 0, estimate: true },
    { class: 'g6', over: 0, upTo: 6, upper: -0.004, lower: -0.012, estimate: true },
    { class: 'g6', over: 6, upTo: 10, upper: -0.005, lower: -0.014, estimate: true },
    { class: 'g6', over: 10, upTo: 18, upper: -0.006, lower: -0.017, estimate: true },
    { class: 'g6', over: 18, upTo: 30, upper: -0.007, lower: -0.020, estimate: true },
    { class: 'g6', over: 30, upTo: 50, upper: -0.009, lower: -0.025, estimate: true },
    { class: 'g6', over: 50, upTo: 120, upper: -0.012, lower: -0.034, estimate: true },
    { class: 'h6', over: 0, upTo: 6, upper: 0, lower: -0.008, estimate: true },
    { class: 'h6', over: 6, upTo: 10, upper: 0, lower: -0.009, estimate: true },
    { class: 'h6', over: 10, upTo: 18, upper: 0, lower: -0.011, estimate: true },
    { class: 'h6', over: 18, upTo: 30, upper: 0, lower: -0.013, estimate: true },
    { class: 'h6', over: 30, upTo: 50, upper: 0, lower: -0.016, estimate: true },
    { class: 'h6', over: 50, upTo: 120, upper: 0, lower: -0.022, estimate: true },
    { class: 'k6', over: 0, upTo: 18, upper: 0.012, lower: 0.001, estimate: true },
    { class: 'k6', over: 18, upTo: 50, upper: 0.018, lower: 0.002, estimate: true },
    { class: 'k6', over: 50, upTo: 120, upper: 0.025, lower: 0.003, estimate: true },
    { class: 'p6', over: 0, upTo: 18, upper: 0.029, lower: 0.018, estimate: true },
    { class: 'p6', over: 18, upTo: 50, upper: 0.042, lower: 0.026, estimate: true },
    { class: 'p6', over: 50, upTo: 120, upper: 0.059, lower: 0.037, estimate: true },
  ],
});

export function FitTables({ doc, onCommit, onError }: { doc: StudioDoc; onCommit(next: StudioDoc): void; onError(title: string, message: string): void }) {
  const t = useStudioT();
  const tables = doc.fits?.tables ?? [], faces = doc.fits?.faces ?? [], pairs = doc.fits?.pairs ?? [];
  const apply = (add: unknown[], remove: string[] = []) => { const r = editFitTables(doc, add, remove); if ('error' in r) { onError(t('fits.errRefused'), r.error); return; } onCommit(r.doc); };
  const addFile = async (file: File) => {
    try { const j = JSON.parse(await file.text()) as unknown; apply(Array.isArray(j) ? j : [j]); }
    catch (cause) { onError(t('fits.errRead'), cause instanceof Error ? cause.message : String(cause)); }
  };
  const hasSample = tables.some(tbl => tbl.id === SAMPLE_ESTIMATE_FIT_TABLE.id);
  return <section aria-label="Fit tables">
    <div className="card-title" style={{ marginTop: 8 }}>{t('fits.title')}</div>
    {!tables.length && <RowsEmpty none={t('fits.none')} holds={t('fits.holds')} after={t('fits.after')} />}
    {!!tables.length && <div className="muted small" aria-label="Fit table priority">{t('fits.priorityNote')}</div>}
    {tables.map(tbl => {
      const classes = [...new Set(tbl.rows.map(r => r.class))], estimates = tbl.rows.filter(r => r.estimate).length;
      return <div key={tbl.id} className={ROW} aria-label={`Fit table ${tbl.id}`}>
        <span title={(tbl.sources ?? []).map(s => `${s.label}${s.url ? ` (${s.url})` : ''}`).join('\n') || 'estimates'}><b>{tbl.id}</b> <span className="muted small">{tbl.rows.length} · {classes.join(' ')}{estimates ? ` · ${t('library.estimates', { count: estimates })}` : ''}</span></span>
        <Button variant="ghost" aria-label={`Remove fit table ${tbl.id}`} title="Remove the table" onClick={() => apply([], [tbl.id])}><Icon name="delete" small /></Button>
      </div>;
    })}
    {!!faces.length && <div className="muted small" aria-label="Fit classes">{faces.map(f => `${f.face} ${f.class}`).join(' · ')}{pairs.length ? ` — ${pairs.length}` : ''}</div>}
    <div className="flex flex-wrap gap-1">
      {!hasSample && (
        <Button
          type="button"
          variant="secondary"
          size="xs"
          data-load-sample-fit-table="true"
          aria-label="Load sample fit table"
          onClick={() => apply([{ ...SAMPLE_ESTIMATE_FIT_TABLE, rows: SAMPLE_ESTIMATE_FIT_TABLE.rows.map(r => ({ ...r })) }])}
        >
          {t('fits.loadSample')}
        </Button>
      )}
      <Button variant="ghost" asChild><label className="file-button">{t('fits.addFile')}<input type="file" accept="application/json,.json" aria-label="Fit table file" hidden onChange={ev => { const f = ev.currentTarget.files?.[0]; if (f) void addFile(f); ev.currentTarget.value = ''; }} /></label></Button>
    </div>
  </section>;
}
