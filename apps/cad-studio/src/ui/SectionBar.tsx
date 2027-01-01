// G19: the section bar — one plane (along X, Y or Z, or from a face), a box (six planes, a handle on each face), or two
// or three planes (each along an axis or from a face, its offset typed or dragged) — and the drag handles for each plane.
// The kept region is the intersection of the planes' kept sides — or, a cut-out (G20: two or three planes), their union:
// the corner where the planes' cut-away sides meet removed.
import { useEffect, useState } from 'react';
import { Slider } from '@/components/ui/slider';
import type { SectionOutlineMode } from '@barocss/cad-model/app/sectionSketchProfile';
import type { Vec3 } from '@barocss/cad-model/engine';
import { fmt } from '@barocss/cad-model/doc';
import type { FeatureHandle } from '../viewport/gizmo';
import type { SectionVertexMoveControls } from '../viewport/useSectionThroughVertex';
import type { SectionExclusionControls } from '../viewport/useSectionExclusion';
import { boxSection, cutoutCorner, flipPlane, middlePlane, planeAxis, type Section, type SectionPlane } from '../viewport/sectionView';
import { SECTION_SPAN_UNAVAILABLE, projectedSectionSpan, sectionDragRange, sectionDragValue } from '../viewport/sectionSpan';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Icon } from './atoms';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { translateUxPolish } from '../i18n/uxPolishI18n';
import { displayUnitToMm, formatLengthInUnit, mmToDisplayUnit, normalizeLengthUnit } from '../app/lengthUnitFormat';

type Box = { min: Vec3; max: Vec3 };
const AXES = ['x', 'y', 'z'] as const;
const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function handleRange(p: SectionPlane, box: Box) {
  const span = projectedSectionSpan(box, p.normal);
  if (!span) return null;
  const [lo, hi] = span;
  return planeAxis(p)?.keep === 'negative' ? sectionDragRange(-hi, -lo) : sectionDragRange(lo, hi);
}
function planePosition(p: SectionPlane, units?: string | null) {
  const axis = planeAxis(p);
  return axis
    ? `${'XYZ'[axis.k]} ${axis.keep === 'positive' ? '≥' : '≤'} ${formatLengthInUnit(axis.at, units)}`
    : `Offset ${formatLengthInUnit(p.offset, units)}`;
}

const label = (p: SectionPlane, units?: string | null) =>
  p.face ? `Face ${p.face} · ${planePosition(p, units)}` : planePosition(p, units);

/**
 * The section's drag handles (G19): an arrow on each plane across it toward the side cut away, through the middle of
 * what is kept (a box's on each face); an axis plane's value its coordinate (as G2's handle), another's its offset.
 */
export function sectionHandles(
  section: Section,
  box: Box,
  set: (f: (s: Section | null) => Section | null, done: boolean) => void,
  units?: string | null,
): FeatureHandle[] {
  // (The middle of what the axis planes keep of the box — of a cut-out, of the corner it takes out: the arrows on the
  // notch's faces.)
  const lo = [...box.min] as Vec3, hi = [...box.max] as Vec3, notch = section.mode === 'cutout';
  for (const p of section.planes) { const a = planeAxis(p); if (!a) continue; if ((a.keep === 'positive') !== notch) lo[a.k] = Math.max(lo[a.k], a.at); else hi[a.k] = Math.min(hi[a.k], a.at); }
  const centre = [0, 1, 2].map(k => (lo[k] + hi[k]) / 2) as Vec3;
  return section.planes.flatMap((p, i): FeatureHandle[] => {
    const range = handleRange(p, box);
    if (!range) return [];
    const a = planeAxis(p), dir = p.normal.map(v => -v || 0) as Vec3;
    const at = centre.map((c, k) => c - p.normal[k] * (dot(p.normal, centre) - p.offset)) as Vec3;
    const name = a ? (section.mode === 'box' ? `box ${a.keep === 'positive' ? '−' : '+'}${'XYZ'[a.k]}` : 'XYZ'[a.k])
      : p.face ? `face ${p.face}` : `plane ${i + 1}`;
    return [{
      id: i ? `section${i}` : 'section',
      at, dir, label: studioT(loadStudioLocale(), 'display.sectionDefaultName', { axis: name }), value: a?.at ?? p.offset,
      toValue: (start, mm) => sectionDragValue(range, start, a ? mm * dir[a.k] : -mm),
      format: v => formatLengthInUnit(v, units),
      // The drag stores a live plane. Release commits only while the same plane still owns the handle.
      onDrag: (value, done) => {
        const offset = a?.keep === 'negative' ? -value : value;
        if (!Number.isFinite(offset)) return;
        set(s => {
          const plane = s?.planes[i];
          if (!s || s.mode !== section.mode || !plane || plane.face !== p.face
            || !plane.normal.every((n, k) => n === p.normal[k]) || plane.offset === offset) return s;
          return { ...s, planes: s.planes.map((current, j) => j === i ? { ...plane, offset } : current) };
        }, done);
      },
    }];
  });
}

