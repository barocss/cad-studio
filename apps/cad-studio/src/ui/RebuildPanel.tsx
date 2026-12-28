// The Rebuild panel (O10 step C): what the current evaluation of the part cost — each feature built again, reused or an
// input (a sketch), its own wall time and kernel calls, the slowest marked; the mates that cannot be met and their
// loops; and each body's draws in the frames now shown, by its key (the GPU lane's tally, this renderer's only).
// Read only: it changes neither geometry nor history. O16: its contents on shadcn's Table and Button, the columns fixed
// at the dock's width (cells truncate, their full text in the title).
import { useEffect, useMemo, useState, type RefObject } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { EvalResult } from '@barocss/cad-model/engine';
import type { Problem } from '@barocss/cad-model/assembly';
import { rebuildReport, type RebuildFeature } from '@barocss/cad-model/team/rebuild';
import type { DisplayMode } from '../viewport/renderer';
import type { FrameCost } from '../viewport/frameCost';
import type { ViewportHandle } from '../viewport/Viewport';
import { createValueStore, useStoreValue, type ValueStore } from '../state/valueStore';
import { Icon } from './atoms';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

import { ToolIconButton } from '@/components/ui/tool-button';
import { useStudioT } from '../i18n/StudioLocaleContext';
/** The last evaluation of the part, as App sets it (a store, so an evaluation renders only this panel). */
export type RebuildStore = ValueStore<{ doc: StudioDoc; result: EvalResult } | null>;
export const rebuildStoreOf = (): RebuildStore => createValueStore<{ doc: StudioDoc; result: EvalResult } | null>(null);
/** How often the frame costs are read while the panel is open (never per frame). */
const POLL_MS = 500;

const ms = (x: number) => x >= 10 ? x.toFixed(0) : x >= 1 ? x.toFixed(1) : x.toFixed(2);
const CALLS: readonly [keyof RebuildFeature['calls'], string][] = [['booleans', 'Boolean'], ['planarBooleans', 'planar Boolean'], ['tessellations', 'tessellation'], ['sweeps', 'sweep'], ['shells', 'shell'], ['finishes', 'finish']];
function callsText(c: RebuildFeature['calls']): string {
  const parts: string[] = [];
  for (const [k, label] of CALLS) if (c[k]) parts.push(`${c[k]} ${label}${c[k] === 1 ? '' : 's'}`);
  return parts.join(', ') || '—';
}

/** What a frame cost shows, without its frame number and time (which change every frame): read again only when it differs. */
const costKey = (c: FrameCost | null) => c ? JSON.stringify([c.renderer, c.mode, c.bodies, c.scene]) : '';

