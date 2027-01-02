// The drawing's SHEET settings (O16: split from DrawingWorkspace, on shadcn's components): scope, size, scale, front side, projection, hidden lines,
// sections, views, edges, tables, balloons, title and revision.
import { useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { FriendlyError } from '@barocss/cad-model/engine';
import { changeDrawingScope } from '@barocss/cad-model/drawing';
import { defaultSectionCutAt, nextAvailableSectionId } from './sectionDefaults';
import { ORIENTATIONS, scaleLabel, sheetSections, type Orientation } from '@barocss/cad-model/drawing';
import { ALL_VIEW_IDS, SECTION_VIEWS, VIEW_IDS, nextRevision, reservedSectionLetters, sameSection, withSections, type DrawingSettings, type DrawingViews, type SectionViewId, type SheetViewId } from '@barocss/cad-model/drawing';
import { INCH_FRACTION_DENOMINATORS, type InchFractionDenominator } from '@barocss/cad-model/drawing';
import type { useDrawingSheet } from '../useDrawingSheet';
import { Icon } from '../atoms';
import { CONTROL, FIELD, SIDE_NAMES, TICK, withTable } from './sheetShared';
import { resolveDrawingSheetLayers } from '../../drawing/drawingSheetLayersState';
import { DrawingMetadata } from './DrawingMetadata';
import {
  DIMENSION_TEXT_HEIGHT_BOUNDS,
  resolveDrawingEffectiveMaterialLabel,
  resolveDrawingScopeMassGrams,
} from './projectionSheetBridge';
import { drawingRevisionPrint } from './revisionPrint';
import { applySheetScaleChange, SheetScaleControl } from './SheetScaleControl';
import { capAndClampAutoDimensions, fitDrawingScaleChange, placeSectionAvoidingDimensionOverlap } from './drawingAutoDimFit';
import { SectionKind } from './SectionKind';
import type { SectionPresentationEntry, SectionPresentationMap } from './sectionPresentation';
import { DrawingBodyScopeControls } from './DrawingBodyScopeControls';
import { FitListControls } from './FitListControls';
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
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useStudioLocale, useStudioT } from '../../i18n/StudioLocaleContext';
import { translateDrawing, translateDrawingSectionError, translateDrawingViewLabel } from '../../i18n/drawingPanelsI18n';
import {
  bindCalloutToSetup,
  calloutsForSetup,
  formatSurfaceRoughnessLabel,
  STANDARD_RA_VALUES_UM,
  validateSurfaceRoughnessCallout,
  type SurfaceRoughnessCallout,
  type SurfaceRoughnessMetric,
  type SurfaceRoughnessProcess,
} from '../../drawing/surfaceRoughnessCallout';

type Sheet = ReturnType<typeof useDrawingSheet>;
/**
 * Returns the valid cut coordinate interval `[min, max]` along a section's cutting axis
 * for the given projected parent view so out-of-part values like `Y = -1` are rejected
 * instead of silently creating a blank `Section A–A` (#1971, #1968).
 */
export function resolveSectionCutAxisRange(
  views: DrawingViews | null | undefined,
  viewId: SectionViewId,
): readonly [number, number] | null {
  const proj = views?.[viewId];
  if (!proj?.min || !proj?.max) return null;
  const lo = proj.min[1];
  const hi = proj.max[1];
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) return null;
  return [lo, hi];
}

export function isSectionCutWithinViewBounds(
  views: DrawingViews | null | undefined,
  viewId: SectionViewId,
  atMm: number,
): { readonly ok: true } | { readonly ok: false; readonly min: number; readonly max: number } {
  const range = resolveSectionCutAxisRange(views, viewId);
  if (!range) return { ok: true };
  if (atMm < range[0] + 1e-6 || atMm > range[1] - 1e-6) {
    return { ok: false, min: range[0], max: range[1] };
  }
  return { ok: true };
}