function SectionSketchControls({ excluded, onSketch }: { excluded: boolean; onSketch(mode: SectionOutlineMode): void }) {
  const t = useStudioT();
  const [mode, setMode] = useState<SectionOutlineMode>('all');
  return <span className="cad-display-control">
    <Select value={mode} disabled={excluded} onValueChange={v => setMode(v as SectionOutlineMode)}>
      <SelectTrigger aria-label={t('sec.outlinesAria')} title={t('sec.outlinesAria')} className="h-7 w-auto min-w-[80px] text-xs">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">{t('sectionBar.outlinesAll')}</SelectItem>
        <SelectItem value="outer">{t('sectionBar.outlinesOuter')}</SelectItem>
        <SelectItem value="inner">{t('sectionBar.outlinesInner')}</SelectItem>
      </SelectContent>
    </Select>
    <Button size="sm" variant="ghost" aria-label={t('sec.sketchSectionAria')} data-sketch-action="" data-tip={t('section.sketchTip')}
      data-tip-desc={t('section.sketchDesc')} disabled={excluded}
      onClick={() => onSketch(mode)}><Icon name="cad-sketch" small /><span>{t('sectionBar.sketch')}</span></Button>
  </span>;
}

/**
 * The bar. `box`: the part's and its placed parts' box; `facePick`: the plane a face click sets (its index) or null;
 * `onSketch`: Sketch the section (one plane only); `eye`: where the camera is (a cut-out's default corner faces it).
 */
export interface SectionOffsetResolution {
  readonly ok: boolean;
  readonly offset?: number;
  readonly displayMm?: number;
  readonly reason?: 'nonFinite' | 'spanUnavailable' | 'outOfRange';
}

/**
 * Validates and resolves a typed section-plane offset against the model's projected bounds (#1986).
 * Boundary values (e.g. typing `10` on a `[-10, 10]` span) clamp cleanly to the safe interior handle
 * range instead of triggering a false "no valid section position" error, while genuinely out-of-bounds
 * values return `'outOfRange'` with an explicit numeric range hint.
 */
export function resolveSectionOffsetInput(
  valueMm: number,
  plane: SectionPlane,
  box: { min: Vec3; max: Vec3 },
  range: { lower: number; upper: number },
): SectionOffsetResolution {
  if (!Number.isFinite(valueMm)) return { ok: false, reason: 'nonFinite' };
  const span = projectedSectionSpan(box, plane.normal);
  if (!span || !(span[1] > span[0])) return { ok: false, reason: 'spanUnavailable' };
  const axis = planeAxis(plane);
  const rawOffset = axis?.keep === 'negative' ? -valueMm : valueMm;
  const eps = Math.max(1e-4, (span[1] - span[0]) * 1e-4);
  if (rawOffset < span[0] - eps || rawOffset > span[1] + eps) {
    return { ok: false, reason: 'outOfRange' };
  }
  const clampedMm = Math.max(range.lower, Math.min(range.upper, valueMm));
  const clampedOffset = axis?.keep === 'negative' ? -clampedMm : clampedMm;
  return { ok: true, offset: clampedOffset, displayMm: clampedMm };
}

