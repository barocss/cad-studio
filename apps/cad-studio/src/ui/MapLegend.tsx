// An analysis map's legend (G6): one small element — its title and unit, the map's colours as a bar across its range with
// the thresholds marked, the colour past it, and the value under the pointer. Drawn by the DOM when the map or the value
// changes, not per frame.
import { memo } from 'react';
import type { MapSourceScope } from '../viewport/mapSourceScope';
import type { ScalarMap } from '../viewport/scalarMaps';
import { createValueStore, useStoreValue, type ValueStore } from '../state/valueStore';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { Button } from '@/components/ui/button';

const NO_MAP_HOVER = createValueStore<number | null>(null);

/** The thresholds with room for a label: none within 28 % of the bar's ends or of a label before it (their marks stay, with a title). */
function labelled(map: ScalarMap, lo: number, span: number): ScalarMap['thresholds'] {
  const out: ScalarMap['thresholds'] = [];
  for (const t of [...map.thresholds].sort((a, b) => a.value - b.value)) {
    const f = (t.value - lo) / span;
    if (f < 0.28 || f > 0.72 || out.some(o => Math.abs((o.value - lo) / span - f) < 0.28)) continue;
    out.push(t);
  }
  return out;
}
/** Formats scalar map legend values consistently with FEA KPI cards (#1812, #2055). */
export function formatMapLegendValue(v: number, unit?: string): string {
  const abs = Math.abs(v);
  if (unit === 'mm') {
    if (abs >= 100) return v.toFixed(0);
    if (abs >= 10) return v.toFixed(1);
    if (abs === 0) return '0.000';
    if (abs < 0.00001) return v.toExponential(2);
    if (abs < 0.001) return v.toFixed(5);
    if (abs < 0.01) return v.toFixed(4);
    return v.toFixed(3);
  }
  if (unit === 'MPa') {
    if (abs >= 10000) return v.toExponential(1);
    if (abs >= 10) return v.toFixed(1);
    return v.toFixed(2);
  }
  return abs >= 100 ? v.toFixed(0) : abs >= 10 ? v.toFixed(1) : v.toFixed(2);
}

/** Formats displacement magnitudes in mm with micro-meter suffix for non-zero sub-micron/sub-0.001 mm values (#2055). */
export function formatDisplacementReadoutMm(v: number): { readonly mm: string; readonly um: string | null } {
  const abs = Math.abs(v);
  if (abs >= 1000) return { mm: `${v.toExponential(1)} mm`, um: null };
  if (abs > 0 && abs < 0.001) {
    const mmNum = abs < 0.00001 ? v.toExponential(2) : v.toFixed(5);
    const umNum = (v * 1000).toFixed(abs * 1000 < 0.1 ? 3 : 2);
    return { mm: `${mmNum} mm`, um: `${umNum} µm` };
  }
  if (abs >= 0.001 && abs < 0.01) {
    return { mm: `${v.toFixed(4)} mm`, um: null };
  }
  return { mm: `${v.toFixed(3)} mm`, um: null };
}

const FEA_LEGEND_MATERIAL_KEYS: Readonly<Record<string, 'simulate.mat.aluminum6061' | 'simulate.mat.steelA36' | 'simulate.mat.stainless304' | 'simulate.mat.titaniumTi6Al4V' | 'simulate.mat.abs'>> = Object.freeze({
  'aluminum 6061-t6': 'simulate.mat.aluminum6061',
  'al 6061-t6': 'simulate.mat.aluminum6061',
  'structural steel a36': 'simulate.mat.steelA36',
  'steel a36': 'simulate.mat.steelA36',
  'stainless steel 304': 'simulate.mat.stainless304',
  'titanium ti-6al-4v': 'simulate.mat.titaniumTi6Al4V',
  'abs thermoplastic': 'simulate.mat.abs',
  'abs polymer': 'simulate.mat.abs',
});

function localizeLegendMaterial(raw: string, t: ReturnType<typeof useStudioT>): string {
  const key = FEA_LEGEND_MATERIAL_KEYS[raw.trim().toLowerCase()];
  return key ? t(key) : raw;
}

function localizeThresholdLabel(raw: string, t: ReturnType<typeof useStudioT>): string {
  const trimmed = raw.trim();
  if (/^yield$/i.test(trimmed)) return t('simulate.kpi.yieldSub', { mpa: '' }).replace(/\s*MPa\s*$/i, '').trim();
  const yieldEq = /^yield\s*=\s*([0-9.]+)\s*mpa$/i.exec(trimmed);
  if (yieldEq) return t('simulate.kpi.yieldSub', { mpa: yieldEq[1]! });
  return raw;
}

