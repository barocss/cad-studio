import { isMateSuppressed } from '../assembly/mateSuppression';
import { stripInternalAssemblyLabelSuffix } from '../assembly/instanceDisplayLabels';
import { ConnectorEditor } from './MateConnector';
import { withConnector, type Connector } from '@barocss/cad-model/assembly/connectors';
import { useEffect, useState } from 'react';
import type { PartInstance } from '@barocss/cad-model/doc';
import { fmt } from '@barocss/cad-model/doc';
import { BASE, KIND_LABEL, mateKindsOf, pathLengthOf, projectInstanceOnPathOrSlot, type FaceTable, type Mate, type MateKind, type MateRef, type PathOrientation, type ScrewHand, type Vec3 } from '@barocss/cad-model/assembly';
import { canFlipMateForRecovery, defaultPartForMateStep, filterCompatibleFaceEntries, formatFaceOptionLabels, resolveUnifiedMateKinds, type MateDraftKind } from '../assembly/mateUx';
import { type StudioTranslateFn } from '../i18n/StudioLocaleContext';
import { CONTROL, FIELD, TICK } from './panelStyles';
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
import { Slider } from '@/components/ui/slider';

export function mateKindLabel(kind: MateKind | 'revolute' | 'slider' | 'parallel' | 'perpendicular', t?: StudioTranslateFn): string {
  if (kind === 'revolute') return t ? t('mate.preset.revolute') : 'Revolute (Hinge · 1-DOF)';
  if (kind === 'slider') return t ? t('mate.preset.slider') : 'Slider (Prismatic · 1-DOF)';
  if (kind === 'parallel') return t ? t('mate.kind.parallel') : 'Parallel';
  if (kind === 'perpendicular') return t ? t('mate.kind.perpendicular') : 'Perpendicular';
  if (!t) return KIND_LABEL[kind];
  const key = `mate.kind.${kind}` as Parameters<StudioTranslateFn>[0];
  const translated = t(key);
  return translated && translated !== key ? translated : KIND_LABEL[kind];
}

/** A face for people: its kind and where it came from ("Top face", "Hole Ø8", "Side face 2"). */
export function faceLabel(name: string, table: FaceTable | undefined, t?: StudioTranslateFn): string {
  const f = table?.[name];
  if (table && !f) return t ? t('mate.face.missing', { name }) : `missing face (${name})`;
  if (f?.kind === 'cylinder') {
    const dia = fmt(Math.round(f.radius * 2000) / 1000);
    if (t) return t(f.outer ? 'mate.face.round' : 'mate.face.hole', { dia });
    return `${f.outer ? 'Round face' : 'Hole'} Ø${dia}`;
  }
  // (O24 c: spheres, cones and edges.)
  if (f?.kind === 'sphere') {
    const dia = fmt(Math.round(f.radius * 2000) / 1000);
    if (t) return t(f.outer ? 'mate.face.sphere' : 'mate.face.socket', { dia });
    return `${f.outer ? 'Sphere' : 'Socket'} Ø${dia}`;
  }
  if (f?.kind === 'cone') {
    const angle = fmt(Math.round(f.half * 360000 / Math.PI) / 1000);
    if (t) return t(f.outer ? 'mate.face.cone' : 'mate.face.conicalSeat', { angle });
    return `${f.outer ? 'Cone' : 'Conical seat'} ${angle}°`;
  }
  if (f?.kind === 'line') {
    const len = fmt(Math.round(f.length * 1000) / 1000);
    return t ? t('mate.face.edge', { len }) : `Edge ${len} mm`;
  }
  if (f?.kind === 'circle') {
    const dia = fmt(Math.round(f.radius * 2000) / 1000);
    if (t) return t(f.ends ? 'mate.face.arcEdge' : 'mate.face.circularEdge', { dia });
    return `${f.ends ? 'Arc edge' : 'Circular edge'} Ø${dia}`;
  }
  if (f?.kind === 'curve') {
    const len = fmt(Math.round(f.length * 100) / 100);
    if (t) return t(f.closed ? 'mate.face.closedCurve' : 'mate.face.curve', { len });
    return `${f.closed ? 'Closed curve' : 'Curve'} ${len} mm`;
  }
  if (f?.kind === 'slot') {
    const len = fmt(Math.round(f.length * 100) / 100);
    if (t) return t(f.slotKind === 'arc' ? 'mate.face.arcSlot' : 'mate.face.slot', { len });
    return `${f.slotKind === 'arc' ? 'Arc slot' : 'Slot'} ${len} mm`;
  }
  const origin = /^origin:(xy|xz|yz)$/.exec(name);
  if (origin) {
    const plane = origin[1].toUpperCase();
    return t ? t('mate.face.plane', { plane }) : `${plane} plane`;
  }
  const tail = name.split('|')[0].split('.').pop() ?? name;
  if (f?.kind === 'plane' && f.normal) {
    const [nx, ny, nz] = f.normal;
    if ((tail === 'top' || tail === 'bottom') && Math.abs(nz) < 0.5) {
      const axisTag = Math.abs(nx) >= Math.abs(ny) ? (nx >= 0 ? '+X' : '-X') : (ny >= 0 ? '+Y' : '-Y');
      return t ? t('mate.face.sideAxis', { axis: axisTag }) : `Side face (${axisTag})`;
    }
    if (/^side/.test(tail) && nz < -0.99) {
      const hasExplicitBottom = Object.entries(table ?? {}).some(
        ([k, entry]) => (k.split('|')[0].split('.').pop() === 'bottom') && entry?.kind === 'plane' && (entry.normal?.[2] ?? 0) < -0.9,
      );
      if (!hasExplicitBottom) return t ? t('mate.face.bottom') : 'Bottom face';
    }
    if (/^side/.test(tail) && nz > 0.99) {
      const hasExplicitTop = Object.entries(table ?? {}).some(
        ([k, entry]) => (k.split('|')[0].split('.').pop() === 'top') && entry?.kind === 'plane' && (entry.normal?.[2] ?? 0) > 0.9,
      );
      if (!hasExplicitTop) return t ? t('mate.face.top') : 'Top face';
    }
  }
  // (A side by position, `side2`, or by its sketch edge's id, `side[e3]`: R10a.)
  const side = /^side(\d+)$/.exec(tail), tagged = /^side\[([A-Za-z0-9_-]+)\]$/.exec(tail);
  if (side) return t ? t('mate.face.side', { n: Number(side[1]) + 1 }) : `Side face ${Number(side[1]) + 1}`;
  if (tagged) return t ? t('mate.face.side', { n: tagged[1] }) : `Side face ${tagged[1]}`;
  if (tail === 'top') return t ? t('mate.face.top') : 'Top face';
  if (tail === 'bottom') return t ? t('mate.face.bottom') : 'Bottom face';
  return tail;
}


