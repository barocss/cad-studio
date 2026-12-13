import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { Check, Copy } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { CONTROL, FIELD } from './panelStyles';
import { orderedInterference, type InterferenceOrder } from './interferenceOrder';
import { fmt, type StudioDoc } from '@barocss/cad-model/engine/doc';
import type { DisplayMesh } from '@barocss/cad-model/engine/mesh';
import type { BodyResult } from '@barocss/cad-model/engine/evaluate';
import type { Selection } from '@barocss/cad-model/app/commands';
import { measureItem, type measureBetween, type MeasurePick } from '@barocss/cad-model/app/measure';
import { bodyName, lookOf } from '@barocss/cad-model/app/bodies';
import { Button } from '@/components/ui/button';
import { ToolIconButton } from '@/components/ui/tool-button';
import { Icon } from './atoms';
import { measurePickHint, type MeasurePickFilter } from './measurePickHint';
import { measureQuantityText, quantityText } from './quantityText';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { measureSecondaryText, useMeasureSecondaryUnit } from './measureSecondaryUnits';
import {
  computeBoreCenterInfo,
  computeDihedralAngleInfo,
  computeWorldDeltas,
  copyMeasurementText,
  formatCopyableScalar,
} from './measurementPrecision';
import { measureAxesBasis } from '../app/measureProvenance';
import type { MeasureTarget } from '../app/measureTargets';
import type { InterferenceReport } from '../app/checkInterference';

function useCopyFeedback() {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (timerRef.current !== null && typeof window !== 'undefined') window.clearTimeout(timerRef.current);
  }, []);
  const copy = (key: string, value: string) => {
    void copyMeasurementText(value).then(ok => {
      if (!ok) return;
      setCopiedKey(key);
      if (typeof window !== 'undefined') {
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => setCopiedKey(current => (current === key ? null : current)), 1400);
      }
    });
  };
  return { copiedKey, copy };
}