const MAP_LEGEND_SAFE_STYLE = {
  maxWidth: 'min(236px, calc(100vw - 380px))',
  marginBottom: 44,
  zIndex: 18,
} as const;

function localizeLegendTitle(rawTitle: string, t: ReturnType<typeof useStudioT>): string {
  if (rawTitle === 'Safety Factor (Yield / Von Mises)') {
    return t('simulate.legend.safetyFactor');
  }
  if (rawTitle === 'Total Displacement Magnitude') {
    return t('simulate.legend.displacement');
  }
  if (rawTitle.startsWith('Von Mises Stress · ')) {
    const mat = rawTitle.slice('Von Mises Stress · '.length);
    return t('simulate.legend.vonMisesWithMaterial', { material: localizeLegendMaterial(mat, t) });
  }
  if (rawTitle === 'Von Mises Stress') {
    return t('simulate.legend.vonMises');
  }
  return rawTitle;
}

export const MapLegend = memo(function MapLegend({ map, hover, hoverStore, scope = 'Body mesh', note }: { map: ScalarMap; hover: number | null; hoverStore?: ValueStore<number | null>; scope?: MapSourceScope; note?: string | null }) {
  const t = useStudioT();
  const liveHover = useStoreValue(hoverStore ?? NO_MAP_HOVER, !!hoverStore);
  const shownHover = hoverStore ? liveHover : hover;
  const [lo, hi] = map.range, span = Math.max(1e-12, hi - lo), at = (v: number) => `${(((v - lo) / span) * 100).toFixed(2)}%`;
  const gradient = `linear-gradient(to right, ${map.legend.stops.map(([v, c]) => `${c} ${at(v)}`).join(', ')})`;
  const displayTitle = localizeLegendTitle(map.legend.title, t);
  const displayScope = scope === 'Body mesh' ? t('simulate.legend.scopeBodyMesh') : scope;
  const fmt = (v: number) => formatMapLegendValue(v, map.unit);
  const hiLabel = map.unit === 'SF' && map.above ? `≥ ${fmt(hi)} ${map.unit}` : `${fmt(hi)} ${map.unit}`;
  return (
    <div className="card map-legend" data-map-legend="true" style={MAP_LEGEND_SAFE_STYLE} role="group" aria-label={t('simulate.legend.ariaLabel')}>
      <div className="map-legend-head"><span>{displayTitle}<span className="muted small block" aria-label="Map source scope">{displayScope}</span></span><span className="mono" aria-label="Map value">{shownHover === null ? '—' : `${fmt(shownHover)} ${map.unit}`}</span></div>
      <div className="map-legend-bar">
        <div className="map-legend-ramp" style={{ background: gradient }} />
        {map.above && <div className="map-legend-past" style={{ background: map.above }} title="past the range" />}
        {map.thresholds.map(th => <div key={th.label} className="map-legend-mark" style={{ left: at(th.value) }} title={`${localizeThresholdLabel(th.label, t)}: ${fmt(th.value)} ${map.unit}`} />)}
      </div>
      <div className="map-legend-scale mono"><span>{fmt(lo)}</span>{labelled(map, lo, span).map(th => <span key={th.label} style={{ left: at(th.value) }}>{fmt(th.value)}</span>)}<span>{hiLabel}</span></div>
      {note && <div className="muted small" aria-label="Map unmeasured note">{note}</div>}
    </div>
  );
});

/** Legend state shown when Wall Thickness cannot be measured for the active bodies (e.g. open SubD/surface sheets). */
export function ThicknessUnavailableLegend({ scope = 'Body mesh', reason }: { scope?: MapSourceScope; reason: string }) {
  const t = useStudioT();
  const displayScope = scope === 'Body mesh' ? t('simulate.legend.scopeBodyMesh') : scope;
  return (
    <div className="card map-legend" data-map-legend="true" style={MAP_LEGEND_SAFE_STYLE} role="group" aria-label={t('mfg.mould.legend.mapLegendAria')}>
      <div className="map-legend-head">
        <span>{t('mfg.mould.legend.wallThicknessTitle')}<span className="muted small block" aria-label="Map source scope">{displayScope}</span></span>
        <span className="mono" aria-label="Map value">—</span>
      </div>
      <div className="muted" aria-label="Thickness unavailable">{reason}</div>
    </div>
  );
}