export function MateEditor({ mate, instances, problem, tableFor, refText, t, groundedPart, onUnfix, onToggleSuppress, onEdit, onDelete }: {
  mate: Mate; instances: PartInstance[]; problem?: string; tableFor(part: string): FaceTable | undefined; refText(r: MateRef): string;
  t: StudioTranslateFn;
  groundedPart?: PartInstance;
  onUnfix?(id: string): void;
  onToggleSuppress?(): void;
  onEdit(patch: Partial<Mate>): void; onDelete(): void;
}) {
  const suppressed = isMateSuppressed(mate);
  const fa = tableFor(mate.a.part)?.[mate.a.face], fb = tableFor(mate.b.part)?.[mate.b.face];
  let compatibleKinds: MateKind[] = [mate.kind];
  if (fa && fb) { try { compatibleKinds = mateKindsOf({ a: mate.a, b: mate.b }, { a: fa, b: fb }); } catch { /* Keep the selected kind visible for an invalid saved connector. */ } }
  const kinds = resolveUnifiedMateKinds(Object.keys(KIND_LABEL) as MateKind[], compatibleKinds, mate.kind);
  const isPathOrSlot = mate.kind === 'path' || mate.kind === 'slot';
  const totalLen = isPathOrSlot ? (pathLengthOf(fa) ?? 0) : 0;
  const paramMode: 'ratio' | 'distance' | 'free' = mate.pathDistance !== undefined ? 'distance' : mate.pathRatio !== undefined ? 'ratio' : 'free';
  let liveS = mate.pathDistance !== undefined ? Math.max(0, Math.min(totalLen, mate.pathDistance))
    : mate.pathRatio !== undefined ? Math.max(0, Math.min(1, mate.pathRatio)) * totalLen : 0;
  if (isPathOrSlot && paramMode === 'free' && fa && fb) {
    const instB = instances.find(i => i.id === mate.b.part.split('/')[0]);
    const hostA = mate.a.part.split('/')[0];
    const instA = hostA === BASE ? null : instances.find(i => i.id === hostA);
    if (instB) {
      const proj = projectInstanceOnPathOrSlot(instB, mate, fa, fb, instA);
      if (proj) liveS = proj.s;
    }
  }
  const liveU = totalLen > 1e-9 ? Math.max(0, Math.min(1, liveS / totalLen)) : 0;
  const kindWord = mate.kind === 'path' ? 'Path' : 'Slot';
  const gearRatio = mate.ratio ?? (mate.teethA && mate.teethB ? mate.teethA / mate.teethB : 1);
  const gearDeg = mate.driveAngle ?? 0;
  const gearB = (mate.reverse ? 1 : -1) * gearRatio * gearDeg;
  const gearMin = Math.min(-360, Math.floor((gearDeg - 180) / 90) * 90);
  const gearMax = Math.max(360, Math.ceil((gearDeg + 180) / 90) * 90);
  const rackR = mate.pitchRadius ?? 20;
  const rackSign = mate.reverse ? -1 : 1;
  const rackMode: 'angle' | 'distance' | 'free' = mate.driveDistance !== undefined ? 'distance' : mate.driveAngle !== undefined ? 'angle' : 'free';
  const rackDeg = mate.driveAngle !== undefined ? mate.driveAngle : mate.driveDistance !== undefined ? (mate.driveDistance / (rackSign * rackR)) * (180 / Math.PI) : 0;
  const rackDist = mate.driveDistance !== undefined ? mate.driveDistance : rackSign * rackR * rackDeg * (Math.PI / 180);
  const screwPitch = mate.pitchMmPerRev ?? 2;
  const screwLead = ((mate.hand === 'left' ? -1 : 1) * screwPitch) / (2 * Math.PI);
  const screwMode: 'angle' | 'distance' | 'free' = mate.driveDistance !== undefined ? 'distance' : mate.driveAngle !== undefined ? 'angle' : 'free';
  const screwDeg = mate.driveAngle !== undefined ? mate.driveAngle : mate.driveDistance !== undefined ? (mate.driveDistance / screwLead) * (180 / Math.PI) : 0;
  const screwDist = mate.driveDistance !== undefined ? mate.driveDistance : screwLead * screwDeg * (Math.PI / 180);
  return (
    <div className="mate-edit" style={{ display: 'grid', gap: 6, marginTop: 8 }}>
      <div className="kv">{t('mate.slot.staysLabel')} <b>{refText(mate.a)}</b></div>
      <div className="kv">{t('mate.slot.movesLabel')} <b>{refText(mate.b)}</b></div>
      {!isPathOrSlot && <ConnectorEditor label={t('mate.slot.staysLabel')} face={fa} value={mate.a.at} onChange={at => onEdit({ a: withConnector(mate.a, at) })} />}
      <ConnectorEditor label={t('mate.slot.movesLabel')} face={fb} value={mate.b.at} onChange={at => onEdit({ b: withConnector(mate.b, at) })} />
      <label className={FIELD}><span>{t('mate.field.type')}</span>
        <Select value={mate.kind} onValueChange={v => {
          const kind = v as MateKind;
          if (kind === 'fastened' || kind === 'ball' || kind === 'universal' || kind === 'cylindrical') { onEdit({ kind }); return; }
          if (kind === 'path') { onEdit({ kind, orientation: mate.orientation ?? 'tangent', pathRatio: mate.pathRatio ?? 0.5 }); return; }
          if (kind === 'slot') { onEdit({ kind, pathRatio: mate.pathRatio ?? 0.5 }); return; }
          if (kind === 'gear') { onEdit({ kind, ratio: mate.ratio ?? 1 }); return; }
          if (kind === 'rack-pinion') { onEdit({ kind, pitchRadius: mate.pitchRadius ?? 20 }); return; }
          if (kind === 'screw') { onEdit({ kind, pitchMmPerRev: mate.pitchMmPerRev ?? 2, hand: mate.hand ?? 'right' }); return; }
          onEdit({ kind, distance: kind === 'distance' ? mate.distance ?? 0 : undefined, angle: kind === 'angle' ? mate.angle ?? 90 : undefined, ...(kind === 'concentric' ? { flip: undefined } : {}) });
        }}>
          <SelectTrigger size="sm" className="min-w-0 flex-1 max-w-full" title={mateKindLabel(mate.kind, t)} aria-label={t('mpe.aria.editType')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>{kinds.map(k => <SelectItem key={k} value={k}>{mateKindLabel(k, t)}</SelectItem>)}</SelectContent>
        </Select></label>
      {mate.kind === 'distance' && <NumberField label={t('mate.field.distance')} ariaName="distance" value={mate.distance ?? 0} onCommit={v => onEdit({ distance: v })} />}
      {mate.kind === 'angle' && <NumberField label={t('mate.field.angle')} ariaName="angle" unit="°" value={mate.angle ?? 0} onCommit={v => onEdit({ angle: v })} />}
      {mate.kind === 'path' && (
        <>
          <label className={FIELD}><span>{t('mate.field.orientation')}</span>
            <Select value={mate.orientation ?? 'free'} onValueChange={v => onEdit({ orientation: v as PathOrientation })}>
              <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('mpe.aria.pathOrient')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="free">{t('mate.field.orientFree')}</SelectItem>
                <SelectItem value="tangent">{t('mate.field.orientTangent')}</SelectItem>
                <SelectItem value="up-locked">{t('mate.field.orientUpLocked')}</SelectItem>
              </SelectContent>
            </Select></label>
          {mate.orientation === 'up-locked' && (
            <div className="grid gap-1" aria-label={t('mpe.aria.pathUpVec')}>
              {(['X', 'Y', 'Z'] as const).map((axis, k) => (
                <NumberField key={axis} label={`Up ${axis}`} ariaName={`up ${axis.toLowerCase()}`} unit="" value={(mate.upVector ?? [0, 0, 1])[k]}
                  onCommit={v => {
                    const next: Vec3 = [...(mate.upVector ?? [0, 0, 1])];
                    next[k] = v;
                    onEdit({ upVector: next });
                  }} />
              ))}
            </div>
          )}
        </>
      )}
      {isPathOrSlot && (
        <div className="grid gap-1.5" aria-label={`${kindWord} travel controls`}>
          <label className={FIELD}><span>{t('mate.field.drive')}</span>
            <Select value={paramMode} onValueChange={v => {
              const mode = v as 'ratio' | 'distance' | 'free';
              if (mode === 'ratio') onEdit({ pathRatio: Math.round(liveU * 1000) / 1000 });
              else if (mode === 'distance') onEdit({ pathDistance: Math.round(liveS * 1000) / 1000 });
              else onEdit({ pathRatio: undefined, pathDistance: undefined });
            }}>
              <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={`${kindWord} parameter mode`}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ratio">{t('mate.drive.ratio')}</SelectItem>
                <SelectItem value="distance">{t('mate.drive.arcLengthRange', { total: fmt(Math.round(totalLen * 100) / 100) })}</SelectItem>
                <SelectItem value="free">{t('mate.drive.freeDrag')}</SelectItem>
              </SelectContent>
            </Select></label>
          <label className="grid gap-1" style={{ fontSize: 11 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>{paramMode === 'distance' ? t('mate.drive.arcLength') : t('mate.drive.positionU')}</span>
              <b aria-label={`${kindWord} readout`}>u = {liveU.toFixed(3)} · {fmt(Math.round(liveS * 100) / 100)} / {fmt(Math.round(totalLen * 100) / 100)} mm</b>
            </div>
            <Slider
              aria-label={`${kindWord} position slider`}
              min={0}
              max={paramMode === 'distance' ? Math.max(0.001, totalLen) : 1}
              step={paramMode === 'distance' ? Math.max(0.01, totalLen / 200) : 0.005}
              value={paramMode === 'distance' ? liveS : liveU}
              onChange={e => {
                const v = Number(e.target.value);
                if (!Number.isFinite(v)) return;
                if (paramMode === 'distance') onEdit({ pathDistance: Math.round(v * 1000) / 1000 });
                else onEdit({ pathRatio: Math.round(v * 10000) / 10000 });
              }}
            />
          </label>
          {paramMode === 'distance'
            ? <NumberField label="s" ariaName="s" unit="mm" value={Math.round(liveS * 1000) / 1000} onCommit={v => onEdit({ pathDistance: v })} />
            : <NumberField label="u" ariaName="u" unit="" value={Math.round(liveU * 10000) / 10000} onCommit={v => onEdit({ pathRatio: v })} />}
          <div className="empty" aria-label={`${kindWord} freedom`}>
            {mate.kind === 'path'
              ? t('mate.freedom.path', {
                  total: fmt(Math.round(totalLen * 100) / 100),
                  orientation: t(mate.orientation === 'tangent' ? 'mate.orientWord.tangent' : mate.orientation === 'up-locked' ? 'mate.orientWord.upLocked' : 'mate.orientWord.free'),
                })
              : t('mate.freedom.slot', {
                  slotKind: t(fa?.kind === 'slot' && fa.slotKind === 'arc' ? 'mate.slotKind.arc' : 'mate.slotKind.straight'),
                  total: fmt(Math.round(totalLen * 100) / 100),
                })}
          </div>
        </div>
      )}
      {mate.kind === 'gear' && (
        <div className="grid gap-1.5" aria-label={t('mpe.aria.gearControls')}>
          <NumberField label={t('mate.field.ratio')} ariaName="ratio" unit="" value={Math.round(gearRatio * 10000) / 10000} onCommit={v => onEdit({ ratio: v })} />
          {mate.teethA !== undefined && mate.teethB !== undefined && (
            <>
              <NumberField label={t('mate.field.teethA')} ariaName="teeth a" unit="T" value={mate.teethA} onCommit={v => onEdit({ teethA: v, teethB: mate.teethB })} />
              <NumberField label={t('mate.field.teethB')} ariaName="teeth b" unit="T" value={mate.teethB} onCommit={v => onEdit({ teethA: mate.teethA, teethB: v })} />
            </>
          )}
          <label className="flex items-center gap-2 py-0.5 text-[11px]"><Checkbox className={TICK} aria-label={t('mpe.aria.gearReverse')} checked={!!mate.reverse} onChange={e => onEdit({ reverse: e.target.checked })} /><span>{t('mate.field.reverseInternal')}</span></label>
          <label className="grid gap-1" style={{ fontSize: 11 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>{t('mate.drive.driveTheta')}</span>
              <b aria-label={t('mpe.aria.gearReadout')}>A = {fmt(Math.round(gearDeg * 100) / 100)}° · B = {fmt(Math.round(gearB * 100) / 100)}°</b>
            </div>
            <Slider
              aria-label={t('mpe.aria.gearSlider')}
              min={gearMin}
              max={gearMax}
              step={1}
              value={gearDeg}
              onChange={e => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) onEdit({ driveAngle: Math.round(v * 100) / 100 });
              }}
            />
          </label>
          <NumberField label={t('mate.drive.driveAngle')} ariaName="drive angle" unit="°" value={Math.round(gearDeg * 1000) / 1000} onCommit={v => onEdit({ driveAngle: v })} />
          {mate.driveAngle !== undefined && (
            <div className="flex flex-wrap gap-1">
              <Button variant="ghost" onClick={() => onEdit({ driveAngle: 0 })}>{t('mate.action.resetZero')}</Button>
              <Button variant="ghost" onClick={() => onEdit({ driveAngle: undefined })}>{t('mate.action.release')}</Button>
            </div>
          )}
          <div className="empty" aria-label={t('mpe.aria.gearFreedom')}>
            {t(mate.reverse ? 'mate.freedom.gearInternal' : 'mate.freedom.gearExternal', { ratio: fmt(Math.round(gearRatio * 10000) / 10000) })}
          </div>
        </div>
      )}
      {mate.kind === 'rack-pinion' && (
        <div className="grid gap-1.5" aria-label={t('mpe.aria.rackControls')}>
          <NumberField label={t('mate.field.pitchRadius')} ariaName="pitch radius" unit="mm" min={0.1} max={10000} value={rackR} onCommit={v => onEdit({ pitchRadius: v })} />
          <label className="flex items-center gap-2 py-0.5 text-[11px]"><Checkbox className={TICK} aria-label={t('mpe.aria.rackReverse')} checked={!!mate.reverse} onChange={e => onEdit({ reverse: e.target.checked })} /><span>{t('mate.field.reverse')}</span></label>
          <label className={FIELD}><span>{t('mate.field.drive')}</span>
            <Select value={rackMode} onValueChange={v => {
              const mode = v as 'angle' | 'distance' | 'free';
              if (mode === 'angle') onEdit({ driveAngle: Math.round(rackDeg * 100) / 100 });
              else if (mode === 'distance') onEdit({ driveDistance: Math.round(rackDist * 1000) / 1000 });
              else onEdit({ driveAngle: undefined, driveDistance: undefined });
            }}>
              <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('mpe.aria.rackMode')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="angle">{t('mate.drive.pinionAngleUnit')}</SelectItem>
                <SelectItem value="distance">{t('mate.drive.rackTravelUnit')}</SelectItem>
                <SelectItem value="free">{t('mate.drive.freeDrag')}</SelectItem>
              </SelectContent>
            </Select></label>
          <label className="grid gap-1" style={{ fontSize: 11 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>{rackMode === 'distance' ? t('mate.drive.rackTravelX') : t('mate.drive.pinionAngleTheta')}</span>
              <b aria-label={t('mpe.aria.rackReadout')}>θ = {fmt(Math.round(rackDeg * 100) / 100)}° · Δx = {fmt(Math.round(rackDist * 1000) / 1000)} mm</b>
            </div>
            <Slider
              aria-label={t('mpe.aria.rackSlider')}
              min={rackMode === 'distance' ? Math.min(-200, Math.floor(rackDist - 50)) : Math.min(-720, Math.floor((rackDeg - 180) / 90) * 90)}
              max={rackMode === 'distance' ? Math.max(200, Math.ceil(rackDist + 50)) : Math.max(720, Math.ceil((rackDeg + 180) / 90) * 90)}
              step={rackMode === 'distance' ? 0.5 : 1}
              value={rackMode === 'distance' ? rackDist : rackDeg}
              onChange={e => {
                const v = Number(e.target.value);
                if (!Number.isFinite(v)) return;
                if (rackMode === 'distance') onEdit({ driveDistance: Math.round(v * 1000) / 1000 });
                else onEdit({ driveAngle: Math.round(v * 100) / 100 });
              }}
            />
          </label>
          {rackMode === 'distance'
            ? <NumberField label={t('mate.drive.rackTravel')} ariaName="rack travel" unit="mm" value={Math.round(rackDist * 1000) / 1000} onCommit={v => onEdit({ driveDistance: v })} />
            : <NumberField label={t('mate.drive.pinionAngle')} ariaName="pinion angle" unit="°" value={Math.round(rackDeg * 1000) / 1000} onCommit={v => onEdit({ driveAngle: v })} />}
          <div className="empty" aria-label={t('mpe.aria.rackFreedom')}>
            {t('mate.freedom.rackPinion', { sign: mate.reverse ? '−' : '+', radius: fmt(rackR) })}
          </div>
        </div>
      )}
      {mate.kind === 'screw' && (
        <div className="grid gap-1.5" aria-label={t('mpe.aria.screwControls')}>
          <NumberField label={t('mate.field.pitch')} ariaName="pitch" unit="mm/rev" value={screwPitch} onCommit={v => onEdit({ pitchMmPerRev: v })} />
          <label className={FIELD}><span>{t('mate.field.hand')}</span>
            <Select value={mate.hand ?? 'right'} onValueChange={v => onEdit({ hand: v as ScrewHand })}>
              <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('mpe.aria.screwHand')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="right">{t('mate.field.rightHand')}</SelectItem>
                <SelectItem value="left">{t('mate.field.leftHand')}</SelectItem>
              </SelectContent>
            </Select></label>
          <label className={FIELD}><span>{t('mate.field.drive')}</span>
            <Select value={screwMode} onValueChange={v => {
              const mode = v as 'angle' | 'distance' | 'free';
              if (mode === 'angle') onEdit({ driveAngle: Math.round(screwDeg * 100) / 100 });
              else if (mode === 'distance') onEdit({ driveDistance: Math.round(screwDist * 1000) / 1000 });
              else onEdit({ driveAngle: undefined, driveDistance: undefined });
            }}>
              <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('mpe.aria.screwMode')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="angle">{t('mate.drive.rotationUnit')}</SelectItem>
                <SelectItem value="distance">{t('mate.drive.axialTravelUnit')}</SelectItem>
                <SelectItem value="free">{t('mate.drive.freeDrag')}</SelectItem>
              </SelectContent>
            </Select></label>
          <label className="grid gap-1" style={{ fontSize: 11 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>{screwMode === 'distance' ? t('mate.drive.axialTravelZ') : t('mate.drive.rotationTheta')}</span>
              <b aria-label={t('mpe.aria.screwReadout')}>θ = {fmt(Math.round(screwDeg * 100) / 100)}° · Δz = {fmt(Math.round(screwDist * 1000) / 1000)} mm</b>
            </div>
            <Slider
              aria-label={t('mpe.aria.screwSlider')}
              min={screwMode === 'distance' ? Math.min(-50, Math.floor(screwDist - 10)) : Math.min(-720, Math.floor((screwDeg - 180) / 90) * 90)}
              max={screwMode === 'distance' ? Math.max(50, Math.ceil(screwDist + 10)) : Math.max(720, Math.ceil((screwDeg + 180) / 90) * 90)}
              step={screwMode === 'distance' ? 0.1 : 1}
              value={screwMode === 'distance' ? screwDist : screwDeg}
              onChange={e => {
                const v = Number(e.target.value);
                if (!Number.isFinite(v)) return;
                if (screwMode === 'distance') onEdit({ driveDistance: Math.round(v * 1000) / 1000 });
                else onEdit({ driveAngle: Math.round(v * 100) / 100 });
              }}
            />
          </label>
          {screwMode === 'distance'
            ? <NumberField label={t('mate.drive.axialTravel')} ariaName="axial travel" unit="mm" value={Math.round(screwDist * 1000) / 1000} onCommit={v => onEdit({ driveDistance: v })} />
            : <NumberField label={t('mate.drive.rotation')} ariaName="rotation" unit="°" value={Math.round(screwDeg * 1000) / 1000} onCommit={v => onEdit({ driveAngle: v })} />}
          <div className="empty" aria-label={t('mpe.aria.screwFreedom')}>
            {t('mate.freedom.screw', { sign: mate.hand === 'left' ? '−' : '+', pitch: fmt(screwPitch), hand: t(mate.hand === 'left' ? 'mate.hand.left' : 'mate.hand.right') })}
          </div>
        </div>
      )}
      {mate.kind === 'fastened' && <div className="empty" aria-label={t('mpe.aria.fastenedFreedom')}>{t('mate.freedom.fastened')}</div>}
      {mate.kind === 'cylindrical' ? <div className="empty" aria-label={t('mpe.aria.cylFreedom')}>{t('mate.freedom.cylindrical')}</div> : mate.kind === 'universal' ? <div className="empty" aria-label={t('mpe.aria.univFreedom')}>{t('mate.freedom.universal')}</div> : mate.kind === 'ball' ? <div className="empty" aria-label={t('mpe.aria.ballFreedom')}>{t('mate.freedom.ball')}</div> : mate.kind === 'lock' ? <div className="empty">{t('mate.freedom.lock', { part: refText(mate.a) })}</div>
        : (mate.kind === 'gear' || mate.kind === 'rack-pinion') ? null
        : (mate.kind === 'concentric' || mate.kind === 'slot' || mate.kind === 'screw')
        ? <label className={FIELD}><span>{t('mate.field.axes')}</span>
          <Select value={mate.flip === undefined ? 'either' : mate.flip ? 'reversed' : 'same'}
            onValueChange={v => onEdit({ flip: v === 'either' ? undefined : v === 'reversed' })}>
            <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('mpe.aria.mateAxes')}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="either">{t('mate.field.axesEither')}</SelectItem>
              <SelectItem value="same">{t('mate.field.axesSame')}</SelectItem>
              <SelectItem value="reversed">{t('mate.field.axesReversed')}</SelectItem>
            </SelectContent>
          </Select></label>
        : <label className="flex items-center gap-2 py-0.5 text-[11px]"><Checkbox className={TICK} aria-label={t('mpe.aria.editFlip')} checked={!!mate.flip} onChange={e => onEdit({ flip: e.target.checked || undefined })} /><span>{t('mate.field.flip')}</span></label>}
      {problem && (
        <div className="hud-error" role="status" data-mate-editor-conflict>
          <div className="hud-error-title">{t('mate.conflict.notMet')}</div>
          <div>{problem}</div>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {canFlipMateForRecovery(mate.kind) && (
              <Button type="button" size="xs" variant="outline" data-editor-conflict-action="flip" className="h-5 px-1.5 text-[10px]" onClick={() => onEdit({ flip: !mate.flip })}>
                {t('mate.conflict.flip')}
              </Button>
            )}
            {groundedPart && onUnfix && (
              <Button type="button" size="xs" variant="outline" data-editor-conflict-action="unfix" className="h-5 px-1.5 text-[10px]" onClick={() => onUnfix(groundedPart.id)}>
                {t('mate.conflict.unfix', { part: groundedPart.name })}
              </Button>
            )}
            <Button type="button" size="xs" variant="destructive" data-editor-conflict-action="delete" className="h-5 px-1.5 text-[10px]" onClick={onDelete}>
              {t('mate.conflict.delete')}
            </Button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-1">
        {onToggleSuppress && (
          <Button
            type="button"
            variant={suppressed ? 'secondary' : 'outline'}
            size="sm"
            aria-pressed={suppressed}
            data-mate-suppress-toggle={mate.id}
            onClick={onToggleSuppress}
          >
            {t(suppressed ? 'mate.action.unsuppress' : 'mate.action.suppress')}
          </Button>
        )}
        <Button variant="ghost" onClick={onDelete}>{t('mate.action.delete')}</Button>
      </div>
    </div>
  );
}

/** Locks the selected part to another part (or the base part) where it stands. */
export function LockRow({ instance, instances, t, onLock }: { instance: string; instances: PartInstance[]; t: StudioTranslateFn; onLock(to: string): void }) {
  const [to, setTo] = useState(BASE);
  return (
    <label className={FIELD}><span>{t('mate.field.lockTo')}</span>
      <span style={{ display: 'flex', gap: 6, minWidth: 0 }}>
        <Select value={to} onValueChange={v => setTo(v)}>
          <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('mpe.aria.lockTo')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={BASE}>{t('mate.basePart')}</SelectItem>
            {instances.filter(i => i.id !== instance).map(i => <SelectItem key={i.id} value={i.id}>{i.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button type="button" variant="ghost" onClick={() => onLock(to)}>{t('mate.action.lock')}</Button>
      </span></label>
  );
}

/** An origin plane of a part as the next pick: the part, then XY, XZ or YZ. */
export function PlanePicker({ instances, step, pickedPart, t, onPick }: {
  instances: PartInstance[]; step: 1 | 2 | 3; pickedPart?: string; t: StudioTranslateFn; onPick(ref: MateRef): void;
}) {
  const [part, setPart] = useState(() => defaultPartForMateStep(instances, step, pickedPart));
  useEffect(() => {
    if (step === 2 && pickedPart) {
      setPart(defaultPartForMateStep(instances, step, pickedPart));
    }
  }, [step, pickedPart, instances]);
  return (<>
    <label className={FIELD}><span>{step >= 2 ? t('mate.picker.planeStep2') : t('mate.picker.planeStep1')}</span>
      <Select value={part} onValueChange={v => setPart(v)}>
        <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('mate.aria.planeOf')}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={BASE}>{t('mate.basePart')}</SelectItem>
          {instances.map(i => <SelectItem key={i.id} value={i.id}>{stripInternalAssemblyLabelSuffix(i.name, t('assemble.instance.unnamedPart'))}</SelectItem>)}
        </SelectContent>
      </Select></label>
    <div className="row-actions flex items-center justify-end gap-1.5">
      {(['xy', 'xz', 'yz'] as const).map(p => <Button key={p} type="button" size="xs" variant="outline" aria-label={`Pick ${p.toUpperCase()} plane`} onClick={() => onPick({ part, face: `origin:${p}` })}>{p.toUpperCase()}</Button>)}
    </div>
  </>);
}

/** Persistent geometry choices also expose edges until the GPU lane supplies viewport edge picking. */
export function ReferencePicker({ instances, tableFor, kind, step, pickedPart, ready = false, onApply, t, onPick }: {
  instances: PartInstance[]; tableFor(part: string): FaceTable | undefined; kind: MateDraftKind; step: 1 | 2 | 3; pickedPart?: string; ready?: boolean; onApply?(): void; t: StudioTranslateFn; onPick(ref: MateRef): void;
}) {
  const [part, setPart] = useState(() => defaultPartForMateStep(instances, step, pickedPart));
  const [face, setFace] = useState('');
  const [at, setAt] = useState<Connector | undefined>();
  const [showTechIds, setShowTechIds] = useState(false);
  useEffect(() => {
    if (step === 2 && pickedPart) {
      setPart(defaultPartForMateStep(instances, step, pickedPart));
      setFace('');
      setAt(undefined);
    }
  }, [step, pickedPart, instances]);
  const table = tableFor(part);
  const allEntries = Object.keys(table ?? {});
  const filtered = filterCompatibleFaceEntries(allEntries, table, kind);
  const entries = filtered.entries;
  const name = entries.includes(face) ? face : entries[0] ?? '';
  const options = formatFaceOptionLabels(entries, table, (id, tbl) => faceLabel(id, tbl, t), showTechIds);
  const fallbackPartWord = t('assemble.instance.unnamedPart');
  const isReadyToApply = ready || step === 3;
  return <div className="grid gap-1" aria-label={t('mpe.aria.refPicker')} data-mate-picker-step={step} data-mate-filtered-count={filtered.compatibleCount}>
    <label className={FIELD}><span>{step >= 2 ? t('mate.picker.partStep2') : t('mate.picker.partStep1')}</span><Select value={part} onValueChange={v => { setPart(v); setFace(''); setAt(undefined); }}>
      <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('mate.aria.referencePart')}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={BASE}>{t('mate.basePart')}</SelectItem>
        {instances.map(i => <SelectItem key={i.id} value={i.id}>{stripInternalAssemblyLabelSuffix(i.name, fallbackPartWord)}</SelectItem>)}
      </SelectContent>
    </Select></label>
    <label className={FIELD}><span>{t('mate.picker.geometry')}</span><Select value={name || '__none__'} onValueChange={v => { setFace(v === '__none__' ? '' : v); setAt(undefined); }}>
      <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('mate.aria.referenceGeometry')}><SelectValue /></SelectTrigger>
      <SelectContent>
        {options.map(opt => <SelectItem key={opt.id} value={opt.id}>{opt.label}</SelectItem>)}
      </SelectContent>
    </Select></label>
    {kind !== 'auto' && filtered.totalCount > 0 && (
      <div className="text-[10px] text-muted-foreground" data-mate-filter-hint="true">
        {filtered.usedFallback
          ? t('mate.picker.noCompatible', { kind: mateKindLabel(kind, t) })
          : t('mate.picker.filteredHint', { count: filtered.compatibleCount, total: filtered.totalCount })}
      </div>
    )}
    <label className="flex items-center gap-2 py-0.5 text-[11px]"><Checkbox className={TICK} data-mate-show-tech-ids="true" aria-label={t('mpe.aria.showTechIds')} checked={showTechIds} onChange={e => setShowTechIds(e.target.checked)} /><span className="text-[10px] text-muted-foreground">{t('mate.picker.showTechIds')}</span></label>
    <ConnectorEditor label={t('mate.connector.pick')} face={table?.[name]} value={at} onChange={next => setAt(next ?? undefined)} />
    {isReadyToApply ? (
      <Button
        variant="default"
        size="sm"
        data-mate-picker-ready-apply="true"
        aria-label={t('mate.picker.readyApply')}
        disabled={!onApply}
        onClick={() => onApply?.()}
      >
        {t('mate.picker.readyApply')}
      </Button>
    ) : (
      <Button variant="ghost" disabled={!name} aria-label={t('mpe.aria.pickRef')} onClick={() => onPick({ part, face: name, ...(at !== undefined ? { at } : {}) })}>
        {step >= 2 ? t('mate.picker.pickRefStep2') : t('mate.picker.pickRefStep1')}
      </Button>
    )}
  </div>;
}

export function NumberField({ label, ariaName, value, onCommit, unit = 'mm', min, max }: { label: string; ariaName?: string; value: number; onCommit(v: number): void; unit?: string; min?: number; max?: number }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  // A refused value goes back to the one in force (an accepted one comes back as the new value).
  const commit = () => { const v = Number(draft); if (draft.trim() !== '' && Number.isFinite(v) && v !== value) onCommit(v); setDraft(String(value)); };
  return <label className={FIELD}><span>{label}</span><span className="num"><Input aria-label={`Mate ${(ariaName ?? label).toLowerCase()}`} type="number" step="any" min={min} max={max} className="w-24 pr-1 text-right font-mono tabular-nums" value={draft}
    onChange={e => setDraft(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} /><em>{unit}</em></span></label>;
}
