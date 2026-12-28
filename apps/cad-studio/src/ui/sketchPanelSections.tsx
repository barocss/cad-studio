import { bezierError } from '@barocss/cad-model/sketch';
import { evaluateEquationCurveShape, wellFormedEquationCurve } from '@barocss/cad-model/sketch';
import { evaluateNumericExpressionDetailed } from '../app/mathExpression';
import { useEffect, useMemo, useState } from 'react';
import type { SketchShape, SketchState } from '../viewport/Viewport';
import { inferredHV, type P2 } from '@barocss/cad-model/sketch';
import { respline, splineAutoHandles, splineEditError, type SplineDef } from '@barocss/cad-model/sketch/spline';
import { type EllipseDef } from '@barocss/cad-model/sketch/ellipse';
import { applyEllipse } from './ellipsePanel';
import { liveBand } from '@barocss/cad-model/sketch';
import { CONTROL, FIELD, NUM } from './panelStyles';
import { InfoTip } from './InfoTip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioMessageKey } from '../i18n/studioI18n';
import { localizeEquationCurveError } from '../app/sketchControls';

export type Polygon = Extract<SketchShape, { kind: 'polygon' }>;

const EMPTY_INFERRED: readonly { label: string; detail: string }[] = [];
const RECTANGLE_INFERRED: readonly { label: string; detail: string }[] = [
  { label: 'Horizontal', detail: '2 edges' },
  { label: 'Vertical', detail: '2 edges' },
  { label: 'Perpendicular', detail: '4 corners' },
];
const SLOT_INFERRED: readonly { label: string; detail: string }[] = [
  { label: 'Tangent', detail: '4 joints' },
  { label: 'Equal radius', detail: 'both ends' },
];

export function inferred(s: SketchShape) {
  if (s.kind === 'bezier' || s.kind === 'text') return EMPTY_INFERRED;
  if (s.kind === 'equation-curve') {
    const domain = s.mode === 'parametric'
      ? `t in [${round(s.tMin ?? 0)}, ${round(s.tMax ?? 0)}] ${s.rangeUnit ?? 'rad'}`
      : `x in [${round(s.xMin ?? 0)}, ${round(s.xMax ?? 0)}] ${s.rangeUnit ?? 'mm'}`;
    return [
      { label: 'Equation', detail: s.mode === 'parametric' ? 'Parametric (x(t), y(t))' : 'Explicit y = f(x)' },
      { label: 'Domain', detail: domain },
      { label: 'Closure', detail: s.close ?? 'none' },
    ];
  }
  if (s.kind === 'rectangle') return RECTANGLE_INFERRED;
  if (s.kind === 'circle') return [{ label: 'Diameter', detail: 'Ø' + round(s.r * 2) }];
  if (s.kind === 'slot') return SLOT_INFERRED;
  const out: { label: string; detail: string }[] = [];
  const straightEdges = s.points.map((_, i) => !(s.bulges?.[i] ?? 0));
  if (s.closed) out.push({ label: 'Anchor', detail: 'point 1' });
  const n = s.points.length, { h, v } = inferredHV(s.points as P2[], s.bulges);
  for (const i of h) if ((s.closed || i < n - 1) && straightEdges[i]) out.push({ label: 'Horizontal', detail: `edge ${i + 1}` });
  for (const i of v) if ((s.closed || i < n - 1) && straightEdges[i]) out.push({ label: 'Vertical', detail: `edge ${i + 1}` });
  for (const [i, l] of Object.entries(s.lengths ?? {})) out.push({ label: 'Length', detail: `edge ${Number(i) + 1} = ${round(l)}` });
  for (const [i, r] of Object.entries(s.radii ?? {})) out.push({ label: 'Radius', detail: `arc ${Number(i) + 1} = R${round(r)}` });
  for (const j of s.tangents ?? []) out.push({ label: 'Tangent', detail: `point ${j + 1}` });
  for (const [a, b] of s.equalRadii ?? []) out.push({ label: 'Equal radius', detail: `arc ${a + 1} = arc ${b + 1}` });
  for (const [a, b] of s.concentric ?? []) out.push({ label: 'Concentric', detail: `arc ${a + 1} · arc ${b + 1}` });
  s.bulges?.forEach((b, i) => { if (b) out.push({ label: 'Arc', detail: `edge ${i + 1} ${b > 0 ? 'ccw' : 'cw'}` }); });
  return out;
}