/** Returns true when SectionBar should expose advanced multi-plane/box/cutout/exclusion controls (#835). */
export function isSectionAdvancedMode(
  section: Pick<Section, 'mode'>,
  options?: { readonly facePick?: number | null; readonly vertexMoveActive?: boolean; readonly excluded?: boolean },
): boolean {
  return section.mode !== 'plane'
    || (options?.facePick !== undefined && options.facePick !== null)
    || Boolean(options?.vertexMoveActive)
    || Boolean(options?.excluded);
}

/**
 * Formats the active SectionBar plane/cutout state as an exact `@barocss/barocad` solid `cutaway` directive
 * so users can visually position the 3D drag-handle planes and copy the exact DSL one-liner.
 */
export function formatBarocadCutawayCommand(
  section: Section,
  excludedIds: readonly string[] = [],
): string | null {
  const fmt = (v: number) => {
    const r = Number(v.toFixed(2));
    return Object.is(r, -0) ? '0' : String(r);
  };
  const excl = excludedIds.length > 0 ? ` exclude=[${excludedIds.join(', ')}]` : '';
  if (section.mode === 'plane' && section.planes.length === 1) {
    const a = planeAxis(section.planes[0]!);
    if (!a) return null;
    const axis = (['x', 'y', 'z'] as const)[a.k];
    return `cutaway plane=${axis} offset=${fmt(a.at)} keep=${a.keep}${excl}`;
  }
  if (section.mode === 'cutout' && section.planes.length === 2) {
    const a0 = planeAxis(section.planes[0]!);
    const a1 = planeAxis(section.planes[1]!);
    if (!a0 || !a1 || a0.k === a1.k) return null;
    const ax0 = (['x', 'y', 'z'] as const)[a0.k];
    const ax1 = (['x', 'y', 'z'] as const)[a1.k];
    const s0 = a0.keep === 'positive' ? '-' : '+';
    const s1 = a1.keep === 'positive' ? '-' : '+';
    return `cutaway quadrant=[${s0}${ax0},${s1}${ax1}] offset=[${fmt(a0.at)},${fmt(a1.at)}]${excl}`;
  }
  return null;
}

