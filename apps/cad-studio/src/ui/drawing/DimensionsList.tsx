// The drawing's DIMENSIONS (O16: split from DrawingWorkspace, on shadcn's components): each with its value, kind and view; Auto-dimension.
import { useId } from 'react';
import { dimensionLine } from '@barocss/cad-model/drawing';
import { MAX_PRECISION, presetFor } from '@barocss/cad-model/drawing';
import { dimensionDecimalsAvailable, isDetailRef, isPictorialView, isViewId, type CircleSeparationMode, type LinearArrowSide, type LinearExtensionJog, type DrawingSettings } from '@barocss/cad-model/drawing';
import type { CrossingBreakCandidate } from '@barocss/cad-model/drawing/crossingBreak';
import type { useDrawingSheet } from '../useDrawingSheet';
import { Icon } from '../atoms';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { useStudioLocale, useStudioT } from '../../i18n/StudioLocaleContext';
import { translateDrawingViewLabel } from '../../i18n/drawingPanelsI18n';

type Sheet = ReturnType<typeof useDrawingSheet>;

export interface DimensionsListProps {
  sheet: Sheet['sheet'];
  views: Sheet['views'];
  layout: Sheet['layout'];
  scope: Sheet['scope'];
  settings: DrawingSettings;
  selected: string | null;
  decimalsReady?: boolean;
  onDecimals?(id: string, value: number | undefined): void;
  templateReady?: boolean;
  onTemplate?(id: string, value: string | undefined): void;
  extensionReady?: boolean;
  arrowReady?: boolean;
  onArrow?(id: string, side: 'a' | 'b', placement: LinearArrowSide | 'auto'): void;
  crossingBreakReady?: boolean;
  crossingBreakCandidates?: readonly CrossingBreakCandidate[];
  onCrossingBreak?(id: string, overId: string | null, gap?: number): void;
  extensionJogReady?: boolean;
  onExtensionJog?(id: string, jog: LinearExtensionJog | null): void;
  onExtension?(id: string, side: 'a' | 'b' | undefined): void;
  onExtensionPreview?(side: 'a' | 'b' | null): void;
  foreshortenMovingId?: string | null;
  onForeshorten?(id: string): void;
  onForeshortenMove?(id: string): void;
  onForeshortenRemove?(id: string): void;
  occurrenceReasons: ReadonlyMap<string, string>;
  onReattach(id: string): void;
  onReselectChamfer?(id: string): void;
  onReselectRadialThickness?(id: string): void;
  onReselectCylinderDiameter?(id: string): void;
  onReselectCircleSeparation?(id: string): void;
  onCircleSeparationMode?(id: string, mode: CircleSeparationMode): void;
  onSelect(id: string): void;
  remove(id: string): void;
  autoDimension(): Promise<void>;
}