export function RebuildPanel({ store, evaluated, busy, problems, mode, viewport, onClose }: {
  store: RebuildStore; evaluated: StudioDoc; busy: boolean; problems: readonly Problem[]; mode: DisplayMode; viewport: RefObject<ViewportHandle | null>; onClose(): void;
}) {
  const t = useStudioT();
  const last = useStoreValue(store);
  const current = last?.doc === evaluated ? last : null;
  const report = useMemo(() => current && rebuildReport(current.doc, current.result, { problems }), [current, problems]);
  const status = current?.result.ok === false ? t('rebuild.statusFailed')
    : busy ? t('rebuild.statusEvaluating')
    : current ? t('rebuild.statusNoProfile')
    : t('rebuild.statusNoReport');
  // (The frames' tally runs while the panel is open, read every POLL_MS and shown again only when its counts change.)
  const [cost, setCost] = useState<FrameCost | null>(null);
  useEffect(() => {
    viewport.current?.trackFrameCost(true);
    const read = () => { const next = viewport.current?.frameCosts()[mode] ?? null; setCost(prev => costKey(prev) === costKey(next) ? prev : next); };
    const timer = setInterval(read, POLL_MS);
    return () => { clearInterval(timer); viewport.current?.trackFrameCost(false); };
  }, [viewport, mode]);
  return <aside className="card props bom-panel" aria-label={t('rebuild.panelAria')}>
    <div className="card-title">{t('rebuild.title')} <ToolIconButton size="tiny" aria-label={t('rebuild.closeAria')} onClick={onClose}><Icon name="close" small /></ToolIconButton></div>
    {!report && <div className="empty" role="status">{status}</div>}
    {report && <>
      <div className="muted small" aria-label={t('rebuild.totalsAria')}>
        Evaluation {report.evaluation} ({report.basis}), revision <span className="mono">{report.revision}</span> · {report.built} built in {ms(report.builtTime * 1000)} ms · {report.reused} reused · {ms(report.evaluationTime * 1000)} ms in all
      </div>
      <Table className="bom-table" aria-label={t('rebuild.featuresAria')}>
        <colgroup><col /><col className="w-12" /><col className="w-12" /><col className="w-[28%]" /></colgroup>
        <TableHeader><TableRow><TableHead>{t('rebuild.col.feature')}</TableHead><TableHead>{t('rebuild.col.state')}</TableHead><TableHead>{t('rebuild.col.ms')}</TableHead><TableHead>{t('rebuild.col.kernelCalls')}</TableHead></TableRow></TableHeader>
        <TableBody>{report.features.map(f => <TableRow key={f.id} aria-label={`Rebuild ${f.id}`} data-rebuild-state={f.state} data-slowest={f.id === report.slowest || undefined}>
          <TableCell title={f.id}>{f.label}{f.id === report.slowest ? <span className="warn small">{t('rebuild.slowest')}</span> : null}</TableCell>
          <TableCell>{f.state}</TableCell><TableCell className="mono">{ms(f.wallTime * 1000)}</TableCell><TableCell title={callsText(f.calls)}>{callsText(f.calls)}</TableCell>
        </TableRow>)}</TableBody>
      </Table>
      <div className="card-title" style={{ marginTop: 8 }}>{t('rebuild.matesTitle')}</div>
      {!report.mates.length && <div className="muted small" aria-label={t('rebuild.matesAria')}>{evaluated.mates?.length ? t('rebuild.matesAllMet') : t('rebuild.matesNone')}</div>}
      {!!report.mates.length && <ul className="small" aria-label={t('rebuild.matesAria')}>{report.mates.map(p => <li key={p.mate}><span className="mono">{p.mate}</span>: {p.reason}</li>)}</ul>}
      {report.loops.map((l, k) => <div key={k} className="warn small" aria-label={`Rebuild loop ${k + 1}`}>Loop: {l.parts.join(' → ')} ({l.mates.join(', ')})</div>)}
      <div className="card-title" style={{ marginTop: 8 }}>{t('rebuild.frameCostsTitle')} <Button variant="ghost" size="xs" aria-label={t('rebuild.refreshFrameCostsAria')} onClick={() => setCost(viewport.current?.frameCosts()[mode] ?? null)}><Icon name="refresh" small /></Button></div>
      {!cost && <div className="muted small" role="status">{t('rebuild.noFrameYet', { mode })}</div>}
      {cost && <>
        <div className="muted small" aria-label={t('rebuild.frameCostTotalsAria')}>{cost.renderer}, {cost.mode}: frame {cost.frame}, {ms(cost.cpuTime)} ms CPU to record and submit{cost.mode === 'wireframe' ? '; surface triangles are drawn for depth only' : ''}</div>
        <Table className="bom-table" aria-label={t('rebuild.frameCostsAria')}>
          <colgroup><col /><col className="w-14" /><col className="w-[4.5rem]" /><col className="w-12" /><col className="w-14" /></colgroup>
          <TableHeader><TableRow><TableHead>{t('rebuild.col.body')}</TableHead><TableHead>{t('rebuild.col.draws')}</TableHead><TableHead>{t('rebuild.col.triangles')}</TableHead><TableHead>{t('rebuild.col.lines')}</TableHead><TableHead>{t('rebuild.col.share')}</TableHead></TableRow></TableHeader>
          <TableBody>{cost.bodies.map(b => <TableRow key={b.key} aria-label={`Frame cost ${b.key}`}>
            <TableCell className="mono" title={b.key}>{b.key}</TableCell><TableCell className="mono">{b.draws}</TableCell><TableCell className="mono">{b.triangles}</TableCell><TableCell className="mono">{b.lines}</TableCell><TableCell className="mono">{(100 * b.share).toFixed(1)} %</TableCell>
          </TableRow>)}</TableBody>
        </Table>
      </>}
      <div className="muted small" aria-label={t('rebuild.limitsAria')}>{report.limits}{t('rebuild.limitsNote')}</div>
    </>}
  </aside>;
}