function CopyMeasureButton({
  id,
  label,
  value,
  copiedKey,
  onCopy,
}: {
  id: string;
  label: string;
  value: string;
  copiedKey: string | null;
  onCopy(key: string, text: string): void;
}) {
  const copied = copiedKey === id;
  return (
    <ToolIconButton
      size="tiny"
      className="ml-1 shrink-0"
      aria-label={copied ? `Copied ${label}` : `Copy ${label} (${value})`}
      data-tip={copied ? `Copied ${value}` : `Copy ${value}`}
      data-measure-copy={id}
      data-measure-copy-value={value}
      data-measure-copied={copied ? 'true' : undefined}
      onClick={() => onCopy(id, value)}
    >
      {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
    </ToolIconButton>
  );
}

interface MeasurementInspectorProps { pickFilter: MeasurePickFilter; targets: MeasureTarget[]; items: ({ pick: MeasurePick; mesh: DisplayMesh } | null)[]; measured: ReturnType<typeof measureBetween> | null; approximateDistance?: boolean; onClose(): void; onPin?(): void; onSendToAi?(): void; onMeshCircle?(): void; canSaveDriven?: boolean; onSaveDriven?(name: string): { ok: true } | { error: string } }
export function MeasurementInspector({ pickFilter, targets, items, measured, approximateDistance, onClose, onPin, onSendToAi, onMeshCircle, canSaveDriven, onSaveDriven }: MeasurementInspectorProps) {
  const [drivenName, setDrivenName] = useState('');
  const [drivenError, setDrivenError] = useState<string | null>(null);
  const t = useStudioT();
  const secondary = useMeasureSecondaryUnit();
  const { copiedKey, copy } = useCopyFeedback();
  const extra = (value: number, dimension: 'length' | 'area' = 'length') => {
    const text = secondary.unit === 'inch' ? measureSecondaryText(value, dimension) : null;
    return text ? ` (${text})` : '';
  };
  const deltas = measured ? computeWorldDeltas(measured) : null;
  const boreCenter = measured ? computeBoreCenterInfo(items, measured) : null;
  const dihedral = measured ? computeDihedralAngleInfo(measured) : null;
  const submitDriven = () => {
    if (!onSaveDriven) return;
    const res = onSaveDriven(drivenName);
    if (!('ok' in res) || !res.ok) {
      setDrivenError('error' in res ? res.error : 'Invalid driven dimension');
      return;
    }
    setDrivenError(null);
    setDrivenName('');
  };
  return <aside className="card props" aria-label="Measurement" tabIndex={-1} aria-keyshortcuts="Alt+M">
        <div className="card-title">{t('inspector.measure')} <ToolIconButton size="tiny" aria-label="Done measuring" data-tip="Done measuring" data-tip-key="Esc" data-tip-focus="" onClick={onClose}><Icon name="close" small /></ToolIconButton></div>
        <div className="muted small">Alt+M · focus measurement details</div>
        {onMeshCircle && <Button onClick={onMeshCircle}>Reference circle (mesh)</Button>}
        <label className={FIELD}><span>Secondary units</span><NativeSelect className={CONTROL} aria-label="Measure secondary units" value={secondary.unit}
          onChange={event => secondary.set(event.target.value === 'inch' ? 'inch' : 'none')}
          onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); onClose(); } }}
          onKeyUp={event => event.stopPropagation()}>
          <option value="none">None</option><option value="inch">inch</option>
        </NativeSelect></label>
        {!secondary.persistent && <div className="empty" role="status" aria-label="Measure unit preference">Secondary units apply to this session only; browser storage is unavailable.</div>}
        {targets.map((target, k) => {
          const item = items[k], slot = k ? 'To' : 'From';
          if (!item) return <div key={k} className="measure-item empty" role="status">{slot} · {target.label} ({target.occurrence ? target.occurrence.id + '/' : ''}{target.body}) is unavailable. Select a new {slot} target. {measurePickHint(pickFilter, k ? 'to' : 'from')}</div>;
          const it = measureItem(item.mesh, item.pick);
          const slotKey = k ? 'to' : 'from';
          return <div key={k} className="measure-item">
          <div className="kv">{slot} <b>{it.label}</b></div>
          <div className="kv">Body <b>{target.label} ({target.occurrence ? target.occurrence.id + '/' : ''}{target.body})</b></div>
          {it.length !== undefined && (
            <div className="kv">Length <b>{measureQuantityText(it.length, 2)} mm{it.lengthBasis === 'display mesh' ? ' (mesh)' : ''}{extra(it.length)}</b><CopyMeasureButton id={`${slotKey}-length`} label={`${slot} length`} value={formatCopyableScalar(it.length, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
          )}
          {it.area !== undefined && (
            <div className="kv">Area <b>{measureQuantityText(it.area, 2)} mm²{it.areaBasis === 'display mesh' ? ' (mesh)' : ''}{extra(it.area, 'area')}</b><CopyMeasureButton id={`${slotKey}-area`} label={`${slot} area`} value={formatCopyableScalar(it.area, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
          )}
          {it.radius !== undefined && <>
            <div className="kv">Radius <b>{measureQuantityText(it.radius, 3)} mm{extra(it.radius)}</b><CopyMeasureButton id={`${slotKey}-radius`} label={`${slot} radius`} value={formatCopyableScalar(it.radius, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
            <div className="kv">Diameter <b>Ø {measureQuantityText(it.radius * 2, 3)} mm{extra(it.radius * 2)}</b><CopyMeasureButton id={`${slotKey}-diameter`} label={`${slot} diameter`} value={formatCopyableScalar(it.radius * 2, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
          </>}
        </div>; })}
        {measured && deltas && <>
          <div className="card-title mt-2.5">BETWEEN</div>
          <div className="kv">Distance <b>{measureQuantityText(measured.distance, 3)} mm{approximateDistance ? ' (mesh approximation)' : ''}{extra(measured.distance)}</b><CopyMeasureButton id="distance" label="distance" value={formatCopyableScalar(measured.distance, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
          <div className="kv">Min clearance <b>{measureQuantityText(measured.distance, 3)} mm{extra(measured.distance)}</b><CopyMeasureButton id="min-clearance" label="minimum clearance" value={formatCopyableScalar(measured.distance, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
          {boreCenter && (
            <div className="kv">
              {boreCenter.kind === 'bore-to-bore' ? 'Center-to-center' : 'Center-to-target'}{' '}
              <b>{measureQuantityText(boreCenter.centerDistance, 3)} mm{boreCenter.coaxial ? ' (coaxial)' : ''}{extra(boreCenter.centerDistance)}</b>
              <CopyMeasureButton id="center-to-center" label="center-to-center distance" value={formatCopyableScalar(boreCenter.centerDistance, 3)} copiedKey={copiedKey} onCopy={copy} />
            </div>
          )}
          {measured.normalDistance !== undefined && (
            <div className="kv">Normal distance <b>{measureQuantityText(measured.normalDistance, 3)} mm{extra(measured.normalDistance)}</b><CopyMeasureButton id="normal-distance" label="normal distance" value={formatCopyableScalar(measured.normalDistance, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
          )}
          {measured.angle !== undefined && (
            <div className="kv">Angle <b>{measureQuantityText(measured.angle, 2)}°</b><CopyMeasureButton id="angle" label="angle" value={formatCopyableScalar(measured.angle, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
          )}
          {dihedral && (
            <div className="kv">
              {dihedral.relation === 'parallel' ? 'Parallelism' : dihedral.relation === 'perpendicular' ? 'Dihedral' : 'Dihedral (obtuse)'}{' '}
              <b>{dihedral.relation === 'parallel' ? 'Parallel (0°)' : dihedral.relation === 'perpendicular' ? 'Perpendicular (90°)' : `${measureQuantityText(dihedral.supplement, 2)}°`}</b>
              {dihedral.relation === 'angled' && (
                <CopyMeasureButton id="dihedral-angle" label="dihedral angle" value={formatCopyableScalar(dihedral.supplement, 3)} copiedKey={copiedKey} onCopy={copy} />
              )}
            </div>
          )}
          {measured.axes && (
            <div className="kv" aria-label="Axes">Axes <b>{measured.axes.coaxial ? 'coaxial' : `${measureQuantityText(measured.axes.angle, 3)}° apart, ${measureQuantityText(measured.axes.offset, 3)} mm off${extra(measured.axes.offset)}`} <span className="muted">({measureAxesBasis})</span></b>{!measured.axes.coaxial && <CopyMeasureButton id="axes-offset" label="axis offset" value={formatCopyableScalar(measured.axes.offset, 3)} copiedKey={copiedKey} onCopy={copy} />}</div>
          )}
          <div className="kv">ΔX ΔY ΔZ <b>{[deltas.dx, deltas.dy, deltas.dz].map((d) => measureQuantityText(d, 2)).join(', ')} mm{secondary.unit === 'inch' && ` (${[deltas.dx, deltas.dy, deltas.dz].map((d) => measureSecondaryText(d) ?? 'unavailable').join(', ')})`}</b><CopyMeasureButton id="delta-xyz" label="ΔX ΔY ΔZ" value={`${formatCopyableScalar(deltas.dx, 3)}, ${formatCopyableScalar(deltas.dy, 3)}, ${formatCopyableScalar(deltas.dz, 3)}`} copiedKey={copiedKey} onCopy={copy} /></div>
          <div className="kv">ΔX <b>{measureQuantityText(deltas.dx, 3)} mm{extra(deltas.dx)}</b><CopyMeasureButton id="delta-x" label="ΔX" value={formatCopyableScalar(deltas.dx, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
          <div className="kv">ΔY <b>{measureQuantityText(deltas.dy, 3)} mm{extra(deltas.dy)}</b><CopyMeasureButton id="delta-y" label="ΔY" value={formatCopyableScalar(deltas.dy, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
          <div className="kv">ΔZ <b>{measureQuantityText(deltas.dz, 3)} mm{extra(deltas.dz)}</b><CopyMeasureButton id="delta-z" label="ΔZ" value={formatCopyableScalar(deltas.dz, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
        </>}
        {(onPin || (onSendToAi && (measured || items.some(Boolean)))) && (
          <div className="flex flex-wrap items-center gap-1 py-1">
            {onSendToAi && (measured || items.some(Boolean)) && (
              <Button size="sm" variant="secondary" data-measure-send-ai="true" onClick={onSendToAi}>
                <Icon name="chat" small />Send to AI
              </Button>
            )}
            {onPin && <Button size="sm" variant="ghost" data-measure-focus onClick={onPin}>Pin measurement</Button>}
          </div>
        )}
        {canSaveDriven && onSaveDriven && (
          <div className="flex flex-col gap-1 py-1">
            <div className="flex items-center gap-1">
              <Input
                className="min-w-0 flex-1 h-7 text-xs mono"
                aria-label="Driven dimension name"
                placeholder="Name as parameter (e.g. gap)"
                value={drivenName}
                onChange={e => { setDrivenError(null); setDrivenName(e.target.value); }}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submitDriven(); } e.stopPropagation(); }}
              />
              <Button size="sm" variant="secondary" type="button" onClick={submitDriven}>Save driven</Button>
            </div>
            {drivenError && <div className="warn small" role="status">{drivenError}</div>}
          </div>
        )}
        {!items.some(item => !item) && <div className="empty">{targets.length < 2 ? measurePickHint(pickFilter, targets.length ? 'to' : 'from') : 'Click again to start over.'}</div>}
      </aside>;
}

export function PinnedMeasurement({ distance, onClear, onSendToAi }: { distance: number | null; onClear(): void; onSendToAi?(): void }) {
  const { copiedKey, copy } = useCopyFeedback();
  return <aside className="card props" aria-label="Pinned measurement" tabIndex={-1} aria-keyshortcuts="Alt+M">
    <div className="card-title">PINNED MEASUREMENT <ToolIconButton size="tiny" data-measure-focus aria-label="Clear pinned measurement" onClick={onClear}><Icon name="close" small /></ToolIconButton></div>
    <div className="muted small">Alt+M · focus measurement details</div>
    {distance === null ? <div className="empty" role="status">Measurement unavailable.</div>
      : <>
          <div className="kv">Normal distance <b>{measureQuantityText(distance, 3)} mm</b><CopyMeasureButton id="pinned-normal" label="pinned normal distance" value={formatCopyableScalar(distance, 3)} copiedKey={copiedKey} onCopy={copy} /></div>
          {onSendToAi && (
            <Button size="sm" variant="secondary" data-measure-send-ai="true" onClick={onSendToAi}>
              <Icon name="chat" small />Send to AI
            </Button>
          )}
        </>}
  </aside>;
}

export type InterferenceResult = InterferenceReport | 'busy';
interface InterferenceInspectorProps { doc: StudioDoc; bodies: BodyResult[]; clashes: InterferenceResult; setClashes(value: null): void; setSelection: Dispatch<SetStateAction<Selection>> }
export function InterferenceInspector({ doc, bodies, clashes, setClashes, setSelection }: InterferenceInspectorProps) {
  return <aside className="card props" aria-label="Interference">
    <div className="card-title">INTERFERENCE <ToolIconButton size="tiny" aria-label="Close interference" onClick={() => setClashes(null)}><Icon name="close" small /></ToolIconButton></div>
    {clashes === 'busy' ? <div className="empty">Checking…</div>
      : <InterferenceResults doc={doc} bodies={bodies} clashes={clashes} setSelection={setSelection} />}
  </aside>;
}

/** Report display owns its transient ordering, not calculation or selection authority. */
function InterferenceResults({ doc, bodies, clashes, setSelection }: Omit<InterferenceInspectorProps, 'clashes' | 'setClashes'> & { clashes: InterferenceReport }) {
  const [state, setState] = useState<{ report: InterferenceReport; order: InterferenceOrder }>({ report: clashes, order: 'original' });
  const order = state.report === clashes ? state.order : 'original';
  if (state.report !== clashes) setState({ report: clashes, order: 'original' });
  const names = bodies.map(body => bodyName(doc, body));
  const label = (index: number, key: string) => {
    const name = names[index];
    return name === undefined ? key : names.indexOf(name) === names.lastIndexOf(name) ? name : `${name} (${key})`;
  };
  const pair = ({ a, b, volume }: { a: string; b: string; volume?: number }) => {
    const ia = bodies.findIndex(body => body.key === a), ib = bodies.findIndex(body => body.key === b);
    const volumeText = volume === undefined ? undefined : fmt(Math.round(volume * 10) / 10);
    return <button type="button" key={JSON.stringify([a, b])} className="ol clash" disabled={ia < 0 || ib < 0}
      onClick={() => setSelection({ faces: [], edges: [], bodies: [ia, ib] })}>
      <Icon name="warning" small />{label(ia, a)}{volume === undefined ? ' and ' : ' ∩ '}{label(ib, b)}
      {volume !== undefined && <span className="muted"> · {volumeText === '0' ? quantityText(volume) : volumeText} mm³</span>}
    </button>;
  };
  return <>
    <label className={FIELD}><span>Order</span><NativeSelect className={CONTROL} aria-label="Interference order" value={order}
      onChange={event => setState({ report: clashes, order: event.target.value as InterferenceOrder })}>
      <option value="original">Original order</option><option value="largest">Largest volume first</option><option value="smallest">Smallest volume first</option>
    </NativeSelect></label>
          <div aria-label="Interference check scope" className="empty">
            <div>{clashes.scope === 'all' ? 'All base bodies' : 'Selected base bodies'} · {clashes.checked.length} bodies · {clashes.pairs} {clashes.pairs === 1 ? 'pair' : 'pairs'}</div>
            <ul>{clashes.checked.map(key => {
              const index = bodies.findIndex(body => body.key === key);
              return <li key={key}>{label(index, key)}{index >= 0 && lookOf(doc, bodies[index]).hidden ? ' · hidden (included)' : ''}</li>;
            })}</ul>
            <div>Results belong to this check. Changing selection does not rerun it.</div>
            {clashes.scope === 'all' && <div>Select at least two bodies to check only that selection.</div>}
          </div>
          {!clashes.failures.length && !clashes.clashes.length && <div className="empty">No bodies overlap.</div>}
          {!!clashes.failures.length && <div className="empty">
            {clashes.failures.length === clashes.pairs ? 'Interference check failed.' : 'Interference check incomplete.'}
            {' '}{clashes.failures.length} {clashes.failures.length === 1 ? 'pair' : 'pairs'} could not be checked.
          </div>}
          {orderedInterference(clashes.clashes, order).map(pair)}
          {clashes.failures.map(failure => <div key={JSON.stringify([failure.a, failure.b])}>
            {pair(failure)}
            <div className="empty">{failure.error.detail || failure.error.hint || failure.error.title}</div>
          </div>)}
  </>;
}