export function SheetSettings({ sheet: { bodyScope, scopeRead, scope, bodies, bom, views, layout, sectionA, sectionList, cutA, cutsMade, hasSheet, hasFrame, kinds, hasBought, doc, title, busy }, settings, wholeSettings = settings, sourceDoc, fileName, onChange, onToast, onScopeChanged, turnTo, later = false, dimensionTextHeightMm = DIMENSION_TEXT_HEIGHT_BOUNDS.default, onDimensionTextHeightChange, sectionPresentation, onSectionPresentationChange, surfaceRoughnessCallouts, onSurfaceRoughnessCalloutsChange, onSelectConfiguration, assemblyTabTarget, onSelectAssemblyTab }: {
  sheet: Pick<Sheet, 'bodyScope' | 'scopeRead' | 'scope' | 'views' | 'layout' | 'sectionA' | 'sectionList' | 'cutA' | 'cutsMade' | 'hasSheet' | 'hasFrame' | 'kinds' | 'hasBought' | 'doc' | 'title' | 'busy'> & { bodies?: Sheet['bodies']; bom?: Sheet['bom'] };
  settings: DrawingSettings; wholeSettings?: DrawingSettings; sourceDoc: StudioDoc; fileName: string; onChange(next: DrawingSettings): boolean; onToast(e: FriendlyError): void;
  /** The scope changed: what was picked or dragged on the sheet is let go. */ onScopeChanged(): void; turnTo(o: Orientation): Promise<void>;
  /** 11 ④: a sheet after the first: its tables, balloons, weld symbols and title block fields are the first sheet's. */ later?: boolean;
  /** ISO/ASME dimension text height in sheet mm (`1–50`, default `3.5`). */
  dimensionTextHeightMm?: number;
  onDimensionTextHeightChange?(heightMm: number): void;
  sectionPresentation?: SectionPresentationMap;
  onSectionPresentationChange?(sectionId: string, next: SectionPresentationEntry | undefined): void;
  surfaceRoughnessCallouts?: readonly SurfaceRoughnessCallout[];
  onSurfaceRoughnessCalloutsChange?(next: readonly SurfaceRoughnessCallout[]): void;
  onSelectConfiguration?(configName: string): void;
  assemblyTabTarget?: { readonly tabId: string; readonly title: string };
  onSelectAssemblyTab?(tabId: string): void;
}) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const [sectionY, setSectionY] = useState<string | null>(null);
  const [sectionYError, setSectionYError] = useState<string | null>(null);
  const [sectionAt, setSectionAt] = useState<{ id: string; text: string } | null>(null);
  const [sectionAtError, setSectionAtError] = useState<{ id: string; message: string } | null>(null);
  const [dimTextDraft, setDimTextDraft] = useState<string | null>(null);
  const [dimTextError, setDimTextError] = useState<string | null>(null);
  const commitDimTextDraft = (raw: string) => {
    const trimmed = raw.trim();
    setDimTextDraft(null);
    if (!trimmed) { setDimTextError(null); return; }
    const v = Number(trimmed);
    if (!Number.isFinite(v)) {
      setDimTextError(t('drawing.dimText.rangeHint', { min: DIMENSION_TEXT_HEIGHT_BOUNDS.min, max: DIMENSION_TEXT_HEIGHT_BOUNDS.max }));
      return;
    }
    const clamped = Math.min(DIMENSION_TEXT_HEIGHT_BOUNDS.max, Math.max(DIMENSION_TEXT_HEIGHT_BOUNDS.min, v));
    if (v < DIMENSION_TEXT_HEIGHT_BOUNDS.min || v > DIMENSION_TEXT_HEIGHT_BOUNDS.max) {
      setDimTextError(t('drawing.dimText.rangeHint', { min: DIMENSION_TEXT_HEIGHT_BOUNDS.min, max: DIMENSION_TEXT_HEIGHT_BOUNDS.max }));
    } else {
      setDimTextError(null);
    }
    onDimensionTextHeightChange?.(clamped);
  };
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const [srMetric, setSrMetric] = useState<SurfaceRoughnessMetric>('Ra');
  const [srValue, setSrValue] = useState<string>('1.6');
  const [srProcess, setSrProcess] = useState<SurfaceRoughnessProcess>('machined');
  const [srTarget, setSrTarget] = useState<string>('');
  const [srSetup, setSrSetup] = useState<string>('');
  const [srError, setSrError] = useState<string | null>(null);
  const [localSrCallouts, setLocalSrCallouts] = useState<readonly SurfaceRoughnessCallout[]>([]);
  const srCallouts = surfaceRoughnessCallouts ?? localSrCallouts;
  const updateSrCallouts = (next: readonly SurfaceRoughnessCallout[]) => {
    if (onSurfaceRoughnessCalloutsChange) onSurfaceRoughnessCalloutsChange(next);
    else setLocalSrCallouts(next);
  };
  const handleAddRoughnessCallout = () => {
    const baseCallout: SurfaceRoughnessCallout = {
      id: `sr-${Date.now().toString(36)}-${srCallouts.length + 1}`,
      targetRef: srTarget,
      metric: srMetric,
      valueUm: Number(srValue),
      process: srProcess,
    };
    const validation = validateSurfaceRoughnessCallout(baseCallout, locale);
    if (!validation.ok) {
      setSrError(validation.errors.join(' '));
      return;
    }
    const nextCallout = bindCalloutToSetup(baseCallout, srSetup);
    updateSrCallouts([...srCallouts, nextCallout]);
    setSrTarget('');
    setSrError(null);
  };
  const visibleRoughnessCallouts = srSetup.trim() ? calloutsForSetup(srCallouts, srSetup.trim()) : srCallouts;
  const reserved = reservedSectionLetters(wholeSettings);
  const heldA = !sectionA && (reserved.has('A') || sectionList.some(x => x.id === 'A' && x.view !== 'front'));
  return <>
        <div className="card-title">{translateDrawing(locale, 'sheet.heading')} {busy && views && <span className="muted">{translateDrawing(locale, 'sheet.updating')}</span>}</div>
        <label className={FIELD}><span>{translateDrawing(locale, 'sheet.scope')}</span><Select disabled={!!scopeRead.error} value={scopeRead.error ? 'invalid' : scope.kind === 'assembly' ? 'assembly' : scope.part ? `part:${scope.part}` : scope.body ? `body:${scope.body.key}` : 'part'} onValueChange={value => {
          try {
            if (value === 'assembly' && (sourceDoc.instances?.length ?? 0) === 0 && assemblyTabTarget && onSelectAssemblyTab) {
              onScopeChanged();
              onSelectAssemblyTab(assemblyTabTarget.tabId);
              return;
            }
            if (value.startsWith('body:')) {
              const key = value.slice(5);
              const matched = bodyScope.choices.find(b => b.key === key) ?? (scope.kind === 'part' && scope.body?.key === key ? scope.body : undefined);
              if (!matched) return;
              const next = changeDrawingScope(settings, { kind: 'part', body: matched });
              if (onChange(next)) onScopeChanged();
              return;
            }
            const next = changeDrawingScope(settings, value === 'assembly' ? { kind: 'assembly' } : value === 'part' ? { kind: 'part' } : { kind: 'part', part: value.slice(5) });
            if (onChange(next)) onScopeChanged();
          } catch (cause) { onToast({ title: t('drawWs.ws.scopeUnchanged'), hint: cause instanceof Error ? cause.message : String(cause), detail: '' }); }
        }}>
          <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('drawWs.sheet.ariaScope')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="part">{translateDrawing(locale, 'sheet.scopeBase')}</SelectItem>
            {scopeRead.error && <SelectItem value="invalid">{t('drawWs.sheet.invalidSavedScope')}</SelectItem>}
            {scope.kind === 'part' && scope.body && !bodyScope.choices.some(b => b.key === scope.body?.key) && (
              <SelectItem value={`body:${scope.body.key}`}>{translateDrawing(locale, 'sheet.scopeBodyItem', { key: scope.body.key, feature: scope.body.feature })}</SelectItem>
            )}
            {bodyScope.ready && bodyScope.choices.map(b => (
              <SelectItem key={`body:${b.key}`} value={`body:${b.key}`}>{translateDrawing(locale, 'sheet.scopeBodyItem', { key: b.key, feature: b.feature })}</SelectItem>
            ))}
            {scope.kind === 'part' && scope.part && !sourceDoc.instances?.some(i => i.id === scope.part) && <SelectItem value={`part:${scope.part}`}>{t('drawWs.sheet.missingPart', { id: scope.part })}</SelectItem>}
            {(sourceDoc.instances ?? []).map(i => <SelectItem key={i.id} value={`part:${i.id}`}>{translateDrawing(locale, 'sheet.scopePartItem', { id: i.id })}</SelectItem>)}
            <SelectItem
              value="assembly"
              disabled={(sourceDoc.instances?.length ?? 0) === 0 && !assemblyTabTarget && scope.kind !== 'assembly'}
            >
              {(sourceDoc.instances?.length ?? 0) === 0 && assemblyTabTarget
                ? t('drawing.sheet.scopeAssemblyOpensTab', { title: assemblyTabTarget.title })
                : (sourceDoc.instances?.length ?? 0) === 0 && scope.kind !== 'assembly'
                  ? t('drawing.sheet.scopeAssemblyNoInstances')
                  : translateDrawing(locale, 'sheet.scopeAssembly')}
            </SelectItem>
          </SelectContent>
        </Select></label>
        <DrawingBodyScopeControls state={bodyScope} sourceDoc={sourceDoc} settings={settings} onChange={onChange} onRefused={hint => onToast({ title: t('drawWs.ws.scopeUnchanged'), hint, detail: '' })} onChanged={onScopeChanged} />
        {onSelectConfiguration && (sourceDoc.designTable?.rows?.length ?? 0) > 1 && (() => {
          const dtRows = sourceDoc.designTable!.rows;
          const activeId = sourceDoc.designTable?.activeConfigurationId;
          const matched = activeId ? dtRows.find(r => r.rowId === activeId || r.id === activeId || r.name === activeId) : undefined;
          return (
            <label className={FIELD}>
              <span>{t('designTable.configurationsTitle')}</span>
              <Select
                value={matched?.name ?? dtRows[0]?.name ?? ''}
                onValueChange={chosen => {
                  if (chosen) {
                    onSelectConfiguration(chosen);
                    onScopeChanged();
                  }
                }}
              >
                <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('library.activePartConfigAria')} data-drawing-config-select="true">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {dtRows.map(r => (
                    <SelectItem key={r.rowId ?? r.id ?? r.name} value={r.name}>{r.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
          );
        })()}
        <label className={FIELD}><span>{translateDrawing(locale, 'sheet.size')}</span><Select value={settings.sheet} onValueChange={v => {
          const nextSettings = { ...settings, sheet: v as 'A4' };
          onChange(views ? capAndClampAutoDimensions(nextSettings, views, cutsMade ? sheetSections(cutsMade) : []).settings : nextSettings);
        }}>
          <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('drawWs.sheet.ariaSize')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="A4">{translateDrawing(locale, 'sheet.sizeA4')}</SelectItem>
            <SelectItem value="A3">{translateDrawing(locale, 'sheet.sizeA3')}</SelectItem>
          </SelectContent>
        </Select></label>
        <SheetScaleControl
          owner={settings}
          value={settings.scale}
          automatic={layout?.scale}
          onChange={scale => {
            if (views && layout) {
              const sections = sheetSections(cutsMade ?? []);
              const fitted = fitDrawingScaleChange(views, settings, layout.scale, scale, sections);
              const committed = onChange(fitted.settings);
              if (committed && fitted.autoFittedFrom !== null) {
                onToast({
                  title: t('drawing.scale.autoFitTitle', {
                    requested: scaleLabel(fitted.autoFittedFrom),
                    applied: scaleLabel(fitted.appliedScale),
                  }),
                  hint: t('drawing.scale.autoFitHint'),
                  detail: '',
                });
              }
              return committed;
            }
            return onChange(applySheetScaleChange(settings, scale));
          }}
        />
        {onDimensionTextHeightChange && (
          <>
          <label className={FIELD}>
            <span>{translateDrawing(locale, 'sheet.dimText')}</span>
            <span className="num flex items-center gap-1">
              <Input
                type="text"
                inputMode="decimal"
                className="w-20 text-right font-mono text-[11px]"
                aria-label={t('drawWs.sheet.ariaDimTextHeight')}
                aria-invalid={Boolean(dimTextError)}
                data-dim-text-height-mm
                value={dimTextDraft ?? String(dimensionTextHeightMm)}
                onFocus={e => e.currentTarget.select()}
                onChange={e => setDimTextDraft(e.target.value)}
                onBlur={e => { if (dimTextDraft !== null) commitDimTextDraft(e.target.value); }}
                onKeyDown={e => {
                  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setDimTextDraft(null); setDimTextError(null); }
                  else if (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); commitDimTextDraft(e.currentTarget.value); }
                }}
              />
              <em>mm</em>
            </span>
          </label>
          {dimTextError && (
            <div role="alert" data-sheet-dim-text-error="true" className="text-[11px] leading-snug text-destructive">
              {dimTextError}
            </div>
          )}
          </>
        )}
        <label className={FIELD}><span>{translateDrawing(locale, 'sheet.frontFrom')}</span><Select value={settings.orientation ?? 'y-'} onValueChange={v => void turnTo(v as Orientation)}>
          <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('drawWs.sheet.ariaFrontViewSide')}><SelectValue /></SelectTrigger>
          <SelectContent>
            {ORIENTATIONS.map(o => <SelectItem key={o} value={o}>{o === 'y-' ? t('drawWs.sheet.frontSideDefault') : SIDE_NAMES[o]}</SelectItem>)}
          </SelectContent>
        </Select></label>
        <label className={FIELD}><span>{translateDrawing(locale, 'sheet.projection')}</span><Select value={settings.projection} onValueChange={v => onChange({ ...settings, projection: v as 'third' })}>
          <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('drawWs.sheet.ariaProjection')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="third">{translateDrawing(locale, 'sheet.projThird')}</SelectItem>
            <SelectItem value="first">{translateDrawing(locale, 'sheet.projFirst')}</SelectItem>
          </SelectContent>
        </Select></label>
        <label className={FIELD}><span>{translateDrawing(locale, 'sheet.standard')}</span><Select value={settings.standard ?? '__unset__'} onValueChange={v => { const { standard: _s, ...rest } = settings; void _s; onChange(v === 'iso' || v === 'asme' ? { ...rest, standard: v } : rest); }}>
          <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('drawWs.sheet.ariaStandard')} title={t('drawWs.sheet.standardTitle')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="__unset__">{translateDrawing(locale, 'sheet.standardUnset')}</SelectItem>
            <SelectItem value="iso">ISO</SelectItem>
            <SelectItem value="asme">ASME</SelectItem>
          </SelectContent>
        </Select></label>
        <label className={FIELD}><span>{translateDrawing(locale, 'sheet.units')}</span><Select value={settings.units ?? 'mm'} onValueChange={v => { const { units: _u, ...rest } = settings; void _u; onChange(v === 'inch' ? { ...rest, units: 'inch' } : rest); }}>
          <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('drawWs.sheet.ariaUnits')} title={t('drawWs.sheet.unitsTitle')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="mm">mm</SelectItem>
            <SelectItem value="inch">inch</SelectItem>
          </SelectContent>
        </Select></label>
        <label className={FIELD}><span>{translateDrawing(locale, 'sheet.dualUnits')}</span><Checkbox className={TICK} aria-label={t('drawWs.sheet.ariaDualUnits')} title={t('drawWs.sheet.dualUnitsTitle')} checked={!!settings.dual} onChange={e => { const { dual: _d, ...rest } = settings; void _d; onChange(e.target.checked ? { ...rest, dual: true } : rest); }} /></label>
        <Collapsible>
          <CollapsibleTrigger className="w-full cursor-pointer rounded border-0 bg-transparent px-1 py-1 text-left text-[12px] font-medium text-[color:var(--studio-ink-secondary)] transition-colors hover:bg-muted/40 hover:text-foreground">{translateDrawing(locale, 'sheet.details')}</CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col gap-0.5 pt-1">
          {(['mm', 'inch'] as const).map(unit => <label key={unit} className={FIELD}><span>{unit === 'mm' ? t('drawWs.sheet.mmDecimals') : t('drawWs.sheet.inchDecimals')}</span><Input type="number" className="w-20 text-right" min={0} max={6} step={1} aria-label={unit === 'mm' ? t('drawWs.sheet.ariaMmDecimals') : t('drawWs.sheet.ariaInchDecimals')} placeholder={unit === 'mm' ? t('drawWs.sheet.autoPlaceholder') : '3'} value={settings.precision?.[unit] ?? ''}
            onChange={e => {
              const raw = e.target.value.trim(), n = Number(raw), { precision, ...rest } = settings, next = { ...precision };
              if (raw === '') delete next[unit]; else if (Number.isInteger(n) && n >= 0 && n <= 6) next[unit] = n; else return;
              onChange(next.mm === undefined && next.inch === undefined ? rest : { ...rest, precision: next });
            }} /></label>)}
          <label className={FIELD}><span>{t('drawWs.sheet.inchFormat')}</span><Select value={settings.inchFraction !== undefined ? String(settings.inchFraction) : '__decimal__'} onValueChange={v => {
            const { inchFraction: _f, ...rest } = settings; void _f;
            const denom = Number(v) as InchFractionDenominator;
            onChange(v === '__decimal__' ? rest : { ...rest, inchFraction: denom });
          }}>
            <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('drawWs.sheet.inchFormat')} title={t('drawWs.sheet.inchFormatTitle')}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__decimal__">{t('drawWs.sheet.decimal')}</SelectItem>
              {INCH_FRACTION_DENOMINATORS.map(d => <SelectItem key={d} value={String(d)}>1/{d}&quot;</SelectItem>)}
            </SelectContent>
          </Select></label>
          {settings.inchFraction !== undefined && <div className="empty" aria-label={t('drawWs.sheet.ariaInchFormatScope')}>{t('drawWs.sheet.inchFormatScopeText', { denom: settings.inchFraction })}</div>}
          </CollapsibleContent>
        </Collapsible>
        <label className={FIELD}><span>{translateDrawing(locale, 'sheet.hiddenLines')}</span><Checkbox className={TICK} aria-label={t('drawWs.sheet.ariaHiddenLines')} checked={settings.hidden} onChange={e => onChange({ ...settings, hidden: e.target.checked })} /></label>
        <label className={FIELD} title={t('drawing.sheet.includeOpenSheetsTip')}>
          <span>{t('drawing.sheet.includeOpenSheets')}</span>
          <Checkbox
            className={TICK}
            data-drawing-include-open-sheets="true"
            aria-label={t('drawing.sheet.includeOpenSheets')}
            checked={Boolean((settings as DrawingSettings & { includeOpenSheets?: boolean }).includeOpenSheets)}
            onChange={e => {
              const next = { ...(settings as DrawingSettings & { includeOpenSheets?: boolean }) };
              if (e.target.checked) next.includeOpenSheets = true;
              else delete next.includeOpenSheets;
              onChange(next);
            }}
          />
        </label>
        <label className={FIELD}><span>{translateDrawing(locale, 'sheet.sectionAA')}</span><Checkbox className={TICK} aria-label={translateDrawing(locale, 'sheet.sectionAA')} disabled={heldA} title={heldA ? t('drawWs.sheet.sectionHeldTitle') : undefined} checked={!!sectionA} onChange={e => {
          const rest = sectionList.filter(x => !(x.id === 'A' && x.view === 'front'));
          // By default through the middle of the part, front to back.
          const at = defaultSectionCutAt(views, bodies, 'front', settings.orientation);
          onChange(withSections(settings, e.target.checked && !heldA && at !== null && !rest.some(x => x.id === 'A') && !settings.details?.some(d => d.id === 'A') ? [{ id: 'A', view: 'front', at }, ...rest] : rest));
        }} /></label>
        {sectionA && <label className={FIELD}><span>{translateDrawing(locale, 'sheet.cutAtY')}</span><span className="num flex items-center gap-1"><Input type="text" inputMode="decimal" className="w-20 text-right" aria-label={t('drawWs.sheet.ariaSectionY')} aria-invalid={Boolean(sectionYError)} value={sectionY ?? String(sectionA.at)}
          onFocus={e => e.currentTarget.select()}
          onChange={e => setSectionY(e.target.value)}
          onBlur={() => {
            if (sectionY !== null && sectionY.trim() !== '') {
              const y = Number(sectionY);
              if (Number.isFinite(y)) {
                const check = isSectionCutWithinViewBounds(views, sectionA.view, y);
                if (!check.ok) {
                  setSectionYError(t('drawing.section.cutOutOfBounds', { at: y, min: Math.round(check.min * 100) / 100, max: Math.round(check.max * 100) / 100 }));
                  setSectionY(null);
                  return;
                }
                setSectionYError(null);
                onChange(withSections(settings, sectionList.map(x => x === sectionA ? { ...x, at: y } : x)));
              }
            }
            setSectionY(null);
          }}
          onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setSectionY(null); setSectionYError(null); } else if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} /><em>mm</em></span></label>}
        {sectionA && sectionYError && <div role="alert" data-section-y-error="true" className="text-[11px] leading-snug text-destructive">{sectionYError}</div>}
        {sectionA && <SectionKind section={sectionA} hatchPartScope={scope.kind === 'part' && !scopeRead.error} hatchDraftPending={sectionY !== null || sectionAt !== null} views={views} presentation={sectionPresentation?.[sectionA.id]} onPresentationChange={onSectionPresentationChange ? next => onSectionPresentationChange(sectionA.id, next) : undefined} onSet={next => onChange(withSections(settings, sectionList.map(x => x === sectionA ? next : x)))} />}
        {sectionA && cutA && !cutA.result.ok && <div className="empty whitespace-normal break-words leading-snug" style={{ color: 'var(--warn)' }}>{translateDrawing(locale, 'sheet.sectionAA')}: {translateDrawingSectionError(locale, cutA.result.error)}</div>}
        {/* (O148 X1: more sections, each square to the front, top or right view's depth; letters in order.) */}
        {sectionList.filter(x => x !== sectionA && !(sectionA && x.id === sectionA.id && x.view === sectionA.view)).map(x => {
          const made = cutsMade?.find(c => sameSection(c, x));
          return <div key={x.id} className="flex flex-col"><div className={FIELD} aria-label={t('drawWs.sheet.ariaSection', { id: x.id })}>
            <span>{t('drawWs.sheet.sectionLabel', { id: x.id })}</span>
            <Select value={x.view} onValueChange={val => { const view = val as SectionViewId, at = defaultSectionCutAt(views, bodies, view, settings.orientation); if (at !== null) onChange(withSections(settings, sectionList.map(y => y === x ? { ...y, view, at } : y))); }}>
              <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('drawWs.sheet.ariaSectionView', { id: x.id })}><SelectValue /></SelectTrigger>
              <SelectContent>
                {SECTION_VIEWS.map(v => <SelectItem key={v} value={v}>{translateDrawingViewLabel(locale, v)}</SelectItem>)}
              </SelectContent>
            </Select>
            <span className="num flex items-center gap-1"><Input type="text" inputMode="decimal" className="w-20 text-right" aria-label={t('drawWs.sheet.ariaSectionAt', { id: x.id })} value={sectionAt?.id === x.id ? sectionAt.text : String(x.at)}
              onFocus={e => e.currentTarget.select()}
              onChange={e => setSectionAt({ id: x.id, text: e.target.value })}
              onBlur={() => {
                if (sectionAt?.id === x.id && sectionAt.text.trim() !== '') {
                  const v = Number(sectionAt.text);
                  if (Number.isFinite(v)) {
                    const check = isSectionCutWithinViewBounds(views, x.view, v);
                    if (!check.ok) {
                      setSectionAtError({ id: x.id, message: t('drawing.section.cutOutOfBounds', { at: v, min: Math.round(check.min * 100) / 100, max: Math.round(check.max * 100) / 100 }) });
                      setSectionAt(null);
                      return;
                    }
                    setSectionAtError(prev => (prev?.id === x.id ? null : prev));
                    onChange(withSections(settings, sectionList.map(y => y === x ? { ...y, at: v } : y)));
                  }
                }
                setSectionAt(null);
              }}
              onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setSectionAt(null); setSectionAtError(prev => (prev?.id === x.id ? null : prev)); } else if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} /><em>mm</em></span>
            <Button variant="ghost" size="xs" aria-label={t('drawWs.sheet.ariaRemoveSection', { id: x.id })} title={t('drawWs.sheet.removeSectionTitle', { id: x.id })} onClick={() => onChange(withSections(settings, sectionList.filter(y => y !== x)))}><Icon name="close" small /></Button>
          </div>
            {sectionAtError?.id === x.id && <div role="alert" data-section-at-error={x.id} className="text-[11px] leading-snug text-destructive">{sectionAtError.message}</div>}
            {made && !made.result.ok && <div className="empty whitespace-normal break-words leading-snug" style={{ color: 'var(--warn)' }}>{translateDrawingSectionError(locale, made.result.error)}</div>}
            <SectionKind section={x} hatchPartScope={scope.kind === 'part' && !scopeRead.error} hatchDraftPending={sectionY !== null || sectionAt !== null} views={views} presentation={sectionPresentation?.[x.id]} onPresentationChange={onSectionPresentationChange ? next => onSectionPresentationChange(x.id, next) : undefined} onSet={next => onChange(withSections(settings, sectionList.map(y => y === x ? next : y)))} />
          </div>;
        })}
        <Button variant="outline" size="xs" className="self-start" aria-label={translateDrawing(locale, 'sheet.addSection')} disabled={!views} title={t('drawWs.sheet.addSectionTitle')} onClick={() => {
          const view: SectionViewId = sectionList.some(x => x.view === 'top') ? 'right' : 'top', at = defaultSectionCutAt(views, bodies, view, settings.orientation);
          // (A is the front's, by its checkbox above: added sections take B on.)
          if (at !== null && views) {
            const id = nextAvailableSectionId(sectionList, wholeSettings, reserved);
            const nextList = [...sectionList, { id, view, at }];
            onChange(placeSectionAvoidingDimensionOverlap(settings, views, nextList, id));
          }
        }}>{translateDrawing(locale, 'sheet.addSection')}</Button>
        {hasSheet && (
          <div className="mt-1 flex flex-col gap-0.5 border-t border-[var(--line-soft)] pt-1" data-sheet-section="sheet-metal-drawing">
            <label className={FIELD}>
              <span>{translateDrawing(locale, 'sheet.flatPatternView')}</span>
              <Checkbox
                className={TICK}
                aria-label={translateDrawing(locale, 'sheet.flatPatternView')}
                data-drawing-flat-pattern-toggle="true"
                checked={!!settings.flatPatterns?.length}
                onChange={e => {
                  const { flatPatterns: _fp, ...base } = settings;
                  void _fp;
                  onChange(
                    e.target.checked
                      ? { ...base, flatPatterns: [{ id: 'FP1', showBendLines: true, showBendNotes: true, includeBendTable: false }] }
                      : base,
                  );
                }}
              />
            </label>
            {!later && (
              <label className={FIELD}>
                <span>{translateDrawing(locale, 'sheet.bendTable')}</span>
                <Checkbox
                  className={TICK}
                  aria-label={translateDrawing(locale, 'sheet.bendTable')}
                  data-drawing-bend-table-toggle="true"
                  checked={!!settings.tables?.some(x => x.from === 'bends') || !!settings.flatPatterns?.some(fp => fp.includeBendTable === true)}
                  onChange={e => {
                    const rest = (settings.tables ?? []).filter(x => x.from !== 'bends');
                    const tables = e.target.checked ? [...rest, { id: 'bends', from: 'bends' as const }] : rest;
                    const { tables: _t, ...base } = settings;
                    void _t;
                    const syncedFlatPatterns = !e.target.checked && base.flatPatterns?.some(fp => fp.includeBendTable === true)
                      ? base.flatPatterns.map(fp => (fp.includeBendTable ? { ...fp, includeBendTable: false } : fp))
                      : base.flatPatterns;
                    onChange({
                      ...base,
                      ...(syncedFlatPatterns ? { flatPatterns: syncedFlatPatterns } : {}),
                      ...(tables.length ? { tables } : {}),
                    });
                  }}
                />
              </label>
            )}
          </div>
        )}
        <Collapsible className="mt-1 border-t border-[var(--line-soft)] pt-1" data-sheet-section="views-and-tables">
          <CollapsibleTrigger className="w-full cursor-pointer rounded border-0 bg-transparent px-1 py-1 text-left text-[12px] font-medium text-[color:var(--studio-ink-secondary)] transition-colors hover:bg-muted/40 hover:text-foreground">{t('drawing.sheet.viewsAndTablesSummary')}</CollapsibleTrigger>
          <CollapsibleContent>
          <div className="flex flex-col gap-0.5 pt-1">
            {(['right', 'iso', 'dimetric', 'trimetric'] as const).map(v => <label key={v} className={FIELD}><span>{translateDrawingViewLabel(locale, v)}</span><Checkbox className={TICK} aria-label={translateDrawingViewLabel(locale, v)} checked={settings.views ? settings.views.includes(v) : v === 'right' || v === 'iso'} onChange={e => {
              const on = new Set<SheetViewId>(settings.views ?? VIEW_IDS); if (e.target.checked) on.add(v); else on.delete(v);
              const next = { ...settings }; delete next.views;
              const isDefaultFour = on.size === VIEW_IDS.length && VIEW_IDS.every(x => on.has(x));
              onChange(isDefaultFour ? next : { ...next, views: ALL_VIEW_IDS.filter(x => on.has(x)) });
            }} /></label>)}
            <label className={FIELD}><span>{translateDrawing(locale, 'sheet.tangentEdges')}</span><Checkbox className={TICK} aria-label={translateDrawing(locale, 'sheet.tangentEdges')} checked={!!settings.tangent} onChange={e => { const rest = { ...settings }; delete rest.tangent; onChange(e.target.checked ? { ...rest, tangent: true } : rest); }} /></label>
            <label className={FIELD}><span>{translateDrawing(locale, 'sheet.centreLines')}</span><Checkbox className={TICK} aria-label={translateDrawing(locale, 'sheet.centreLines')} checked={settings.centers !== false} onChange={e => { const rest = { ...settings }; delete rest.centers; onChange(e.target.checked ? rest : { ...rest, centers: false }); }} /></label>
            {!later && hasFrame && <label className={FIELD}><span>{translateDrawing(locale, 'sheet.cutList')}</span><Checkbox className={TICK} aria-label={translateDrawing(locale, 'sheet.cutList')} checked={!!settings.tables?.some(x => x.from === 'cut-list')} onChange={e => onChange(withTable(settings, 'cut-list', e.target.checked))} /></label>}
            {/* (FRd1, O118: the frame's welds as a table, W1… with the cut list's items.) */}
            {!later && hasFrame && <label className={FIELD}><span>{translateDrawing(locale, 'sheet.weldList')}</span><Checkbox className={TICK} aria-label={translateDrawing(locale, 'sheet.weldList')} checked={!!settings.tables?.some(x => x.from === 'weld-list')} onChange={e => onChange(withTable(settings, 'weld-list', e.target.checked))} /></label>}
            {hasFrame && <label className={FIELD}><span>{translateDrawing(locale, 'sheet.weldSymbols')}</span><Checkbox className={TICK} aria-label={translateDrawing(locale, 'sheet.weldSymbols')} checked={!!settings.weldSymbols} onChange={e => { const { weldSymbols: _w, ...base } = settings; void _w; onChange(e.target.checked ? { ...base, weldSymbols: true } : base); }} /></label>}
            {!later && (kinds.size > 0 || hasBought) && <label className={FIELD}><span>{translateDrawing(locale, 'sheet.elementList')}</span><Checkbox className={TICK} aria-label={translateDrawing(locale, 'sheet.elementList')} checked={!!settings.tables?.some(x => x.from === 'elements')} onChange={e => onChange(withTable(settings, 'elements', e.target.checked))} /></label>}
            {!later && kinds.has('spring') && <label className={FIELD}><span>{translateDrawing(locale, 'sheet.springData')}</span><Checkbox className={TICK} aria-label={translateDrawing(locale, 'sheet.springData')} checked={!!settings.tables?.some(x => x.from === 'springs')} onChange={e => onChange(withTable(settings, 'springs', e.target.checked))} /></label>}
            {!later && kinds.has('oring-gland') && <label className={FIELD}><span>{translateDrawing(locale, 'sheet.glandTable')}</span><Checkbox className={TICK} aria-label={translateDrawing(locale, 'sheet.glandTable')} checked={!!settings.tables?.some(x => x.from === 'glands')} onChange={e => onChange(withTable(settings, 'glands', e.target.checked))} /></label>}
            {/* (O147 B2: the BOM as a table and its item balloons, for an assembly or a part with machine elements.) */}
            {!later && (!!doc.instances?.length || kinds.size > 0) && <label className={FIELD}><span>{translateDrawing(locale, 'sheet.bomTable')}</span><Checkbox className={TICK} aria-label={translateDrawing(locale, 'sheet.bomTable')} checked={!!settings.tables?.some(x => x.from === 'bom')} onChange={e => {
              const nextBom = e.target.checked;
              const preserved = resolveDrawingSheetLayers({
                showSectionAA: Boolean(sectionA),
                bomEnabled: Boolean(settings.tables?.some(x => x.from === 'bom')),
                dimensionIds: (settings.dimensions ?? []).map(d => d.id),
                sectionViewIds: sectionList.map(x => x.id),
              }, nextBom);
              const next = withTable(settings, 'bom', preserved.showBomTable);
              onChange({
                ...next,
                ...(settings.sections ? { sections: settings.sections.filter(x => preserved.visibleSectionIds.includes(x.id)) } : {}),
                ...(settings.dimensions ? { dimensions: settings.dimensions.filter(d => preserved.visibleDimensionIds.includes(d.id)) } : {}),
              });
            }} /></label>}
            {(!!doc.instances?.length || kinds.size > 0) && <label className={FIELD}><span>{translateDrawing(locale, 'sheet.balloons')}</span><Checkbox className={TICK} aria-label={translateDrawing(locale, 'sheet.balloons')} checked={!!settings.balloons} onChange={e => { const { balloons: _b, ...base } = settings; void _b; onChange(e.target.checked ? { ...base, balloons: true } : base); }} /></label>}
          </div>
          </CollapsibleContent>
        </Collapsible>
        <label className={FIELD}><span>{translateDrawing(locale, 'sheet.title')}</span><Input className={CONTROL} aria-label={t('drawWs.sheet.ariaTitle')} value={titleDraft ?? title} onChange={e => setTitleDraft(e.target.value)}
          onBlur={() => { if (titleDraft !== null) { const rest = { ...settings }; delete rest.title; onChange(titleDraft.trim() && titleDraft.trim() !== fileName ? { ...rest, title: titleDraft.trim() } : rest); setTitleDraft(null); } }}
          onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} /></label>
        {(() => { const print = drawingRevisionPrint(doc), stale = !!settings.revision && !!settings.revisedModel && settings.revisedModel !== print;
          const set = (rev: string) => onChange(rev ? { ...settings, revision: rev, revisedModel: print } : (({ revision: _r, revisedModel: _m, ...rest }) => rest)(settings));
          return <>
            <label className={FIELD}><span>{translateDrawing(locale, 'sheet.revision')}</span><Input className={CONTROL} aria-label={t('drawWs.sheet.ariaRevision')} value={settings.revision ?? ''} placeholder="-" maxLength={6} onChange={e => set(e.target.value.trim().toUpperCase())} />
              <Button variant="outline" size="xs" aria-label={t('drawWs.sheet.ariaNextRevision')} data-tip={t('drawWs.sheet.ariaNextRevision')} data-tip-desc={t('drawWs.sheet.nextRevisionDesc')} onClick={() => set(nextRevision(settings.revision))}>{translateDrawing(locale, 'sheet.next')}</Button></label>
            {stale && <div className="empty" style={{ color: 'var(--warn)' }} aria-label={t('drawWs.sheet.ariaRevisionStale')}>{t('drawWs.sheet.revisionStaleText', { rev: settings.revision ?? '' })}</div>}
          </>; })()}
        {!later && <FitListControls settings={settings} sourceDoc={sourceDoc} onChange={onChange} />}
        {later ? <div className="empty" aria-label={t('drawWs.sheet.ariaFirstSheetItems')}>{translateDrawing(locale, 'sheet.laterNotice')}</div> : <DrawingMetadata settings={settings} wholeSettings={wholeSettings} massGrams={resolveDrawingScopeMassGrams(scope, bodies, doc, bom)} defaultMaterial={resolveDrawingEffectiveMaterialLabel(doc, bodies, locale)} onChange={onChange} onRefused={hint => onToast({ title: t('drawWs.sheet.metadataUnchanged'), hint, detail: '' })} />}
        {layout && !layout.fits && <div className="empty" style={{ color: 'var(--warn)' }}>{t('drawWs.sheet.viewsDoNotFit', { scale: scaleLabel(layout.scale) })}</div>}
        <Collapsible className="mt-2 border-t border-[var(--line-soft)] pt-2" data-sheet-section="surface-roughness">
          <CollapsibleTrigger className="muted w-full cursor-pointer rounded border-0 bg-transparent px-1 py-1 text-left text-xs font-medium transition-colors hover:bg-muted/40 hover:text-foreground">{t('surfaceRoughness.heading')}</CollapsibleTrigger>
          <CollapsibleContent>
          <div className="mt-1 flex flex-col gap-1" role="group" aria-label={t('surfaceRoughness.heading')}>
          <label className={FIELD}>
            <span>{t('surfaceRoughness.targetRef')}</span>
            <Input
              className={CONTROL}
              aria-label={t('surfaceRoughness.targetRef')}
              placeholder={t('surfaceRoughness.targetPlaceholder')}
              value={srTarget}
              onChange={e => setSrTarget(e.target.value)}
            />
          </label>
          <label className={FIELD}>
            <span>{t('surfaceRoughness.metric')}</span>
            <Select value={srMetric} onValueChange={v => setSrMetric(v as SurfaceRoughnessMetric)}>
              <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('surfaceRoughness.metric')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="Ra">Ra</SelectItem>
                <SelectItem value="Rz">Rz</SelectItem>
              </SelectContent>
            </Select>
          </label>
          <label className={FIELD}>
            <span>{t('surfaceRoughness.valueUm')}</span>
            <Select value={srValue} onValueChange={v => setSrValue(v)}>
              <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('surfaceRoughness.valueUm')}><SelectValue /></SelectTrigger>
              <SelectContent>
                {STANDARD_RA_VALUES_UM.map(v => (
                  <SelectItem key={v} value={String(v)}>{v} µm</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className={FIELD}>
            <span>{t('surfaceRoughness.process')}</span>
            <Select value={srProcess} onValueChange={v => setSrProcess(v as SurfaceRoughnessProcess)}>
              <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={t('surfaceRoughness.process')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="machined">{t('surfaceRoughness.process.machined')}</SelectItem>
                <SelectItem value="ground">{t('surfaceRoughness.process.ground')}</SelectItem>
                <SelectItem value="cast">{t('surfaceRoughness.process.cast')}</SelectItem>
                <SelectItem value="unspecified">{t('surfaceRoughness.process.unspecified')}</SelectItem>
              </SelectContent>
            </Select>
          </label>
          <label className={FIELD}>
            <span>{t('surfaceRoughness.setupId')}</span>
            <Input
              className={CONTROL}
              aria-label={t('surfaceRoughness.setupId')}
              placeholder={t('surfaceRoughness.setupPlaceholder')}
              value={srSetup}
              onChange={e => setSrSetup(e.target.value)}
            />
          </label>
          <Button variant="outline" size="xs" className="self-start" onClick={handleAddRoughnessCallout}>
            {t('surfaceRoughness.add')}
          </Button>
          {srError && <div role="status" className="text-[11px] text-destructive">{srError}</div>}
          {visibleRoughnessCallouts.length === 0 ? (
            <div className="empty">{t('surfaceRoughness.empty')}</div>
          ) : (
            <div className="flex flex-col gap-1">
              {visibleRoughnessCallouts.map(callout => (
                <div key={callout.id} className="flex items-center justify-between gap-1 text-[11px]">
                  <span className="truncate font-mono">{callout.targetRef} · {formatSurfaceRoughnessLabel(callout, locale)}</span>
                  <Button
                    variant="ghost"
                    size="xs"
                    aria-label={t('surfaceRoughness.remove')}
                    onClick={() => updateSrCallouts(srCallouts.filter(c => c.id !== callout.id))}
                  >
                    <Icon name="close" small />
                  </Button>
                </div>
              ))}
            </div>
          )}
          </div>
          </CollapsibleContent>
        </Collapsible>
  </>;
}
