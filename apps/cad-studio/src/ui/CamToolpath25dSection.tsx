import { useEffect, useMemo, useRef, useState } from 'react';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  InspectorSection,
  MetricCard,
  MetricGrid,
} from '@/components/ui/inspector';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { CAM_25D_PARAM_LIMITS } from '../cam/camCutParamValidation';
import { CamBackplotAndSoftJawSection } from './CamBackplotAndSoftJawSection';
import { extractCamDocFeatures } from '../cam/camDocFeatures';
import { readDocCam25d, type DocCam25dConfig } from '../cam/camDocSetup';
import { CamBoundedNumberInput } from './CamBoundedNumberInput';
import {
  CAM_DIALECT_OPTIONS,
  CAM_OP_PRESETS,
  CAM_TOOLPATH_DEFAULTS,
  evaluateCamToolpathPanel,
  getCamOpPreset,
  resolveDefaultCamOpPresetId,
  type CamOpPresetId,
} from './camToolpath25dPanelModel';
import { SurfaceLaceZMapSection } from './SurfaceLaceZMapSection';
import { CamDrillCycleSection } from './CamDrillCycleSection';
import { StudioGcodeGateBar } from './StudioGcodeGateBar';

export interface CamToolpath25dSectionProps {
  readonly doc: StudioDoc;
  readonly stockHeightMm?: number | null;
  readonly externalBlockReasons?: readonly string[];
  readonly onCam25dChange?: (next: DocCam25dConfig) => void;
}

