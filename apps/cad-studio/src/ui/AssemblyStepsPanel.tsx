import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { RenderCamera, StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult, Vec3 } from '@barocss/cad-model/engine';
import {
  buildAssemblyVideoPlan,
  evaluateAssemblyVideoCamera,
  evaluateAssemblyVideoFrame,
  type AssemblyVideoPlan,
} from '../assembly/assemblyVideo';
import { BASE, MAX_STEP_EXPLODE, resolveOccurrence, stepsOf } from '@barocss/cad-model/assembly';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Textarea } from '@/components/ui/textarea';
import { DockSection } from '../layout/DockSection';
import { Icon } from './atoms';
import { FIELD, TICK } from './panelStyles';
import {
  STEP_PLAYBACK_SPEEDS, canSelectStepPart, stepKeyNavigation,
  type StepBatchTakeOutOffer, type StepBatchTransferOffer, type StepConnection,
  type StepOffer, type StepPlaybackSpeed,
} from '../app/assemblySteps';
import { stepExplodeOptions, stepExplodeValue } from '../app/stepExplodeDraft';
import { useStudioLocale, useStudioT, type StudioTranslateFn } from '../i18n/StudioLocaleContext';
import {
  createAssemblyManualDownload,
  downloadAssemblyManual,
  type AssemblyManualLabels,
  type AssemblyManualStep,
} from '../assembly/manualExport';
import {
  buildDisambiguatedInstanceNameMap,
  resolveDisambiguatedOccurrenceLabel,
} from '../assembly/instanceDisplayLabels';

import { ToolIconButton } from '@/components/ui/tool-button';
// Roadmap 10 ⑥: the Steps panel — an ordered explanation of the assembly, part by part. The primary controls are the step list, Prev and
// Next, the shown step's parts and its explode scale, the view; the note, the faded-waiting-parts toggle and the notes about missing
// parts are under Details, closed. Presentation only: the parts are never moved (the viewer hides, highlights and explodes them for display).
// Every edit is one undo step (the App's); the position (which step is shown) is the session's.

function formatStepExplodeFactor(value: number): string {
  const clamped = Math.min(MAX_STEP_EXPLODE, Math.max(0, Number.isFinite(value) ? value : 0));
  const rounded = Math.round(clamped * 100) / 100;
  return `×${Object.is(rounded, -0) ? 0 : rounded}`;
}

function StepExplodeInput({ value, onCommit }: { value: number; onCommit(value: number): void }) {
  const t = useStudioT();
  const [draft, setDraft] = useState(String(value)), [error, setError] = useState(false);
  useEffect(() => { setDraft(String(value)); setError(false); }, [value]);
  const apply = () => {
    const next = stepExplodeValue(draft);
    if (next === undefined) { setError(true); return; }
    setError(false);
    if (next !== value) onCommit(next);
  };
  return <div className="flex flex-col gap-1">
    <div className="flex items-center gap-1.5">
      <Slider
        min={0}
        max={MAX_STEP_EXPLODE}
        step={0.05}
        aria-label={t('steps.aria.explodeSlider')}
        data-step-explode-slider
        value={Math.min(MAX_STEP_EXPLODE, Math.max(0, value))}
        onChange={e => {
          const next = Math.round(Number(e.target.value) * 100) / 100;
          setDraft(String(next));
          setError(false);
          if (next !== value) onCommit(next);
        }}
        className="h-1 flex-1"
      />
      <span data-step-explode-readout="true" className="w-10 text-right font-mono text-[10px] tabular-nums text-muted-foreground">
        {formatStepExplodeFactor(value)}
      </span>
    </div>
    <div className="flex items-center gap-1"><label className={FIELD}><span>{t('steps.scale')}</span><span className="num"><Input aria-label={t('steps.aria.explodeScale')} type="number" min="0" max={MAX_STEP_EXPLODE} step="0.1" className="w-20" value={draft} aria-invalid={error} onChange={e => { setDraft(e.target.value); setError(false); }} onKeyDown={e => {
      if (e.key === 'Enter') { e.preventDefault(); apply(); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setDraft(String(value)); setError(false); }
    }} /><em>×</em></span></label><Button size="xs" variant="ghost" aria-label={t('steps.aria.setExplodeScale')} onClick={apply}>{t('steps.setScale')}</Button></div>
    {error && <span role="status" aria-label={t('steps.aria.explodeRefused')} className="hud-error">{t('steps.scaleError', { max: MAX_STEP_EXPLODE })}</span>}
  </div>;
}

/** A text box that keeps what is typed and commits it (one undo step) when it is left or Enter is pressed; an empty value is not committed when `required`. */
function CommitText({ value, onCommit, required, multiline, owner, onDraftChange, ...rest }: { owner?: object; onDraftChange?(pending: boolean): void; value: string; onCommit(v: string): void; required?: boolean; multiline?: boolean; 'aria-label': string; className?: string; maxLength?: number }) {
  const [stored, setStored] = useState({ owner, value, draft: value });
  const currentText = useRef({ owner, value }); currentText.current = { owner, value };
  const draft = stored.owner === owner && stored.value === value ? stored.draft : value;
  if (stored.owner !== owner || stored.value !== value) setStored({ owner, value, draft: value });
  const setDraft = (next: string) => setStored({ owner, value, draft: next });
  const current = () => currentText.current.owner === owner && currentText.current.value === value;
  const draftChanged = useRef(onDraftChange); draftChanged.current = onDraftChange;
  useEffect(() => {
    // Capture this owner's field callback: unmounting a collapsed Note discards
    // its draft, and must not leave the batch action blocked or clear a new owner.
    const changed = draftChanged.current;
    changed?.(false);
    return () => { changed?.(false); };
  }, [value, owner]);
  const change = (next: string) => { if (!current()) return; draftChanged.current?.(next !== value); setDraft(next); };
  const done = () => {
    if (!current() || draft === value) return;
    const trimmed = draft.trim();
    const next = multiline && trimmed ? draft : trimmed;
    if ((required && !next) || next === value) {
      change(value);
      return;
    }
    onCommit(next);
  };
  if (multiline) return <Textarea {...rest} className={'min-h-0 px-1 text-[11px] ' + (rest.className ?? '')} value={draft} onChange={e => change(e.target.value)} onBlur={done}
    onKeyDown={e => {
      if (e.key !== 'Escape' || e.nativeEvent.isComposing || draft === value) return;
      e.preventDefault();
      e.stopPropagation();
      change(value);
    }} />;
  return <Input {...rest} type="text" value={draft} onChange={e => change(e.target.value)} onBlur={done} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}

