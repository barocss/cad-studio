// The O-ring rows (R12c.5, D159): the person's own rings — none is built in — loaded from a file, listed with
// their sizes and sources, removed (a row a gland uses stays).
import type { StudioDoc } from '@barocss/cad-model/doc';
import { editORingRows } from '@barocss/cad-model/engine';
import { STARTER_ORING_ROWS } from '../app/starterCatalogs';
import { formatOringKernelError } from '../features/plastic/oringAndHudPolish';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { Icon } from './atoms';
import { ROW } from './panelStyles';
import { Button } from '@/components/ui/button';
import { RowsEmpty } from './RowsEmpty';

export function ORingRows({ doc, onCommit, onError }: { doc: StudioDoc; onCommit(next: StudioDoc): void; onError(title: string, message: string): void }) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const rows = doc.orings?.rows ?? [];
  const apply = (add: unknown[], remove: string[] = []) => { const r = editORingRows(doc, add, remove); if ('error' in r) { onError(t('plastic.oring.rowRefusedTitle'), formatOringKernelError(r.error, locale)); return; } onCommit(r.doc); };
  const addFile = async (file: File) => {
    try { const j = JSON.parse(await file.text()) as unknown; apply(Array.isArray(j) ? j : [j]); }
    catch (cause) { onError(t('plastic.oring.readErrorTitle'), formatOringKernelError(cause instanceof Error ? cause.message : String(cause), locale)); }
  };
  return <section aria-label={t('parts.rows.oring.aria')}>
    <div className="card-title" style={{ marginTop: 8 }}>{t('parts.header.orings')}</div>
    {!rows.length && <RowsEmpty none={t('parts.rows.oring.emptyNone')} holds={t('parts.rows.oring.emptyHolds')} />}
    {rows.map(r => <div key={r.id} className={ROW} aria-label={`O-ring row ${r.id}`}>
      <span title={r.source ?? t('parts.rows.oring.estimateTooltip')}><b>{r.dash ?? r.id}</b> <span className="muted small">ID {r.insideDiameter} × CS {r.crossSection} · {r.source ?? t('parts.rows.oring.estimate')}</span></span>
      <Button variant="ghost" aria-label={`Remove O-ring row ${r.id}`} title={t('parts.rows.oring.removeTitle')} onClick={() => apply([], [r.id])}><Icon name="delete" small /></Button>
    </div>)}
    <div className="flex flex-wrap gap-1">
      <Button variant="ghost" aria-label={t('parts.rows.oring.loadSample')} title={t('parts.rows.oring.loadSampleTitle')} onClick={() => apply([...STARTER_ORING_ROWS])}>{t('parts.rows.oring.loadSample')}</Button>
      <Button variant="ghost" asChild><label className="file-button">{t('parts.rows.oring.addFile')}<input type="file" accept="application/json,.json" aria-label={t('parts.rows.oring.fileAria')} hidden onChange={ev => { const f = ev.currentTarget.files?.[0]; if (f) void addFile(f); ev.currentTarget.value = ''; }} /></label></Button>
    </div>
  </section>;
}
