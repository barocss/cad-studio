import { ConnectorEditor } from './MateConnector';
import { withConnector, type Connector } from '@barocss/cad-model/assembly/connectors';
import { useEffect, useRef, useState } from 'react';
import type { PartInstance } from '@barocss/cad-model/engine/doc';
import { fmt } from '@barocss/cad-model/engine/doc';
import { hostOf } from '@barocss/cad-model/engine';
import { BASE, KIND_LABEL, mateKindsOf, mateLabel, pathLengthOf, projectInstanceOnPathOrSlot, type FaceTable, type Mate, type MateKind, type MateRef, type PathOrientation, type ScrewHand, type Vec3 } from '@barocss/cad-model/assembly/mates';
import type { Assembly } from '../assembly/useAssembly';
import { canFlipMateForRecovery, defaultPartForMateStep, evaluateMatePrerequisites, formatFaceOptionLabels } from '../assembly/mateUx';
import { applyMateRematch, buildBrokenMateDiagnostics, rankMateRematchCandidates, type BrokenMateDiagnostic } from '../assembly/mateRematchFlow';
import { useStudioT, type StudioTranslateFn } from '../i18n/StudioLocaleContext';
import {
  detectBuriedFootprintOverlap,
  type Aabb3,
  type BuriedOverlapFinding,
} from '../assembly/buriedOverlapCheck';
import { filterExistingMateConflicts } from '../assembly/mateConflictFilter';
import { canEnterMateCreation } from '../assembly/libraryInsertInstance';
import { Icon } from './atoms';
import { CONTROL, FIELD, TICK } from './panelStyles';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Slider } from '@/components/ui/slider';

function mateKindLabel(kind: MateKind, t?: StudioTranslateFn): string {
  if (!t) return KIND_LABEL[kind];
  const key = `mate.kind.${kind}` as Parameters<StudioTranslateFn>[0];
  const translated = t(key);
  return translated && translated !== key ? translated : KIND_LABEL[kind];
}

/** A face for people: its kind and where it came from ("Top face", "Hole Ø8", "Side face 2"). */
export function faceLabel(name: string, table: FaceTable | undefined): string {
  const f = table?.[name];
  if (table && !f) return `missing face (${name})`;
  if (f?.kind === 'cylinder') return `${f.outer ? 'Round face' : 'Hole'} Ø${fmt(Math.round(f.radius * 2000) / 1000)}`;
  // (O24 c: spheres, cones and edges.)
  if (f?.kind === 'sphere') return `${f.outer ? 'Sphere' : 'Socket'} Ø${fmt(Math.round(f.radius * 2000) / 1000)}`;
  if (f?.kind === 'cone') return `${f.outer ? 'Cone' : 'Conical seat'} ${fmt(Math.round(f.half * 360000 / Math.PI) / 1000)}°`;
  if (f?.kind === 'line') return `Edge ${fmt(Math.round(f.length * 1000) / 1000)} mm`;
  if (f?.kind === 'circle') return `${f.ends ? 'Arc edge' : 'Circular edge'} Ø${fmt(Math.round(f.radius * 2000) / 1000)}`;
  if (f?.kind === 'curve') return `${f.closed ? 'Closed curve' : 'Curve'} ${fmt(Math.round(f.length * 100) / 100)} mm`;
  if (f?.kind === 'slot') return `${f.slotKind === 'arc' ? 'Arc slot' : 'Slot'} ${fmt(Math.round(f.length * 100) / 100)} mm`;
  const origin = /^origin:(xy|xz|yz)$/.exec(name);
  if (origin) return `${origin[1].toUpperCase()} plane`;
  const tail = name.split('|')[0].split('.').pop() ?? name;
  // (A side by position, `side2`, or by its sketch edge's id, `side[e3]`: R10a.)
  const side = /^side(\d+)$/.exec(tail), tagged = /^side\[([A-Za-z0-9_-]+)\]$/.exec(tail);
  return side ? `Side face ${Number(side[1]) + 1}` : tagged ? `Side face ${tagged[1]}` : tail === 'top' ? 'Top face' : tail === 'bottom' ? 'Bottom face' : tail;
}

export interface MateDraftGuideState {
  readonly step: 1 | 2 | 3;
  readonly step1Done: boolean;
  readonly step2Done: boolean;
  readonly headline: string;
  readonly tone: 'active' | 'ready' | 'error';
}

export function mateDraftGuide(
  draft: Pick<NonNullable<Assembly['draft']>, 'picks' | 'error' | 'kind'>,
  t?: StudioTranslateFn,
): MateDraftGuideState {
  const step1Done = Boolean(draft.picks[0]);
  const step2Done = Boolean(draft.picks[1]);
  if (draft.error) {
    return {
      step: step2Done ? 3 : step1Done ? 2 : 1,
      step1Done,
      step2Done,
      headline: t ? t('mate.guide.error') : 'Check mate conflict or pick compatible faces',
      tone: 'error',
    };
  }
  if (step1Done && step2Done) {
    const label = draft.kind === 'auto' ? (t ? t('mate.quick.auto') : 'Auto mate') : mateKindLabel(draft.kind, t);
    return {
      step: 3,
      step1Done: true,
      step2Done: true,
      headline: t ? t('mate.guide.ready', { kind: label.toLowerCase() }) : `Live ${label.toLowerCase()} preview active`,
      tone: 'ready',
    };
  }
  if (step1Done) {
    return {
      step: 2,
      step1Done: true,
      step2Done: false,
      headline: t ? t('mate.guide.step2') : 'Step 2 of 2 — Pick mating face or axis on moving part',
      tone: 'active',
    };
  }
  return {
    step: 1,
    step1Done: false,
    step2Done: false,
    headline: t ? t('mate.guide.step1') : 'Step 1 of 2 — Pick reference face or axis that stays',
    tone: 'active',
  };
}

export const QUICK_MATE_TYPES: readonly {
  readonly kind: MateKind | 'auto';
  readonly label: string;
  readonly labelKey: 'mate.quick.auto' | 'mate.quick.coincident' | 'mate.quick.concentric' | 'mate.quick.distance';
}[] = [
  { kind: 'auto', label: 'Auto', labelKey: 'mate.quick.auto' },
  { kind: 'coincident', label: 'Coincident', labelKey: 'mate.quick.coincident' },
  { kind: 'concentric', label: 'Concentric', labelKey: 'mate.quick.concentric' },
  { kind: 'distance', label: 'Offset', labelKey: 'mate.quick.distance' },
];

