// The BOM panel (O147, B1): the part's or assembly's bill of materials — its placed parts' lines and the bought
// elements' lines (S1: merged by kind, size and row over copies), the made elements below them — with each element
// line's bought/made choice (the `bought` override on every node the line merges, one undoable change) and the purchase
// list as CSV (the bought lines; with made parts on a tick). Its evaluations go through the engine worker. O16: its
// contents on shadcn's Table, Button and NativeSelect, the columns fixed at the dock's width and no item name wrapped —
// each cut short with its whole text as the title.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/engine/doc';
import type { EvalResult } from '@barocss/cad-model/engine/evaluate';
import { bomPanelData, purchaseCsv, setBought, type BomPanelData } from '@barocss/cad-model/bom/bom';
import { downloadBytes } from './files';
import { BomBriefNotes } from './BomBriefNotes';
import { Icon } from './atoms';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

import { ToolIconButton } from '@/components/ui/tool-button';
import { useStudioT } from '../i18n/StudioLocaleContext';
type Choice = 'bought' | 'made' | 'default';
const valueOf = (c: Choice) => c === 'bought' ? true : c === 'made' ? false : null;
const fmt = (x: number) => `${+x.toFixed(1)}`;

export { bomHasLinkedHousing } from './bomLinkedHousing';

/** Ensures an empty/cancelled BOM evaluation surfaces an error instead of leaving the working banner stuck (#659). */
export function resolveBomPanelOutcome(
  data: BomPanelData | null | undefined,
  fallbackError: string,
): { readonly data: BomPanelData | null; readonly error: string | null } {
  if (!data) return { data: null, error: fallbackError };
  return { data, error: null };
}

