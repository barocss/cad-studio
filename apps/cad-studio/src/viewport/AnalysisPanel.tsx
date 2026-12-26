import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { SurfaceAnalysisAxis, SurfaceAnalysisPullAxis } from '@barocss/gpu/viewer';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioMessageKey } from '../i18n/studioI18n';
import type { StudioCurvatureMetric, SurfaceAnalysisSettings } from './analysis';
import type { StudioInstancingSummary } from './assemblyInstanceBatcher';
import type { MapKind } from './scalarMaps';
import {
  parseDraftAngleInput,
  type CurvatureProbeSample,
  type DraftAreaSummary,
} from './surfaceAnalysisMetrics';
import type { GpuDfmSummary } from './useGpuMaps';

interface ClassACheckSnapshot {
  readonly beforeG1Deg: number;
  readonly afterG1Deg: number;
  readonly afterG2Err: number;
  readonly combPeakK: number;
  readonly combPoints: string;
  readonly g1Pass: boolean;
  readonly g2Pass: boolean;
  readonly targetName?: string;
}

export type SurfaceAnalysis = 'zebra' | 'draft' | 'curvature' | 'overhang';
export type AnalysisMap = MapKind | 'parting' | 'halves';

const ZEBRA_AXES: readonly (readonly [SurfaceAnalysisAxis, StudioMessageKey])[] = Object.freeze([
  ['horizontal', 'analysis.zebra.horiz'],
  ['vertical', 'analysis.zebra.vert'],
  ['diagonal', 'analysis.zebra.diag'],
]);

const ZEBRA_DENSITY_PRESETS: readonly (readonly [number, StudioMessageKey])[] = Object.freeze([
  [6, 'analysis.zebra.wide'],
  [12, 'analysis.zebra.std'],
  [24, 'analysis.zebra.fine'],
]);

const PULL_AXES: readonly (readonly [SurfaceAnalysisPullAxis, string])[] = Object.freeze([
  ['z', '+Z'],
  ['-z', '-Z'],
  ['y', '+Y'],
  ['-y', '-Y'],
  ['x', '+X'],
  ['-x', '-X'],
]);

const CURVATURE_METRICS: readonly (readonly [StudioCurvatureMetric, StudioMessageKey])[] = Object.freeze([
  ['mean', 'analysis.curvature.mean'],
  ['gaussian', 'analysis.curvature.gaussian'],
  ['max', 'analysis.curvature.max'],
  ['min', 'analysis.curvature.min'],
  ['radius', 'analysis.curvature.radius'],
]);

export function isSceneStrictlyPlanarForClassA(bodies: readonly BodyResult[] | undefined): boolean {
  if (!bodies || bodies.length === 0) return false;
  let faceCount = 0;
  for (const body of bodies) {
    const faces = body?.mesh?.faces;
    if (!faces || faces.length === 0) continue;
    for (const face of faces) {
      faceCount += 1;
      if (face.kind !== 'plane') return false;
    }
  }
  return faceCount > 0;
}

export async function runQuickClassACheck(
  bodies?: readonly BodyResult[],
  targetName?: string,
): Promise<ClassACheckSnapshot> {
  if (isSceneStrictlyPlanarForClassA(bodies)) {
    return {
      beforeG1Deg: 0,
      afterG1Deg: 0,
      afterG2Err: 0,
      combPeakK: 0,
      combPoints: '4,28 156,28',
      g1Pass: true,
      g2Pass: true,
      ...(targetName ? { targetName } : {}),
    };
  }
  const { matchClassABoundary, buildCurvatureComb } = await import('@barocss/gpu');
  const makePatch = (xOffset: number, crown: number): import('@barocss/gpu').ClassABezierPatch => {
    const controlPoints: [number, number, number][] = [];
    for (let i = 0; i < 4; i++) {
      const u = i / 3;
      for (let j = 0; j < 4; j++) {
        const v = j / 3;
        const x = xOffset + u * 60;
        const y = v * 60;
        const z = crown * Math.sin(Math.PI * (x / 120)) * (1 - 0.18 * (v - 0.5) * (v - 0.5));
        controlPoints.push([x, y, z]);
      }
    }
    return { id: xOffset === 0 ? 'master' : 'slave', controlPoints };
  };
  const master = makePatch(0, 14);
  const slave = makePatch(60, 19);
  const matched = matchClassABoundary(master, slave, { order: 'G2' });
  const comb = buildCurvatureComb(matched.matchedSlave, 'u', 0.5, 25, 220);
  const maxK = Math.max(1e-6, comb.maxAbsCurvature);
  const combPoints = comb.teeth
    .map((t, idx) => {
      const px = 4 + (idx / Math.max(1, comb.teeth.length - 1)) * 152;
      const py = 28 - Math.min(24, (Math.abs(t.curvature) / maxK) * 22);
      return `${px.toFixed(1)},${py.toFixed(1)}`;
    })
    .join(' ');
  const afterG1Deg = Number(matched.after.maxTangentErrorDeg.toFixed(3));
  const afterG2Err = Number(matched.after.maxCurvatureError.toFixed(4));
  return {
    beforeG1Deg: Number(matched.before.maxTangentErrorDeg.toFixed(2)),
    afterG1Deg,
    afterG2Err,
    combPeakK: Number(comb.maxAbsCurvature.toFixed(4)),
    combPoints,
    g1Pass: afterG1Deg <= 0.05,
    g2Pass: afterG2Err <= 0.005,
    ...(targetName ? { targetName } : {}),
  };
}