/** Mates: the list (pick one to edit or delete it), and "Add mate": a face that stays, then a face on the part to move. */
export function MatePanel({ assembly, instances, instance, onRefused, partBounds }: { assembly: Assembly; instances: PartInstance[]; instance?: string; onRefused(reason: string): void; partBounds?: Readonly<Record<string, Aabb3>> }) {
  const t = useStudioT();
  const { mates, problems, draft, tableFor } = assembly;
  const draftPanel = useRef<HTMLDivElement>(null);
  const [rematchSelection, setRematchSelection] = useState<Record<string, string>>({});
  const [dismissedRematch, setDismissedRematch] = useState<Record<string, true>>({});
  const [rematchStatus, setRematchStatus] = useState<string | null>(null);
  const drafting = !!draft;
  useEffect(() => {
    if (drafting) draftPanel.current?.scrollIntoView({ block: 'nearest' });
  }, [drafting]);
  // (A part inside a sub-assembly, `sub1/p2`: the names down the path, "Sub › Block B".)
  const partName = (part: string) => {
    if (part === BASE) return t('mate.basePart');
    const [host, ...path] = part.split('/');
    let at = instances.find(i => i.id === host);
    const names = [at?.name ?? host];
    for (const id of path) { at = at?.doc.instances?.find(i => i.id === id); names.push(at?.name ?? id); }
    return names.join(' › ');
  };
  const refText = (r: MateRef) => r.face ? `${partName(r.part)} · ${faceLabel(r.face, tableFor(r.part))}` : partName(r.part);
  const sel = mates.find(m => m.id === assembly.selected) ?? null;
  const problemOf = (id: string) => problems.find(p => p.mate === id);
  // What the selected part can still do: fixed, placed by typed numbers, or its mates' remaining freedom.
  const freedomText = (id: string) => {
    if (instances.find(i => i.id === id)?.grounded) return t('mate.freedom.fixed');
    const f = assembly.freedom[id];
    if (!f) return mates.some(m => m.b.part.split('/')[0] === id) ? t('mate.freedom.conflict') : t('mate.freedom.unmated');
    if (!f.turns && !f.slides) return t('mate.freedom.full');
    const parts: string[] = [];
    if (f.slides) parts.push(t(f.slides > 1 ? 'mate.freedom.slides' : 'mate.freedom.slide', { count: f.slides }));
    if (f.turns) parts.push(t(f.turns > 1 ? 'mate.freedom.turns' : 'mate.freedom.turn', { count: f.turns }));
    return t('mate.freedom.free', { detail: parts.join(' · ') });
  };
  const groundedInMate = (m: Mate): PartInstance | undefined => {
    const hosts = [hostOf(m.b.part), hostOf(m.a.part)];
    for (const hid of hosts) {
      if (hid === BASE) continue;
      const found = instances.find(i => i.id === hid && i.grounded);
      if (found) return found;
    }
    return undefined;
  };
  const rematchDiagnostics: BrokenMateDiagnostic[] = buildBrokenMateDiagnostics(mates, tableFor, {
    labelOf: (faceId, table) => faceLabel(faceId, table as FaceTable),
    reasons: {
      sameName: t('mate.rematch.reasonSameName'),
      sideMatch: t('mate.rematch.reasonSideMatch'),
      compatibleGeometry: t('mate.rematch.reasonCompatible'),
      availableFace: t('mate.rematch.reasonFallback'),
    },
  }).filter(d => !dismissedRematch[`${d.mateId}:${d.side}:${d.missingFaceId}`]);
  const mateEntry = canEnterMateCreation(instances.map(() => ({ kind: 'instance' })));
  const existingMateLabels = mates.map((m, idx) => mateLabel(m, idx));
  const sanitizeDraftRefusal = (rawError: string, candidateLabel: string): string => {
    const match = /^Conflicts with\s+([^:]+):\s*(.+)$/i.exec(rawError.trim());
    if (!match) return rawError;
    const summary = filterExistingMateConflicts(candidateLabel, existingMateLabels, [
      { mateId: match[1].trim(), reason: match[2].trim() },
    ]);
    if (summary.hasSelfConflictFiltered && summary.conflicts.length === 0) {
      return t('diag.mate.selfConflictFiltered');
    }
    return summary.message;
  };
  const buriedOverlaps: BuriedOverlapFinding[] = (() => {
    if (!partBounds) return [];
    const seen = new Set<string>();
    const findings: BuriedOverlapFinding[] = [];
    for (const m of mates) {
      const a = hostOf(m.a.part);
      const b = hostOf(m.b.part);
      if (a === b) continue;
      const key = a < b ? `${a}::${b}` : `${b}::${a}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const boundsA = partBounds[a];
      const boundsB = partBounds[b];
      if (!boundsA || !boundsB) continue;
      const finding = detectBuriedFootprintOverlap({
        partA: partName(a),
        partB: partName(b),
        boundsA,
        boundsB,
      });
      if (finding.status !== 'clear') findings.push(finding);
    }
    return findings;
  })();
  return (
    <aside className="card props" aria-label="Mates" data-mate-placed-count={mateEntry.placedCount}>
      <div className="card-title">{t('mate.panelTitle')} <span className="muted">{mates.length || ''}</span>
        {!draft && <Button variant="ghost" style={{ marginLeft: 'auto' }} onClick={assembly.start}>{t('mate.addMate')}</Button>}</div>
      {instance && !draft && !instances.find(i => i.id === instance)?.pattern && <LockRow instance={instance} instances={instances} t={t} onLock={to => { const why = assembly.lock(instance, to); if (why) onRefused(why); }} />}
      {instance && !draft && <div className="kv" aria-label="Freedom">{instances.find(i => i.id === instance)?.name ?? instance} <b>{freedomText(instance)}</b></div>}
      {draft && (() => {
        const guide = mateDraftGuide(draft, t);
        const prereq = evaluateMatePrerequisites(draft.kind, tableFor, instances, mates);
        const pickedPart = draft.picks[0]?.ref.part;
        return <div ref={draftPanel} className="mate-draft" style={{ display: 'grid', gap: 6, marginBottom: 8 }}>
        <div
          data-mate-step-guide
          data-mate-step={guide.step}
          className="rounded-md border border-border/70 bg-background/50 p-2"
        >
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.05em]">
            <span className={guide.step1Done ? 'text-emerald-600 dark:text-emerald-400' : guide.step === 1 ? 'text-primary' : 'text-muted-foreground'}>
              {guide.step1Done ? `✓ ${t('mate.step1Label')}` : t('mate.step1Label')}
            </span>
            <span className="text-muted-foreground">→</span>
            <span className={guide.step2Done ? 'text-emerald-600 dark:text-emerald-400' : guide.step === 2 ? 'text-primary' : 'text-muted-foreground'}>
              {guide.step2Done ? `✓ ${t('mate.step2Label')}` : t('mate.step2Label')}
            </span>
          </div>
          <div
            role="status"
            data-mate-guide-status
            className={
              'mt-1 text-[11px] '
              + (guide.tone === 'error'
                ? 'text-destructive'
                : guide.tone === 'ready'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-muted-foreground')
            }
          >
            {guide.headline}
          </div>
        </div>
        <div className="grid grid-cols-4 gap-1" role="group" aria-label="Quick mate types" data-mate-quick-types>
          {QUICK_MATE_TYPES.map(item => {
            const active = draft.kind === item.kind;
            return (
              <Button
                key={item.kind}
                type="button"
                size="xs"
                variant={active ? 'secondary' : 'outline'}
                data-mate-quick-type={item.kind}
                aria-pressed={active}
                onClick={() => assembly.setDraft({
                  kind: item.kind,
                  ...(item.kind === 'distance' ? { distance: draft.distance ?? 5 } : {}),
                })}
                className="h-6 px-1 text-[10px]"
              >
                {t(item.labelKey)}
              </Button>
            );
          })}
        </div>
        <label className={FIELD}><span>{t('mate.field.type')}</span>
          <NativeSelect className={CONTROL} aria-label="Mate type" value={draft.kind} onChange={e => {
            const nextKind = e.target.value as MateKind | 'auto';
            assembly.setDraft({
              kind: nextKind,
              ...(nextKind === 'ball' || nextKind === 'universal' || nextKind === 'cylindrical' || nextKind === 'gear' || nextKind === 'rack-pinion' ? { flip: false } : {}),
            });
          }}>
            <option value="auto">{t('mate.quick.auto')}</option>
            {(Object.keys(KIND_LABEL) as MateKind[]).filter(k => k !== 'lock').map(k => <option key={k} value={k}>{mateKindLabel(k, t)}</option>)}
          </NativeSelect></label>
        {prereq && (
          <div
            data-mate-prereq-guide={prereq.kind}
            data-mate-prereq-severity={prereq.severity}
            className={
              'rounded-md border p-2 text-[11px] leading-snug '
              + (prereq.severity === 'missing'
                ? 'border-destructive/45 bg-destructive/10 text-destructive'
                : prereq.severity === 'warn'
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                  : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200')
            }
          >
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.04em]">
              {t('mate.prereq.title', { kind: mateKindLabel(prereq.kind, t) })}
            </div>
            <ul className="m-0 list-none space-y-1 p-0">
              {prereq.checks.map(chk => (
                <li key={chk.id} data-mate-prereq-met={chk.met ? 'true' : 'false'} className="flex items-start gap-1.5">
                  <span className="shrink-0 font-bold" aria-hidden="true">{chk.met ? '✓' : '!'}</span>
                  <span>{t(chk.messageKey, chk.vars)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {draft.kind === 'distance' && <NumberField label={t('mate.field.distance')} ariaName="distance" value={draft.distance} onCommit={v => assembly.setDraft({ distance: v })} />}
        {draft.kind === 'angle' && <NumberField label={t('mate.field.angle')} ariaName="angle" unit="°" value={draft.angle} onCommit={v => assembly.setDraft({ angle: v })} />}
        {draft.kind === 'gear' && (
          <>
            <NumberField label={t('mate.field.ratio')} ariaName="ratio" unit="" value={draft.ratio ?? 1} onCommit={v => assembly.setDraft({ ratio: v, teethA: undefined, teethB: undefined })} />
            <NumberField label={t('mate.field.teethA')} ariaName="teeth a" unit="T" value={draft.teethA ?? 20} onCommit={v => {
              const tb = draft.teethB ?? 20;
              assembly.setDraft({ teethA: v, teethB: tb, ratio: tb > 0 ? v / tb : 1 });
            }} />
            <NumberField label={t('mate.field.teethB')} ariaName="teeth b" unit="T" value={draft.teethB ?? 20} onCommit={v => {
              const ta = draft.teethA ?? 20;
              assembly.setDraft({ teethA: ta, teethB: v, ratio: v > 0 ? ta / v : 1 });
            }} />
            <label className="field check-row"><span>{t('mate.field.reverse')}</span>
              <Checkbox className={TICK} aria-label="Draft gear reverse" checked={!!draft.reverse} onChange={e => assembly.setDraft({ reverse: e.target.checked })} /></label>
          </>
        )}
        {draft.kind === 'rack-pinion' && (
          <>
            <NumberField label={t('mate.field.pitchRadius')} ariaName="pitch radius" unit="mm" value={draft.pitchRadius ?? 20} onCommit={v => assembly.setDraft({ pitchRadius: v })} />
            <label className="field check-row"><span>{t('mate.field.reverse')}</span>
              <Checkbox className={TICK} aria-label="Draft rack-pinion reverse" checked={!!draft.reverse} onChange={e => assembly.setDraft({ reverse: e.target.checked })} /></label>
          </>
        )}
        {draft.kind === 'screw' && (
          <>
            <NumberField label={t('mate.field.pitch')} ariaName="pitch" unit="mm/rev" value={draft.pitchMmPerRev ?? 2} onCommit={v => assembly.setDraft({ pitchMmPerRev: v })} />
            <label className={FIELD}><span>{t('mate.field.hand')}</span>
              <NativeSelect className={CONTROL} aria-label="Draft screw hand" value={draft.hand ?? 'right'} onChange={e => assembly.setDraft({ hand: e.target.value as ScrewHand })}>
                <option value="right">{t('mate.field.rightHand')}</option>
                <option value="left">{t('mate.field.leftHand')}</option>
              </NativeSelect></label>
          </>
        )}
        {draft.kind === 'path' && <label className={FIELD}><span>{t('mate.field.orientation')}</span>
          <NativeSelect className={CONTROL} aria-label="Draft path orientation" value={draft.orientation ?? 'tangent'} onChange={e => assembly.setDraft({ orientation: e.target.value as PathOrientation })}>
            <option value="free">{t('mate.field.orientFree')}</option>
            <option value="tangent">{t('mate.field.orientTangent')}</option>
            <option value="up-locked">{t('mate.field.orientUpLocked')}</option>
          </NativeSelect></label>}
        {draft.kind !== 'concentric' && draft.kind !== 'slot' && draft.kind !== 'ball' && draft.kind !== 'universal' && draft.kind !== 'cylindrical' && draft.kind !== 'gear' && draft.kind !== 'rack-pinion' && <label className="field check-row"><span>{t('mate.field.flip')}</span>
          <Checkbox className={TICK} aria-label="Mate flip" checked={draft.flip} onChange={e => assembly.setDraft({ flip: e.target.checked })} /></label>}
        <div className="kv">{t('mate.slot.stays')} <b>{draft.picks[0] ? refText(draft.picks[0].ref) : t('mate.slot.clickFace')}</b></div>
        <div className="kv">{t('mate.slot.moves')} <b>{draft.picks[1] ? refText(draft.picks[1].ref) : draft.picks[0] ? t('mate.slot.clickOtherFace') : '—'}</b></div>
        {draft.error && <div className="hud-error" role="status" aria-label="Mate refused" data-mate-refusal-sanitized="true"><div className="hud-error-title">{t('mate.refusedTitle')}</div>{sanitizeDraftRefusal(draft.error, `${draft.kind} ${mates.length + 1}`)}</div>}
        {draft.kind === 'universal' && <div className="empty" aria-label="Universal axes">{t('mate.draftHelp.universal')}</div>}
        {draft.kind === 'cylindrical' && <div className="empty" aria-label="Cylindrical axes">{t('mate.draftHelp.cylindrical')}</div>}
        {draft.kind === 'path' && <div className="empty" aria-label="Path mate help">{t('mate.draftHelp.path')}</div>}
        {draft.kind === 'slot' && <div className="empty" aria-label="Slot mate help">{t('mate.draftHelp.slot')}</div>}
        {draft.kind === 'gear' && <div className="empty" aria-label="Gear mate help">{t('mate.draftHelp.gear')}</div>}
        {draft.kind === 'rack-pinion' && <div className="empty" aria-label="Rack-and-pinion mate help">{t('mate.draftHelp.rackPinion')}</div>}
        {draft.kind === 'screw' && <div className="empty" aria-label="Screw mate help">{t('mate.draftHelp.screw')}</div>}
        <div className="text-[10px] text-muted-foreground">{t('mate.picker.viewportHint')}</div>
        <PlanePicker instances={instances} step={guide.step} pickedPart={pickedPart} t={t} onPick={assembly.pickFace} />
        <ReferencePicker instances={instances} tableFor={tableFor} step={guide.step} pickedPart={pickedPart} t={t} onPick={assembly.pickFace} />
        <details>
          <summary>{t('mate.help.summary')}</summary>
          <div className="empty">{t('mate.help.body')}</div>
          {(draft.kind === 'universal' || draft.kind === 'cylindrical') && <div className="empty">Mate connector limits are unavailable. Robot motion uses {draft.kind === 'universal' ? 'two rotation axes' : 'one axial slide and one rotation'} and a logical intermediate link. Coupled mates and closed loops are unsupported.</div>}
        </details>
        <div className="flex flex-wrap gap-1"><Button variant="ghost" onClick={assembly.cancel}>{t('mate.action.cancel')}</Button></div>
      </div>;
      })()}
      {!draft && problems.length > 0 && (
        <div className="hud-error" role="status" aria-label="Mate conflicts" data-mate-conflict-actions style={{ marginBottom: 8 }}>
          <div className="hud-error-title">{t('mate.conflictsTitle', { count: problems.length })}</div>
          {problems.map(p => {
            const idx = mates.findIndex(m => m.id === p.mate);
            const mate = idx >= 0 ? mates[idx] : undefined;
            const label = mate ? mateLabel(mate, idx) : p.mate;
            const groundedPart = mate ? groundedInMate(mate) : undefined;
            return (
              <div key={p.mate} className="mt-1.5 border-t border-destructive/20 pt-1.5 first:mt-1 first:border-t-0 first:pt-0">
                <div><b>{label}</b>: {p.reason}</div>
                {mate && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    <Button type="button" size="xs" variant="outline" data-conflict-action="inspect" className="h-5 px-1.5 text-[10px]" onClick={() => assembly.select(mate.id)}>
                      {t('mate.conflict.inspect')}
                    </Button>
                    {canFlipMateForRecovery(mate.kind) && (
                      <Button type="button" size="xs" variant="outline" data-conflict-action="flip" className="h-5 px-1.5 text-[10px]" onClick={() => {
                        const why = assembly.edit(mate.id, { flip: !mate.flip });
                        if (why) onRefused(why);
                      }}>
                        {t('mate.conflict.flip')}
                      </Button>
                    )}
                    {groundedPart && (
                      <Button type="button" size="xs" variant="outline" data-conflict-action="unfix" className="h-5 px-1.5 text-[10px]" onClick={() => {
                        const why = assembly.ground(groundedPart.id, false);
                        if (why) onRefused(why);
                      }}>
                        {t('mate.conflict.unfix', { part: groundedPart.name })}
                      </Button>
                    )}
                    <Button type="button" size="xs" variant="destructive" data-conflict-action="delete" className="h-5 px-1.5 text-[10px]" onClick={() => assembly.remove(mate.id)}>
                      {t('mate.conflict.delete')}
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {!draft && rematchStatus && (
        <div role="status" data-mate-rematch-status className="mb-2 rounded border border-border px-2 py-1 text-[10px] text-muted-foreground">
          {rematchStatus}
        </div>
      )}
      {!draft && rematchDiagnostics.length > 0 && (
        <div className="mb-2 rounded border border-amber-500/40 bg-amber-500/10 p-2 text-[11px]" role="region" aria-label={t('mate.rematch.title')} data-mate-rematch-panel>
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.04em]">{t('mate.rematch.title')}</div>
          <div className="mb-1.5 text-[10px] text-muted-foreground">{t('mate.rematch.confirmHint')}</div>
          {rematchDiagnostics.map(diag => {
            const key = `${diag.mateId}:${diag.side}:${diag.missingFaceId}`;
            const mateIndex = mates.findIndex(m => m.id === diag.mateId);
            const mate = mateIndex >= 0 ? mates[mateIndex] : undefined;
            if (!mate) return null;
            const ranked = rankMateRematchCandidates(diag.candidates);
            const chosenFaceId = rematchSelection[key] && ranked.some(c => c.faceId === rematchSelection[key])
              ? rematchSelection[key]
              : ranked[0]?.faceId ?? '';
            const chosenCandidate = ranked.find(c => c.faceId === chosenFaceId);
            const sideLabel = diag.side === 'a' ? t('mate.rematch.sideA') : t('mate.rematch.sideB');
            return (
              <div key={key} data-mate-rematch-item={key} className="mt-1.5 border-t border-border/50 pt-1.5 first:mt-0 first:border-t-0 first:pt-0">
                <div className="font-medium">{t('mate.rematch.missingRef', { side: sideLabel, part: partName(diag.partId) })}</div>
                {ranked.length === 0 ? (
                  <div className="mt-1 text-[10px] text-muted-foreground">{t('mate.rematch.none', { part: partName(diag.partId) })}</div>
                ) : (
                  <div className="mt-1 flex flex-col gap-1">
                    {ranked.map(c => (
                      <button
                        key={c.faceId}
                        type="button"
                        data-mate-rematch-candidate={c.faceId}
                        data-mate-rematch-tier={c.tier}
                        aria-pressed={chosenFaceId === c.faceId}
                        onClick={() => setRematchSelection(prev => ({ ...prev, [key]: c.faceId }))}
                        className={'flex items-center justify-between rounded border px-1.5 py-0.5 text-left text-[10px] ' + (chosenFaceId === c.faceId ? 'border-primary bg-background font-medium' : 'border-border/60 bg-background/50')}
                      >
                        <span className="truncate">{c.label} · {c.reason}</span>
                        <span className="ml-1 shrink-0 font-mono tabular-nums">{t(`mate.rematch.tier.${c.tier}` as const)} {Math.round(c.confidence * 100)}%</span>
                      </button>
                    ))}
                  </div>
                )}
                <div className="mt-1.5 flex flex-wrap gap-1">
                  <Button
                    type="button"
                    size="xs"
                    variant="default"
                    data-mate-rematch-apply="true"
                    disabled={!chosenFaceId}
                    title={chosenFaceId ? t('mate.rematch.apply') : t('mate.rematch.none', { part: partName(diag.partId) })}
                    onClick={() => {
                      if (!chosenFaceId) return;
                      const updated = applyMateRematch(mate, diag.side, chosenFaceId);
                      const patch = diag.side === 'a' ? { a: updated.a } : { b: updated.b };
                      const why = assembly.edit(mate.id, patch);
                      if (why) {
                        onRefused(why);
                        return;
                      }
                      setRematchStatus(t('mate.rematch.applied', {
                        mate: mateLabel(mate, mateIndex),
                        face: chosenCandidate?.label ?? chosenFaceId,
                      }));
                    }}
                  >
                    {t('mate.rematch.apply')}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    data-mate-rematch-dismiss="true"
                    onClick={() => setDismissedRematch(prev => ({ ...prev, [key]: true }))}
                  >
                    {t('mate.rematch.cancel')}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {mates.map((m, i) => {
        const p = problemOf(m.id);
        const gearRatio = m.kind === 'gear' ? (m.ratio ?? (m.teethA && m.teethB ? m.teethA / m.teethB : 1)) : 1;
        const summary = m.kind === 'distance' ? ` · ${fmt(m.distance ?? 0)} mm`
          : m.kind === 'angle' ? ` · ${fmt(m.angle ?? 0)}°`
          : (m.kind === 'path' || m.kind === 'slot') ? (m.pathDistance !== undefined ? ` · s=${fmt(Math.round(m.pathDistance * 100) / 100)} mm` : m.pathRatio !== undefined ? ` · u=${Math.round(m.pathRatio * 1000) / 1000}` : ` · ${t('mate.summary.free')}`)
          : m.kind === 'gear' ? ` · ${fmt(Math.round(gearRatio * 1000) / 1000)}:1${m.reverse ? ' rev' : ''}${m.driveAngle !== undefined ? ` · ${fmt(Math.round(m.driveAngle * 100) / 100)}°` : ''}`
          : m.kind === 'rack-pinion' ? ` · R=${fmt(m.pitchRadius ?? 0)} mm${m.reverse ? ' rev' : ''}${m.driveDistance !== undefined ? ` · ${fmt(Math.round(m.driveDistance * 100) / 100)} mm` : m.driveAngle !== undefined ? ` · ${fmt(Math.round(m.driveAngle * 100) / 100)}°` : ''}`
          : m.kind === 'screw' ? ` · P=${fmt(m.pitchMmPerRev ?? 0)} mm ${m.hand === 'left' ? 'LH' : 'RH'}${m.driveAngle !== undefined ? ` · ${fmt(Math.round(m.driveAngle * 100) / 100)}°` : m.driveDistance !== undefined ? ` · ${fmt(Math.round(m.driveDistance * 100) / 100)} mm` : ''}`
          : '';
        return <button key={m.id} className={'ol mate' + (sel?.id === m.id ? ' sel' : '')} style={p ? { color: 'var(--warn)' } : undefined}
          title={p ? p.reason : `${refText(m.a)} → ${refText(m.b)}`} onClick={() => assembly.select(sel?.id === m.id ? null : m.id)}>
          <Icon name={p ? 'link_off'
            : m.kind === 'concentric' ? 'radio_button_checked'
            : m.kind === 'distance' ? 'straighten'
            : m.kind === 'angle' ? 'square_foot'
            : m.kind === 'tangent' ? 'radio_button_unchecked'
            : m.kind === 'lock' ? 'lock'
            : m.kind === 'path' ? 'polyline'
            : m.kind === 'slot' ? 'conversion_path'
            : m.kind === 'gear' ? 'settings'
            : m.kind === 'rack-pinion' ? 'swap_horiz'
            : m.kind === 'screw' ? 'refresh'
            : 'link'} small />
          {mateLabel(m, i)}{summary}<span className="muted"> · {partName(m.b.part)}</span></button>;
      })}
      {sel && <MateEditor key={sel.id} mate={sel} instances={instances} problem={problemOf(sel.id)?.reason} tableFor={tableFor} refText={refText} t={t}
        groundedPart={groundedInMate(sel)}
        onUnfix={id => { const why = assembly.ground(id, false); if (why) onRefused(why); }}
        onEdit={patch => { const why = assembly.edit(sel.id, patch); if (why) onRefused(why); }} onDelete={() => assembly.remove(sel.id)} />}
      {!draft && !mateEntry.canEnter && (
        <div
          className="rounded border border-border/60 bg-muted/30 p-2 text-[11px] text-muted-foreground"
          role="status"
          data-mate-entry-blocked={mateEntry.reason}
        >
          {t('diag.mate.noPlacedInstances')}
        </div>
      )}
      {buriedOverlaps.length > 0 && (
        <div
          className="hud-error"
          role="status"
          aria-label={t('diag.assembly.buriedOverlapTitle')}
          data-buried-overlap-list="true"
        >
          <div className="hud-error-title">{t('diag.assembly.buriedOverlapTitle')}</div>
          {buriedOverlaps.map(f => (
            <div key={`${f.partA}::${f.partB}`} data-buried-overlap-status={f.status}>
              {f.status === 'excluded'
                ? t('diag.assembly.matedPairExcluded', { partA: f.partA, partB: f.partB })
                : t('diag.assembly.buriedOverlap', {
                    partA: f.partA,
                    partB: f.partB,
                    vol: f.overlapVolumeMm3.toFixed(1),
                  })}
            </div>
          ))}
        </div>
      )}
      {!mates.length && !draft && <div className="empty">{t('mate.empty.none')}</div>}
      {!!mates.length && <div className="empty" style={{ marginTop: 6 }}>{t('mate.empty.footer')}</div>}
    </aside>
  );
}

function MateEditor({ mate, instances, problem, tableFor, refText, t, groundedPart, onUnfix, onEdit, onDelete }: {
  mate: Mate; instances: PartInstance[]; problem?: string; tableFor(part: string): FaceTable | undefined; refText(r: MateRef): string;
  t: StudioTranslateFn;
  groundedPart?: PartInstance;
  onUnfix?(id: string): void;
  onEdit(patch: Partial<Mate>): void; onDelete(): void;
}) {
  const fa = tableFor(mate.a.part)?.[mate.a.face], fb = tableFor(mate.b.part)?.[mate.b.face];
  let kinds: MateKind[] = [mate.kind];
  if (fa && fb) { try { kinds = mateKindsOf({ a: mate.a, b: mate.b }, { a: fa, b: fb }); } catch { /* Keep the selected kind visible for an invalid saved connector. */ } }
  if (mate.kind !== 'lock' && mate.kind !== 'cam') kinds = [...kinds, ...(['fastened', 'ball', 'universal', 'cylindrical', 'gear', 'rack-pinion', 'screw'] as const).filter(k => !kinds.includes(k))];
  if (!kinds.includes(mate.kind)) kinds = [mate.kind, ...kinds];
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
        <NativeSelect className={CONTROL} aria-label="Edit mate type" value={mate.kind} onChange={e => {
          const kind = e.target.value as MateKind;
          if (kind === 'fastened' || kind === 'ball' || kind === 'universal' || kind === 'cylindrical') { onEdit({ kind }); return; }
          if (kind === 'path') { onEdit({ kind, orientation: mate.orientation ?? 'tangent', pathRatio: mate.pathRatio ?? 0.5 }); return; }
          if (kind === 'slot') { onEdit({ kind, pathRatio: mate.pathRatio ?? 0.5 }); return; }
          if (kind === 'gear') { onEdit({ kind, ratio: mate.ratio ?? 1 }); return; }
          if (kind === 'rack-pinion') { onEdit({ kind, pitchRadius: mate.pitchRadius ?? 20 }); return; }
          if (kind === 'screw') { onEdit({ kind, pitchMmPerRev: mate.pitchMmPerRev ?? 2, hand: mate.hand ?? 'right' }); return; }
          onEdit({ kind, distance: kind === 'distance' ? mate.distance ?? 0 : undefined, angle: kind === 'angle' ? mate.angle ?? 90 : undefined, ...(kind === 'concentric' ? { flip: undefined } : {}) });
        }}>{kinds.map(k => <option key={k} value={k}>{mateKindLabel(k, t)}</option>)}</NativeSelect></label>
      {mate.kind === 'distance' && <NumberField label={t('mate.field.distance')} ariaName="distance" value={mate.distance ?? 0} onCommit={v => onEdit({ distance: v })} />}
      {mate.kind === 'angle' && <NumberField label={t('mate.field.angle')} ariaName="angle" unit="°" value={mate.angle ?? 0} onCommit={v => onEdit({ angle: v })} />}
      {mate.kind === 'path' && (
        <>
          <label className={FIELD}><span>{t('mate.field.orientation')}</span>
            <NativeSelect className={CONTROL} aria-label="Path orientation" value={mate.orientation ?? 'free'} onChange={e => onEdit({ orientation: e.target.value as PathOrientation })}>
              <option value="free">{t('mate.field.orientFree')}</option>
              <option value="tangent">{t('mate.field.orientTangent')}</option>
              <option value="up-locked">{t('mate.field.orientUpLocked')}</option>
            </NativeSelect></label>
          {mate.orientation === 'up-locked' && (
            <div className="grid gap-1" aria-label="Path up vector">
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
            <NativeSelect className={CONTROL} aria-label={`${kindWord} parameter mode`} value={paramMode} onChange={e => {
              const mode = e.target.value as 'ratio' | 'distance' | 'free';
              if (mode === 'ratio') onEdit({ pathRatio: Math.round(liveU * 1000) / 1000 });
              else if (mode === 'distance') onEdit({ pathDistance: Math.round(liveS * 1000) / 1000 });
              else onEdit({ pathRatio: undefined, pathDistance: undefined });
            }}>
              <option value="ratio">{t('mate.drive.ratio')}</option>
              <option value="distance">{t('mate.drive.arcLengthRange', { total: fmt(Math.round(totalLen * 100) / 100) })}</option>
              <option value="free">{t('mate.drive.freeDrag')}</option>
            </NativeSelect></label>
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
        <div className="grid gap-1.5" aria-label="Gear link controls">
          <NumberField label={t('mate.field.ratio')} ariaName="ratio" unit="" value={Math.round(gearRatio * 10000) / 10000} onCommit={v => onEdit({ ratio: v })} />
          {mate.teethA !== undefined && mate.teethB !== undefined && (
            <>
              <NumberField label={t('mate.field.teethA')} ariaName="teeth a" unit="T" value={mate.teethA} onCommit={v => onEdit({ teethA: v, teethB: mate.teethB })} />
              <NumberField label={t('mate.field.teethB')} ariaName="teeth b" unit="T" value={mate.teethB} onCommit={v => onEdit({ teethA: mate.teethA, teethB: v })} />
            </>
          )}
          <label className="field check-row"><span>{t('mate.field.reverseInternal')}</span>
            <Checkbox className={TICK} aria-label="Gear reverse" checked={!!mate.reverse} onChange={e => onEdit({ reverse: e.target.checked })} /></label>
          <label className="grid gap-1" style={{ fontSize: 11 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>{t('mate.drive.driveTheta')}</span>
              <b aria-label="Gear readout">A = {fmt(Math.round(gearDeg * 100) / 100)}° · B = {fmt(Math.round(gearB * 100) / 100)}°</b>
            </div>
            <Slider
              aria-label="Gear drive angle slider"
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
          <div className="empty" aria-label="Gear freedom">
            {t(mate.reverse ? 'mate.freedom.gearInternal' : 'mate.freedom.gearExternal', { ratio: fmt(Math.round(gearRatio * 10000) / 10000) })}
          </div>
        </div>
      )}
      {mate.kind === 'rack-pinion' && (
        <div className="grid gap-1.5" aria-label="Rack-pinion link controls">
          <NumberField label={t('mate.field.pitchRadius')} ariaName="pitch radius" unit="mm" value={rackR} onCommit={v => onEdit({ pitchRadius: v })} />
          <label className="field check-row"><span>{t('mate.field.reverse')}</span>
            <Checkbox className={TICK} aria-label="Rack-pinion reverse" checked={!!mate.reverse} onChange={e => onEdit({ reverse: e.target.checked })} /></label>
          <label className={FIELD}><span>{t('mate.field.drive')}</span>
            <NativeSelect className={CONTROL} aria-label="Rack-pinion parameter mode" value={rackMode} onChange={e => {
              const mode = e.target.value as 'angle' | 'distance' | 'free';
              if (mode === 'angle') onEdit({ driveAngle: Math.round(rackDeg * 100) / 100 });
              else if (mode === 'distance') onEdit({ driveDistance: Math.round(rackDist * 1000) / 1000 });
              else onEdit({ driveAngle: undefined, driveDistance: undefined });
            }}>
              <option value="angle">{t('mate.drive.pinionAngleUnit')}</option>
              <option value="distance">{t('mate.drive.rackTravelUnit')}</option>
              <option value="free">{t('mate.drive.freeDrag')}</option>
            </NativeSelect></label>
          <label className="grid gap-1" style={{ fontSize: 11 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>{rackMode === 'distance' ? t('mate.drive.rackTravelX') : t('mate.drive.pinionAngleTheta')}</span>
              <b aria-label="Rack-pinion readout">θ = {fmt(Math.round(rackDeg * 100) / 100)}° · Δx = {fmt(Math.round(rackDist * 1000) / 1000)} mm</b>
            </div>
            <Slider
              aria-label="Rack-pinion drive slider"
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
          <div className="empty" aria-label="Rack-pinion freedom">
            {t('mate.freedom.rackPinion', { sign: mate.reverse ? '−' : '+', radius: fmt(rackR) })}
          </div>
        </div>
      )}
      {mate.kind === 'screw' && (
        <div className="grid gap-1.5" aria-label="Screw link controls">
          <NumberField label={t('mate.field.pitch')} ariaName="pitch" unit="mm/rev" value={screwPitch} onCommit={v => onEdit({ pitchMmPerRev: v })} />
          <label className={FIELD}><span>{t('mate.field.hand')}</span>
            <NativeSelect className={CONTROL} aria-label="Screw hand" value={mate.hand ?? 'right'} onChange={e => onEdit({ hand: e.target.value as ScrewHand })}>
              <option value="right">{t('mate.field.rightHand')}</option>
              <option value="left">{t('mate.field.leftHand')}</option>
            </NativeSelect></label>
          <label className={FIELD}><span>{t('mate.field.drive')}</span>
            <NativeSelect className={CONTROL} aria-label="Screw parameter mode" value={screwMode} onChange={e => {
              const mode = e.target.value as 'angle' | 'distance' | 'free';
              if (mode === 'angle') onEdit({ driveAngle: Math.round(screwDeg * 100) / 100 });
              else if (mode === 'distance') onEdit({ driveDistance: Math.round(screwDist * 1000) / 1000 });
              else onEdit({ driveAngle: undefined, driveDistance: undefined });
            }}>
              <option value="angle">{t('mate.drive.rotationUnit')}</option>
              <option value="distance">{t('mate.drive.axialTravelUnit')}</option>
              <option value="free">{t('mate.drive.freeDrag')}</option>
            </NativeSelect></label>
          <label className="grid gap-1" style={{ fontSize: 11 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>{screwMode === 'distance' ? t('mate.drive.axialTravelZ') : t('mate.drive.rotationTheta')}</span>
              <b aria-label="Screw readout">θ = {fmt(Math.round(screwDeg * 100) / 100)}° · Δz = {fmt(Math.round(screwDist * 1000) / 1000)} mm</b>
            </div>
            <Slider
              aria-label="Screw drive slider"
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
          <div className="empty" aria-label="Screw freedom">
            {t('mate.freedom.screw', { sign: mate.hand === 'left' ? '−' : '+', pitch: fmt(screwPitch), hand: t(mate.hand === 'left' ? 'mate.hand.left' : 'mate.hand.right') })}
          </div>
        </div>
      )}
      {mate.kind === 'fastened' && <div className="empty" aria-label="Fastened freedom">{t('mate.freedom.fastened')}</div>}
      {mate.kind === 'cylindrical' ? <div className="empty" aria-label="Cylindrical freedom">{t('mate.freedom.cylindrical')}</div> : mate.kind === 'universal' ? <div className="empty" aria-label="Universal freedom">{t('mate.freedom.universal')}</div> : mate.kind === 'ball' ? <div className="empty" aria-label="Ball freedom">{t('mate.freedom.ball')}</div> : mate.kind === 'lock' ? <div className="empty">{t('mate.freedom.lock', { part: refText(mate.a) })}</div>
        : (mate.kind === 'gear' || mate.kind === 'rack-pinion') ? null
        : (mate.kind === 'concentric' || mate.kind === 'slot' || mate.kind === 'screw')
        ? <label className={FIELD}><span>{t('mate.field.axes')}</span>
          <NativeSelect className={CONTROL} aria-label="Mate axes" value={mate.flip === undefined ? 'either' : mate.flip ? 'reversed' : 'same'}
            onChange={e => onEdit({ flip: e.target.value === 'either' ? undefined : e.target.value === 'reversed' })}>
            <option value="either">{t('mate.field.axesEither')}</option><option value="same">{t('mate.field.axesSame')}</option><option value="reversed">{t('mate.field.axesReversed')}</option>
          </NativeSelect></label>
        : <label className="field check-row"><span>{t('mate.field.flip')}</span>
          <Checkbox className={TICK} aria-label="Edit mate flip" checked={!!mate.flip} onChange={e => onEdit({ flip: e.target.checked || undefined })} /></label>}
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
      <div className="flex flex-wrap gap-1"><Button variant="ghost" onClick={onDelete}>{t('mate.action.delete')}</Button></div>
    </div>
  );
}

/** Locks the selected part to another part (or the base part) where it stands. */
function LockRow({ instance, instances, t, onLock }: { instance: string; instances: PartInstance[]; t: StudioTranslateFn; onLock(to: string): void }) {
  const [to, setTo] = useState(BASE);
  return (
    <label className={FIELD}><span>{t('mate.field.lockTo')}</span>
      <span style={{ display: 'flex', gap: 6, minWidth: 0 }}>
        <NativeSelect className={CONTROL} aria-label="Lock to" value={to} onChange={e => setTo(e.target.value)} style={{ flex: 1, minWidth: 0 }}>
          <option value={BASE}>{t('mate.basePart')}</option>
          {instances.filter(i => i.id !== instance).map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
        </NativeSelect>
        <Button type="button" variant="ghost" onClick={() => onLock(to)}>{t('mate.action.lock')}</Button>
      </span></label>
  );
}

/** An origin plane of a part as the next pick: the part, then XY, XZ or YZ. */
function PlanePicker({ instances, step, pickedPart, t, onPick }: {
  instances: PartInstance[]; step: 1 | 2 | 3; pickedPart?: string; t: StudioTranslateFn; onPick(ref: MateRef): void;
}) {
  const [part, setPart] = useState(() => defaultPartForMateStep(instances, step, pickedPart));
  useEffect(() => {
    if (step === 2 && pickedPart) {
      setPart(defaultPartForMateStep(instances, step, pickedPart));
    }
  }, [step, pickedPart, instances]);
  return (<>
    <label className={FIELD}><span>{step === 2 ? t('mate.picker.planeStep2') : t('mate.picker.planeStep1')}</span>
      <NativeSelect className={CONTROL} aria-label="Plane of" value={part} onChange={e => setPart(e.target.value)}>
        <option value={BASE}>{t('mate.basePart')}</option>
        {instances.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
      </NativeSelect></label>
    <div className="row-actions" style={{ display: 'flex', gap: 6, paddingLeft: 84 }}>
      {(['xy', 'xz', 'yz'] as const).map(p => <Button key={p} type="button" variant="ghost" aria-label={`Pick ${p.toUpperCase()} plane`} onClick={() => onPick({ part, face: `origin:${p}` })}>{p.toUpperCase()}</Button>)}
    </div>
  </>);
}

/** Persistent geometry choices also expose edges until the GPU lane supplies viewport edge picking. */
function ReferencePicker({ instances, tableFor, step, pickedPart, t, onPick }: {
  instances: PartInstance[]; tableFor(part: string): FaceTable | undefined; step: 1 | 2 | 3; pickedPart?: string; t: StudioTranslateFn; onPick(ref: MateRef): void;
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
  const table = tableFor(part), entries = Object.keys(table ?? {}), name = entries.includes(face) ? face : entries[0] ?? '';
  const options = formatFaceOptionLabels(entries, table, faceLabel, showTechIds);
  return <div className="grid gap-1" aria-label="Mate reference picker" data-mate-picker-step={step}>
    <label className={FIELD}><span>{step === 2 ? t('mate.picker.partStep2') : t('mate.picker.partStep1')}</span><NativeSelect className={CONTROL} aria-label="Reference part" value={part} onChange={e => { setPart(e.target.value); setFace(''); setAt(undefined); }}>
      <option value={BASE}>{t('mate.basePart')}</option>{instances.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
    </NativeSelect></label>
    <label className={FIELD}><span>{t('mate.picker.geometry')}</span><NativeSelect className={CONTROL} aria-label="Reference geometry" value={name} onChange={e => { setFace(e.target.value); setAt(undefined); }}>
      {options.map(opt => <option key={opt.id} value={opt.id}>{opt.label}</option>)}
    </NativeSelect></label>
    <label className="field check-row"><span className="text-[10px] text-muted-foreground">{t('mate.picker.showTechIds')}</span>
      <Checkbox className={TICK} data-mate-show-tech-ids="true" aria-label="Show technical face IDs" checked={showTechIds} onChange={e => setShowTechIds(e.target.checked)} /></label>
    <ConnectorEditor label="Pick" face={table?.[name]} value={at} onChange={next => setAt(next ?? undefined)} />
    <Button variant="ghost" disabled={!name} aria-label="Pick mate reference" onClick={() => onPick({ part, face: name, ...(at !== undefined ? { at } : {}) })}>
      {step === 2 ? t('mate.picker.pickRefStep2') : t('mate.picker.pickRefStep1')}
    </Button>
  </div>;
}

function NumberField({ label, ariaName, value, onCommit, unit = 'mm' }: { label: string; ariaName?: string; value: number; onCommit(v: number): void; unit?: string }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  // A refused value goes back to the one in force (an accepted one comes back as the new value).
  const commit = () => { const v = Number(draft); if (draft.trim() !== '' && Number.isFinite(v) && v !== value) onCommit(v); setDraft(String(value)); };
  return <label className={FIELD}><span>{label}</span><span className="num"><Input aria-label={`Mate ${(ariaName ?? label).toLowerCase()}`} type="number" step="any" className="w-20 text-right" value={draft}
    onChange={e => setDraft(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); }} /><em>{unit}</em></span></label>;
}