export function BomPanel({ doc, name, evaluate, onCommit, onError, onClose }: {
  doc: StudioDoc; name: string; evaluate(doc: StudioDoc): Promise<EvalResult | null>;
  onCommit(next: StudioDoc): void; onError(title: string, message: string): void; onClose(): void;
}) {
  const t = useStudioT();
  const key = useMemo(() => ({}), [doc, name]);
  const current = useRef<object | null>(null);
  useLayoutEffect(() => {
    current.current = key;
    return () => { current.current = null; };
  }, [key]);
  const callbacks = useRef({ evaluate, onError, t }); callbacks.current = { evaluate, onError, t };
  const [result, setResult] = useState<{ key: object; data: BomPanelData | null; error: string | null } | null>(null);
  const [withMade, setWithMade] = useState(false);
  // Only show and act on a result produced for the current document and name.
  const latest = result?.key === key ? result : null;
  const data = latest?.data ?? null, error = latest?.error ?? null;
  useEffect(() => {
    let live = true;
    bomPanelData(doc, callbacks.current.evaluate, name).then(resolved => {
      if (!live || current.current !== key) return;
      const outcome = resolveBomPanelOutcome(resolved, callbacks.current.t('bom.errTitle'));
      setResult({ key, ...outcome });
    }, error => {
      if (!live || current.current !== key) return;
      const message = error instanceof Error ? error.message : String(error);
      setResult({ key, data: null, error: message });
      callbacks.current.onError(callbacks.current.t('bom.errTitle'), message);
    });
    return () => { live = false; };
  }, [doc, name, key]);
  const formatBomItemName = (raw: string) => (/^b\d+$/.test(raw) ? (name || t('bom.basePart')) : raw);
  const why = (parts: readonly string[]) => (data?.view.elements ?? []).filter(e => parts.includes(`${e.part}:${e.item}`)).flatMap(e => e.why).filter((w, i, a) => a.indexOf(w) === i).join('; ');
  const parentName = (path: string) => data?.view.parts.find(p => p.id === path)?.name ?? path;
  const choose = (parts: readonly string[], c: Choice) => {
    if (data && current.current === key) onCommit(setBought(doc, parts, valueOf(c)));
  };
  const copies = (n: number) => n > 1 ? ` — applies to all ${n} copies` : '';
  const toggle = (parts: readonly string[], current: Choice, label: string) => (
    <NativeSelect aria-label={`Bought or made: ${label}`} value={current} title={`Bought or made${copies(parts.length)}; Default: by its kind`} onChange={e => choose(parts, e.currentTarget.value as Choice)}>
      <option value="bought">{t('bom.choice.bought')}</option><option value="made">{t('bom.choice.made')}</option><option value="default">{t('bom.choice.default')}</option></NativeSelect>);
  const csv = () => { if (data && current.current === key) downloadBytes(new TextEncoder().encode(purchaseCsv(data, withMade)), `${name} purchase list.csv`, 'text/csv'); };
  return <aside className="card props bom-panel min-w-0 max-w-full overflow-x-hidden" aria-label="BOM panel">
    <div className="card-title">{t('bom.title')} <ToolIconButton size="tiny" aria-label={t('bom.close')} onClick={onClose}><Icon name="close" small /></ToolIconButton></div>
    {!data && error === null && <div className="empty" role="status">{t('bom.working')}</div>}
    {error !== null && <div className="empty warn" role="alert">{t('bom.errorPrefix')}: {error}</div>}
    {!data && <div className="row-actions"><Button variant="ghost" aria-label={t('bom.exportPurchaseList')} disabled>{t('bom.exportPurchaseList')}</Button></div>}
    {data && <>
      <Table className="bom-table" aria-label="BOM lines">
        <colgroup><col className="w-6" /><col /><col className="w-10" /><col className="w-[11%]" /><col className="w-[22%]" /><col className="w-[5.25rem]" /></colgroup>
        <TableHeader><TableRow><TableHead>#</TableHead><TableHead>{t('bom.col.item')}</TableHead><TableHead>{t('bom.col.qty')}</TableHead><TableHead>{t('bom.col.row')}</TableHead><TableHead>{t('bom.col.source')}</TableHead><TableHead /></TableRow></TableHeader>
        <TableBody>{data.bom.lines.map((l, k) => {
          // (A plate — a gusset, an end cap — may be set bought too: a laser-cut plate ordered in, FRk1.)
          // (F9: a placed fastener is bought as a part of its own — no element to mark made; its estimate's reason from its part.)
          const fastener = l.kind === 'fastener', element = (l.kind !== undefined && !fastener) || !!l.plate;
          const w = fastener ? (data.view.parts.find(p => p.id === l.parts[0])?.fastener?.why ?? []).join('; ') : l.kind !== undefined ? why(l.parts) : '';
          const row = [l.row, l.catalogue].filter(Boolean).join(' · ') || '—';
          const displayItem = formatBomItemName(l.item);
          return <TableRow key={k} aria-label={`BOM line ${k + 1}`}>
            <TableCell className="mono">{k + 1}</TableCell>
            <TableCell title={[l.parent ? `${parentName(l.parent)} ›` : '', displayItem, l.size].filter(Boolean).join(' ')} style={l.level ? { paddingLeft: `${0.5 + 0.75 * l.level}rem` } : undefined}>{l.parent ? <span className="muted small" aria-label={`In ${parentName(l.parent)}`}>{parentName(l.parent)} › </span> : null}{displayItem}{l.assembly ? <span className="muted small" aria-label="Sub-assembly"> · {t('bom.assembly')}</span> : null}{l.lumps ? <span className="muted small" aria-label="Lumps"> · {t('bom.lumps', { count: l.lumps })}</span> : null}</TableCell>
            <TableCell className="mono">{l.qty}</TableCell>
            <TableCell title={row}>{row}</TableCell>
            <TableCell title={[l.source, w].filter(Boolean).join(' — ')}>{l.source}{l.source && l.estimate ? ' · ' : ''}{l.estimate ? <span className="warn">{t('bom.estimate')}</span> : (!l.source ? '—' : null)}</TableCell>
            <TableCell>{element ? toggle(l.parts, l.override ? 'bought' : 'default', l.item) : <span className="muted small">{fastener ? t('bom.boughtPart') : l.source ? t('bom.cataloguePart') : t('bom.made')}</span>}</TableCell>
          </TableRow>;
        })}</TableBody>
      </Table>
      {!!data.made.length && <>
        <div className="card-title" style={{ marginTop: 8 }}>{t('bom.madeElements')}</div>
        <Table className="bom-table" aria-label="Made elements">
          <colgroup><col /><col className="w-10" /><col className="w-[18%]" /><col className="w-[5.25rem]" /></colgroup>
          <TableBody>{data.made.map((m, k) => <TableRow key={k} aria-label={`Made element ${m.item}`}>
            <TableCell title={m.item}>{m.item}</TableCell><TableCell className="mono">{m.qty}</TableCell><TableCell title={m.row ?? ''}>{m.row ?? '—'}</TableCell>
            <TableCell>{toggle(m.parts, m.override ? 'made' : 'default', m.item)}</TableCell></TableRow>)}</TableBody>
        </Table>
      </>}
      <BomBriefNotes doc={doc} data={data} name={name} isCurrent={() => current.current === key} onError={onError} />
      <div className="muted small" aria-label="BOM totals">{t('bom.totals', { parts: data.bom.totalQty, elements: data.bom.elementQty ?? 0, mass: fmt(data.bom.totalMass) })}</div>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-1.5 whitespace-nowrap"><input type="checkbox" className="size-3.5 accent-[var(--accent)]" aria-label="Purchase list with made parts" checked={withMade} onChange={e => setWithMade(e.currentTarget.checked)} /><span>{t('bom.withMadeParts')}</span></label>
        <Button variant="ghost" aria-label={t('bom.exportPurchaseList')} onClick={csv}>{t('bom.exportPurchaseList')}</Button>
      </div>
    </>}
  </aside>;
}