export function CamToolpath25dSection({
  doc,
  stockHeightMm = null,
  externalBlockReasons = [],
  onCam25dChange,
}: CamToolpath25dSectionProps) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const [camMode, setCamMode] = useState<'cam-25d' | 'lace-3d' | 'drill'>('cam-25d');
  const docFeatures = useMemo(() => extractCamDocFeatures(doc), [doc]);
  const visiblePresets = useMemo(
    () => (docFeatures.hasSolid ? CAM_OP_PRESETS.filter(p => p.id === 'active-doc-contour') : CAM_OP_PRESETS),
    [docFeatures.hasSolid],
  );
  const storedCam25d = readDocCam25d(doc);
  const [presetId, setPresetId] = useState<CamOpPresetId>(() =>
    storedCam25d?.presetId ?? resolveDefaultCamOpPresetId(doc),
  );
  const presetTouchedRef = useRef(false);
  useEffect(() => {
    const fromDoc = readDocCam25d(doc);
    if (fromDoc) {
      setPresetId(fromDoc.presetId);
      setToolDiaMM(fromDoc.toolDiaMM);
      setSpindleRpm(fromDoc.spindleRpm);
      setFeedMMPerMin(fromDoc.feedMMPerMin);
      setStepdownMM(fromDoc.stepdownMM);
      setStepoverPct(fromDoc.stepoverPct);
      setDialect(fromDoc.dialect);
      return;
    }
    if (onCam25dChange) {
      setToolDiaMM(CAM_TOOLPATH_DEFAULTS.toolDiaMM);
      setSpindleRpm(CAM_TOOLPATH_DEFAULTS.spindleRpm);
      setFeedMMPerMin(CAM_TOOLPATH_DEFAULTS.feedMMPerMin);
      setStepdownMM(CAM_TOOLPATH_DEFAULTS.stepdownMM);
      setStepoverPct(CAM_TOOLPATH_DEFAULTS.stepoverPct);
      setDialect(CAM_TOOLPATH_DEFAULTS.dialect);
    }
    if (docFeatures.hasSolid) {
      setPresetId(prev => (prev === 'active-doc-contour' ? prev : 'active-doc-contour'));
      return;
    }
    if (presetTouchedRef.current) return;
    const resolved = resolveDefaultCamOpPresetId(doc);
    setPresetId((prev) => (prev === resolved ? prev : resolved));
  }, [doc, docFeatures.hasSolid, onCam25dChange]);
  const [toolDiaMM, setToolDiaMM] = useState<number>(
    () => storedCam25d?.toolDiaMM ?? CAM_TOOLPATH_DEFAULTS.toolDiaMM,
  );
  const [spindleRpm, setSpindleRpm] = useState<number>(
    () => storedCam25d?.spindleRpm ?? CAM_TOOLPATH_DEFAULTS.spindleRpm,
  );
  const [feedMMPerMin, setFeedMMPerMin] = useState<number>(
    () => storedCam25d?.feedMMPerMin ?? CAM_TOOLPATH_DEFAULTS.feedMMPerMin,
  );
  const [stepdownMM, setStepdownMM] = useState<number>(
    () => storedCam25d?.stepdownMM ?? CAM_TOOLPATH_DEFAULTS.stepdownMM,
  );
  const [stepoverPct, setStepoverPct] = useState<number>(
    () => storedCam25d?.stepoverPct ?? CAM_TOOLPATH_DEFAULTS.stepoverPct,
  );
  const [dialect, setDialect] = useState<'grbl' | 'fanuc'>(
    () => storedCam25d?.dialect ?? CAM_TOOLPATH_DEFAULTS.dialect,
  );
  const [limitNotice, setLimitNotice] = useState<string | null>(null);

  type Cam25dSnapshot = {
    presetId: CamOpPresetId;
    toolDiaMM: number;
    spindleRpm: number;
    feedMMPerMin: number;
    stepdownMM: number;
    stepoverPct: number;
    dialect: 'grbl' | 'fanuc';
  };
  const camUndoRef = useRef<Cam25dSnapshot[]>([]);
  const camRedoRef = useRef<Cam25dSnapshot[]>([]);
  const snapshotRef = useRef<Cam25dSnapshot>({
    presetId,
    toolDiaMM,
    spindleRpm,
    feedMMPerMin,
    stepdownMM,
    stepoverPct,
    dialect,
  });
  snapshotRef.current = {
    presetId,
    toolDiaMM,
    spindleRpm,
    feedMMPerMin,
    stepdownMM,
    stepoverPct,
    dialect,
  };
  const applyCamSnapshot = (snap: Cam25dSnapshot) => {
    setPresetId(snap.presetId);
    setToolDiaMM(snap.toolDiaMM);
    setSpindleRpm(snap.spindleRpm);
    setFeedMMPerMin(snap.feedMMPerMin);
    setStepdownMM(snap.stepdownMM);
    setStepoverPct(snap.stepoverPct);
    setDialect(snap.dialect);
    setLimitNotice(null);
  };
  const recordCamParamChange = <K extends keyof Cam25dSnapshot>(key: K, nextValue: Cam25dSnapshot[K]) => {
    const cur = snapshotRef.current;
    if (Object.is(cur[key], nextValue)) return;
    const next = { ...cur, [key]: nextValue };
    snapshotRef.current = next;
    if (onCam25dChange) {
      onCam25dChange(next);
      return;
    }
    camUndoRef.current = [...camUndoRef.current.slice(-39), cur];
    camRedoRef.current = [];
    applyCamSnapshot(next);
  };
  useEffect(() => {
    if (typeof window === 'undefined' || onCam25dChange) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const code = e.code;
      const key = e.key.toLowerCase();
      const isUndo = !e.shiftKey && (code === 'KeyZ' || key === 'z');
      const isRedo = (e.shiftKey && (code === 'KeyZ' || key === 'z')) || (!e.shiftKey && (code === 'KeyY' || key === 'y'));
      if (!isUndo && !isRedo) return;
      const target = e.target as HTMLElement | null;
      const isTextInput = target && (
        target.tagName === 'TEXTAREA'
        || target.isContentEditable
        || (target.tagName === 'INPUT' && (target as HTMLInputElement).type !== 'number')
      );
      if (isTextInput) return;
      if (isUndo && camUndoRef.current.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        const prev = camUndoRef.current.pop()!;
        camRedoRef.current.push(snapshotRef.current);
        applyCamSnapshot(prev);
        window.dispatchEvent(new CustomEvent('barocss:studio-notice', {
          detail: { title: t('cam25d.undo.undone'), hint: '', detail: '', autoDismissMs: 2600 },
        }));
      } else if (isRedo && camRedoRef.current.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        const next = camRedoRef.current.pop()!;
        camUndoRef.current.push(snapshotRef.current);
        applyCamSnapshot(next);
        window.dispatchEvent(new CustomEvent('barocss:studio-notice', {
          detail: { title: t('cam25d.undo.redone'), hint: '', detail: '', autoDismissMs: 2600 },
        }));
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [t, onCam25dChange]);

  const selectPreset = (nextId: CamOpPresetId) => {
    presetTouchedRef.current = true;
    const p = getCamOpPreset(nextId);
    const cur = snapshotRef.current;
    if (cur.presetId === nextId && cur.toolDiaMM === p.defaultToolDiaMM) return;
    const next: Cam25dSnapshot = { ...cur, presetId: nextId, toolDiaMM: p.defaultToolDiaMM };
    snapshotRef.current = next;
    setLimitNotice(null);
    if (onCam25dChange) {
      onCam25dChange(next);
      return;
    }
    camUndoRef.current = [...camUndoRef.current.slice(-39), cur];
    camRedoRef.current = [];
    setPresetId(nextId);
    setToolDiaMM(p.defaultToolDiaMM);
  };

  const handleLimitClamp = (fieldLabel: string, min: number, max: number, edge: 'min' | 'max' | null) => {
    if (edge === 'min') {
      setLimitNotice(t('cam.limit.negativeRejected', { field: fieldLabel, min }));
    } else if (edge === 'max') {
      setLimitNotice(t('cam.limit.clampedMax', { field: fieldLabel, max }));
    } else {
      setLimitNotice(null);
    }
  };

  const res = useMemo(
    () =>
      evaluateCamToolpathPanel(
        doc,
        {
          presetId,
          toolDiaMM,
          flutes: CAM_TOOLPATH_DEFAULTS.flutes,
          spindleRpm,
          feedMMPerMin,
          stepdownMM,
          stepoverPct,
          dialect,
        },
        locale,
        stockHeightMm,
      ),
    [doc, presetId, toolDiaMM, spindleRpm, feedMMPerMin, stepdownMM, stepoverPct, dialect, locale, stockHeightMm],
  );

  const [minX, minY, maxX, maxY] = res.boundsMM;
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const scale = Math.min(196 / spanX, 76 / spanY);
  const padX = (220 - spanX * scale) * 0.5;
  const padY = (92 - spanY * scale) * 0.5;
  const mapX = (x: number) => padX + (x - minX) * scale;
  const mapY = (y: number) => 92 - (padY + (y - minY) * scale);

  const contourPoly = res.contourXY
    .map(([x, y]) => `${mapX(x).toFixed(1)},${mapY(y).toFixed(1)}`)
    .join(' ');
  const stats = res.toolpath?.stats;

  return (
    <div
      className="flex flex-col gap-2.5 break-keep"
      data-cam-toolpath-25d-section="true"
    >
      <div className="grid grid-cols-3 gap-1">
        <Button
          type="button"
          size="xs"
          variant={camMode === 'cam-25d' ? 'secondary' : 'outline'}
          onClick={() => setCamMode('cam-25d')}
          data-cad-tab="cam-mode-25d"
        >
          {t('cam25d.tab.mill')}
        </Button>
        <Button
          type="button"
          size="xs"
          variant={camMode === 'lace-3d' ? 'secondary' : 'outline'}
          onClick={() => setCamMode('lace-3d')}
          data-cad-tab="cam-mode-3d-zmap"
        >
          {t('cam25d.tab.lace')}
        </Button>
        <Button
          type="button"
          size="xs"
          variant={camMode === 'drill' ? 'secondary' : 'outline'}
          onClick={() => setCamMode('drill')}
          data-cad-tab="cam-mode-drill"
        >
          {t('cam25d.tab.drill')}
        </Button>
      </div>
      {camMode === 'lace-3d' ? (
        <SurfaceLaceZMapSection
          doc={doc}
          externalBlockReasons={externalBlockReasons}
        />
      ) : camMode === 'drill' ? (
        <CamDrillCycleSection
          doc={doc}
          stockHeightMm={stockHeightMm}
          externalBlockReasons={externalBlockReasons}
        />
      ) : (
      <InspectorSection
        title={t('cam25d.title')}
        meta={
          stats && (
            <Badge variant="secondary" className="shrink-0 font-mono text-[10px]">
              {t('cam25d.metaBadge', { sec: stats.estimatedTimeSec.toFixed(0), lines: res.gcodeLines })}
            </Badge>
          )
        }
      >
        <div className="flex flex-col gap-1.5">
          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('cam25d.field.operation')}</span>
            <Select
              value={presetId}
              onValueChange={(v) => selectPreset(v as CamOpPresetId)}
            >
              <SelectTrigger aria-label={t('cam25d.aria.operation')} className="h-7 w-full text-[11px]" data-cad-field="cam-25d-preset">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {visiblePresets.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.id === 'active-doc-contour'
                      ? t('cam25d.preset.activeSolid')
                      : p.id === 'pocket-mold-cavity'
                        ? t('cam25d.preset.moldCavity')
                        : t('cam25d.preset.outerPlate')}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          {presetId === 'active-doc-contour' && res.machinableHoles.length > 0 && (
            <div
              className="rounded border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 text-[10.5px] text-sky-300"
              data-cam-25d-holes-detected={res.machinableHoles.length}
            >
              {t('cam25d.holesDetected', { count: res.machinableHoles.length })}
            </div>
          )}

          {presetId === 'active-doc-contour' && res.skippedHolesWarning && (
            <div
              role="status"
              className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10.5px] leading-snug text-amber-300"
              data-cam-25d-skipped-holes={res.skippedHoles.length}
            >
              {res.skippedHolesWarning}
            </div>
          )}

          <div className="grid grid-cols-3 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('cam25d.field.toolDia')}</span>
              <CamBoundedNumberInput
                value={toolDiaMM}
                range={CAM_25D_PARAM_LIMITS.toolDiaMM}
                step={1}
                fallback={6}
                ariaLabel={t('cam25d.field.toolDia')}
                onValueChange={(v) => recordCamParamChange('toolDiaMM', v)}
                onClamped={(edge) =>
                  handleLimitClamp(
                    t('cam25d.field.toolDia'),
                    CAM_25D_PARAM_LIMITS.toolDiaMM.min,
                    CAM_25D_PARAM_LIMITS.toolDiaMM.max,
                    edge,
                  )
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>RPM</span>
              <CamBoundedNumberInput
                value={spindleRpm}
                range={CAM_25D_PARAM_LIMITS.spindleRpm}
                step={1000}
                fallback={12000}
                ariaLabel="RPM"
                onValueChange={(v) => recordCamParamChange('spindleRpm', v)}
                onClamped={(edge) =>
                  handleLimitClamp(
                    'RPM',
                    CAM_25D_PARAM_LIMITS.spindleRpm.min,
                    CAM_25D_PARAM_LIMITS.spindleRpm.max,
                    edge,
                  )
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('cam25d.field.feed')}</span>
              <CamBoundedNumberInput
                value={feedMMPerMin}
                range={CAM_25D_PARAM_LIMITS.feedMMPerMin}
                step={100}
                fallback={1800}
                ariaLabel={t('cam25d.field.feed')}
                onValueChange={(v) => recordCamParamChange('feedMMPerMin', v)}
                onClamped={(edge) =>
                  handleLimitClamp(
                    t('cam25d.field.feed'),
                    CAM_25D_PARAM_LIMITS.feedMMPerMin.min,
                    CAM_25D_PARAM_LIMITS.feedMMPerMin.max,
                    edge,
                  )
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('cam25d.field.stepZ')}</span>
              <CamBoundedNumberInput
                value={stepdownMM}
                range={CAM_25D_PARAM_LIMITS.stepdownMM}
                step={0.5}
                fallback={2.5}
                ariaLabel={t('cam25d.field.stepZ')}
                onValueChange={(v) => recordCamParamChange('stepdownMM', v)}
                onClamped={(edge) =>
                  handleLimitClamp(
                    t('cam25d.field.stepZ'),
                    CAM_25D_PARAM_LIMITS.stepdownMM.min,
                    CAM_25D_PARAM_LIMITS.stepdownMM.max,
                    edge,
                  )
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('cam25d.field.stepover')}</span>
              <CamBoundedNumberInput
                value={stepoverPct}
                range={CAM_25D_PARAM_LIMITS.stepoverPct}
                step={5}
                fallback={45}
                ariaLabel={t('cam25d.field.stepover')}
                onValueChange={(v) => recordCamParamChange('stepoverPct', v)}
                onClamped={(edge) =>
                  handleLimitClamp(
                    t('cam25d.field.stepover'),
                    CAM_25D_PARAM_LIMITS.stepoverPct.min,
                    CAM_25D_PARAM_LIMITS.stepoverPct.max,
                    edge,
                  )
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
          </div>

          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('cam25d.field.post')}</span>
            <Select
              value={dialect}
              onValueChange={(v) =>
                recordCamParamChange('dialect', v as 'grbl' | 'fanuc')
              }
            >
              <SelectTrigger aria-label={t('cam25d.aria.postDialect')} className="h-7 w-full min-w-[140px] text-[11px]" data-cad-field="cam-25d-dialect">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CAM_DIALECT_OPTIONS.map((d) => (
                  <SelectItem key={d.value} value={d.value}>
                    {d.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          {limitNotice && (
            <div
              role="status"
              data-cam-limit-notice="true"
              className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10.5px] text-amber-300"
            >
              {limitNotice}
            </div>
          )}

          <div className="rounded-md border border-[var(--line-soft)] bg-[var(--panel-2)] p-2">
            <div className="mb-1 flex items-center justify-between text-[10px] text-[var(--muted)]">
              <span>{t('cam25d.preview.title')}</span>
              <span className="font-mono text-foreground">
                {stats ? t('cam25d.preview.cutLength', { mm: stats.cuttingLengthMM.toFixed(0) }) : '—'}
              </span>
            </div>
            <svg
              viewBox="0 0 220 92"
              className="h-[92px] w-full rounded bg-[#0f172a]"
              role="img"
              aria-label={t('cam25d.preview.svgAria')}
            >
              <polygon
                points={contourPoly}
                fill="#1e293b"
                stroke="#64748b"
                strokeWidth={1}
              />
              {res.detectedHoles.map((hole) => {
                const isSkipped = res.skippedHoles.some((s) => s.id === hole.id);
                return (
                  <circle
                    key={hole.id}
                    cx={mapX(hole.relX)}
                    cy={mapY(hole.relY)}
                    r={Math.max(2.5, (hole.diameterMM * 0.5) * scale)}
                    fill="#0f172a"
                    stroke={isSkipped ? '#f59e0b' : '#f43f5e'}
                    strokeWidth={1.2}
                    strokeDasharray={isSkipped ? '2 2' : undefined}
                  />
                );
              })}
              {res.svgSegments.map((seg, i) => (
                <line
                  key={i}
                  x1={mapX(seg.x1)}
                  y1={mapY(seg.y1)}
                  x2={mapX(seg.x2)}
                  y2={mapY(seg.y2)}
                  stroke={seg.kind === 'rapid' ? '#f59e0b' : '#38bdf8'}
                  strokeWidth={seg.kind === 'rapid' ? 0.7 : 1.1}
                  strokeDasharray={seg.kind === 'rapid' ? '2 2' : undefined}
                />
              ))}
            </svg>
          </div>

          <MetricGrid>
            <MetricCard
              label={t('cam25d.metric.chipLoad')}
              value={`${res.chipLoadMM.toFixed(3)} mm/t`}
            />
            <MetricCard
              label={t('cam25d.metric.surfaceSpd')}
              value={`${res.surfaceSpeedMPerMin.toFixed(0)} m/min`}
            />
            <MetricCard
              label={t('cam25d.metric.cutRapid')}
              value={
                stats
                  ? `${stats.cuttingLengthMM.toFixed(0)} / ${stats.rapidLengthMM.toFixed(0)} mm`
                  : '—'
              }
            />
            <MetricCard
              label={t('cam25d.metric.cycleTime')}
              value={stats ? `${stats.estimatedTimeSec.toFixed(1)} s` : '—'}
            />
          </MetricGrid>

          <StudioGcodeGateBar
            inputSignature={`25d:${presetId}:${toolDiaMM}:${spindleRpm}:${feedMMPerMin}:${stepdownMM}:${stepoverPct}:${dialect}:${res.gcodeLines}`}
            filename={`${res.programName.toLowerCase()}.nc`}
            previewArtifact={res.previewArtifact}
            buildReleaseArtifact={res.buildReleaseArtifact}
            buildBypassArtifact={res.buildBypassArtifact}
            downloadActionAttr="download-cam-gcode"
            externalBlockReasons={[...externalBlockReasons, ...res.limitViolations]}
          />

          {res.previewArtifact && (
            <CamBackplotAndSoftJawSection
              gcode={res.previewArtifact.gcode}
              programName={res.programName}
              toolDiaMM={toolDiaMM}
            />
          )}

          {res.error && (
            <div
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1 text-[10.5px] text-destructive"
            >
              {res.error}
            </div>
          )}
        </div>
      </InspectorSection>
      )}
    </div>
  );
}