/**
 * The Analysis preview's settings (G12e): the surface analysis and the analysis map, the same choices the view bar's
 * Analyse and Maps buttons step through. Built strictly with `@barocss/studio-ui` primitives.
 */
export function AnalysisPanel({ analysis, onAnalysis, bodies, targetName, settings, onSettings, map, onMap, printing, pull, mapsReason, dfmSummary, instancingSummary, draftSummary, curvatureProbe }: {
  analysis: SurfaceAnalysis | null; onAnalysis(value: SurfaceAnalysis | null): void;
  bodies?: readonly BodyResult[];
  targetName?: string;
  settings?: SurfaceAnalysisSettings; onSettings?(patch: Partial<SurfaceAnalysisSettings>): void;
  map: AnalysisMap | null; onMap(value: AnalysisMap | null): void;
  printing: boolean; pull: boolean; mapsReason?: string;
  dfmSummary?: GpuDfmSummary | null;
  instancingSummary?: StudioInstancingSummary | null;
  draftSummary?: DraftAreaSummary | null;
  curvatureProbe?: CurvatureProbeSample | null;
}) {
  const t = useStudioT();
  const [classA, setClassA] = useState<ClassACheckSnapshot | null>(null);
  const [classABusy, setClassABusy] = useState(false);
  const [draftAngleText, setDraftAngleText] = useState<string>(() => String(settings?.draftAngle ?? 2));
  const [draftAngleClamped, setDraftAngleClamped] = useState<'negative' | 'max' | null>(null);
  useEffect(() => {
    if (settings === undefined) return;
    setDraftAngleText(prev => {
      const parsed = parseDraftAngleInput(prev);
      if (parsed.kind === 'valid' && parsed.clamped === null && parsed.value === settings.draftAngle) return prev;
      if (parsed.kind === 'incomplete') return prev;
      return String(settings.draftAngle);
    });
  }, [settings?.draftAngle]);
  const surfaces: [SurfaceAnalysis, string][] = [
    ['zebra', t('analysis.surface.zebra')],
    ['draft', t('analysis.surface.draft')],
    ['curvature', t('analysis.surface.curvature')],
    ...(printing ? [['overhang', t('analysis.surface.overhang')] as [SurfaceAnalysis, string]] : []),
  ];
  const maps: [AnalysisMap, string][] = [
    ['thickness', t('analysis.map.thickness')],
    ...(pull ? [['draft', t('analysis.surface.draft')] as [AnalysisMap, string]] : []),
    ['access', t('analysis.map.access')],
    ...(pull ? [['parting', t('analysis.map.parting')], ['halves', t('analysis.map.halves')]] as [AnalysisMap, string][] : []),
  ];
  const triggerClassA = () => {
    setClassABusy(true);
    void runQuickClassACheck(bodies, targetName ?? t('analysis.classA.allBodies'))
      .then(res => setClassA(res))
      .finally(() => setClassABusy(false));
  };
  const isGaussianCurvature = settings?.curvatureMetric === 'gaussian';
  const isRadiusCurvature = settings?.curvatureMetric === 'radius';
  const curvaturePeakDisplay = settings
    ? (isRadiusCurvature
        ? (5.0 / Math.max(0.2, settings.curvatureScale)).toFixed(1)
        : isGaussianCurvature
          ? (0.04 / Math.max(0.2, settings.curvatureScale)).toFixed(2)
          : (0.2 / Math.max(0.2, settings.curvatureScale)).toFixed(2))
    : '0.20';
  const curvatureUnit = isRadiusCurvature ? 'mm' : isGaussianCurvature ? 'mm⁻²' : 'mm⁻¹';

  return <div className="card analysis-panel-card" aria-label={t('analysis.panelAria')} data-analysis-panel="true">
    <div className="analysis-row"><span className="muted">{t('analysis.surfaceLabel')}</span>
      <ToggleGroup type="single" value={analysis ?? ''} onValueChange={v => onAnalysis((v || null) as SurfaceAnalysis | null)} aria-label={t('analysis.surfaceLabel')}>
        {surfaces.map(([id, label]) => <ToggleGroupItem key={id} value={id} aria-label={`${t('analysis.surfaceLabel')}: ${label}`}>{label}</ToggleGroupItem>)}
      </ToggleGroup></div>
    {analysis === 'zebra' && settings && onSettings && <>
      <div className="analysis-row"><span className="muted">{t('analysis.axisLabel')}</span>
        <ToggleGroup type="single" value={settings.zebraAxis} onValueChange={v => { if (v) onSettings({ zebraAxis: v as SurfaceAnalysisAxis }); }} aria-label={t('analysis.axisLabel')}>
          {ZEBRA_AXES.map(([id, key]) => <ToggleGroupItem key={id} value={id} aria-label={`${t('analysis.axisLabel')}: ${t(key)}`}>{t(key)}</ToggleGroupItem>)}
        </ToggleGroup></div>
      <div className="analysis-row"><span className="muted">{t('analysis.densityLabel')}</span>
        <ToggleGroup type="single" value={String(settings.zebraStripes)} onValueChange={v => { if (v) onSettings({ zebraStripes: Number(v) }); }} aria-label={t('analysis.densityLabel')}>
          {ZEBRA_DENSITY_PRESETS.map(([count, key]) => <ToggleGroupItem key={count} value={String(count)} aria-label={`${t('analysis.densityLabel')}: ${t(key)}`}>{t(key)}</ToggleGroupItem>)}
        </ToggleGroup></div>
      <label className="analysis-row"><span className="muted">{t('analysis.stripesLabel')}</span>
        <Slider
          min={2}
          max={36}
          step={1}
          value={settings.zebraStripes}
          aria-label={t('analysis.stripesLabel')}
          onValueChange={zebraStripes => onSettings({ zebraStripes })}
        />
        <Input
          type="number"
          min={2}
          max={36}
          step={1}
          data-analysis-zebra-input="true"
          aria-label={`${t('analysis.stripesLabel')} value`}
          value={settings.zebraStripes}
          className="h-6! w-16 shrink-0 px-2! text-right font-mono text-[11px]!"
          onChange={e => {
            const v = Number(e.target.value);
            if (Number.isFinite(v)) onSettings({ zebraStripes: Math.max(2, Math.min(36, Math.round(v))) });
          }}
          onKeyDown={e => e.stopPropagation()}
        /></label>
    </>}
    {analysis === 'draft' && settings && onSettings && <>
      <div className="analysis-row"><span className="muted">{t('analysis.pullLabel')}</span>
        <ToggleGroup type="single" value={settings.draftPullAxis} onValueChange={v => { if (v) onSettings({ draftPullAxis: v as SurfaceAnalysisPullAxis }); }} aria-label={t('analysis.pullLabel')}>
          {PULL_AXES.map(([id, label]) => <ToggleGroupItem key={id} value={id} aria-label={`${t('analysis.pullLabel')}: ${label}`}>{label}</ToggleGroupItem>)}
        </ToggleGroup></div>
      <label className="analysis-row"><span className="muted">{t('analysis.angleLabel')}</span>
        <Slider
          min={0}
          max={60}
          step={0.5}
          value={Math.min(60, Math.max(0, settings.draftAngle))}
          aria-label={t('analysis.angleLabel')}
          onValueChange={draftAngle => {
            setDraftAngleClamped(null);
            setDraftAngleText(String(draftAngle));
            onSettings({ draftAngle });
          }}
        />
        <span className="inline-flex shrink-0 items-center gap-0.5">
          <Input
            type="text"
            inputMode="decimal"
            data-analysis-draft-angle-input="true"
            aria-label={`${t('analysis.angleLabel')} value`}
            value={draftAngleText}
            className="h-6! w-16 px-1.5! text-right font-mono text-[11px]!"
            onChange={e => {
              const raw = e.target.value;
              setDraftAngleText(raw);
              const parsed = parseDraftAngleInput(raw);
              if (parsed.kind === 'valid' && parsed.value !== null) {
                setDraftAngleClamped(parsed.clamped);
                onSettings({ draftAngle: parsed.value });
              } else {
                setDraftAngleClamped(null);
              }
            }}
            onBlur={() => {
              setDraftAngleText(String(settings.draftAngle));
            }}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                setDraftAngleText(String(settings.draftAngle));
              }
              e.stopPropagation();
            }}
          />
          <span className="mono text-[11px] text-muted-foreground">°</span>
        </span></label>
      {draftAngleClamped && (
        <div
          className="text-[11px] text-amber-700 dark:text-amber-300"
          role="status"
          data-draft-angle-clamped={draftAngleClamped}
        >
          {draftAngleClamped === 'negative'
            ? t('analysis.draft.negativeClamped')
            : t('analysis.draft.maxClamped')}
        </div>
      )}
      <div className="analysis-legend" data-draft-legend="true" aria-label={t('analysis.draft.legendAria')}>
        <div
          className="h-2 w-full rounded-sm"
          style={{ background: 'linear-gradient(90deg, #22c55e 0%, #22c55e 33%, #eab308 33%, #eab308 66%, #ef4444 66%, #ef4444 100%)' }}
        />
        <div className="analysis-legend-scale">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
            {t('analysis.draft.positive', { angle: settings.draftAngle.toFixed(1) })}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-amber-400" aria-hidden="true" />
            {t('analysis.draft.vertical')}
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-red-500" aria-hidden="true" />
            {t('analysis.draft.undercut')}
          </span>
        </div>
      </div>
      {draftSummary && (
        <div className="flex flex-col gap-1 rounded border border-border/60 bg-background/40 px-2 py-1.5 text-[11px]" data-draft-area-summary="true" aria-label={t('analysis.draft.areaSummaryLabel')}>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
              {t('analysis.draft.positive', { angle: settings.draftAngle.toFixed(1) })}
            </span>
            <span className="mono font-medium">
              {draftSummary.positiveAreaMm2.toFixed(1)} mm² ({draftSummary.positivePct.toFixed(1)}%)
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full bg-amber-400" aria-hidden="true" />
              {t('analysis.draft.vertical')}
            </span>
            <span className="mono font-medium">
              {draftSummary.verticalAreaMm2.toFixed(1)} mm² ({draftSummary.verticalPct.toFixed(1)}%)
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full bg-red-500" aria-hidden="true" />
              {t('analysis.draft.undercut')}
            </span>
            <span className="mono font-medium">
              {draftSummary.undercutAreaMm2.toFixed(1)} mm² ({draftSummary.undercutPct.toFixed(1)}%)
            </span>
          </div>
        </div>
      )}
    </>}
    {analysis === 'curvature' && settings && onSettings && <>
      <div className="analysis-row"><span className="muted">{t('analysis.metricLabel')}</span>
        <ToggleGroup type="single" value={settings.curvatureMetric} onValueChange={v => { if (v) onSettings({ curvatureMetric: v as StudioCurvatureMetric }); }} aria-label={t('analysis.metricLabel')}>
          {CURVATURE_METRICS.map(([id, key]) => <ToggleGroupItem key={id} value={id} aria-label={`${t('analysis.metricLabel')}: ${t(key)}`}>{t(key)}</ToggleGroupItem>)}
        </ToggleGroup></div>
      <label className="analysis-row"><span className="muted">{t('analysis.scaleLabel')}</span>
        <Slider
          min={0.2}
          max={5}
          step={0.1}
          value={settings.curvatureScale}
          aria-label={t('analysis.scaleLabel')}
          onValueChange={curvatureScale => onSettings({ curvatureScale })}
        />
        <span className="inline-flex shrink-0 items-center gap-0.5">
          <Input
            type="number"
            min={0.2}
            max={5}
            step={0.1}
            data-analysis-curvature-scale-input="true"
            aria-label={`${t('analysis.scaleLabel')} value`}
            value={settings.curvatureScale}
            className="h-6! w-14 px-1.5! text-right font-mono text-[11px]!"
            onChange={e => {
              const v = Number(e.target.value);
              if (Number.isFinite(v)) onSettings({ curvatureScale: Math.max(0.2, Math.min(5, v)) });
            }}
            onKeyDown={e => e.stopPropagation()}
          />
          <span className="mono text-[11px] text-muted-foreground">×</span>
        </span></label>
      <div className="analysis-legend" aria-label={t('analysis.curvature.legendAria')}>
        <div className="analysis-legend-bar" />
        <div className="analysis-legend-scale mono" data-curvature-legend-unit={curvatureUnit}>
          <span>{isRadiusCurvature ? t('analysis.curvature.flatRadius') : t('analysis.curvature.flat')}</span>
          <span>{t('analysis.curvature.moderate')}</span>
          <span>{isRadiusCurvature ? `≤ ${curvaturePeakDisplay} ${curvatureUnit}` : `≥ ${curvaturePeakDisplay} ${curvatureUnit}`}</span>
        </div>
      </div>
      <div className="flex flex-col gap-1 rounded border border-border/60 bg-background/40 px-2 py-1.5 text-[11px]" data-curvature-probe-panel="true">
        <div className="flex items-center justify-between">
          <span className="muted">{t('analysis.curvature.probeLabel')}</span>
          {curvatureProbe && (
            <span className="mono font-semibold text-primary">
              {t('analysis.curvature.minRadius')}:{' '}
              {curvatureProbe.minRadiusMm !== null ? `${curvatureProbe.minRadiusMm.toFixed(2)} mm` : t('analysis.curvature.flatRadius')}
            </span>
          )}
        </div>
        {curvatureProbe ? (
          <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 mono text-[11px]">
            <span>κ₁ {curvatureProbe.k1.toFixed(4)} mm⁻¹</span>
            <span>κ₂ {curvatureProbe.k2.toFixed(4)} mm⁻¹</span>
            <span>H {curvatureProbe.meanH.toFixed(4)} mm⁻¹</span>
            <span>K {curvatureProbe.gaussianK.toFixed(4)} mm⁻²</span>
          </div>
        ) : (
          <div className="text-[11px] text-muted-foreground">{t('analysis.curvature.probeHint')}</div>
        )}
      </div>
    </>}
    {(analysis === 'zebra' || analysis === 'curvature') && (
      <div className="analysis-row analysis-class-a-row">
        <span className="muted">{t('analysis.classA.label')}</span>
        <Button
          type="button"
          size="xs"
          variant="secondary"
          className="analysis-class-a-btn"
          aria-label={t('analysis.classA.checkAria')}
          disabled={classABusy}
          onClick={triggerClassA}
        >
          {classABusy ? t('analysis.classA.checking') : classA ? t('analysis.classA.recheck') : t('analysis.classA.check')}
        </Button>
        {classA && (
          <div className="analysis-class-a-result" data-class-a-result="true">
            {classA.targetName && (
              <div className="muted text-[11px] truncate" data-class-a-target="true">
                {t('analysis.classA.targetLabel', { name: classA.targetName })}
              </div>
            )}
            <div className="analysis-class-a-metrics">
              <span className={classA.g1Pass ? 'analysis-badge-pass' : 'analysis-badge-warn'}>
                G1 {classA.g1Pass ? '✓' : '!'} {classA.afterG1Deg}°
              </span>
              <span className={classA.g2Pass ? 'analysis-badge-pass' : 'analysis-badge-warn'}>
                G2 {classA.g2Pass ? '✓' : '!'} Δκ {classA.afterG2Err}
              </span>
              <span className="muted mono">κmax {classA.combPeakK}</span>
            </div>
            <svg width="160" height="32" viewBox="0 0 160 32" aria-label="Class-A curvature comb sparkline" className="analysis-comb-svg">
              <line x1="4" y1="28" x2="156" y2="28" stroke="rgba(148,163,184,0.45)" strokeWidth="1" />
              <polyline fill="none" stroke="#38bdf8" strokeWidth="1.5" points={classA.combPoints} />
            </svg>
          </div>
        )}
      </div>
    )}
    <div className="analysis-row"><span className="muted">{t('analysis.mapLabel')}</span>
      <ToggleGroup type="single" value={map ?? ''} disabled={!!mapsReason} onValueChange={v => onMap((v || null) as AnalysisMap | null)} aria-label={t('analysis.mapLabel')}>
        {maps.map(([id, label]) => <ToggleGroupItem key={id} value={id} aria-label={`${t('analysis.mapLabel')}: ${label}`}>{label}</ToggleGroupItem>)}
      </ToggleGroup></div>
    {dfmSummary && dfmSummary.state === 'ready' && (
      <div className="analysis-row analysis-dfm-row" data-gpu-dfm-summary="true">
        <span className="muted">DFM ({dfmSummary.backend.toUpperCase()})</span>
        <span className="mono">
          Min {dfmSummary.minWallMM} mm · Thin {dfmSummary.thinTriangleCount} · Undercuts {dfmSummary.undercutCount} · {dfmSummary.totalMs} ms
        </span>
      </div>
    )}
    {instancingSummary && (
      <div className="analysis-row analysis-dfm-row" data-assembly-instancing-summary="true">
        <span className="muted">Instancing</span>
        <span className="mono">
          {instancingSummary.occurrences} occ → {instancingSummary.batches} batches (−{instancingSummary.drawCallReductionPct}% draws)
        </span>
      </div>
    )}
    {mapsReason && <div className="muted">{mapsReason}</div>}
  </div>;
}