type MouldResult = Awaited<ReturnType<import('../engine/client').EngineClient['mould']>> | 'working' | null;
const volume = (bs: readonly { volume?: number | null }[]) => bs.reduce((t, b) => t + (b.volume ?? 0), 0);

/**
 * The mould's legend (G6): the parting line's loops, and for the halves their bodies and volumes (+ along the pull, − against
 * it) with a spread toggle, or why they cannot be built; one small element.
 */
export function MouldLegend({ kind, result, pull, spread, onSpread }: { kind: 'parting' | 'halves'; result: MouldResult; pull: boolean; spread: number; onSpread(mm: number): void }) {
  const t = useStudioT();
  const r = result && result !== 'working' && !('error' in result) ? result : null, size = r ? Math.max(1, ...[...r.plus, ...r.minus].map(b => Math.hypot(b.mesh.bounds.max[0] - b.mesh.bounds.min[0], b.mesh.bounds.max[1] - b.mesh.bounds.min[1], b.mesh.bounds.max[2] - b.mesh.bounds.min[2]))) : 1;
  const flat = r ? r.loops.filter(l => l.flat).length : 0;
  const localizeMouldWhy = (raw: string): string => {
    const oneBody = /\[MOULD_ONE_BODY\].*?(\d+)\s*$/i.exec(raw.trim());
    if (oneBody) return t('mfg.mould.legend.oneBodyError', { count: Number(oneBody[1]) });
    if (/\[MOULD_ONE_BODY\]/i.test(raw)) return t('mfg.mould.legend.oneBodyGeneric');
    if (/\[MOULD_STEPPED\]/i.test(raw)) return t('mfg.mould.legend.steppedError');
    if (/\[MOULD_UNDERCUT\]/i.test(raw)) return t('mfg.mould.legend.undercutError');
    if (/\[MOULD_OPEN\]/i.test(raw)) return t('mfg.mould.legend.openBodyError');
    if (/\[MOULD_NO_PARTING\]/i.test(raw)) return t('mfg.mould.legend.noPartingError');
    return raw;
  };
  return (
    <div className="card map-legend" data-map-legend="true" style={MAP_LEGEND_SAFE_STYLE} role="group" aria-label={t('mfg.mould.legend.aria')}>
      <div className="map-legend-head"><span>{kind === 'parting' ? t('mfg.mould.parting') : t('mfg.mould.legend.halvesTitle')}</span>
        {kind === 'halves' && r && (r.plus.length || r.minus.length) ? <Button variant="ghost" size="xs" aria-label={t('mfg.mould.legend.spreadAria')} onClick={() => onSpread(spread ? 0 : size * 0.4)}>{spread ? t('mfg.mould.legend.close') : t('mfg.mould.legend.spread')}</Button> : null}</div>
      {!pull ? <div className="muted">{t('mfg.mould.legend.noPull')}</div>
        : result === 'working' ? <div className="muted">{t('mfg.mould.legend.working')}</div>
        : result === null ? <div className="muted">—</div>
        : 'error' in result ? <div className="muted">{localizeMouldWhy(result.error)}</div>
        : <>
          <div className="mono" aria-label={t('mfg.mould.legend.loopsAria')}><span className="map-legend-swatch" style={{ background: '#e8c25a' }} />{r!.loops.length ? t('mfg.mould.legend.loopsWithFlat', { count: r!.loops.length, flat }) : t('mfg.mould.legend.loopsZero')}</div>
          {kind === 'halves' && (r!.why ? <div className="muted" aria-label={t('mfg.mould.legend.refusedAria')}>{localizeMouldWhy(r!.why)}</div> : <>
            <div className="mono" aria-label={t('mfg.mould.legend.plusAria')}><span className="map-legend-swatch" style={{ background: '#5b9bd5' }} />{t('mfg.mould.legend.plusHalf', { count: r!.plus.length, volume: Math.round(volume(r!.plus)).toLocaleString('en-US') })}</div>
            <div className="mono" aria-label={t('mfg.mould.legend.minusAria')}><span className="map-legend-swatch" style={{ background: '#e0a040' }} />{t('mfg.mould.legend.minusHalf', { count: r!.minus.length, volume: Math.round(volume(r!.minus)).toLocaleString('en-US') })}</div>
          </>)}
        </>}
    </div>
  );
}