/** Moving a point drags the neighbours of its horizontal/vertical edges so they stay aligned. */
export function movePoint(points: [number, number][], i: number, k: number, v: number, closed: boolean) {
  const n = points.length; const next = points.map(p => [...p] as [number, number]); const old = points[i][k];
  next[i][k] = v;
  for (const j of [i - 1, i + 1]) {
    if (!closed && (j < 0 || j >= n)) continue;
    const jj = (j + n) % n; const other = 1 - k;
    // Edge i–jj is aligned along `other` axis when they share coordinate k.
    if (points[jj][k] === old && points[jj][other] !== points[i][other]) next[jj][k] = v;
  }
  return next;
}

export const round = (v: number) => Math.round(v * 1e4) / 1e4;

/** A new definition for the spline outline: refused with its reason (the shape stays), else the regenerated outline. */
export function applySpline(s: Polygon, def: SplineDef, onShape: (shape: SketchShape | null) => void, onError: (e: string | null) => void) {
  const why = splineEditError(def);
  onError(why);
  if (!why) onShape(respline(s, def));
}
/** A number box that keeps its own draft and applies it on Enter or blur (a refused value returns to the current one). */
export function DraftInput({ label, value, placeholder, onCommit }: { label: string; value: string; placeholder?: string; onCommit(text: string): void }) {
  const [draft, setDraft] = useState<{ base: string; text: string } | null>(null);
  const shown = draft && draft.base === value ? draft.text : value;
  const commit = () => { if (draft && draft.base === value && draft.text !== value) onCommit(draft.text); setDraft(null); };
  return <Input type="number" step="any" aria-label={label} placeholder={placeholder} value={shown} onChange={e => setDraft({ base: value, text: e.target.value })}
    onBlur={commit} onKeyDown={e => {
      // Enter applies the value instead of finishing the sketch (as the edge length fields do).
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); commit(); }
    }} />;
}

type EquationCurveShape = Extract<SketchShape, { kind: 'equation-curve' }>;
type EquationPreset = { id: string; label: string; labelKey: StudioMessageKey; shape: Omit<EquationCurveShape, 'kind'> };

export const EQUATION_PRESETS: readonly EquationPreset[] = [
  {
    id: 'cam',
    label: 'Harmonic cam',
    labelKey: 'sketch.equation.preset.cam',
    shape: {
      mode: 'parametric',
      xExpr: '20 * cos(t) + 4 * cos(3 * t)',
      yExpr: '20 * sin(t) + 4 * sin(3 * t)',
      tMin: 0,
      tMax: 6.283185307,
      rangeUnit: 'rad',
      samples: 64,
      close: 'none',
    },
  },
  {
    id: 'sine',
    label: 'Sine plate',
    labelKey: 'sketch.equation.preset.sine',
    shape: {
      mode: 'explicit',
      yExpr: '10 * sin(x / 10) + 16',
      xMin: 0,
      xMax: 62.83185307,
      rangeUnit: 'mm',
      samples: 64,
      close: 'x-axis',
    },
  },
  {
    id: 'foil',
    label: 'Teardrop foil',
    labelKey: 'sketch.equation.preset.foil',
    shape: {
      mode: 'parametric',
      xExpr: '28 * (1 - cos(t))',
      yExpr: '14 * sin(t) * (0.75 + 0.25 * cos(t))',
      tMin: 0,
      tMax: 6.283185307,
      rangeUnit: 'rad',
      samples: 64,
      close: 'none',
    },
  },
  {
    id: 'cosh',
    label: 'Hyperbolic arch',
    labelKey: 'sketch.equation.preset.cosh',
    shape: {
      mode: 'explicit',
      yExpr: '22 - 4 * cosh(x / 18)',
      xMin: -25,
      xMax: 25,
      rangeUnit: 'mm',
      samples: 48,
      close: 'x-axis',
    },
  },
];