function localizeStepName(name: string, t: StudioTranslateFn): string {
  const m = /^Step\s+(\d+)$/i.exec(name.trim());
  if (m) return t('steps.stepNum', { num: Number(m[1]) });
  return name;
}

export function formatStepListHeader(indexZeroBased: number, name: string, t: StudioTranslateFn): string {
  const num = indexZeroBased + 1;
  const trimmed = name.trim();
  const localized = localizeStepName(trimmed, t);
  if (
    /^Step\s+\d+$/i.test(trimmed)
    || /^\d+\s*단계$/.test(trimmed)
    || /^단계\s*\d+$/.test(trimmed)
    || /^\d+\s*단계$/.test(localized)
    || /^단계\s*\d+$/.test(localized)
    || new RegExp(`^${num}\\.\\s`).test(localized)
  ) {
    return localized;
  }
  return `${num}. ${localized}`;
}

const STEP_MATE_KIND_KEY: Readonly<Record<string, Parameters<StudioTranslateFn>[0]>> = Object.freeze({
  coincident: 'mate.kind.coincident',
  concentric: 'mate.kind.concentric',
  distance: 'mate.kind.distance',
  parallel: 'mate.kind.parallel',
  perpendicular: 'mate.kind.perpendicular',
  tangent: 'mate.kind.tangent',
  angle: 'mate.kind.angle',
  fastened: 'mate.kind.fastened',
  cylindrical: 'mate.kind.cylindrical',
  ball: 'mate.kind.ball',
  universal: 'mate.kind.universal',
  slot: 'mate.kind.slot',
  path: 'mate.kind.path',
  gear: 'mate.kind.gear',
  'rack-pinion': 'mate.kind.rack-pinion',
  screw: 'mate.kind.screw',
  cam: 'mate.kind.cam',
  revolute: 'mate.preset.revolute',
  slider: 'mate.preset.slider',
});

export function formatStepMateKindLabel(raw: string, t: StudioTranslateFn): string {
  const key = STEP_MATE_KIND_KEY[raw.trim().toLowerCase()];
  return key ? t(key) : raw;
}

export function formatStepFaceLabel(raw: string | undefined, t: StudioTranslateFn): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (lower === 'origin:xy') return t('steps.face.originXy');
  if (lower === 'origin:xz') return t('steps.face.originXz');
  if (lower === 'origin:yz') return t('steps.face.originYz');
  const dotIdx = lower.lastIndexOf('.');
  const tail = dotIdx >= 0 ? lower.slice(dotIdx + 1) : lower;
  if (tail === 'top') return t('steps.face.top');
  if (tail === 'bottom') return t('steps.face.bottom');
  const sideMatch = /^side(\d+)$/.exec(tail);
  if (sideMatch) return t('steps.face.sideN', { n: Number(sideMatch[1]) + 1 });
  if (tail.includes('cyl') || tail.includes('hole') || tail.includes('bore') || tail.includes('shaft')) {
    return t('steps.face.cylinder');
  }
  if (/^[a-z0-9_]+\.[a-z0-9_]+$/i.test(trimmed)) return t('steps.face.planar');
  return trimmed;
}

function localizeStepProblem(
  raw: string,
  t: StudioTranslateFn,
  resolvePartName: (id: string) => string,
): string {
  const humanizePartList = (csv: string) =>
    csv
      .split(',')
      .map(token => {
        const trimmed = token.trim();
        return trimmed ? resolvePartName(trimmed) : trimmed;
      })
      .join(', ');
  const unassigned = /^(\d+) placed parts? (?:is|are) in no step \((.+)\): the steps show (?:it|them) only at the last step\.$/i.exec(raw);
  if (unassigned) {
    const count = Number(unassigned[1]);
    return t(count === 1 ? 'steps.problem.unassignedOne' : 'steps.problem.unassignedMany', {
      count,
      parts: humanizePartList(unassigned[2]!),
    });
  }
  const missing = /^Step (.+) names ([^,]+), which is not placed now: the step keeps it and shows nothing for it\. Place the part again, or take it off the step\.$/i.exec(raw);
  if (missing) {
    return t('steps.problem.missingPart', {
      step: localizeStepName(missing[1]!, t),
      part: resolvePartName(missing[2]!.trim()),
    });
  }
  return raw;
}