export function SectionBar({ section, documentSession, setSection, hatch, setHatch, outline = false, setOutline, outlineColor = '#ff6b35', setOutlineColor, outlineWidth = 2, setOutlineWidth, box, facePick, setFacePick, onSketch, eye, onProblem, sectionExclusion, vertexMove, initialAdvancedOpen = false, units, onClose }: {
  sectionExclusion?: SectionExclusionControls;
  vertexMove?: SectionVertexMoveControls;
  documentSession: number;
  initialAdvancedOpen?: boolean;
  units?: string | null;
  onClose?(): void;
  section: Section; setSection(f: (s: Section | null) => Section | null): void; hatch: boolean; setHatch(on: boolean): void;
  outline?: boolean; setOutline?(on: boolean): void; outlineColor?: string; setOutlineColor?(hex: string): void; outlineWidth?: number; setOutlineWidth?(width: number): void;
  box: Box; facePick: number | null; setFacePick(i: number | null): void; onSketch(mode: SectionOutlineMode): void; eye(): Vec3 | null; onProblem(reason: string | null): void;
}) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const excluded = !!sectionExclusion?.ids.length;
  const [advancedOpen, setAdvancedOpen] = useState(initialAdvancedOpen);
  const [cutawayCopied, setCutawayCopied] = useState(false);
  const [offsetDraft, setOffsetDraft] = useState<string | null>(null);
  const cutawayDsl = formatBarocadCutawayCommand(section, sectionExclusion?.ids ?? []);
  const firstPlaneOffset = section.planes[0]?.offset;
  useEffect(() => {
    setOffsetDraft(null);
  }, [firstPlaneOffset, section.mode]);
  const showAdvanced = advancedOpen || isSectionAdvancedMode(section, {
    facePick,
    vertexMoveActive: vertexMove?.active,
    excluded,
  });
  const exclusionReason = t('sectionBar.exclusionReason');
  const set = (planes: (SectionPlane | null)[], mode = section.mode) => {
    const valid = planes.filter(p => p !== null);
    if (!valid.length || valid.length !== planes.length || valid.some(p => {
      const span = projectedSectionSpan(box, p.normal);
      return !span || !(p.offset > span[0] && p.offset < span[1]);
    })) {
      onProblem(t('sectionBar.spanUnavailable'));
      return;
    }
    onProblem(null);
    setFacePick(null);
    setSection(() => ({ mode, planes: valid }));
  };
  const mode = (m: Section['mode']) => {
    if (m === section.mode) return;
    if (excluded) { onProblem(exclusionReason); return; }
    if (m === 'box') return set(boxSection(box.min, box.max).planes, 'box');
    // (G20: the corner facing the camera taken out through the box's middle, along X and Y.)
    if (m === 'cutout') return set(cutoutCorner(box, eye()), 'cutout');
    const first = section.mode === 'box' ? middlePlane('y', box) : section.planes[0];
    if (m === 'plane') return set([first], 'plane');
    const firstAxis = first && planeAxis(first);
    const other = AXES.find(a => !firstAxis || 'xyz'[firstAxis.k] !== a) ?? 'x';
    set([first, middlePlane(other, box)], 'planes');
  };
  const one = (i: number, q: SectionPlane | null) => set(section.planes.map((p, j) => j === i ? q : p));
  const axisButtons = (i: number) => AXES.map(a => { const pa = planeAxis(section.planes[i]), on = !!pa && 'xyz'[pa.k] === a;
    return <Button size="sm" variant={on ? 'default' : 'ghost'} key={a} className={`${on ? 'on ' : ''}whitespace-nowrap shrink-0`} aria-label={section.mode === 'plane' ? t('sectionBar.axisAria', { axis: a.toUpperCase() }) : t('sectionBar.planeAxisAria', { index: i + 1, axis: a.toUpperCase() })} onClick={() => one(i, middlePlane(a, box))}>{a.toUpperCase()}</Button>; });
  const faceButton = (i: number, withLabel = false) => <Button size="sm" variant={facePick === i ? 'default' : 'ghost'} className={`${facePick === i ? 'on ' : ''}whitespace-nowrap shrink-0`} aria-pressed={facePick === i} aria-label={section.mode === 'plane' ? t('sectionBar.pickFaceAria') : t('sectionBar.planePickFaceAria', { index: i + 1 })}
    data-section-pick-face={i === 0 ? 'true' : undefined}
    data-tip={t('section.fromFaceTip')} data-tip-desc={t('section.fromFaceDesc')} onClick={() => { onProblem(null); setFacePick(facePick === i ? null : i); }}><Icon name="ads_click" small />{withLabel && <span>{t('sectionBar.pickFace')}</span>}</Button>;
  const flip = (i: number, withLabel = false) => <Button size="sm" variant="ghost" className="whitespace-nowrap shrink-0" aria-label={section.mode === 'plane' ? t('sectionBar.flipAria') : t('sectionBar.planeFlipAria', { index: i + 1 })} data-section-flip={i === 0 ? 'true' : undefined} data-tip={t('section.flipTip')} onClick={() => one(i, flipPlane(section.planes[i]))}><Icon name="swap_horiz" small />{withLabel && <span>{t('sectionBar.flip')}</span>}</Button>;
  // (G12f: its buttons shadcn's — on, the primary fill; the mode a ToggleGroup, a click on the mode shown keeping it.)
  return <div className="card section-bar" role="group" aria-label={t('sectionBar.title')} data-section-simplified={showAdvanced ? 'false' : 'true'}>
    <span className="muted whitespace-nowrap shrink-0">{t('sectionBar.title')}</span>
    {section.mode === 'plane' && <>{axisButtons(0)}{faceButton(0, true)}
      {(() => {
        const p = section.planes[0];
        const range = p ? handleRange(p, box) : null;
        if (!p || !range) return null;
        const axis = planeAxis(p);
        const curVal = axis ? axis.at : p.offset;
        const clampedVal = Math.max(range.lower, Math.min(range.upper, curVal));
        const unitLabel = normalizeLengthUnit(units);
        const displayValRaw = mmToDisplayUnit(clampedVal, unitLabel);
        const displayPrecision = unitLabel === 'mm' ? 10 : unitLabel === 'm' ? 1000 : 100;
        const roundedDisplayVal = Math.round(displayValRaw * displayPrecision) / displayPrecision;
        const displayMin = Math.round(mmToDisplayUnit(range.lower, unitLabel) * displayPrecision) / displayPrecision;
        const displayMax = Math.round(mmToDisplayUnit(range.upper, unitLabel) * displayPrecision) / displayPrecision;
        const displayStep = unitLabel === 'mm' ? 0.5 : unitLabel === 'in' ? 0.05 : unitLabel === 'cm' ? 0.1 : 0.001;
        const step = Math.max(0.1, Number(((range.upper - range.lower) / 100).toFixed(2)));
        const applyVal = (v: number): boolean => {
          const resolved = resolveSectionOffsetInput(v, p, box, range);
          if (!resolved.ok || resolved.offset === undefined) {
            if (resolved.reason === 'spanUnavailable') {
              onProblem(t('sectionBar.spanUnavailable'));
            } else if (resolved.reason === 'outOfRange') {
              onProblem(t('sectionBar.offsetOutOfRange', { min: fmt(displayMin), max: fmt(displayMax), unit: unitLabel }));
            }
            return false;
          }
          onProblem(null);
          one(0, { ...p, offset: resolved.offset });
          return true;
        };
        const commitOffsetDraft = (raw: string) => {
          const trimmed = raw.trim();
          setOffsetDraft(null);
          if (!trimmed) return;
          const parsed = Number(trimmed);
          if (!Number.isFinite(parsed)) return;
          applyVal(displayUnitToMm(parsed, unitLabel));
        };
        return (
          <label className="inline-flex shrink-0 items-center gap-1 px-1 whitespace-nowrap" aria-label={t('sectionBar.offsetAria')}>
            <Slider
              data-section-offset-slider="true"
              min={range.lower}
              max={range.upper}
              step={step}
              value={clampedVal}
              className="w-16"
              onValueChange={next => {
                setOffsetDraft(null);
                applyVal(next);
              }}
            />
            <Input
              type="text"
              inputMode="decimal"
              data-section-offset-input="true"
              aria-label={translateUxPolish(locale, 'sectionBar.positionInputAria')}
              value={offsetDraft ?? String(roundedDisplayVal)}
              className="h-6! w-[76px] min-w-[68px] px-1.5! text-right font-mono text-[11px]! text-foreground tabular-nums"
              onChange={event => {
                onProblem(null);
                setOffsetDraft(event.currentTarget.value);
              }}
              onFocus={event => event.currentTarget.select()}
              onBlur={event => {
                if (offsetDraft !== null) commitOffsetDraft(event.currentTarget.value);
              }}
              onKeyDown={event => {
                if (event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter') {
                  event.preventDefault();
                  event.stopPropagation();
                  commitOffsetDraft(event.currentTarget.value);
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  setOffsetDraft(null);
                } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                  event.preventDefault();
                  event.stopPropagation();
                  const curParsed = Number((offsetDraft ?? String(roundedDisplayVal)).trim());
                  const baseDisplay = Number.isFinite(curParsed) ? curParsed : roundedDisplayVal;
                  const delta = event.key === 'ArrowUp' ? displayStep : -displayStep;
                  const nextDisplay = Math.round((baseDisplay + delta) * displayPrecision) / displayPrecision;
                  setOffsetDraft(null);
                  applyVal(displayUnitToMm(nextDisplay, unitLabel));
                }
              }}
            />
            <span className="mono small text-muted-foreground" data-section-offset-value="true" data-value={fmt(roundedDisplayVal)} data-unit={unitLabel}>{unitLabel}</span>
          </label>
        );
      })()}
      {flip(0, true)}
      {section.planes[0].face && <span className="mono muted" aria-label={t('sectionBar.facePosAria')}>{label(section.planes[0], units)}</span>}</>}
    <Button size="sm" variant={hatch ? 'default' : 'ghost'} className={`${hatch ? 'on ' : ''}whitespace-nowrap shrink-0`} aria-pressed={hatch} aria-label={t('sectionBar.hatchAria')} data-section-hatch="true" data-tip={t('section.hatchTip')} data-tip-desc={t('section.hatchDesc')} onClick={() => setHatch(!hatch)}><Icon name="texture" small /><span>{t('sectionBar.hatch')}</span></Button>
    {setOutline && (
      <span className="inline-flex items-center gap-1 whitespace-nowrap shrink-0" data-section-outline-controls="true">
        <Button size="sm" variant={outline ? 'default' : 'ghost'} className={`${outline ? 'on ' : ''}whitespace-nowrap shrink-0`} aria-pressed={outline} aria-label={t('sectionBar.outlineAria')} data-section-outline="true" data-tip={t('section.outlineTip')} data-tip-desc={t('section.outlineDesc')} onClick={() => setOutline(!outline)}><Icon name="border_color" small /><span>{t('sectionBar.outline')}</span></Button>
        {outline && setOutlineColor && (
          <input
            type="color"
            value={outlineColor}
            aria-label={t('sectionBar.outlineColorAria')}
            data-section-outline-color="true"
            className="h-6 w-6 cursor-pointer rounded border border-border bg-transparent p-0"
            onChange={e => setOutlineColor(e.target.value)}
          />
        )}
        {outline && setOutlineWidth && (
          <input
            type="range"
            min={0.5}
            max={8}
            step={0.5}
            value={outlineWidth}
            aria-label={t('sectionBar.outlineWidthAria')}
            data-section-outline-width="true"
            className="h-4 w-16 accent-primary"
            onChange={e => setOutlineWidth(Number(e.target.value))}
          />
        )}
        {outline && setOutlineWidth && (
          <span className="mono text-xs text-muted-foreground tabular-nums w-9 text-right" data-section-outline-width-readout="true">{outlineWidth.toFixed(1)}px</span>
        )}
      </span>
    )}
    <Button
      type="button"
      size="sm"
      variant="ghost"
      className="whitespace-nowrap shrink-0"
      aria-label={t('sectionBar.reset')}
      title={t('sectionBar.reset')}
      data-section-reset="true"
      onClick={() => {
        onProblem(null);
        setFacePick(null);
        setOffsetDraft(null);
        if (section.mode === 'box') {
          set(boxSection(box.min, box.max).planes, 'box');
        } else if (section.mode === 'cutout') {
          set(cutoutCorner(box, eye()), 'cutout');
        } else if (section.mode === 'plane') {
          const pa = planeAxis(section.planes[0]);
          const axisKey = pa ? (['x', 'y', 'z'][pa.k] as 'x' | 'y' | 'z') : 'y';
          set([middlePlane(axisKey, box)], 'plane');
        } else {
          set([middlePlane('y', box), middlePlane('x', box)], 'planes');
        }
      }}
    >
      <Icon name="restart_alt" small />
      <span>{t('sectionBar.reset')}</span>
    </Button>
    <Button
      type="button"
      size="sm"
      variant={showAdvanced ? 'secondary' : 'ghost'}
      className="whitespace-nowrap shrink-0"
      aria-expanded={showAdvanced}
      aria-label={translateUxPolish(locale, 'sectionBar.advancedAria')}
      data-section-advanced-toggle="true"
      onClick={() => setAdvancedOpen(v => !v)}
    >
      {translateUxPolish(locale, showAdvanced ? 'sectionBar.hideAdvanced' : 'sectionBar.advanced')}
    </Button>
    <Button
      type="button"
      size="sm"
      variant="ghost"
      className="whitespace-nowrap shrink-0"
      aria-label={t('sectionBar.doneAria')}
      title={t('sectionBar.doneAria')}
      data-section-close="true"
      onClick={() => {
        onProblem(null);
        setFacePick(null);
        if (onClose) onClose();
        else setSection(() => null);
      }}
    >
      <Icon name="close" small />
      <span>{t('sectionBar.done')}</span>
    </Button>
    {showAdvanced && <div className="inline-flex flex-wrap items-center gap-1" data-section-advanced-panel="true">
      <ToggleGroup type="single" className="seg" aria-label={t('sec.modeAria')} value={section.mode} onValueChange={v => { if (v) mode(v as Section['mode']); }}>{(['plane', 'box', 'planes', 'cutout'] as const).map(m =>
        <ToggleGroupItem key={m} value={m} disabled={excluded && m !== section.mode} className={section.mode === m ? 'on' : ''}
          {...(m === 'box' ? { 'data-tip': t('section.boxTip'), 'data-tip-desc': t('section.boxDesc'), 'data-tip-focus': '' } : m === 'cutout' ? { 'data-tip': t('section.cutoutTip'), 'data-tip-desc': t('section.cutoutDesc') } : {})}>{m === 'plane' ? t('sectionBar.plane') : m === 'box' ? t('sectionBar.box') : m === 'planes' ? t('sectionBar.planes') : t('sectionBar.cutout')}</ToggleGroupItem>)}</ToggleGroup>
      {section.mode === 'plane' && <SectionSketchControls key={JSON.stringify([documentSession, section])} excluded={excluded} onSketch={onSketch} />}
      {section.mode === 'plane' && vertexMove && <>
        <Button size="sm" variant={vertexMove.active ? 'default' : 'ghost'} aria-pressed={vertexMove.active}
          aria-label={t('sec.throughVertexAria')} title={t('sec.throughVertexAria')} disabled={!vertexMove.available && !vertexMove.active}
          onClick={vertexMove.active ? vertexMove.cancel : vertexMove.start}><Icon name="my_location" small /></Button>
        {vertexMove.active && <span className="cad-display-control">
          <span className="muted small" role="status">{vertexMove.message}</span>
          <Button size="sm" onClick={vertexMove.apply} disabled={!vertexMove.canApply}>{t('sectionBar.applyMove')}</Button>
          <Button size="sm" variant="ghost" onClick={vertexMove.cancel}>{t('sectionBar.cancelMove')}</Button>
        </span>}
      </>}
      {section.mode === 'plane' && sectionExclusion && <div role="group" aria-label={t('sec.exclusionsAria')}>
        <Button size="sm" variant="ghost" disabled={sectionExclusion.selectionReason !== null} onClick={() => { if (sectionExclusion.selectionReason === null) sectionExclusion.excludeSelected(); }}>{t('sectionBar.excludeSelected')}</Button>
        {sectionExclusion.selectionReason && <p className="small muted" role="status">{sectionExclusion.selectionReason}</p>}
        {sectionExclusion.ids.map(id => {
          const itemName = sectionExclusion.labels.find(item => item.id === id)?.name ?? id;
          return <div key={id} className="small">
            <span>{itemName} ({id})</span>{' '}
            <Button size="sm" variant="ghost" aria-label={t('sectionBar.restoreBodyAria', { name: itemName })} onClick={() => sectionExclusion.restore(id)}>{t('sectionBar.restoreSection')}</Button>
          </div>;
        })}
        {excluded && <><Button size="sm" variant="ghost" onClick={sectionExclusion.clear}>{t('sectionBar.restoreAll')}</Button><p className="small muted" role="status">{exclusionReason}</p></>}
        <p className="small muted">{t('sectionBar.displayOnlyNote')}</p>
      </div>}
      {section.mode === 'box' && <>
        <Button size="sm" variant="ghost" aria-label={t('sec.resetBoxAria')} data-tip={t('section.resetBoxTip')} data-tip-desc={t('section.resetBoxDesc')} onClick={() => set(boxSection(box.min, box.max).planes, 'box')}><Icon name="restart_alt" small /></Button></>}
      {(section.mode === 'planes' || section.mode === 'cutout') && <>{section.planes.map((p, i) => <span key={i} className="section-plane" aria-label={t('sectionBar.planeLabelAria', { index: i + 1 })}>
        <span className="mono small" aria-label={t('sectionBar.planePosAria', { index: i + 1 })}>{label(p)}</span>{axisButtons(i)}{faceButton(i)}{flip(i)}
        {section.planes.length > 2 && <Button size="sm" variant="ghost" aria-label={t('sectionBar.removePlaneAria', { index: i + 1 })} onClick={() => set(section.planes.filter((_, j) => j !== i))}><Icon name="close" small /></Button>}</span>)}
        {section.planes.length < 3 && <Button size="sm" variant="ghost" aria-label={t('sec.addPlaneAria')} data-tip={t('section.addPlaneTip')} data-tip-desc={section.mode === 'cutout' ? t('section.addPlaneCutoutDesc') : undefined} onClick={() => set(section.mode === 'cutout' ? [...section.planes, cutoutCorner(box, eye(), 3)[2] ?? null] : [...section.planes, middlePlane(AXES.find(a => !section.planes.some(p => planeAxis(p) && 'xyz'[planeAxis(p)!.k] === a)) ?? 'z', box)])}><Icon name="add" small /></Button>}</>}
      {section.mode !== 'plane' && <Button size="sm" variant="ghost" aria-label={t('sec.sketchSectionAria')} disabled data-tip={t('section.sketchTip')} data-tip-desc={t('section.sketchOnePlaneDesc')}><Icon name="cad-sketch" small /></Button>}
      <div className="inline-flex flex-wrap items-center gap-1 border-l border-border/60 pl-1.5" data-solid-cutaway-panel="true">
        <span className="text-xs text-muted-foreground whitespace-nowrap">{t('sectionBar.cutawayTitle')}</span>
        <Button size="sm" variant={section.mode === 'plane' ? 'secondary' : 'ghost'} className="whitespace-nowrap shrink-0" disabled={excluded && section.mode !== 'plane'} data-cutaway-preset="half" onClick={() => set([middlePlane('y', box)], 'plane')}>{t('sectionBar.cutawayHalf')}</Button>
        <Button size="sm" variant={section.mode === 'cutout' ? 'secondary' : 'ghost'} className="whitespace-nowrap shrink-0" disabled={excluded} data-cutaway-preset="quarter" onClick={() => set(cutoutCorner(box, eye(), 2), 'cutout')}>{t('sectionBar.cutawayQuarter')}</Button>
        {cutawayDsl && (
          <>
            <code className="mono rounded border border-border/60 bg-background/80 px-1.5 py-0.5 text-xs text-foreground" data-cutaway-dsl="true">{cutawayDsl}</code>
            <Button
              size="sm"
              variant="ghost"
              className="whitespace-nowrap shrink-0"
              aria-label={t('sectionBar.cutawayCopyAria')}
              data-cutaway-copy="true"
              onClick={() => {
                void navigator.clipboard?.writeText(cutawayDsl).catch(() => {});
                setCutawayCopied(true);
                setTimeout(() => setCutawayCopied(false), 1500);
              }}
            >
              {cutawayCopied ? t('sectionBar.cutawayCopied') : t('sectionBar.cutawayCopy')}
            </Button>
          </>
        )}
      </div>
    </div>}
    {facePick !== null && <span className="muted small" role="status">{t('sectionBar.clickFlatFace')}</span>}
    {facePick === null && section.planes.some(p => !handleRange(p, box)) && <span className="section-problem-inline" role="status">{t('sectionBar.spanUnavailable')}</span>}
  </div>;
}
