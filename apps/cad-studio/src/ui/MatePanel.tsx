import { useEffect, useRef, useState } from 'react';
import type { PartInstance } from '@barocss/cad-model/doc';
import { fmt } from '@barocss/cad-model/doc';
import { hostOf } from '@barocss/cad-model/engine';
import { BASE, KIND_LABEL, mateLabel, type FaceTable, type Mate, type MateKind, type MateRef, type PathOrientation, type ScrewHand } from '@barocss/cad-model/assembly';
import { isMateSuppressed } from '../assembly/mateSuppression';
import { stripInternalAssemblyLabelSuffix } from '../assembly/instanceDisplayLabels';
import type { Assembly } from '../assembly/useAssembly';
import { canFlipMateForRecovery, evaluateMatePrerequisites, mateKindAcceptsOriginPlane, type MateDraftKind } from '../assembly/mateUx';
import { applyMateRematch, buildBrokenMateDiagnostics, selectTopThreeMateRematchCandidates, type BrokenMateDiagnostic } from '../assembly/mateRematchFlow';
import { useStudioT, type StudioTranslateFn } from '../i18n/StudioLocaleContext';
import { Icon } from './atoms';
import { CONTROL, FIELD, TICK } from './panelStyles';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  faceLabel,
  LockRow,
  MateEditor,
  mateKindLabel,
  NumberField,
  PlanePicker,
  ReferencePicker,
} from './matePanelEditors';
export { faceLabel };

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
    const isScalarValueError = /Enter an angle from 0° to 180°\.?|Enter a distance|0°에서 180°|0 mm 이상|거리를 입력/i.test(draft.error);
    return {
      step: step2Done ? 3 : step1Done ? 2 : 1,
      step1Done,
      step2Done,
      headline: isScalarValueError
        ? (t ? t('mate.guide.valueError') : 'Check the mate value range')
        : (t ? t('mate.guide.error') : 'Check mate conflict or pick compatible faces'),
      tone: 'error',
    };
  }
  if (step1Done && step2Done) {
    const label = draft.kind === 'auto' ? (t ? t('mate.quick.auto') : 'Auto mate') : mateKindLabel(draft.kind, t);
    return {
      step: 3,
      step1Done: true,
      step2Done: true,
      headline: t ? t('mate.guide.ready', { kind: label }) : `Live ${label} preview active`,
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

const CLOSED_LOOP_RESIDUAL_RE = /\(?\s*closed-loop mechanism cannot close\s*\(residual\s+([\d.]+)\s*mm\b[^)]*\)\.?\s*\)?/i;
const HOLDS_AWAY_RE = /^Conflicts with ([^:]+): (?:they hold|it holds) (.+?) ([\d.]+) mm from where this mate puts it\.?\s*(.*)$/i;
const CONCENTRIC_NEEDS_ROUND_RE = /^Concentric needs two round faces, cones or edges with an axis; or two spheres\.?$/i;
const ANGLE_RANGE_ERROR_RE = /^Enter an angle from 0° to 180°\.?$/i;
const DISTANCE_REQUIRED_ERROR_RE = /^Enter a distance\.?$/i;
const RACK_DIRECTION_ERROR_RE = /cannot slide along the rack direction/i;
const PITCH_RADIUS_ERROR_RE = /pitchRadius must be a finite positive number/i;

/** Returns true when a mate conflict message describes a closed-loop or axial over-constraint conflict (#1545). */
export function isClosedLoopAxialConflictError(raw: string): boolean {
  const trimmed = raw.trim();
  return CLOSED_LOOP_RESIDUAL_RE.test(trimmed) || HOLDS_AWAY_RE.test(trimmed);
}

/** Mates: the list (pick one to edit or delete it), and "Add mate": a face that stays, then a face on the part to move. */
export function localizeMateConflictReason(raw: string, t: StudioTranslateFn): string {
  const trimmed = raw.trim();
  if (ANGLE_RANGE_ERROR_RE.test(trimmed)) {
    return t('mate.error.angleRange');
  }
  if (DISTANCE_REQUIRED_ERROR_RE.test(trimmed)) {
    return t('mate.error.distanceFinite');
  }
  if (RACK_DIRECTION_ERROR_RE.test(trimmed)) {
    return t('mate.error.rackDirection');
  }
  if (PITCH_RADIUS_ERROR_RE.test(trimmed)) {
    return t('mate.error.pitchRadiusPositive');
  }
  if (CONCENTRIC_NEEDS_ROUND_RE.test(trimmed)) {
    return t('mate.conflict.concentricNeedsRoundFaces');
  }
  const holds = HOLDS_AWAY_RE.exec(trimmed);
  if (holds) {
    const [, mate, part, dist, tail] = holds;
    const loopMatch = tail ? CLOSED_LOOP_RESIDUAL_RE.exec(tail) : null;
    if (loopMatch) {
      return t('mate.conflict.holdsAwayClosedLoop', {
        mate: mate!,
        part: part!,
        dist: dist!,
        residual: loopMatch[1]!,
      });
    }
    if (!tail) {
      return t('mate.conflict.holdsAway', { mate: mate!, part: part!, dist: dist! });
    }
    return `${t('mate.conflict.holdsAway', { mate: mate!, part: part!, dist: dist! })} ${tail}`;
  }
  const loopOnly = CLOSED_LOOP_RESIDUAL_RE.exec(trimmed);
  if (loopOnly) {
    return t('mate.conflict.closedLoopResidual', { residual: loopOnly[1]! });
  }
  return raw;
}

export function MatePanel({ assembly, instances, instance, onRefused }: { assembly: Assembly; instances: PartInstance[]; instance?: string; onRefused(reason: string): void }) {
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
  const fallbackPartWord = t('assemble.instance.unnamedPart');
  const partName = (part: string) => {
    if (part === BASE) return t('mate.basePart');
    const [host, ...path] = part.split('/');
    let at = instances.find(i => i.id === host);
    const names = [stripInternalAssemblyLabelSuffix(at?.name ?? host, fallbackPartWord)];
    for (const id of path) { at = at?.doc.instances?.find(i => i.id === id); names.push(stripInternalAssemblyLabelSuffix(at?.name ?? id, fallbackPartWord)); }
    return names.join(' › ');
  };
  const refText = (r: MateRef) => r.face ? `${partName(r.part)} · ${faceLabel(r.face, tableFor(r.part), t)}` : partName(r.part);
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
    labelOf: (faceId, table) => faceLabel(faceId, table as FaceTable, t),
    reasons: {
      sameName: t('mate.rematch.reasonSameName'),
      sideMatch: t('mate.rematch.reasonSideMatch'),
      compatibleGeometry: t('mate.rematch.reasonCompatible'),
      availableFace: t('mate.rematch.reasonFallback'),
    },
  }).filter(d => !dismissedRematch[`${d.mateId}:${d.side}:${d.missingFaceId}`]);
  return (
    <aside className="card props min-w-0 max-w-full overflow-x-hidden" aria-label={t('mp.aria.panel')}>
      <div className="card-title flex-wrap gap-1 min-w-0">{t('mate.panelTitle')} <span className="muted">{mates.length || ''}</span>
        {mates.length === 0 && instances.length > 0 && (
          <span
            className="muted font-mono text-[10px]"
            data-mate-unmated-dof={instances.filter(i => !i.grounded).length * 6}
          >
            {t('jointsPanel.dofReadout', { dof: instances.filter(i => !i.grounded).length * 6 })}
          </span>
        )}
        {!draft && <Button variant="ghost" style={{ marginLeft: 'auto' }} onClick={assembly.start}>{t('mate.addMate')}</Button>}</div>
      {instance && !draft && !instances.find(i => i.id === instance)?.pattern && <LockRow instance={instance} instances={instances} t={t} onLock={to => { const why = assembly.lock(instance, to); if (why) onRefused(why); }} />}
      {instance && !draft && <div className="kv" aria-label={t('mp.aria.freedom')}>{instances.find(i => i.id === instance)?.name ?? instance} <b>{freedomText(instance)}</b></div>}
      {draft && (() => {
        const guide = mateDraftGuide(draft, t);
        const prereq = evaluateMatePrerequisites(draft.kind, tableFor, instances, mates);
        const pickedPart = draft.picks[0]?.ref.part;
        return <div ref={draftPanel} className="mate-draft min-w-0 max-w-full" style={{ display: 'grid', gap: 6, marginBottom: 8 }}>
        <div
          data-mate-step-guide
          data-mate-step={guide.step}
          className="min-w-0 rounded-md border border-border/70 bg-background/50 p-2"
        >
          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.05em]">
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
              'mt-1 min-w-0 break-words text-[11px] leading-snug '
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
        <div className="grid grid-cols-2 gap-1 min-w-0 sm:grid-cols-2" role="group" aria-label={t('mp.aria.quickTypes')} data-mate-quick-types>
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
                className="h-6 min-w-0 truncate px-1.5 text-[11px]"
              >
                {t(item.labelKey)}
              </Button>
            );
          })}
        </div>
        <label className={`${FIELD} min-w-0 max-w-full`}><span>{t('mate.field.type')}</span>
          <Select value={draft.kind} onValueChange={v => {
            const nextKind = v as MateDraftKind;
            assembly.setDraft({
              kind: nextKind,
              error: undefined,
              ...(nextKind === 'ball' || nextKind === 'universal' || nextKind === 'cylindrical' || nextKind === 'gear' || nextKind === 'rack-pinion' ? { flip: false } : {}),
            });
          }}>
            <SelectTrigger size="sm" className="min-w-0 flex-1 max-w-full" title={draft.kind === 'auto' ? t('mate.quick.auto') : mateKindLabel(draft.kind, t)} aria-label={t('mate.aria.type')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">{t('mate.quick.auto')}</SelectItem>
              <SelectItem value="parallel">{mateKindLabel('parallel', t)}</SelectItem>
              <SelectItem value="perpendicular">{mateKindLabel('perpendicular', t)}</SelectItem>
              <SelectItem value="revolute">{t('mate.preset.revolute')}</SelectItem>
              <SelectItem value="slider">{t('mate.preset.slider')}</SelectItem>
              {(Object.keys(KIND_LABEL) as MateKind[]).filter(k => k !== 'lock').map(k => <SelectItem key={k} value={k}>{mateKindLabel(k, t)}</SelectItem>)}
            </SelectContent>
          </Select></label>
        {prereq && (
          <div
            data-mate-prereq-guide={prereq.kind}
            data-mate-prereq-severity={prereq.severity}
            className={
              'min-w-0 break-words rounded-md border p-2 text-[11px] leading-snug '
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
        {draft.kind === 'distance' && <NumberField label={t('mate.field.distance')} ariaName="distance" min={0} max={10000} value={draft.distance} onCommit={v => assembly.setDraft({ distance: v })} />}
        {draft.kind === 'angle' && <NumberField label={t('mate.field.angle')} ariaName="angle" unit="°" min={0} max={180} value={draft.angle} onCommit={v => assembly.setDraft({ angle: v })} />}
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
            <label className="flex items-center gap-2 py-0.5 text-[11px]"><Checkbox className={TICK} aria-label={t('mp.aria.draftGearReverse')} checked={!!draft.reverse} onChange={e => assembly.setDraft({ reverse: e.target.checked })} /><span>{t('mate.field.reverseInternal')}</span></label>
            <div className="empty" aria-label={t('mp.aria.draftGearDirection')}>
              {t(draft.reverse ? 'mate.freedom.gearInternal' : 'mate.freedom.gearExternal', {
                ratio: fmt(Math.round((draft.teethA && draft.teethB ? draft.teethA / draft.teethB : (draft.ratio ?? 1)) * 10000) / 10000),
              })}
            </div>
          </>
        )}
        {draft.kind === 'rack-pinion' && (
          <>
            <NumberField label={t('mate.field.pitchRadius')} ariaName="pitch radius" unit="mm" min={0.1} max={10000} value={draft.pitchRadius ?? 20} onCommit={v => assembly.setDraft({ pitchRadius: v })} />
            <label className="flex items-center gap-2 py-0.5 text-[11px]"><Checkbox className={TICK} aria-label={t('mp.aria.draftRackReverse')} checked={!!draft.reverse} onChange={e => assembly.setDraft({ reverse: e.target.checked })} /><span>{t('mate.field.reverse')}</span></label>
          </>
        )}
        {draft.kind === 'screw' && (
          <>
            <NumberField label={t('mate.field.pitch')} ariaName="pitch" unit="mm/rev" value={draft.pitchMmPerRev ?? 2} onCommit={v => assembly.setDraft({ pitchMmPerRev: v })} />
            <label className={FIELD}><span>{t('mate.field.hand')}</span>
              <Select value={draft.hand ?? 'right'} onValueChange={v => assembly.setDraft({ hand: v as ScrewHand })}>
                <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('mp.aria.draftScrewHand')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="right">{t('mate.field.rightHand')}</SelectItem>
                  <SelectItem value="left">{t('mate.field.leftHand')}</SelectItem>
                </SelectContent>
              </Select></label>
          </>
        )}
        {draft.kind === 'path' && <label className={FIELD}><span>{t('mate.field.orientation')}</span>
          <Select value={draft.orientation ?? 'tangent'} onValueChange={v => assembly.setDraft({ orientation: v as PathOrientation })}>
            <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('mp.aria.draftPathOrient')}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="free">{t('mate.field.orientFree')}</SelectItem>
              <SelectItem value="tangent">{t('mate.field.orientTangent')}</SelectItem>
              <SelectItem value="up-locked">{t('mate.field.orientUpLocked')}</SelectItem>
            </SelectContent>
          </Select></label>}
        {(draft.kind === 'concentric' || draft.kind === 'slot' || draft.kind === 'screw') && (
          <label className={FIELD}><span>{t('mate.field.axes')}</span>
            <Select
              value={draft.axisAlign ?? 'either'}
              onValueChange={v => assembly.setDraft({ axisAlign: v as 'either' | 'same' | 'reversed' })}
            >
              <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('mp.aria.draftMateAxes')} data-mate-draft-axes="true"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="either">{t('mate.field.axesEither')}</SelectItem>
                <SelectItem value="same">{t('mate.field.axesSame')}</SelectItem>
                <SelectItem value="reversed">{t('mate.field.axesReversed')}</SelectItem>
              </SelectContent>
            </Select></label>
        )}
        {draft.kind !== 'concentric' && draft.kind !== 'revolute' && draft.kind !== 'slider' && draft.kind !== 'slot' && draft.kind !== 'screw' && draft.kind !== 'ball' && draft.kind !== 'universal' && draft.kind !== 'cylindrical' && draft.kind !== 'gear' && draft.kind !== 'rack-pinion' && <label className="flex items-center gap-2 py-0.5 text-[11px]"><Checkbox className={TICK} aria-label={t('mp.aria.mateFlip')} data-mate-draft-flip="true" checked={draft.flip} onChange={e => assembly.setDraft({ flip: e.target.checked })} /><span>{t('mate.field.flip')}</span></label>}
        <div className="kv">{t('mate.slot.stays')} <b>{draft.picks[0] ? refText(draft.picks[0].ref) : t('mate.slot.clickFace')}</b></div>
        <div className="kv">{t('mate.slot.moves')} <b>{draft.picks[1] ? refText(draft.picks[1].ref) : draft.picks[0] ? t('mate.slot.clickOtherFace') : '—'}</b></div>
        {draft.error && (
          <div className="hud-error" data-severity="danger" role="status" aria-label={t('mp.aria.mateRefused')}>
            <div className="hud-error-head">
              <div className="hud-error-title">
                <Icon name="warning" small />
                <span>{t('mate.refusedTitle')}</span>
              </div>
            </div>
            <div className="hud-error-hint">{localizeMateConflictReason(draft.error, t)}</div>
            {isClosedLoopAxialConflictError(draft.error) && draft.kind !== 'concentric' && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  data-mate-relax-concentric="true"
                  className="h-6 px-2 text-[11px]"
                  onClick={() => assembly.setDraft({ kind: 'concentric', error: undefined })}
                >
                  {t('mate.conflict.relaxToConcentric')}
                </Button>
              </div>
            )}
          </div>
        )}
        {draft.kind === 'universal' && <div className="empty" aria-label={t('mp.aria.universalAxes')}>{t('mate.draftHelp.universal')}</div>}
        {draft.kind === 'cylindrical' && <div className="empty" aria-label={t('mp.aria.cylindricalAxes')}>{t('mate.draftHelp.cylindrical')}</div>}
        {draft.kind === 'path' && <div className="empty" aria-label={t('mp.aria.pathHelp')}>{t('mate.draftHelp.path')}</div>}
        {draft.kind === 'slot' && <div className="empty" aria-label={t('mp.aria.slotHelp')}>{t('mate.draftHelp.slot')}</div>}
        {draft.kind === 'gear' && <div className="empty" aria-label={t('mp.aria.gearHelp')}>{t('mate.draftHelp.gear')}</div>}
        {draft.kind === 'rack-pinion' && <div className="empty" aria-label={t('mp.aria.rackHelp')}>{t('mate.draftHelp.rackPinion')}</div>}
        {draft.kind === 'screw' && <div className="empty" aria-label={t('mp.aria.screwHelp')}>{t('mate.draftHelp.screw')}</div>}
        {draft.picks.length === 2 && !draft.error && (
          <div
            data-mate-preview-ready="true"
            className="rounded-md border border-emerald-500/40 bg-emerald-500/10 p-2 text-[11px]"
          >
            <div className="font-semibold text-emerald-700 dark:text-emerald-300">{t('mate.preview.readyTitle')}</div>
            {draft.preview && (
              <div className="mt-0.5 text-[10px] text-muted-foreground">
                {t('mate.preview.kindLabel', {
                  kind:
                    draft.kind === 'revolute'
                      ? t('mate.preset.revolute')
                      : draft.kind === 'slider'
                        ? t('mate.preset.slider')
                        : draft.kind === 'parallel'
                          ? mateKindLabel('parallel', t)
                          : draft.kind === 'perpendicular'
                            ? mateKindLabel('perpendicular', t)
                            : mateKindLabel(draft.preview.resolvedKind, t),
                })}
              </div>
            )}
            {draft.preview?.overconstrainedWarning && (
              <div
                role="alert"
                data-mate-overconstrained-warning="true"
                className="mt-1.5 rounded border border-amber-500/45 bg-amber-500/15 px-2 py-1 text-[11px] leading-snug text-amber-800 dark:text-amber-200"
              >
                {draft.preview.overconstrainedWarning}
              </div>
            )}
            <div className="mt-2 flex flex-wrap gap-1">
              <Button type="button" size="xs" variant="default" data-mate-apply="true" onClick={() => assembly.applyDraft()}>
                {t('mate.action.apply')}
              </Button>
              <Button type="button" size="xs" variant="outline" data-mate-repick="true" onClick={() => assembly.clearSecondPick()}>
                {t('mate.action.repickSecond')}
              </Button>
            </div>
          </div>
        )}
        <div className="min-w-0 break-words text-[11px] leading-snug text-muted-foreground">{t('mate.picker.viewportHint')}</div>
        {mateKindAcceptsOriginPlane(draft.kind) && (
          <PlanePicker instances={instances} step={guide.step} pickedPart={pickedPart} t={t} onPick={assembly.stagePick} />
        )}
        <ReferencePicker
          instances={instances}
          tableFor={tableFor}
          kind={draft.kind}
          step={guide.step}
          pickedPart={pickedPart}
          ready={draft.picks.length === 2 && !draft.error}
          onApply={assembly.applyDraft}
          t={t}
          onPick={assembly.stagePick}
        />
        <details>
          <summary>{t('mate.help.summary')}</summary>
          <div className="empty">{t('mate.help.body')}</div>
          {(draft.kind === 'universal' || draft.kind === 'cylindrical') && (
            <div className="empty">
              {draft.kind === 'universal' ? t('mate.help.robotUniversal') : t('mate.help.robotCylindrical')}
            </div>
          )}
        </details>
        <div className="flex flex-wrap gap-1">
          <Button variant="ghost" onClick={assembly.cancel}>{t('mate.action.cancel')}</Button>
        </div>
      </div>;
      })()}
      {!draft && problems.length > 0 && (
        <div
          className="hud-error mate-conflict-card"
          data-severity="danger"
          role="status"
          aria-label={t('mp.aria.conflicts')}
          data-mate-conflict-actions
          style={{ marginBottom: 8 }}
        >
          <div className="hud-error-head">
            <div className="hud-error-title">
              <Icon name="warning" small />
              <span>{t('mate.conflictsTitle', { count: problems.length })}</span>
            </div>
            <span className="mate-conflict-badge mono">{t('mate.conflict.badge')}</span>
          </div>
          {problems.map(p => {
            const idx = mates.findIndex(m => m.id === p.mate);
            const mate = idx >= 0 ? mates[idx] : undefined;
            const label = mate ? mateLabel(mate, idx) : p.mate;
            const groundedPart = mate ? groundedInMate(mate) : undefined;
            return (
              <div key={p.mate} className="mate-conflict-item">
                <div className="text-[12px] leading-snug">
                  <b className="font-semibold text-foreground">{label}</b>: {localizeMateConflictReason(p.reason, t)}
                </div>
                {mate && (
                  <div className="mate-conflict-refs mono">
                    <span>{refText(mate.a)}</span>
                    <span aria-hidden="true">↔</span>
                    <span>{refText(mate.b)}</span>
                  </div>
                )}
                {mate && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    <Button type="button" size="xs" variant="secondary" data-conflict-action="inspect" className="h-6 px-2 text-[11px]" onClick={() => assembly.select(mate.id)}>
                      {t('mate.conflict.inspect')}
                    </Button>
                    {canFlipMateForRecovery(mate.kind) && (
                      <Button type="button" size="xs" variant="secondary" data-conflict-action="flip" className="h-6 px-2 text-[11px]" onClick={() => {
                        const why = assembly.edit(mate.id, { flip: !mate.flip });
                        if (why) onRefused(why);
                      }}>
                        {t('mate.conflict.flip')}
                      </Button>
                    )}
                    {groundedPart && (
                      <Button type="button" size="xs" variant="secondary" data-conflict-action="unfix" className="h-6 px-2 text-[11px]" onClick={() => {
                        const why = assembly.ground(groundedPart.id, false);
                        if (why) onRefused(why);
                      }}>
                        {t('mate.conflict.unfix', { part: groundedPart.name })}
                      </Button>
                    )}
                    <Button type="button" size="xs" variant="destructive" data-conflict-action="delete" className="h-6 px-2 text-[11px]" onClick={() => assembly.remove(mate.id)}>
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
            const ranked = selectTopThreeMateRematchCandidates(diag.candidates);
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
                        aria-label={`${c.label} · ${c.reason}`}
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
        const suppressed = isMateSuppressed(m);
        const gearRatio = m.kind === 'gear' ? (m.ratio ?? (m.teethA && m.teethB ? m.teethA / m.teethB : 1)) : 1;
        const summary = m.kind === 'distance' ? ` · ${fmt(m.distance ?? 0)} mm`
          : m.kind === 'angle' ? ` · ${fmt(m.angle ?? 0)}°`
          : (m.kind === 'path' || m.kind === 'slot') ? (m.pathDistance !== undefined ? ` · s=${fmt(Math.round(m.pathDistance * 100) / 100)} mm` : m.pathRatio !== undefined ? ` · u=${Math.round(m.pathRatio * 1000) / 1000}` : ` · ${t('mate.summary.free')}`)
          : m.kind === 'gear' ? ` · ${fmt(Math.round(gearRatio * 1000) / 1000)}:1${m.reverse ? ' rev' : ''}${m.driveAngle !== undefined ? ` · ${fmt(Math.round(m.driveAngle * 100) / 100)}°` : ''}`
          : m.kind === 'rack-pinion' ? ` · R=${fmt(m.pitchRadius ?? 0)} mm${m.reverse ? ' rev' : ''}${m.driveDistance !== undefined ? ` · ${fmt(Math.round(m.driveDistance * 100) / 100)} mm` : m.driveAngle !== undefined ? ` · ${fmt(Math.round(m.driveAngle * 100) / 100)}°` : ''}`
          : m.kind === 'screw' ? ` · P=${fmt(m.pitchMmPerRev ?? 0)} mm ${m.hand === 'left' ? 'LH' : 'RH'}${m.driveAngle !== undefined ? ` · ${fmt(Math.round(m.driveAngle * 100) / 100)}°` : m.driveDistance !== undefined ? ` · ${fmt(Math.round(m.driveDistance * 100) / 100)} mm` : ''}`
          : '';
        return <button key={m.id} className={'ol mate' + (sel?.id === m.id ? ' sel' : '') + (suppressed ? ' opacity-60' : '')} style={p && !suppressed ? { color: 'var(--warn)' } : undefined}
          data-mate-suppressed={suppressed ? 'true' : undefined}
          title={p && !suppressed ? localizeMateConflictReason(p.reason, t) : `${refText(m.a)} → ${refText(m.b)}`} onClick={() => assembly.select(sel?.id === m.id ? null : m.id)}>
          <Icon name={p && !suppressed ? 'link_off'
            : suppressed ? 'visibility_off'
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
          <span className={`min-w-0 truncate ${suppressed ? 'line-through' : ''}`}>{mateLabel(m, i)}{summary}<span className="muted"> · {partName(m.b.part)}</span>{suppressed && <span className="muted"> · {t('mate.status.suppressed')}</span>}</span></button>;
      })}
      {sel && <MateEditor key={sel.id} mate={sel} instances={instances} problem={problemOf(sel.id)?.reason} tableFor={tableFor} refText={refText} t={t}
        groundedPart={groundedInMate(sel)}
        onUnfix={id => { const why = assembly.ground(id, false); if (why) onRefused(why); }}
        onToggleSuppress={() => assembly.toggleSuppress(sel.id)}
        onEdit={patch => { const why = assembly.edit(sel.id, patch); if (why) onRefused(why); }} onDelete={() => assembly.remove(sel.id)} />}
      {!mates.length && !draft && <div className="empty">{t('mate.empty.none')}</div>}
      {!!mates.length && <div className="empty" style={{ marginTop: 6 }}>{t('mate.empty.footer')}</div>}
    </aside>
  );
}