export function AssemblyStepsPanel({ doc, index, offer, batchOffer, takeOutOffer, textDraftScope, onTextDraftChange, faded, problems, connections = [], playing = false, repeat = false, speed = 1, reducedMotion = false, cameraOverridden = false, onSelectPart, onSelectConnectionPartner, selectedParts = [], selectionDisabled = false, onGo, onStepBy, onSeek, onPlay, onRepeat, onSpeed, onFaded, onNew, onRename, onNote, onExplode, onAddSelected, onTransfer, onTransferSelected, onTakeOut, onTakeOutSelected, onCaptureView, onResetView, onClearView, onMove, onDelete, onClose, manualExplode, assemblyVideo }: {
  doc: StudioDoc; index: number;
  /** The one selected part's step (to go to) or that it is in none. */
  offer: StepOffer;
  batchOffer?: StepBatchTransferOffer | null;
  takeOutOffer?: StepBatchTakeOutOffer | null;
  textDraftScope?: object;
  onTextDraftChange?(pending: boolean): void;
  onTakeOutSelected?(id: string): void;
  /** Non-additive session selection, never a Show/Fit or document edit. */
  onSelectPart?(stepId: string, partId: string): void;
  onSelectConnectionPartner?(partId: string): void;
  selectedParts?: readonly string[];
  selectionDisabled?: boolean;
  faded: boolean;
  /** The steps' notes about parts that are gone or in no step, in words. */
  problems: readonly string[];
  connections?: readonly StepConnection[];
  playing?: boolean;
  repeat?: boolean;
  speed?: StepPlaybackSpeed;
  reducedMotion?: boolean;
  cameraOverridden?: boolean;
  onGo(index: number): void; onStepBy?(delta: number): void; onSeek?(index: number): void;
  onPlay?(playing: boolean): void; onRepeat?(repeat: boolean): void; onSpeed?(speed: StepPlaybackSpeed): void;
  onFaded(on: boolean): void;
  onNew(): void; onRename(id: string, name: string): void; onNote(id: string, note: string): void; onExplode(id: string, scale: number): void;
  onAddSelected(id: string): void; onTransfer(id: string, part: string): void; onTransferSelected?(id: string): void; onTakeOut(id: string, part: string): void;
  onCaptureView(id: string): void; onResetView(): void; onClearView(id: string): void; onMove(id: string, to: number): void; onDelete(id: string): void; onClose(): void;
  /** Per-part manual explode offset vector (X, Y, Z mm) & 3D triad gizmo control (#1625). */
  manualExplode?: {
    readonly offsets: ReadonlyMap<string, Vec3>;
    readonly onSetOffset: (instanceId: string, offset: Vec3 | null) => void;
    readonly gizmoActive: boolean;
    readonly onToggleGizmo: () => void;
  };
  /** Structural assembly video preview & WebM exporter (`@barocss/cad-model/assembly` v0.5.135+). */
  assemblyVideo?: {
    readonly bodies: readonly BodyResult[];
    readonly instanceBodies?: ReadonlyMap<string, { readonly bodies: readonly BodyResult[] }>;
    readonly onTransformsChange: (transforms: Map<number, Float64Array> | null) => void;
    readonly onInstanceOffsetsChange?: (offsets: ReadonlyMap<string, Vec3> | null) => void;
    readonly getCamera: () => RenderCamera | null;
    readonly setCamera: (camera: RenderCamera) => void;
    readonly recordVideo: (seconds: number, draw: (t: number) => void, name: string) => Promise<void> | void;
    readonly busy: boolean;
  };
}) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const [exportStatus, setExportStatus] = useState<{ tone: 'ok' | 'error'; message: string } | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [videoPlan, setVideoPlan] = useState<AssemblyVideoPlan | null>(null);
  const [videoT, setVideoT] = useState(0);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [videoPhase, setVideoPhase] = useState<'knoll' | 'assemble' | 'orbit'>('knoll');
  const [videoStatus, setVideoStatus] = useState<{ tone: 'ok' | 'error'; message: string } | null>(null);
  const savedCamRef = useRef<RenderCamera | null>(null);
  const videoRafRef = useRef(0);
  const videoTRef = useRef(0);
  const videoLastMsRef = useRef<number | null>(null);

  const stopAssemblyVideo = () => {
    setVideoPlaying(false);
    if (videoRafRef.current) {
      cancelAnimationFrame(videoRafRef.current);
      videoRafRef.current = 0;
    }
    videoLastMsRef.current = null;
  };

  const applyAssemblyVideoFrame = (plan: AssemblyVideoPlan, nextT: number) => {
    const clamped = Math.min(1, Math.max(0, nextT));
    videoTRef.current = clamped;
    setVideoT(clamped);
    const frame = evaluateAssemblyVideoFrame(plan, clamped);
    assemblyVideo?.onTransformsChange(frame.bodyTransforms);
    assemblyVideo?.onInstanceOffsetsChange?.(frame.instanceOffsets);
    const camState = evaluateAssemblyVideoCamera(plan, clamped);
    setVideoPhase(camState.phase);
    assemblyVideo?.setCamera(camState.camera);
  };

  const closeAssemblyVideo = () => {
    stopAssemblyVideo();
    setVideoPlan(null);
    setVideoT(0);
    assemblyVideo?.onTransformsChange(null);
    assemblyVideo?.onInstanceOffsetsChange?.(null);
    if (savedCamRef.current) {
      assemblyVideo?.setCamera(savedCamRef.current);
      savedCamRef.current = null;
    }
  };

  useEffect(() => () => {
    if (videoRafRef.current) cancelAnimationFrame(videoRafRef.current);
    assemblyVideo?.onTransformsChange(null);
    assemblyVideo?.onInstanceOffsetsChange?.(null);
    if (savedCamRef.current) {
      assemblyVideo?.setCamera(savedCamRef.current);
      savedCamRef.current = null;
    }
  // Restore viewport cleanly only on panel unmount.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!videoPlaying || !videoPlan) {
      if (videoRafRef.current) {
        cancelAnimationFrame(videoRafRef.current);
        videoRafRef.current = 0;
      }
      videoLastMsRef.current = null;
      return;
    }
    let cancelled = false;
    const durationSec = 8;
    const tick = (nowMs: number) => {
      if (cancelled) return;
      const prev = videoLastMsRef.current ?? nowMs;
      videoLastMsRef.current = nowMs;
      const dt = Math.min(0.1, Math.max(0, (nowMs - prev) / 1000));
      const next = videoTRef.current + dt / durationSec;
      if (next >= 1) {
        applyAssemblyVideoFrame(videoPlan, 1);
        setVideoPlaying(false);
        return;
      }
      applyAssemblyVideoFrame(videoPlan, next);
      videoRafRef.current = requestAnimationFrame(tick);
    };
    videoRafRef.current = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      if (videoRafRef.current) {
        cancelAnimationFrame(videoRafRef.current);
        videoRafRef.current = 0;
      }
      videoLastMsRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoPlaying, videoPlan]);
  const steps = stepsOf(doc), n = steps.length, step = steps[index];
  const fallbackPartWord = t('assemble.instance.unnamedPart');
  const resolveOcc = (id: string) =>
    resolveDisambiguatedOccurrenceLabel(doc, id, {
      baseLabel: t('steps.base'),
      fallbackPartWord,
    });
  const nameOf = (id: string) => resolveOcc(id).displayLabel;
  const rawNameOf = (id: string) => resolveOcc(id).rawLabel;
  const placed = (id: string) => { const r = resolveOccurrence(doc, id); return !!r && !r.nestedHidden; };
  // Name/Note retain their existing value/step lifetime; unrelated document edits do not discard drafts.
  const drafts = useRef({ owner: textDraftScope, step: step?.id, name: false, note: false });
  const [, refreshDrafts] = useState(0);
  if (drafts.current.owner !== textDraftScope || drafts.current.step !== step?.id) drafts.current = { owner: textDraftScope, step: step?.id, name: false, note: false };
  const ownedDrafts = drafts.current;
  const draftChange = (field: 'name' | 'note', pending: boolean) => {
    if (drafts.current !== ownedDrafts) return;
    if (ownedDrafts[field] !== pending) { ownedDrafts[field] = pending; refreshDrafts(n => n + 1); }
    onTextDraftChange?.(ownedDrafts.name || ownedDrafts.note);
  };
  const textPending = ownedDrafts.name || ownedDrafts.note;

  const handlePanelKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target;
    if (
      (typeof HTMLInputElement !== 'undefined' && target instanceof HTMLInputElement)
      || (typeof HTMLTextAreaElement !== 'undefined' && target instanceof HTMLTextAreaElement)
      || (typeof HTMLSelectElement !== 'undefined' && target instanceof HTMLSelectElement)
      || (typeof HTMLElement !== 'undefined' && target instanceof HTMLElement && target.isContentEditable)
    ) {
      return;
    }
    const next = stepKeyNavigation(event.key, index, n);
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    if (onStepBy && (event.key === 'ArrowLeft' || event.key === 'ArrowUp' || event.key === 'PageUp')) onStepBy(-1);
    else if (onStepBy && (event.key === 'ArrowRight' || event.key === 'ArrowDown' || event.key === 'PageDown')) onStepBy(1);
    else onGo(next);
  };

  return <aside className="card props assembly-steps-panel" data-focus-scope="timeline" aria-label={t('steps.aria.panel')} onKeyDown={handlePanelKeyDown}><DockSection id="steps" title={t('steps.title')} summaryCollapsedOnly summary={n ? `${index + 1}/${n}` : '0'}
    actions={<Button size="xs" variant="ghost" aria-label={t('steps.closeAria')} title={t('steps.closeTitle')} onClick={onClose}><Icon name="close" small /></Button>}>
    <div className="flex flex-col gap-1.5">
      <Button variant="default" aria-label={t('steps.aria.newFromSelection')} title={t('steps.newFromSelectionTitle')} onClick={onNew}><Icon name="add" small />{t('steps.newFromSelection')}</Button>
      <Button
        size="xs"
        variant="secondary"
        data-steps-export-manual="true"
        disabled={!n}
        title={n ? t('steps.exportManual') : t('steps.exportManualEmpty')}
        onClick={() => {
          if (!n) return;
          const manualSteps: AssemblyManualStep[] = steps.map(s => ({
            id: s.id,
            title: s.name,
            parts: s.add.map(nameOf),
            note: s.note,
          }));
          const labels: AssemblyManualLabels = {
            lang: locale,
            defaultTitle: t('steps.manualTitleDefault'),
            partsSummaryHeading: t('steps.manualPartsSummary'),
            noPartsListed: t('steps.manualNoParts'),
            partsLabel: t('steps.manualPartsLabel'),
            stepHeading: (num, title) => t('steps.manualStepHeading', { num, title }),
            stepFallbackTitle: num => t('steps.manualStepFallback', { num }),
          };
          const payload = createAssemblyManualDownload({
            title: t('steps.manualTitleDefault'),
            steps: manualSteps,
            labels,
          });
          const ok = downloadAssemblyManual(payload);
          setExportStatus(
            ok
              ? { tone: 'ok', message: t('steps.exportManualDone', { filename: payload.filename, steps: payload.stepCount, parts: payload.uniquePartCount }) }
              : { tone: 'error', message: t('steps.exportManualFailed') },
          );
        }}
      >
        <Icon name="download" small />{t('steps.exportManual')}
      </Button>
      {exportStatus && (
        <div
          role="status"
          data-steps-export-status={exportStatus.tone}
          className={exportStatus.tone === 'error' ? 'hud-error text-[10px]' : 'text-[10px] text-muted-foreground'}
        >
          {exportStatus.message}
        </div>
      )}
      {assemblyVideo && (
        <div className="flex flex-col gap-1.5" data-assembly-video-section="true">
          <Button
            type="button"
            size="xs"
            variant={videoPlan ? 'outline' : 'secondary'}
            data-assembly-video-create="true"
            disabled={assemblyVideo.busy}
            onClick={() => {
              if (videoPlan) {
                closeAssemblyVideo();
                return;
              }
              const plan = buildAssemblyVideoPlan(assemblyVideo.bodies, doc, {
                instanceBodies: assemblyVideo.instanceBodies,
              });
              if (!plan) {
                setVideoStatus({ tone: 'error', message: t('assemblyVideo.empty') });
                return;
              }
              setVideoStatus(null);
              savedCamRef.current = assemblyVideo.getCamera();
              setVideoPlan(plan);
              applyAssemblyVideoFrame(plan, 0);
            }}
          >
            <Icon name="play" small />{videoPlan ? t('assemblyVideo.close') : t('assemblyVideo.createBtn')}
          </Button>
          {videoPlan && (
            <div className="flex flex-col gap-1.5 border-t border-border/60 pt-1.5" data-assembly-video-controls="true">
              <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span data-assembly-video-phase={videoPhase}>
                  {t(`assemblyVideo.phase.${videoPhase}`)}
                </span>
                <span className="font-mono tabular-nums">{Math.round(videoT * 100)}%</span>
              </div>
              <Slider
                min={0}
                max={1}
                step={0.005}
                value={videoT}
                aria-label={t('assemblyVideo.createBtn')}
                data-assembly-video-scrub="true"
                onValueChange={next => {
                  stopAssemblyVideo();
                  applyAssemblyVideoFrame(videoPlan, next);
                }}
              />
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  size="xs"
                  variant={videoPlaying ? 'outline' : 'default'}
                  className="flex-1"
                  data-assembly-video-play="true"
                  onClick={() => {
                    if (videoPlaying) {
                      stopAssemblyVideo();
                      return;
                    }
                    if (videoTRef.current >= 0.995) applyAssemblyVideoFrame(videoPlan, 0);
                    setVideoPlaying(true);
                  }}
                >
                  {videoPlaying ? t('assemblyVideo.pause') : t('assemblyVideo.play')}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  disabled={assemblyVideo.busy}
                  data-assembly-video-export="true"
                  onClick={async () => {
                    stopAssemblyVideo();
                    const fileStem = 'assembly-video';
                    try {
                      await assemblyVideo.recordVideo(
                        6,
                        tSec => {
                          const norm = Math.min(1, Math.max(0, tSec / 6));
                          applyAssemblyVideoFrame(videoPlan, norm);
                        },
                        `${fileStem}.webm`,
                      );
                      setVideoStatus({
                        tone: 'ok',
                        message: t('assemblyVideo.exported', { filename: `${fileStem}.webm`, parts: videoPlan.bodyCount }),
                      });
                    } catch {
                      setVideoStatus({ tone: 'error', message: t('assemblyVideo.exportFailed') });
                    }
                  }}
                >
                  {assemblyVideo.busy ? t('assemblyVideo.recording') : t('assemblyVideo.exportWebm')}
                </Button>
              </div>
            </div>
          )}
          {videoStatus && (
            <div
              role="status"
              data-assembly-video-status={videoStatus.tone}
              className={videoStatus.tone === 'error' ? 'hud-error text-[10px]' : 'text-[10px] text-muted-foreground'}
            >
              {videoStatus.message}
            </div>
          )}
        </div>
      )}
      {!n && <div className="empty" role="status">{t('steps.empty')}</div>}
      {step && <>
        <div className="flex items-center justify-between gap-1">
          <Button size="xs" variant="ghost" aria-label={t('steps.prev')} title={t('steps.prev')} disabled={index <= 0} onClick={() => (onStepBy ? onStepBy(-1) : onGo(index - 1))}>{t('steps.prev')}</Button>
          <span role="status" aria-label={t('steps.position', { current: index + 1, total: n })} className="text-[11px] font-medium">{t('steps.position', { current: index + 1, total: n })}</span>
          <Button size="xs" variant="ghost" aria-label={t('steps.next')} title={t('steps.next')} disabled={index >= n - 1} onClick={() => (onStepBy ? onStepBy(1) : onGo(index + 1))}>{t('steps.next')}<Icon name="chevron_right" small /></Button>
        </div>
        <div
          className="flex flex-col gap-1 rounded border border-border/70 px-1.5 py-1"
          role="group"
          aria-label={t('steps.playbackAria')}
          data-playback-state={playing ? 'playing' : 'paused'}
          data-repeat={repeat ? 'true' : 'false'}
          data-reduced-motion={reducedMotion ? 'true' : 'false'}
          data-camera-overridden={cameraOverridden ? 'true' : 'false'}
        >
          <div className="flex items-center justify-between gap-1">
            <Button
              type="button"
              size="xs"
              variant={playing ? 'default' : 'ghost'}
              aria-label={playing ? t('steps.pauseAria') : t('steps.playAria')}
              aria-pressed={playing}
              disabled={n <= 1}
              title={playing ? t('steps.pauseTitle') : t('steps.playTitle')}
              onClick={() => onPlay?.(!playing)}
            >
              <Icon name={playing ? 'pause' : 'play_arrow'} small />{playing ? t('steps.pause') : t('steps.play')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={repeat ? 'default' : 'ghost'}
              aria-label={t('steps.repeatAria')}
              aria-pressed={repeat}
              disabled={n <= 1}
              title={t('steps.repeatTitle')}
              onClick={() => onRepeat?.(!repeat)}
            >
              <Icon name="refresh" small />{t('steps.repeat')}
            </Button>
            <Select
              disabled={n <= 1}
              value={String(speed)}
              onValueChange={v => onSpeed?.(Number(v) as StepPlaybackSpeed)}
            >
              <SelectTrigger size="sm" className="w-16" aria-label={t('steps.speedAria')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STEP_PLAYBACK_SPEEDS.map(s => <SelectItem key={s} value={String(s)}>{s}×</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <label className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
            <span className="shrink-0">{t('steps.seek')}</span>
            <Slider
              aria-label={t('steps.seekAria')}
              aria-valuetext={`${t('steps.position', { current: index + 1, total: n })}: ${step.name}`}
              className="w-full"
              min={0}
              max={Math.max(0, n - 1)}
              step={1}
              disabled={n <= 1}
              value={index}
              onValueChange={next => (onSeek ?? onGo)(next)}
            />
          </label>
          {(reducedMotion || (cameraOverridden && (!!step.view || playing))) && (
            <div className="text-[10px] text-muted-foreground" role="status" aria-label={t('steps.viewStatusAria')}>
              {cameraOverridden && (!!step.view || playing) ? t('steps.manualCameraKept') : ''}
              {cameraOverridden && (!!step.view || playing) && reducedMotion ? ' ' : ''}
              {reducedMotion ? t('steps.reducedMotionNote') : ''}
            </div>
          )}
        </div>
        <ul className="m-0 flex list-none flex-col gap-px p-0" role="list" aria-label={t('steps.aria.stepsList')}>
          {steps.map((s, k) => <li key={s.id}><button className={'ol' + (k === index ? ' sel' : '')} aria-label={t('steps.aria.goToStepItem', { num: k + 1, name: s.name })} aria-current={k === index ? 'step' : undefined} data-step={s.id} onClick={() => onGo(k)}>
            <span className="min-w-0 flex-1 truncate">{formatStepListHeader(k, s.name, t)}</span><span className="muted">{s.add.length}</span></button></li>)}
        </ul>
        {offer?.kind === 'go' && <Button size="xs" variant="secondary" aria-label={t('steps.aria.goToItsStep')} title={offer.via ? `${nameOf(offer.part)} is shown as part of ${nameOf(offer.via)} in step ${offer.index + 1}` : `${nameOf(offer.part)} is introduced in step ${offer.index + 1}`} onClick={() => onGo(offer.index)}>{t('steps.goToStep', { name: offer.name })}</Button>}
        {offer?.kind === 'go' && !offer.via && <Button size="xs" variant="ghost" aria-label={t('steps.aria.moveSelectedPart')} title={`Move ${nameOf(offer.part)} from ${offer.name} to ${step.name} in one undoable edit. Only its instruction-step membership changes.`} onClick={() => onTransfer(step.id, offer.part)}>{t('steps.moveHere', { name: nameOf(offer.part) })}</Button>}
        {batchOffer?.target === step.id && onTransferSelected && <Button size="xs" variant="ghost" aria-label={t('steps.aria.moveSelectedParts')} title={`Move all ${batchOffer.parts.length} selected parts to ${step.name} in one undoable edit. Only instruction-step membership changes.`} onClick={() => onTransferSelected(step.id)}>{t('steps.moveSelectedHere', { count: batchOffer.parts.length })}</Button>}
        {offer?.kind === 'none' && <div className="text-[11px] text-muted-foreground" role="status">{t('steps.inNoStep', { name: nameOf(offer.part), state: index === n - 1 ? t('steps.inNoStepLast') : faded ? t('steps.inNoStepFaded') : t('steps.inNoStepHidden') })}</div>}
        <label className={FIELD}><span>{t('steps.name')}</span><CommitText key={step.id} owner={textDraftScope} onDraftChange={pending => draftChange('name', pending)} aria-label={t('steps.aria.stepName')} className="w-36" maxLength={60} required value={localizeStepName(step.name, t)} onCommit={v => onRename(step.id, v)} /></label>
        {onTakeOutSelected && <div onPointerDownCapture={event => {
          // Do not blur/commit a dirty text field and activate the newly enabled action in the same gesture.
          if (drafts.current.name || drafts.current.note) event.preventDefault();
        }}>
          <Button size="xs" variant="ghost" aria-label={t('steps.aria.takeSelectedOut')}
            title={t('steps.aria.takeSelectedOutTip')}
            disabled={selectionDisabled || textPending || takeOutOffer?.target !== step.id} aria-describedby={textPending ? 'step-takeout-pending-text' : undefined}
            onClick={() => { if (drafts.current === ownedDrafts && !ownedDrafts.name && !ownedDrafts.note && !selectionDisabled && takeOutOffer?.target === step.id) onTakeOutSelected(step.id); }}>{t('steps.takeSelectedOut')}</Button>
          {textPending && <span id="step-takeout-pending-text" role="status" className="muted small">{t('steps.takeOutPending')}</span>}
        </div>}
        <div className="flex flex-col gap-0.5" role="group" aria-label={t('steps.aria.partsGroup')}>
          <div className="flex items-center justify-between text-[11px]"><span className="text-muted-foreground">{t('steps.parts')}</span>
            <Button size="xs" variant="ghost" aria-label={t('steps.aria.addSelected')} title={t('steps.aria.addSelectedTip')} onClick={() => onAddSelected(step.id)}>{t('steps.addSelected')}</Button></div>
          <div className="flex flex-wrap gap-1">
            {step.add.length ? step.add.map(id => <span key={id} data-part={id} className={'inline-flex items-center gap-0.5 rounded-full border px-1.5 py-px text-[11px]' + (placed(id) ? ' border-border' : ' border-[var(--warn,#d19a3b)]')}
              title={placed(id) ? undefined : `${nameOf(id)} (${t('steps.missing')})`}>{nameOf(id)}{!placed(id) && ` (${t('steps.missing')})`}
              {onSelectPart && <Button type="button" size="xs" variant="ghost" aria-label={t('steps.aria.selectStepPart', { name: rawNameOf(id), id })}
                aria-pressed={selectedParts.includes(id)} disabled={selectionDisabled || !canSelectStepPart(doc, index, step.id, id)}
                title={t('steps.aria.selectStepPartTip')}
                onClick={() => { if (!selectionDisabled && canSelectStepPart(doc, index, step.id, id)) onSelectPart(step.id, id); }}>{t('steps.select')}</Button>}
              <ToolIconButton size="tiny" aria-label={t('steps.aria.takePartOut', { name: rawNameOf(id) })} onClick={() => onTakeOut(step.id, id)}><Icon name="close" small /></ToolIconButton></span>)
              : <span className="text-[11px] text-muted-foreground">{t('steps.partsEmpty')}</span>}
          </div>
        </div>
        <div className="flex flex-col gap-0.5" role="group" aria-label={t('steps.aria.connectionsGroup')}>
          <div className="flex items-center justify-between text-[11px]"><span className="text-muted-foreground">{t('steps.connections')}</span><span className="muted">{connections.length}</span></div>
          {connections.length ? <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label={t('steps.aria.stepConnections')}>
            {connections.map(conn => {
              const partnerText = conn.partnerState === 'waiting' && conn.partnerStepIndex !== undefined
                ? `${t('steps.partner.waiting')} · ${t('steps.stepNum', { num: conn.partnerStepIndex + 1 })}`
                : t(`steps.partner.${conn.partnerState}` as const);
              const canSelectPartner = !!onSelectConnectionPartner && conn.to.part !== BASE
                && (conn.partnerState === 'installed' || conn.partnerState === 'active') && placed(conn.to.part);
              const healthyMate = conn.mateStatus === 'solved';
              return <li key={conn.mateId} data-step-connection={conn.mateId} data-partner-state={conn.partnerState} data-mate-status={conn.mateStatus}
                className={'flex flex-col gap-0.5 rounded border px-1.5 py-1 text-[10px] ' + (healthyMate ? 'border-border' : 'border-[var(--warn,#d19a3b)]')}>
                <div className="flex items-center justify-between gap-1">
                  <span className="font-medium truncate">{formatStepMateKindLabel(conn.kindLabel, t)}</span>
                  <span className={healthyMate ? 'text-muted-foreground' : 'text-[var(--warn,#d19a3b)] font-medium'} title={conn.mateReason}>{t(`steps.mate.${conn.mateStatus}` as const)}</span>
                </div>
                <div className="text-muted-foreground truncate" title={`${conn.from.part}${conn.from.face ? ` · ${conn.from.face}` : ''} ↔ ${conn.to.part}${conn.to.face ? ` · ${conn.to.face}` : ''}`}>
                  {nameOf(conn.from.part)}{conn.from.face ? ` · ${formatStepFaceLabel(conn.from.face, t)}` : ''} → {nameOf(conn.to.part)}{conn.to.face ? ` · ${formatStepFaceLabel(conn.to.face, t)}` : ''}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="muted">{partnerText}</span>
                  <span className="flex items-center gap-1">
                    {conn.partnerStepIndex !== undefined && conn.partnerStepIndex !== index && (
                      <Button type="button" size="xs" variant="ghost" aria-label={t('steps.aria.goToPartnerStep', { mateId: conn.mateId })} onClick={() => onGo(conn.partnerStepIndex!)}>{t('steps.stepNum', { num: conn.partnerStepIndex + 1 })}</Button>
                    )}
                    {canSelectPartner && (
                      <Button type="button" size="xs" variant="ghost" aria-label={t('steps.aria.selectPartner', { name: nameOf(conn.to.part), id: conn.to.part })}
                        disabled={selectionDisabled} onClick={() => onSelectConnectionPartner(conn.to.part)}>{t('steps.selectPartner')}</Button>
                    )}
                  </span>
                </div>
                {!healthyMate && conn.mateReason && <div className="text-[10px] text-[var(--warn,#d19a3b)]" role="status">{conn.mateReason}</div>}
              </li>;
            })}
          </ul> : <span className="text-[11px] text-muted-foreground">{t('steps.noMates')}</span>}
        </div>
        <label className={FIELD}><span>{t('steps.explodeLabel')}</span>
          <Select value={String(step.explode ?? 0)} onValueChange={v => onExplode(step.id, Number(v))}>
            <SelectTrigger size="sm" className="w-24" aria-label={t('steps.aria.stepExplode')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {stepExplodeOptions(step.explode ?? 0).map(k => <SelectItem key={k} value={String(k)}>{k ? `×${k}` : t('steps.explodeOff')}</SelectItem>)}
            </SelectContent>
          </Select></label>
        <StepExplodeInput key={step.id} value={step.explode ?? 0} onCommit={v => onExplode(step.id, v)} />
        <div className="flex flex-wrap gap-1">
          <Button size="xs" aria-label={t('steps.aria.captureView')} title={step.view ? t('steps.aria.captureViewReplaceTip') : t('steps.aria.captureViewTip')} onClick={() => onCaptureView(step.id)}>{t('steps.captureView')}{step.view ? ' ·' : ''}</Button>
          <Button size="xs" aria-label={t('steps.aria.resetView')} disabled={!step.view} title={step.view ? t('steps.aria.resetViewTip') : t('steps.aria.resetViewEmptyTip')} onClick={onResetView}>{t('steps.resetView')}</Button>
          <Button size="xs" variant="ghost" aria-label={t('steps.aria.clearSavedView')} disabled={!step.view} title={t('steps.aria.clearSavedViewTip')} onClick={() => onClearView(step.id)}>{t('steps.clearSavedView')}</Button>
        </div>
        <div className="flex gap-1">
          <Button size="xs" variant="ghost" aria-label={t('steps.aria.moveStepUp')} title={t('steps.aria.moveStepUpTip')} disabled={index <= 0} onClick={() => onMove(step.id, index - 1)}><Icon name="expand_less" small /></Button>
          <Button size="xs" variant="ghost" aria-label={t('steps.aria.moveStepDown')} title={t('steps.aria.moveStepDownTip')} disabled={index >= n - 1} onClick={() => onMove(step.id, index + 1)}><Icon name="expand_more" small /></Button>
          <Button size="xs" variant="ghost" aria-label={t('steps.aria.deleteStep')} title={t('steps.aria.deleteStepTip')} onClick={() => onDelete(step.id)}><Icon name="delete" small /></Button>
        </div>
        <Collapsible open={detailsOpen} onOpenChange={setDetailsOpen}>
          <CollapsibleTrigger
            type="button"
            onClick={event => {
              if (drafts.current.note) event.currentTarget.focus();
            }}
            className="flex w-full cursor-pointer items-center gap-1 bg-transparent p-0 text-left text-[11px] text-foreground hover:text-primary [&[data-state=open]_.ui-icon]:rotate-90"
            aria-label={problems.length ? t(problems.length === 1 ? 'steps.aria.detailsNoticesOne' : 'steps.aria.detailsNoticesOther', { count: problems.length }) : t('steps.aria.details')}
          ><Icon name="chevron_right" small />{t('steps.details')}{problems.length ? ` · ${problems.length}` : ''}</CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col gap-1 pt-1">
            <label className={FIELD}><span>{t('steps.noteLabel')}</span><CommitText key={step.id} owner={textDraftScope} onDraftChange={pending => draftChange('note', pending)} multiline aria-label={t('steps.aria.stepNote')} className="h-12 w-40 min-w-0" maxLength={500} value={step.note ?? ''} onCommit={v => onNote(step.id, v)} /></label>
            <label className={FIELD}><span>{t('steps.showWaitingFaded')}</span><Checkbox aria-label={t('steps.aria.showWaitingFaded')} checked={faded} onCheckedChange={checked => onFaded(checked)} /></label>
            {problems.map(p => <div key={p} className="text-[10px] text-muted-foreground" role="status">{localizeStepProblem(p, t, nameOf)}</div>)}
            <div className="text-[10px] text-muted-foreground">{t('steps.displayOnlySummary', { waiting: faded ? t('steps.waitingFaded') : t('steps.waitingHidden') })}</div>
          </CollapsibleContent>
        </Collapsible>
      </>}
      {manualExplode && (doc.instances?.length ?? 0) > 0 && (() => {
        const instances = doc.instances!;
        const disambiguatedManualNames = buildDisambiguatedInstanceNameMap(instances, fallbackPartWord);
        const targetId = selectedParts.find(id => instances.some(i => i.id === id)) ?? instances[0]!.id;
        const vec: Vec3 = manualExplode.offsets.get(targetId) ?? [0, 0, 0];
        const updateAxis = (axisIdx: 0 | 1 | 2, raw: string) => {
          const v = Number(raw);
          if (!Number.isFinite(v)) return;
          const next: Vec3 = [vec[0], vec[1], vec[2]];
          next[axisIdx] = v;
          manualExplode.onSetOffset(targetId, next);
        };
        return (
          <div className="mt-1.5 grid gap-1.5 rounded border border-border/70 bg-muted/20 p-2" data-manual-explode-editor="true">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-semibold text-foreground">{t('assemble.explode.manualTitle')}</span>
              <Button
                type="button"
                size="xs"
                variant={manualExplode.gizmoActive ? 'default' : 'outline'}
                aria-pressed={manualExplode.gizmoActive}
                data-manual-explode-gizmo-toggle="true"
                onClick={manualExplode.onToggleGizmo}
              >
                {manualExplode.gizmoActive ? t('assemble.explode.manualGizmoActive') : t('assemble.explode.manualGizmoToggle')}
              </Button>
            </div>
            <label className={FIELD}>
              <span>{t('assemble.explode.manualPart')}</span>
              <Select
                value={targetId}
                onValueChange={v => onSelectConnectionPartner?.(v)}
              >
                <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label={t('assemble.explode.manualPart')} data-manual-explode-part="true">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {instances.map(inst => <SelectItem key={inst.id} value={inst.id}>{disambiguatedManualNames.get(inst.id) ?? inst.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </label>
            <div className="grid grid-cols-3 gap-1">
              {(['X', 'Y', 'Z'] as const).map((axis, idx) => (
                <label key={axis} className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  <span className="font-mono">{axis} (mm)</span>
                  <Input
                    type="number"
                    step="1"
                    aria-label={t('steps.aria.manualExplodeAxis', { axis })}
                    data-manual-explode-axis={axis.toLowerCase()}
                    className="h-6 px-1.5 text-right font-mono text-[11px]"
                    value={String(Math.round(vec[idx]! * 100) / 100)}
                    onChange={e => updateAxis(idx as 0 | 1 | 2, e.target.value)}
                  />
                </label>
              ))}
            </div>
            <div className="flex justify-end">
              <Button
                type="button"
                size="xs"
                variant="ghost"
                data-manual-explode-reset="true"
                disabled={vec.every(v => Math.abs(v) < 1e-6)}
                onClick={() => manualExplode.onSetOffset(targetId, null)}
              >
                {t('assemble.explode.manualReset')}
              </Button>
            </div>
          </div>
        );
      })()}
    </div>
  </DockSection></aside>;
}