/** Parametric (x(t), y(t)) / explicit (y = f(x)) Equation Curve editor (#1325). */
export function EquationCurveSection({
  s,
  parameters,
  onShape,
  onError,
}: {
  s: EquationCurveShape | null;
  parameters: Readonly<Record<string, number>>;
  onShape(shape: SketchShape | null): void;
  onError(e: string | null): void;
}) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const initial = s ?? ({ kind: 'equation-curve', ...EQUATION_PRESETS[0].shape } as EquationCurveShape);
  const [mode, setMode] = useState<'parametric' | 'explicit'>(initial.mode);
  const [xExpr, setXExpr] = useState(initial.xExpr ?? '20 * cos(t)');
  const [yExpr, setYExpr] = useState(initial.yExpr);
  const [minText, setMinText] = useState(String(initial.mode === 'parametric' ? (initial.tMin ?? 0) : (initial.xMin ?? 0)));
  const [maxText, setMaxText] = useState(String(initial.mode === 'parametric' ? (initial.tMax ?? 6.283185307) : (initial.xMax ?? 60)));
  const [rangeUnit, setRangeUnit] = useState<NonNullable<EquationCurveShape['rangeUnit']>>(
    initial.rangeUnit ?? (initial.mode === 'parametric' ? 'rad' : 'mm'),
  );
  const [close, setClose] = useState<NonNullable<EquationCurveShape['close']>>(initial.close ?? 'none');
  const [samplesText, setSamplesText] = useState(String(initial.samples ?? 64));
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!s) return;
    setMode(s.mode);
    if (s.mode === 'parametric' && s.xExpr !== undefined) setXExpr(s.xExpr);
    setYExpr(s.yExpr);
    setMinText(String(s.mode === 'parametric' ? (s.tMin ?? 0) : (s.xMin ?? 0)));
    setMaxText(String(s.mode === 'parametric' ? (s.tMax ?? 6.283185307) : (s.xMax ?? 60)));
    setRangeUnit(s.rangeUnit ?? (s.mode === 'parametric' ? 'rad' : 'mm'));
    setClose(s.close ?? 'none');
    setSamplesText(String(s.samples ?? 64));
    setLocalError(null);
  }, [s]);

  useEffect(() => () => onError(null), [onError]);

  const applyCandidate = (override?: Partial<{
    mode: 'parametric' | 'explicit';
    xExpr: string;
    yExpr: string;
    minText: string;
    maxText: string;
    rangeUnit: NonNullable<EquationCurveShape['rangeUnit']>;
    close: NonNullable<EquationCurveShape['close']>;
    samplesText: string;
  }>) => {
    const nextMode = override?.mode ?? mode;
    const nextX = override?.xExpr ?? xExpr;
    const nextY = override?.yExpr ?? yExpr;
    const nextMinText = override?.minText ?? minText;
    const nextMaxText = override?.maxText ?? maxText;
    const nextUnit = override?.rangeUnit ?? rangeUnit;
    const nextClose = override?.close ?? close;
    const nextSamplesText = override?.samplesText ?? samplesText;

    const minEval = evaluateNumericExpressionDetailed(nextMinText, parameters);
    if (!minEval.ok) {
      const msg = `${nextMode === 'parametric' ? 't min' : 'x min'}: ${localizeEquationCurveError(minEval.error, locale)}`;
      setLocalError(msg);
      onError(msg);
      return;
    }
    const maxEval = evaluateNumericExpressionDetailed(nextMaxText, parameters);
    if (!maxEval.ok) {
      const msg = `${nextMode === 'parametric' ? 't max' : 'x max'}: ${localizeEquationCurveError(maxEval.error, locale)}`;
      setLocalError(msg);
      onError(msg);
      return;
    }
    const parsedSamples = nextSamplesText.trim() === '' ? undefined : Number(nextSamplesText);
    if (parsedSamples !== undefined && (!Number.isInteger(parsedSamples) || parsedSamples < 8 || parsedSamples > 512)) {
      const msg = t('sketch.equation.err.samples');
      setLocalError(msg);
      onError(msg);
      return;
    }

    const candidate: EquationCurveShape = nextMode === 'parametric'
      ? {
          kind: 'equation-curve',
          mode: 'parametric',
          xExpr: nextX,
          yExpr: nextY,
          tMin: minEval.value,
          tMax: maxEval.value,
          rangeUnit: nextUnit,
          ...(parsedSamples !== undefined ? { samples: parsedSamples } : {}),
          close: nextClose,
        }
      : {
          kind: 'equation-curve',
          mode: 'explicit',
          yExpr: nextY,
          xMin: minEval.value,
          xMax: maxEval.value,
          rangeUnit: (nextUnit === 'deg' || nextUnit === 'rad' ? 'mm' : nextUnit),
          ...(parsedSamples !== undefined ? { samples: parsedSamples } : {}),
          close: nextClose,
        };

    if (!wellFormedEquationCurve(candidate)) {
      const msg = t('sketch.equationCurve.finiteBounds');
      setLocalError(msg);
      onError(msg);
      return;
    }
    const ev = evaluateEquationCurveShape(candidate, parameters);
    if (!ev.ok) {
      const localized = localizeEquationCurveError(ev.error, locale);
      setLocalError(localized);
      onError(localized);
      return;
    }
    setLocalError(null);
    onError(null);
    onShape(candidate);
  };

  const applyPreset = (preset: EquationPreset) => {
    const p = preset.shape;
    setMode(p.mode);
    if (p.xExpr !== undefined) setXExpr(p.xExpr);
    setYExpr(p.yExpr);
    setMinText(String(p.mode === 'parametric' ? (p.tMin ?? 0) : (p.xMin ?? 0)));
    setMaxText(String(p.mode === 'parametric' ? (p.tMax ?? 6.283185307) : (p.xMax ?? 60)));
    const nextUnit = p.rangeUnit ?? (p.mode === 'parametric' ? 'rad' : 'mm');
    setRangeUnit(nextUnit);
    const nextClose = p.close ?? 'none';
    setClose(nextClose);
    const nextSamples = String(p.samples ?? 64);
    setSamplesText(nextSamples);
    applyCandidate({
      mode: p.mode,
      xExpr: p.xExpr,
      yExpr: p.yExpr,
      minText: String(p.mode === 'parametric' ? (p.tMin ?? 0) : (p.xMin ?? 0)),
      maxText: String(p.mode === 'parametric' ? (p.tMax ?? 6.283185307) : (p.xMax ?? 60)),
      rangeUnit: nextUnit,
      close: nextClose,
      samplesText: nextSamples,
    });
  };

  const onEnterApply = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      applyCandidate();
    }
  };

  return <>
    <div className="card-title cad-scope-row" style={{ marginTop: 10 }}>
      {t('sketch.equation.title')} <InfoTip title={t('sketch.equation.infoTitle')} desc={t('sketch.equation.infoDesc')} auditId="sketch-equation-help" />
    </div>
    <div className="flex flex-wrap gap-1" role="group" aria-label={t('sketch.equation.modeGroupAria')} style={{ marginBottom: 6 }}>
      <button type="button" className={'chip' + (mode === 'parametric' ? ' on' : '')} aria-label={t('sketch.equation.parametric')} aria-pressed={mode === 'parametric'}
        onClick={() => {
          const nextUnit = rangeUnit === 'mm' || rangeUnit === 'cm' || rangeUnit === 'm' || rangeUnit === 'in' || rangeUnit === 'ft' ? rangeUnit : 'rad';
          setMode('parametric');
          setRangeUnit(nextUnit);
          if (s) applyCandidate({ mode: 'parametric', rangeUnit: nextUnit });
        }}>{t('sketch.equation.parametric')}</button>
      <button type="button" className={'chip' + (mode === 'explicit' ? ' on' : '')} aria-label={t('sketch.equation.explicit')} aria-pressed={mode === 'explicit'}
        onClick={() => {
          const nextUnit = rangeUnit === 'deg' || rangeUnit === 'rad' ? 'mm' : rangeUnit;
          const nextY = yExpr === EQUATION_PRESETS[0].shape.yExpr ? EQUATION_PRESETS[1].shape.yExpr : yExpr;
          const nextMax = mode === 'parametric' && maxText === String(EQUATION_PRESETS[0].shape.tMax) ? '60' : maxText;
          const nextClose = close === 'none' ? 'x-axis' : close;
          setMode('explicit');
          setRangeUnit(nextUnit);
          setYExpr(nextY);
          setMaxText(nextMax);
          setClose(nextClose);
          if (s) applyCandidate({ mode: 'explicit', yExpr: nextY, maxText: nextMax, rangeUnit: nextUnit, close: nextClose });
        }}>{t('sketch.equation.explicit')}</button>
    </div>
    <div className="flex flex-wrap gap-1" role="group" aria-label={t('sketch.equation.presetsGroupAria')} style={{ marginBottom: 6 }}>
      {EQUATION_PRESETS.map(p => {
        const label = t(p.labelKey);
        return (
          <button key={p.id} type="button" className="chip" aria-label={label} title={label} onClick={() => applyPreset(p)}>{label}</button>
        );
      })}
    </div>
    {mode === 'parametric' ? <>
      <label className={FIELD}><span>x(t)</span>
        <Input aria-label={t('sks.xtFormula')} value={xExpr} onChange={e => setXExpr(e.target.value)} onKeyDown={onEnterApply} />
      </label>
      <label className={FIELD}><span>y(t)</span>
        <Input aria-label={t('sks.ytFormula')} value={yExpr} onChange={e => setYExpr(e.target.value)} onKeyDown={onEnterApply} />
      </label>
    </> : (
      <label className={FIELD}><span>f(x)</span>
        <Input aria-label={t('sks.fxFormula')} value={yExpr} onChange={e => setYExpr(e.target.value)} onKeyDown={onEnterApply} />
      </label>
    )}
    <div className="pts" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 4 }}>
      <label className={FIELD}><span>{mode === 'parametric' ? 't min' : 'x min'}</span>
        <Input aria-label={mode === 'parametric' ? 't min' : 'x min'} value={minText} onChange={e => setMinText(e.target.value)} onKeyDown={onEnterApply} />
      </label>
      <label className={FIELD}><span>{mode === 'parametric' ? 't max' : 'x max'}</span>
        <Input aria-label={mode === 'parametric' ? 't max' : 'x max'} value={maxText} onChange={e => setMaxText(e.target.value)} onKeyDown={onEnterApply} />
      </label>
    </div>
    <label className={FIELD}><span>{t('sketch.equation.unit')}</span>
      <Select
        value={rangeUnit}
        onValueChange={v => {
          const u = v as NonNullable<EquationCurveShape['rangeUnit']>;
          setRangeUnit(u);
          if (s) applyCandidate({ rangeUnit: u });
        }}>
        <SelectTrigger className={CONTROL} aria-label={t('sks.domainUnit')} size="sm"><SelectValue /></SelectTrigger>
        <SelectContent>
          {mode === 'parametric' && <><SelectItem value="rad">rad</SelectItem><SelectItem value="deg">deg</SelectItem></>}
          <SelectItem value="mm">mm</SelectItem><SelectItem value="cm">cm</SelectItem><SelectItem value="m">m</SelectItem><SelectItem value="in">in</SelectItem><SelectItem value="ft">ft</SelectItem>
        </SelectContent>
      </Select>
    </label>
    <label className={FIELD}><span>{t('sketch.equation.close')}</span>
      <Select
        value={close}
        onValueChange={v => {
          const c = v as NonNullable<EquationCurveShape['close']>;
          setClose(c);
          if (s) applyCandidate({ close: c });
        }}>
        <SelectTrigger className={CONTROL} aria-label={t('sks.closureMode')} size="sm"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="none">{t('sketch.equation.closeNone')}</SelectItem>
          <SelectItem value="chord">{t('sketch.equation.closeChord')}</SelectItem>
          <SelectItem value="x-axis">{t('sketch.equation.closeX')}</SelectItem>
          <SelectItem value="y-axis">{t('sketch.equation.closeY')}</SelectItem>
        </SelectContent>
      </Select>
    </label>
    <label className={FIELD}><span>{t('sketch.equation.samples')}</span>
      <Input aria-label={t('sks.curveSamples')} type="number" min={8} max={512} step={1} value={samplesText}
        onChange={e => setSamplesText(e.target.value)} onKeyDown={onEnterApply} />
    </label>
    <Button
      type="button"
      variant="default"
      size="sm"
      className="mt-1.5 h-8 w-full text-[12.5px] font-medium"
      aria-label={t('sketch.equation.applyAria')}
      data-sketch-equation-apply="true"
      onClick={() => applyCandidate()}
    >
      {s ? t('sketch.equation.update') : t('sketch.equation.apply')}
    </Button>
    {localError && <p className="sk-band-err" role="alert">{localError}</p>}
  </>;
}
/** A Bézier curve's control points (X, Y), applied on Enter or blur (D354). */
export function BezierSection({ s, onShape, onError }: { s: Extract<SketchShape, { kind: 'bezier' }>; onShape(shape: SketchShape | null): void; onError(e: string | null): void }) {
  const t = useStudioT();
  const set = (i: number, k: number, text: string) => {
    const v = Number(text); if (text === '' || !Number.isFinite(v)) return;
    const poles = s.poles.map((p, j) => j === i ? (k === 0 ? [v, p[1]] : [p[0], v]) as [number, number] : p);
    // (An edit that leaves no curve is refused with the reason and the shape stays.)
    const why = bezierError(poles); onError(why); if (!why) onShape({ ...s, poles });
  };
  return <>
    <div className="card-title cad-scope-row" style={{ marginTop: 10 }}>{t('sketch.bezier.title')} <InfoTip title={t('sketch.bezier.helpTitle')} desc={t('sketch.bezier.helpDesc')} auditId="sketch-bezier-help" /></div>
    <div className="pts" role="group" aria-label={t('sks.bezierPoles')} style={{ gridTemplateColumns: '18px minmax(0, 1fr) minmax(0, 1fr)' }}>
      <span /><span>X</span><span>Y</span>
      {s.poles.map((p, i) => [
        <span key={'n' + i}>{i + 1}</span>,
        ...[0, 1].map(k => <DraftInput key={i + '_' + k} label={`Control point ${i + 1} ${'XY'[k]}`} value={String(round(p[k]))} onCommit={t => set(i, k, t)} />),
      ])}
    </div>
  </>;
}
/** A spline outline's fit points (X, Y) and handle directions (degrees; empty is automatic), applied on Enter or blur. */
export function SplineSection({ s, def, onShape, onFitShape, onError }: { s: Polygon; def: SplineDef; onShape(shape: SketchShape | null): void; onFitShape(shape: SketchShape | null): void; onError(e: string | null): void }) {
  const t = useStudioT();
  const auto = splineAutoHandles(def.fit, def.closed);
  useEffect(() => () => onError(null), [onError]);
  const setFit = (i: number, k: number, text: string) => { const v = Number(text); if (text === '' || !Number.isFinite(v)) return; applySpline(s, { ...def, fit: def.fit.map((p, j) => j === i ? (k === 0 ? [v, p[1]] : [p[0], v]) as [number, number] : p) }, onFitShape, onError); };
  const setHandle = (i: number, text: string) => {
    const v = text === '' ? null : Number(text); if (v !== null && !Number.isFinite(v)) return;
    const handles = def.fit.map((_, j) => j === i ? v : def.handles?.[j] ?? null);
    applySpline(s, { ...def, handles: handles.some(h => h !== null) ? handles : undefined }, onShape, onError);
  };
  return <>
    <div className="card-title cad-scope-row" style={{ marginTop: 10 }}>{t('sketch.shape.spline')} <InfoTip title="Spline editing" desc="Enter applies; empty handle uses automatic tangent." auditId="sketch-spline-help" /></div>
    <div className="pts pts-4" role="group" aria-label={t('sks.splineFit')} style={{ gridTemplateColumns: '18px minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr)' }}>
      <span /><span>X</span><span>Y</span><span>Handle °</span>
      {def.fit.map((p, i) => [
        <span key={'n' + i}>{i + 1}</span>,
        ...[0, 1].map(k => <DraftInput key={i + '_' + k} label={`Fit point ${i + 1} ${'XY'[k]}`} value={String(round(p[k]))} onCommit={t => setFit(i, k, t)} />),
        <DraftInput key={'h' + i} label={`Fit point ${i + 1} handle`} placeholder={String(Math.round(auto[i] * 10) / 10)} value={def.handles?.[i] == null ? '' : String(def.handles[i])} onCommit={t => setHandle(i, t)} />,
      ])}
    </div>
  </>;
}
/** An ellipse outline's centre, semi-axes (mm) and the first axis's angle (degrees), applied on Enter or blur. */
export function EllipseSection({ s, def, onShape, onError }: { s: Polygon; def: EllipseDef; onShape(shape: SketchShape | null): void; onError(e: string | null): void }) {
  const t = useStudioT();
  useEffect(() => () => onError(null), [onError]);
  const set = (key: 'cx' | 'cy' | 'rx' | 'ry' | 'angle', text: string) => {
    const v = Number(text); if (text === '' || !Number.isFinite(v)) return;
    applyEllipse(s, { center: [key === 'cx' ? v : def.center[0], key === 'cy' ? v : def.center[1]], rx: key === 'rx' ? v : def.rx, ry: key === 'ry' ? v : def.ry, angle: key === 'angle' ? v : def.angle }, onShape, onError);
  };
  const fields: [Parameters<typeof set>[0], string, string, number][] = [
    ['cx', 'Centre X', t('sketch.field.centreX'), def.center[0]],
    ['cy', 'Centre Y', t('sketch.field.centreY'), def.center[1]],
    ['rx', 'Rx', t('sketch.ellipse.rx'), def.rx],
    ['ry', 'Ry', t('sketch.ellipse.ry'), def.ry],
    ['angle', 'Angle', t('hud.field.angle'), def.angle],
  ];
  return <>
    <div className="card-title cad-scope-row" style={{ marginTop: 10 }}>{t('sketch.ellipse.title')} <InfoTip title={t('sketch.shape.ellipse')} desc={t('sketch.ellipse.infoDesc')} auditId="sketch-ellipse-help" /></div>
    <div className="pts" role="group" aria-label={t('sks.ellipse')} data-sketch-ellipse-group="true" style={{ gridTemplateColumns: '64px minmax(0, 1fr)' }}>
      {fields.map(([key, ariaLabel, displayLabel, value]) => [
        <span key={'l' + key}>{displayLabel}{key === 'angle' ? ' °' : ''}</span>,
        <DraftInput key={key} label={ariaLabel} value={String(round(value))} onCommit={val => set(key, val)} />,
      ])}
    </div>
  </>;
}
/** B1: the Band tool's picks and Make band (offset and width as typed), or the made band's Offset / Width (Enter or blur) with Remove band; a refusal in red. */
export function BandSection({ sketch, make, edit, remove }: { sketch: SketchState } & NonNullable<{ make: (...args: any[]) => void; edit: (...args: any[]) => void; remove: (...args: any[]) => void }>) {
  const t = useStudioT();
  const [offset, setOffset] = useState('0'), [width, setWidth] = useState('');
  const band = sketch.band, picks = sketch.bandPicks?.length ?? 0;
  const live = useMemo(() => band ? liveBand(sketch) : null, [sketch.done, sketch.shape, band]);
  const why = live && 'error' in live ? live.error : null;
  const num = (text: string) => { const v = Number(text); return Number.isFinite(v) ? v : null; };
  if (!band) return <>
    <div className="card-title cad-scope-row" style={{ marginTop: 10 }}>{t('sketch.band.title')} <InfoTip title={t('sketch.band.title')} desc={t('sketch.band.helpDesc')} auditId="sketch-band-help" /></div>
    <div className="kv">{t(picks === 1 ? 'sketch.band.pickedOne' : 'sketch.band.pickedMany', { count: picks })}<b>{picks < 2 ? t('sketch.band.pickAtLeastTwo') : t('sketch.band.ready')}</b></div>
    <label className={FIELD}><span>{t('sketch.band.offset')}</span><span className={NUM}><Input aria-label={t('sketch.band.offset')} type="number" step="any" min={0} value={offset}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); } }} onChange={e => setOffset(e.target.value)} /><em>mm</em></span></label>
    <label className={FIELD}><span>{t('sketch.band.width')}</span><span className={NUM}><Input aria-label={t('sketch.band.width')} type="number" step="any" min={0} placeholder={t('sketch.band.filled')} value={width}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); } }} onChange={e => setWidth(e.target.value)} /><em>mm</em></span></label>
    <Button type="button" variant="default" size="sm" className="mt-1.5 w-full" aria-label={t('sketch.band.makeTip')} disabled={picks < 2} data-tip={t('sketch.band.makeTip')} data-tip-desc={t('sketch.band.makeDesc')} onClick={() => make(num(offset) ?? 0, width.trim() === '' ? undefined : num(width) ?? undefined)}>{t('sketch.band.makeTip')}</Button>
  </>;
  return <>
    <div className="card-title cad-scope-row" style={{ marginTop: 10 }}>{t('sketch.band.titleSources', { count: band.sources.length })} <InfoTip title={t('sketch.band.title')} desc={t('sketch.band.editHelpDesc')} auditId="sketch-band-edit-help" /></div>
    <div className="pts" role="group" aria-label={t('sketch.band.title')} style={{ gridTemplateColumns: '64px minmax(0, 1fr)' }}>
      <span>{t('sketch.band.offset')} mm</span><DraftInput label={t('sketch.band.offset')} value={String(typeof band.offset === 'number' ? round(band.offset) : band.offset === undefined ? 0 : '')} onCommit={val => { const v = num(val); if (v !== null && val.trim() !== '') edit({ offset: v }); }} />
      <span>{t('sketch.band.width')} mm</span><DraftInput label={t('sketch.band.width')} placeholder={t('sketch.band.filled')} value={typeof band.width === 'number' ? String(round(band.width)) : ''} onCommit={val => edit({ width: val.trim() === '' ? null : num(val) })} />
    </div>
    {why && <p className="sk-band-err" role="alert">{why}</p>}
    <Button type="button" variant="outline" size="sm" className="mt-1.5 w-full" aria-label={t('sketch.band.removeTip')} data-tip={t('sketch.band.removeTip')} data-tip-desc={t('sketch.band.removeDesc')} onClick={remove}>{t('sketch.band.removeTip')}</Button>
  </>;
}