export function DimensionsList({
  sheet, views, layout, scope, settings, occurrenceReasons, onReattach, onReselectChamfer, onReselectRadialThickness, onReselectCylinderDiameter, onReselectCircleSeparation, onCircleSeparationMode, selected, onSelect, remove, autoDimension,
  decimalsReady = false, onDecimals, templateReady = true, onTemplate, extensionReady = false, arrowReady = false, onArrow, crossingBreakReady = false, crossingBreakCandidates = [], onCrossingBreak,
  extensionJogReady = false, onExtensionJog, onExtension, onExtensionPreview,
  foreshortenMovingId = null, onForeshorten, onForeshortenMove, onForeshortenRemove,
}: DimensionsListProps) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const unavailableReason = useId();
  const localizeDimKind = (dim: NonNullable<Sheet['sheet']>['dimensions'][number]['dim']) => {
    if (dim.kind === 'linear') {
      const k = dim.orient === 'horizontal' ? 'drawing.dim.orient.horizontal' : dim.orient === 'vertical' ? 'drawing.dim.orient.vertical' : 'drawing.dim.orient.aligned';
      return t(k);
    }
    const kindKeyMap: Readonly<Record<string, Parameters<typeof t>[0]>> = {
      diameter: 'drawing.dim.kind.diameter',
      radius: 'drawing.dim.kind.radius',
      angle: 'drawing.dim.kind.angle',
      'reflex-angle': 'drawing.dim.kind.reflex-angle',
      'arc-length': 'drawing.dim.kind.arc-length',
      chamfer: 'drawing.dim.kind.chamfer',
      'radial-thickness': 'drawing.dim.kind.radial-thickness',
      'cylinder-diameter': 'drawing.dim.kind.cylinder-diameter',
      'circle-separation': 'drawing.dim.kind.circle-separation',
      com: 'drawing.dim.kind.com',
    };
    const key = kindKeyMap[dim.kind];
    return key ? t(key) : dim.kind;
  };
  const localizeDimView = (view: string) => {
    if (view.startsWith('section:')) return t('drawWs.caption.section', { id: view.slice('section:'.length) });
    if (view.startsWith('detail:')) return t('drawWs.caption.detail', { id: view.slice('detail:'.length) });
    if (view === 'front' || view === 'top' || view === 'right' || view === 'iso' || view === 'dimetric' || view === 'trimetric') {
      return translateDrawingViewLabel(locale, view);
    }
    return view;
  };
  const assembly = scope.kind === 'assembly';
  const lost = sheet?.dimensions.filter(r => !r.ok) ?? [];
  return <>
        <div className="card-title" style={{ marginTop: 8 }}>{t('drawDims.heading')} <span className="muted">{settings.dimensions.length}</span>
          <Button variant="outline" size="sm" disabled={!views || !layout} aria-disabled={assembly || undefined} aria-describedby={assembly ? unavailableReason : undefined} className={assembly ? 'opacity-50' : undefined} onClick={e => { e.currentTarget.blur(); if (!assembly) void autoDimension(); }} aria-label={t('drawDims.autoAria')} data-tip={t('drawDims.autoAria')} data-tip-desc={t('drawDims.autoDesc')}>{t('drawDims.autoBtn')}</Button></div>
        {assembly && <div id={unavailableReason} className="empty">{t('drawDims.assemblyNotice')}</div>}
        <div className="dw-dims">
          {sheet?.dimensions.map(r => <div key={r.dim.id} className={'dw-dim' + (selected === r.dim.id ? ' sel' : '') + (r.ok ? '' : ' lost')} title={r.ok ? undefined : occurrenceReasons.get(r.dim.id) ?? r.reason} style={{ flexWrap: 'wrap' }}
            >
            <button type="button" className="dw-annotation-select" aria-label={t('drawDims.selectAria', { id: r.dim.id })} aria-pressed={selected === r.dim.id}
              onPointerDown={event => {
                // Defer focus/blur until click: tolerance blur can reflow this list
                // between pointerdown and pointerup and otherwise lose the target.
                if (event.button === 0) event.preventDefault();
              }} onClick={event => {
                // Commit the old field before selecting the new dimension. Keyboard
                // activation follows the same path; a cancelled pointer never selects.
                event.currentTarget.focus();
                onSelect(r.dim.id);
              }}>
              <b>{r.ok ? dimensionLine(r, presetFor(settings)) : t('drawDims.lost')}</b>{' '}<span>{localizeDimKind(r.dim)} · {localizeDimView(r.dim.view)}</span>
            </button>
            {selected === r.dim.id && !assembly && onTemplate && (
              <label className="small" style={{ flexBasis: '100%', order: 2, display: 'flex', alignItems: 'center', gap: 6 }}>
                {t('drawDims.textTemplate')}
                <input
                  type="text"
                  aria-label={t('drawDims.textTemplateAria', { id: r.dim.id })}
                  defaultValue={r.dim.template ?? ''}
                  key={`${r.dim.id}:tmpl:${r.dim.template ?? ''}`}
                  placeholder="{value} TYP."
                  disabled={!templateReady}
                  style={{ minWidth: 96, maxWidth: 160, fontSize: 11, padding: '2px 6px' }}
                  onBlur={e => {
                    const next = e.currentTarget.value.trim() || undefined;
                    if (next !== (r.dim.template ?? undefined)) onTemplate(r.dim.id, next);
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                  }}
                />
              </label>
            )}
            {selected === r.dim.id && dimensionDecimalsAvailable(r.dim, settings) && !assembly && onDecimals &&
              <label className="small" style={{ flexBasis: '100%', order: 2 }}>
                {t('drawDims.decimalPlaces')}
                <Select value={r.dim.displayDecimals !== undefined ? String(r.dim.displayDecimals) : '__default__'} disabled={!r.ok || !decimalsReady}
                  onValueChange={next => {
                    onDecimals(r.dim.id, next === '__default__' ? undefined : Number(next));
                  }}>
                  <SelectTrigger size="sm" className="min-w-[96px]" aria-label={t('drawDims.decimalPlaces')}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__default__">{t('drawDims.sheetDefault')}</SelectItem>
                    {Array.from({ length: MAX_PRECISION + 1 }, (_, n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}
                  </SelectContent>
                </Select>
              </label>}
            {selected === r.dim.id && r.dim.kind === 'linear' && !r.dim.auto && ['front', 'top', 'right'].includes(r.dim.view) && scope.kind === 'part' && onExtension && <div role="group" aria-label={t('drawDims.extLinesAria', { id: r.dim.id })} style={{ flexBasis: '100%', order: 2, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              <span className="small" style={{ flexBasis: '100%' }}>{t('drawDims.extEndpointsHint')}</span>
              {([undefined, 'a', 'b'] as const).map(side => <Button key={side ?? 'both'} variant="ghost" size="xs"
                aria-label={side ? t('drawDims.hideExtAria', { side: side.toUpperCase() }) : t('drawDims.showBothExtAria')} aria-pressed={r.dim.kind === 'linear' && r.dim.hideExtension === side}
                disabled={!r.ok || !extensionReady} onClick={() => onExtension(r.dim.id, side)}
                onMouseEnter={() => onExtensionPreview?.(side ?? null)} onMouseLeave={() => onExtensionPreview?.(null)}
                onFocus={() => onExtensionPreview?.(side ?? null)} onBlur={() => onExtensionPreview?.(null)}>{side ? t('drawDims.hideExtBtn', { side: side.toUpperCase() }) : t('drawDims.bothBtn')}</Button>)}
              {!r.ok && <span role="status" className="small">{t('drawDims.extUnresolved')}</span>}
            </div>}
            {selected === r.dim.id && r.dim.kind === 'linear' && !r.dim.auto && ['front', 'top', 'right'].includes(r.dim.view) && !assembly && onArrow && <div role="group" aria-label={t('drawDims.arrowGroupAria', { id: r.dim.id })} style={{ flexBasis: '100%', order: 2, display: 'flex', gap: 8 }}>
              {(['a', 'b'] as const).map(side => <label key={side} className="small">
                {t('drawDims.arrowLabel', { side: side.toUpperCase() })}
                <Select value={r.dim.kind === 'linear' ? r.dim.arrowPlacement?.[side] ?? 'auto' : 'auto'}
                  disabled={!r.ok || !arrowReady} onValueChange={value => {
                    if (value === 'auto' || value === 'inside' || value === 'outside') onArrow(r.dim.id, side, value);
                  }}>
                  <SelectTrigger size="sm" className="min-w-[84px]" aria-label={t('drawDims.arrowAria', { side: side.toUpperCase() })}
                    onMouseEnter={() => onExtensionPreview?.(side)} onMouseLeave={() => onExtensionPreview?.(null)}
                    onFocus={() => onExtensionPreview?.(side)} onBlur={() => onExtensionPreview?.(null)}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">{t('drawDims.arrowAuto')}</SelectItem>
                    <SelectItem value="inside">{t('drawDims.arrowInside')}</SelectItem>
                    <SelectItem value="outside">{t('drawDims.arrowOutside')}</SelectItem>
                  </SelectContent>
                </Select>
              </label>)}
              {!r.ok && r.dim.arrowPlacement && <span role="status" className="small">{t('drawDims.arrowUnresolved')}</span>}
            </div>}
            {selected === r.dim.id && r.dim.kind === 'linear' && !r.dim.auto && ['front', 'top', 'right'].includes(r.dim.view) && !assembly && onCrossingBreak && (crossingBreakCandidates.length > 0 || !!r.dim.crossingBreak) && (() => {
              const savedBreak = r.dim.crossingBreak;
              const status = sheet?.crossingBreaks?.find(cb => cb.dimId === r.dim.id);
              const candidateIds = new Set(crossingBreakCandidates.map(c => c.id));
              const dimText = (id: string) => {
                const found = sheet?.dimensions.find(x => x.dim.id === id);
                return found?.ok ? `${id} (${dimensionLine(found, presetFor(settings))})` : id;
              };
              return <div role="group" aria-label={t('drawDims.crossBreakGroupAria', { id: r.dim.id })} style={{ flexBasis: '100%', order: 2, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                <label className="small">
                  {t('drawDims.crossBreakLabel')}
                  <Select value={savedBreak?.over || '__none__'}
                    disabled={!r.ok || !crossingBreakReady} onValueChange={next => {
                      onCrossingBreak(r.dim.id, next === '__none__' ? null : next);
                    }}>
                    <SelectTrigger size="sm" className="min-w-[96px]" aria-label={t('drawDims.crossBreakTargetAria')}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">{t('drawDims.none')}</SelectItem>
                      {crossingBreakCandidates.map(c => <SelectItem key={c.id} value={c.id}>{dimText(c.id)}{c.conflict ? t('drawDims.breaksOverThis') : ''}</SelectItem>)}
                      {savedBreak && !candidateIds.has(savedBreak.over) && <SelectItem value={savedBreak.over}>{savedBreak.over}{t('drawDims.inactive')}</SelectItem>}
                    </SelectContent>
                  </Select>
                </label>
                {savedBreak && <label className="small">
                  {t('drawDims.gapLabel')}
                  <Select value={String(savedBreak.gap)}
                    disabled={!r.ok || !crossingBreakReady} onValueChange={next => {
                      const parsed = Number(next);
                      if (Number.isFinite(parsed)) onCrossingBreak(r.dim.id, savedBreak.over, parsed);
                    }}>
                    <SelectTrigger size="sm" className="min-w-[72px]" aria-label={t('drawDims.gapAria')}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {[2, 3, 4, 5].map(mm => <SelectItem key={mm} value={String(mm)}>{mm} mm</SelectItem>)}
                      {![2, 3, 4, 5].includes(savedBreak.gap) && <SelectItem value={String(savedBreak.gap)}>{savedBreak.gap} mm</SelectItem>}
                    </SelectContent>
                  </Select>
                </label>}
                {savedBreak && <Button variant="ghost" size="xs" aria-label={t('drawDims.removeCrossBreakAria', { id: r.dim.id })} disabled={!crossingBreakReady} onClick={() => onCrossingBreak(r.dim.id, null)}>{t('drawDims.clear')}</Button>}
                {status && status.status !== 'applied' && status.reason && <span role="status" className="small" style={{ flexBasis: '100%' }}>{status.reason}</span>}
              </div>;
            })()}
            {selected === r.dim.id && r.dim.kind === 'linear' && !r.dim.auto && ['front', 'top', 'right'].includes(r.dim.view) && !assembly && onExtensionJog && (() => {
              const savedJog = r.dim.extensionJog;
              const hiddenSide = r.dim.hideExtension;
              const presets = [-8, -6, -4, -2, 2, 4, 6, 8];
              const offsetChoices = savedJog && !presets.includes(savedJog.offset) ? [...presets, savedJog.offset].sort((a, b) => a - b) : presets;
              return <div role="group" aria-label={t('drawDims.extJogGroupAria', { id: r.dim.id })} style={{ flexBasis: '100%', order: 2, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                <label className="small">
                  {t('drawDims.extJogLabel')}
                  <Select value={savedJog?.side || '__none__'}
                    disabled={!r.ok || !extensionJogReady}
                    onValueChange={next => {
                      if (next === 'a' || next === 'b') onExtensionJog(r.dim.id, { side: next, offset: savedJog?.offset ?? -4, ...(savedJog?.at !== undefined ? { at: savedJog.at } : {}) });
                      else onExtensionJog(r.dim.id, null);
                    }}>
                    <SelectTrigger size="sm" className="min-w-[82px]" aria-label={t('drawDims.extJogSideAria')}
                      onMouseEnter={() => onExtensionPreview?.(savedJog?.side ?? null)}
                      onMouseLeave={() => onExtensionPreview?.(null)}
                      onFocus={() => onExtensionPreview?.(savedJog?.side ?? null)}
                      onBlur={() => onExtensionPreview?.(null)}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">{t('drawDims.none')}</SelectItem>
                      <SelectItem value="a" disabled={hiddenSide === 'a'}>A{hiddenSide === 'a' ? t('drawDims.hiddenSuffix') : ''}</SelectItem>
                      <SelectItem value="b" disabled={hiddenSide === 'b'}>B{hiddenSide === 'b' ? t('drawDims.hiddenSuffix') : ''}</SelectItem>
                    </SelectContent>
                  </Select>
                </label>
                {savedJog && <label className="small">
                  {t('drawDims.offsetLabel')}
                  <Select value={String(savedJog.offset)}
                    disabled={!r.ok || !extensionJogReady || hiddenSide === savedJog.side}
                    onValueChange={next => {
                      const parsed = Number(next);
                      if (Number.isFinite(parsed)) onExtensionJog(r.dim.id, { side: savedJog.side, offset: parsed, ...(savedJog.at !== undefined ? { at: savedJog.at } : {}) });
                    }}>
                    <SelectTrigger size="sm" className="min-w-[76px]" aria-label={t('drawDims.offsetAria')}
                      onMouseEnter={() => onExtensionPreview?.(savedJog.side)}
                      onMouseLeave={() => onExtensionPreview?.(null)}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {offsetChoices.map(mm => <SelectItem key={mm} value={String(mm)}>{mm > 0 ? `+${mm}` : String(mm)} mm</SelectItem>)}
                    </SelectContent>
                  </Select>
                </label>}
                {savedJog && <Button variant="ghost" size="xs" aria-label={t('drawDims.removeExtJogAria', { id: r.dim.id })} disabled={!extensionJogReady} onClick={() => onExtensionJog(r.dim.id, null)}>{t('drawDims.clear')}</Button>}
                {savedJog && hiddenSide === savedJog.side && <span role="status" className="small" style={{ flexBasis: '100%' }}>{t('drawDims.extHiddenRetained', { side: savedJog.side.toUpperCase() })}</span>}
                {!r.ok && savedJog && <span role="status" className="small" style={{ flexBasis: '100%' }}>{t('drawDims.extJogUnresolved')}</span>}
              </div>;
            })()}
            {selected === r.dim.id && r.dim.kind === 'radius' && !r.dim.auto && ['front', 'top', 'right'].includes(r.dim.view) && scope.kind === 'part' && onForeshorten && <div role="group" aria-label={t('drawDims.foreshortenGroupAria', { id: r.dim.id })} style={{ flexBasis: '100%', order: 2, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {!r.dim.foreshorten ? (
                <Button variant="ghost" size="xs" aria-label={t('drawDims.foreshortenAria', { id: r.dim.id })} disabled={!r.ok || !extensionReady} onClick={() => onForeshorten(r.dim.id)}>{t('drawDims.foreshortenBtn')}</Button>
              ) : <>
                <Button variant="ghost" size="xs" aria-label={t('drawDims.moveOriginAria', { id: r.dim.id })} aria-pressed={foreshortenMovingId === r.dim.id} disabled={!r.ok || !extensionReady} onClick={() => onForeshortenMove?.(r.dim.id)}>{t('drawDims.moveOriginBtn')}</Button>
                <Button variant="ghost" size="xs" aria-label={t('drawDims.removeForeshortenAria', { id: r.dim.id })} disabled={!r.ok || !extensionReady} onClick={() => onForeshortenRemove?.(r.dim.id)}>{t('drawDims.removeForeshortenBtn')}</Button>
              </>}
              {!r.ok && r.dim.foreshorten && <span role="status" className="small">{t('drawDims.foreshortenUnresolved')}</span>}
            </div>}
            {!r.ok && r.dim.kind === 'diameter' && ((!isPictorialView(r.dim.view) && isViewId(r.dim.view) && occurrenceReasons.has(r.dim.id))
              || (scope.kind === 'part' && isDetailRef(r.dim.view) && sheet?.details?.some(d => `detail:${d.id}` === r.dim.view)))
              && <Button variant="ghost" size="xs" aria-label={t('drawDims.reattachDiamAria', { id: r.dim.id })} onClick={() => onReattach(r.dim.id)}>{t('drawDims.reattachBtn')}</Button>}
            {!r.ok && r.dim.kind === 'chamfer' && scope.kind === 'part' && isViewId(r.dim.view) && !isPictorialView(r.dim.view) && onReselectChamfer
              && <Button variant="ghost" size="xs" aria-label={t('drawDims.reselectChamferAria', { id: r.dim.id })} onClick={() => onReselectChamfer(r.dim.id)}>{t('drawDims.reselectBtn')}</Button>}
            {!r.ok && r.dim.kind === 'radial-thickness' && scope.kind === 'part' && isViewId(r.dim.view) && !isPictorialView(r.dim.view) && onReselectRadialThickness
              && <Button variant="ghost" size="xs" aria-label={t('drawDims.reselectWallAria', { id: r.dim.id })} onClick={() => onReselectRadialThickness(r.dim.id)}>{t('drawDims.reselectBtn')}</Button>}
            {selected === r.dim.id && r.dim.kind === 'circle-separation' && !r.dim.auto && ['front', 'top', 'right'].includes(r.dim.view) && scope.kind === 'part' && onCircleSeparationMode && <div role="group" aria-label={t('drawDims.circleSepGroupAria', { id: r.dim.id })} style={{ flexBasis: '100%', order: 2, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              <span className="small">{t('drawDims.gapModeLabel')}</span>
              {(['min', 'max'] as const).map(mode => {
                const modeLabel = mode === 'min' ? t('drawDims.min') : t('drawDims.max');
                return <Button key={mode} variant="ghost" size="xs"
                  aria-label={t('drawDims.setGapModeAria', { mode: modeLabel, id: r.dim.id })}
                  aria-pressed={r.dim.kind === 'circle-separation' && r.dim.mode === mode}
                  disabled={!r.ok || !extensionReady}
                  onClick={() => onCircleSeparationMode(r.dim.id, mode)}>{modeLabel}</Button>;
              })}
            </div>}
            {!r.ok && r.dim.kind === 'cylinder-diameter' && scope.kind === 'part' && isViewId(r.dim.view) && !isPictorialView(r.dim.view) && onReselectCylinderDiameter
              && <Button variant="ghost" size="xs" aria-label={t('drawDims.reselectSideDiamAria', { id: r.dim.id })} onClick={() => onReselectCylinderDiameter(r.dim.id)}>{t('drawDims.reselectBtn')}</Button>}
            {!r.ok && r.dim.kind === 'circle-separation' && scope.kind === 'part' && isViewId(r.dim.view) && !isPictorialView(r.dim.view) && onReselectCircleSeparation
              && <Button variant="ghost" size="xs" aria-label={t('drawDims.reselectCircleGapAria', { id: r.dim.id })} onClick={() => onReselectCircleSeparation(r.dim.id)}>{t('drawDims.reselectBtn')}</Button>}
            <Button variant="ghost" size="xs" aria-label={t('drawDims.removeDimAria', { label: r.ok ? r.text : r.dim.id })} onClick={e => { e.stopPropagation(); remove(r.dim.id); }}><Icon name="close" small /></Button>
          </div>)}
          {lost.length > 0 && <div className="empty" style={{ color: 'var(--warn)' }}>{lost.length === 1 ? t('drawDims.lostOne') : t('drawDims.lostMany', { count: lost.length })}</div>}
        </div>
  </>;
}
