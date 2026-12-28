import { useEffect, useState, type ReactNode } from 'react';
import { Slider } from '@/components/ui/slider';
import type { PartInstance } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { boundsOf } from '@barocss/cad-model/doc';
import { fmt } from '@barocss/cad-model/doc';
import { FIELD } from './panelStyles';
import { resetInstancePlacement } from './instancePlacement';
import { liveDraggedInstance, type LiveInstanceDrag } from '../assembly/liveInstanceDrag';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { useStudioT } from '../i18n/StudioLocaleContext';

/** A placed part: its name, position and rotation (applied on Enter or when a box is left), duplicate, hide, remove. */
export function InstancePanel({ inst, bodies, liveDrag, onChange, onDuplicate, onRemove, onGround, shared = 0, pending, onEditPart, onIndependent, onRevision, onAccept, onDismiss, pattern, rigidity, joints, physical, looks, notes, revisionNotes }: {
  inst: PartInstance; bodies: BodyResult[] | undefined; liveDrag?: LiveInstanceDrag | null;
  onChange(next: PartInstance): void; onDuplicate(): void; onRemove(): void;
  /** Fixes it in place (mates never move it) or frees it. */
  onGround?(on: boolean): void;
  /** How many instances share its definition (itself included), and a new revision waiting for it. */
  shared?: number; pending?: { rev: string; name: string };
  /** Opens the part itself in place in the assembly (roadmap 10 ⑧); absent: not offered. */
  onEditPart?(): void;
  onIndependent?(): void; onRevision?(file: File): void; onAccept?(): void; onDismiss?(): void;
  /** Its pattern controls (roadmap 10 ③); an occurrence's placement is its seed's, so it has no placement boxes, Fix or Make independent. */
  pattern?: ReactNode;
  /** Rigid vs Flexible occurrence toggle when this instance is a sub-assembly. */
  rigidity?: ReactNode;
  /** Its own joint values when it is a sub-assembly with joints (roadmap 10 4). */
  joints?: ReactNode;
  /** COTS Physical Override & Collision Proxy controls (#3877). */
  physical?: ReactNode;
  /** Its appearance as this occurrence has it (roadmap 10 ①), over its definition's. */
  looks?: ReactNode;
  notes?: ReactNode;
  revisionNotes?: ReactNode;
}) {
  const t = useStudioT();
  const driven = !!inst.pattern;
  const shown = liveDraggedInstance(inst, liveDrag);
  const volume = bodies?.reduce((v, b) => v + (b.volume ?? 0), 0);
  const worldBounds = bodies?.length ? boundsOf(bodies) : null;
  const roundMm = (x: number) => fmt(Math.round(x * 100) / 100);
  return (
    <aside className="card props" aria-label={t('instancePanel.title')}>
      <div className="card-title">{t('instancePanel.title')}</div>
      <InstanceField owner={inst} label={t('instancePanel.name')} value={inst.name} text onCommit={v => onChange({ ...inst, name: String(v) })} />
      <div className="kv">{t('instancePanel.bodies')} <b>{bodies ? bodies.length : '…'}</b></div>
      {/* (O18: while a body's mass is still being worked out, "…", not a partial sum.) */}
      {volume !== undefined && <div className="kv">{t('instancePanel.volume')} <b>{bodies!.some(b => b.massRef !== undefined) ? '…' : `${fmt(Math.round(volume))} mm³`}</b></div>}
      {worldBounds && (
        <>
          <div className="kv">{t('instancePanel.bounds')} <b>{[0, 1, 2].map(k => roundMm(worldBounds.max[k] - worldBounds.min[k])).join(' × ')} mm</b></div>
          <div className="kv muted small">{t('instancePanel.world')} <b>X {roundMm(worldBounds.min[0])}..{roundMm(worldBounds.max[0])} · Y {roundMm(worldBounds.min[1])}..{roundMm(worldBounds.max[1])} · Z {roundMm(worldBounds.min[2])}..{roundMm(worldBounds.max[2])}</b></div>
        </>
      )}
      {inst.part && <>
        <div className="kv">{t('instancePanel.definition')} <b>{t('instancePanel.rev', { rev: inst.part.rev })}{shared > 1 ? t('instancePanel.sharedBy', { count: shared }) : ''}</b></div>
        {inst.part.source && <div className="kv muted small">{t('instancePanel.from', { source: inst.part.source })}</div>}
        {pending && <div className="pending-rev" role="status" aria-label={t('instancePanel.rev', { rev: pending.rev })}>
          <div>{t('instancePanel.revReady', {
            rev: pending.rev,
            name: pending.name,
            target: shared > 1 ? t('instancePanel.revTargetAll', { count: shared }) : t('instancePanel.revTargetOne'),
          })}</div>
          {revisionNotes}
          <div className="row-actions" style={{ display: 'flex', gap: 6, marginTop: 4 }}>
            <Button variant="default" onClick={onAccept}>{t('instancePanel.acceptRev', { rev: pending.rev })}</Button>
            <Button variant="ghost" onClick={onDismiss}>{t('instancePanel.keepRev', { rev: inst.part.rev })}</Button>
          </div></div>}
        <div className="row-actions" style={{ display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
          {onRevision && <Button variant="ghost" asChild><label className="file-button" title={t('instancePanel.newRevisionTip')}>{t('instancePanel.newRevision')}
            <input type="file" accept=".bcad,.json" aria-label={t('instancePanel.newRevision')} hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onRevision(f); }} /></label></Button>}
          {shared > 1 && onIndependent && !driven && <Button variant="ghost" title={t('instancePanel.makeIndependentTip')} onClick={onIndependent}>{t('instancePanel.makeIndependent')}</Button>}
        </div>
      </>}
      {pattern}
      {!driven && rigidity}
      {!driven && joints}
      {!driven && physical}
      {looks}
      {notes}
      {driven ? <div className="kv muted small">{t('instancePanel.drivenPatternNotice')}</div> : <>
      <div className="card-title" style={{ marginTop: 8 }}>{t('instancePanel.positionHeader')}</div>
      {(['X', 'Y', 'Z'] as const).map((a, k) => <InstanceField key={a} owner={inst} label={a} value={shown.position[k]} onCommit={v => onChange({ ...inst, position: inst.position.map((x, j) => j === k ? Number(v) : x) as [number, number, number] })} />)}
      <div className="card-title" style={{ marginTop: 8 }}>{t('instancePanel.rotationHeader')}</div>
      {(['X', 'Y', 'Z'] as const).map((a, k) => <InstanceField key={a} owner={inst} label={a} value={shown.rotation[k]} onCommit={v => onChange({ ...inst, rotation: inst.rotation.map((x, j) => j === k ? Number(v) : x) as [number, number, number] })} />)}
      <Button variant="ghost" aria-label={t('instancePanel.resetPlacementAria')} disabled={[...inst.position, ...inst.rotation].every(v => v === 0)}
        title={t('instancePanel.resetPlacementTip')}
        onPointerDown={e => e.preventDefault()} onClick={() => { const next = resetInstancePlacement(inst); if (next !== inst) onChange(next); }}>{t('instancePanel.resetPlacement')}</Button>
      </>}
      {!driven && <>
        <label className="kv"><span>{t('instancePanel.ghost')}</span><Checkbox aria-label={t('instancePanel.ghostAria')} checked={!!inst.ghost}
          title={t('instancePanel.ghostTip')}
          onCheckedChange={checked => onChange({ ...inst, ghost: checked ? true : undefined })} /></label>
        {(() => {
          const opacityPct = Math.round((inst.opacity ?? 1) * 100);
          return <label className="kv"><span>{t('instancePanel.opacity')}</span><span className="kv-opacity">
            <Slider className="min-w-[82px] flex-1" aria-label={t('instancePanel.opacityAria')} min={10} max={100} step={1} value={opacityPct}
              onValueChange={pct => onChange({ ...inst, opacity: pct >= 100 ? undefined : pct / 100 })} />
            <span className="mono">{opacityPct}%</span>
          </span></label>;
        })()}
      </>}
      <div className="row-actions" style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
        {onEditPart && <Button variant="secondary" title={t('instancePanel.editPartTip')} onClick={onEditPart}>{t('instancePanel.editPart')}</Button>}
        <Button variant="ghost" onClick={onDuplicate}>{t('instancePanel.duplicate')}</Button>
        {!driven && <Button variant="ghost" onClick={() => onChange({ ...inst, hidden: !inst.hidden })}>{inst.hidden ? t('instancePanel.show') : t('instancePanel.hide')}</Button>}
        {onGround && !driven && <Button variant={inst.grounded ? 'secondary' : 'ghost'} aria-pressed={!!inst.grounded} title={t('instancePanel.fixInPlaceTip')} onClick={() => onGround(!inst.grounded)}>{inst.grounded ? t('instancePanel.unfix') : t('instancePanel.fixInPlace')}</Button>}
        {!driven && <Button variant="ghost" onClick={onRemove}>{t('instancePanel.remove')}</Button>}
      </div>
    </aside>
  );
}

export function formatInstanceScalar(value: number | string, text?: boolean): string {
  if (text || typeof value !== 'number') return String(value);
  if (!Number.isFinite(value)) return String(value);
  const rounded = Math.round(value * 1000) / 1000;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

export function InstanceField({ owner, label, value, onCommit, text }: { owner: PartInstance; label: string; value: number | string; onCommit(v: number | string): void; text?: boolean }) {
  const displayValue = formatInstanceScalar(value, text);
  const [draft, setDraft] = useState(displayValue);
  // A different instance can have the same scalar; its input must not inherit a stale draft.
  useEffect(() => setDraft(displayValue), [owner, displayValue]);
  const commit = () => {
    if (draft === displayValue) return;
    if (text) { if (draft.trim()) onCommit(draft.trim()); return; }
    const v = Number(draft); if (draft.trim() !== '' && Number.isFinite(v)) onCommit(v);
  };
  return <label className={FIELD}><span>{label}</span><input aria-label={`Instance ${label}`} type={text ? 'text' : 'number'} step="any" value={draft}
    onChange={e => setDraft(e.target.value)} onBlur={commit} onKeyDown={e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setDraft(displayValue); }
      else if (e.key === 'Enter') commit();
    }} /></label>;
}
