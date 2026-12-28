import { useEffect, useState } from 'react';
import { Slider } from '@/components/ui/slider';
import { fmt, type StudioDoc } from '@barocss/cad-model/doc';
import {
  withPointCloudDisplay,
  type BodyResult,
  type PointCloudBodyData,
} from '@barocss/cad-model/engine';

type PointCloudDisplayColorMode = PointCloudBodyData['display']['colorMode'];
type PointCloudDisplayAxis = PointCloudBodyData['display']['elevationAxis'];
type PointCloudDisplayColormap = PointCloudBodyData['display']['colormap'];
import { bodyName } from '@barocss/cad-model/app';
import { FIELD } from './panelStyles';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

import { Button } from '@/components/ui/button';
import { useStudioT } from '../i18n/StudioLocaleContext';
interface PointCloudInspectorProps {
  doc: StudioDoc;
  body: BodyResult;
  commit(next: StudioDoc): boolean;
  onFit?(bounds: BodyResult['mesh']['bounds']): void;
}

/** Inspector controls for point cloud coloring mode, scalar property ramp/filter, point size, and LOD subsampling. */
export function PointCloudInspector({ doc, body, commit, onFit }: PointCloudInspectorProps) {
  const t = useStudioT();
  const pc: PointCloudBodyData | undefined = body.pointCloud;
  const nodeIndex = body.ref?.node;
  const node = nodeIndex !== undefined ? doc.nodes[nodeIndex] : undefined;
  const [filterMinText, setFilterMinText] = useState('');
  const [filterMaxText, setFilterMaxText] = useState('');

  useEffect(() => {
    setFilterMinText(pc?.display.filterMin !== undefined ? String(pc.display.filterMin) : '');
    setFilterMaxText(pc?.display.filterMax !== undefined ? String(pc.display.filterMax) : '');
  }, [body.key, pc?.display.filterProperty, pc?.display.filterMin, pc?.display.filterMax]);

  if (!pc || nodeIndex === undefined || node?.kind !== 'point-cloud') return null;

  const d = pc.display;
  const currentColorValue = d.colorMode === 'scalar' && d.colorProperty
    ? `scalar:${d.colorProperty}`
    : d.colorMode;
  const usesRamp = pc.effectiveColorMode === 'elevation'
    || pc.effectiveColorMode === 'intensity'
    || pc.effectiveColorMode === 'scalar';

  const patchDisplay = (patch: Parameters<typeof withPointCloudDisplay>[2]) => {
    commit(withPointCloudDisplay(doc, nodeIndex, patch));
  };

  const applyFilter = () => {
    const prop = d.filterProperty || 'z';
    const min = filterMinText.trim() === '' ? undefined : Number(filterMinText);
    const max = filterMaxText.trim() === '' ? undefined : Number(filterMaxText);
    patchDisplay({
      filterProperty: prop,
      filterMin: min !== undefined && Number.isFinite(min) ? min : undefined,
      filterMax: max !== undefined && Number.isFinite(max) ? max : undefined,
    });
  };

  const clearFilter = () => {
    setFilterMinText('');
    setFilterMaxText('');
    patchDisplay({ filterProperty: undefined, filterMin: undefined, filterMax: undefined });
  };

  const scalarKeys = pc.scalarChannels.map(ch => ch.name);
  const filterOptions = ['z', 'x', 'y', ...(pc.hasIntensity ? ['intensity'] : []), ...scalarKeys.filter(k => k !== 'intensity')];
  const boundsSize = [0, 1, 2]
    .map(k => fmt(Math.round((pc.bounds.max[k] - pc.bounds.min[k]) * 100) / 100))
    .join(' × ');

  return (
    <div className="point-cloud-inspector" aria-label={t('pc.panelAria')}>
      <div className="card-title" style={{ marginTop: 10 }}>
        <span>{t('pc.titlePrefix')} · {bodyName(doc, body)}</span>
        <span className="mass-badge">{pc.format.toUpperCase()}</span>
      </div>
      <div className="kv">{t('pc.totalPoints')} <b>{pc.pointCount.toLocaleString()}</b></div>
      <div className="kv">{t('pc.displayed')} <b>{pc.displayedCount.toLocaleString()}{pc.activeCount < pc.pointCount ? t('pc.filteredSuffix', { count: pc.activeCount.toLocaleString() }) : ''}</b></div>
      <div className="kv">{t('pc.bounds')} <b>{boundsSize} mm</b></div>

      <label className="kv">
        <span>{t('pc.colorBy')}</span>
        <Select
          value={currentColorValue}
          onValueChange={val => {
            if (val.startsWith('scalar:')) {
              patchDisplay({ colorMode: 'scalar', colorProperty: val.slice(7) });
            } else {
              patchDisplay({ colorMode: val as PointCloudDisplayColorMode, colorProperty: undefined });
            }
          }}
        >
          <SelectTrigger className={FIELD} aria-label={t('pc.colorBy')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {pc.hasRgb && <SelectItem value="rgb">{t('pc.color.rgb')}</SelectItem>}
            <SelectItem value="elevation">{t('pc.color.elevation')}</SelectItem>
            {pc.hasIntensity && <SelectItem value="intensity">{t('pc.color.intensity')}</SelectItem>}
            {scalarKeys.filter(k => k !== 'intensity').map(k => (
              <SelectItem key={k} value={`scalar:${k}`}>{t('pc.color.scalarPrefix', { name: k })}</SelectItem>
            ))}
            <SelectItem value="uniform">{t('pc.color.uniform')}</SelectItem>
          </SelectContent>
        </Select>
      </label>

      {d.colorMode === 'elevation' && (
        <label className="kv">
          <span>{t('pc.axis')}</span>
          <Select
            value={d.elevationAxis}
            onValueChange={v => patchDisplay({ elevationAxis: v as PointCloudDisplayAxis })}
          >
            <SelectTrigger className={FIELD} aria-label={t('pc.axisAria')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="z">{t('pc.axisZ')}</SelectItem>
              <SelectItem value="y">Y</SelectItem>
              <SelectItem value="x">X</SelectItem>
            </SelectContent>
          </Select>
        </label>
      )}

      {usesRamp && (
        <>
          <label className="kv">
            <span>{t('pc.colormap')}</span>
            <Select
              value={d.colormap}
              onValueChange={v => patchDisplay({ colormap: v as PointCloudDisplayColormap })}
            >
              <SelectTrigger className={FIELD} aria-label={t('pc.colormap')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="turbo">{t('pc.cmap.turbo')}</SelectItem>
                <SelectItem value="viridis">{t('pc.cmap.viridis')}</SelectItem>
                <SelectItem value="coolwarm">{t('pc.cmap.coolwarm')}</SelectItem>
                <SelectItem value="grayscale">{t('pc.cmap.grayscale')}</SelectItem>
              </SelectContent>
            </Select>
          </label>
          {pc.valueRange && (
            <div className="kv">
              <span>{t('pc.range')}</span>
              <b>{fmt(Math.round(pc.valueRange[0] * 1000) / 1000)} .. {fmt(Math.round(pc.valueRange[1] * 1000) / 1000)}</b>
            </div>
          )}
        </>
      )}

      {d.colorMode === 'uniform' && (
        <label className="kv">
          <span>{t('pc.pointColor')}</span>
          <input
            type="color"
            aria-label={t('pc.uniformColorAria')}
            value={d.uniformColor}
            onChange={e => patchDisplay({ uniformColor: e.currentTarget.value })}
          />
        </label>
      )}

      <label className="kv">
        <span>{t('pc.pointSize')} <b>{d.pointSize.toFixed(1)} px</b></span>
        <Slider
          className="min-w-[80px] flex-1"
          aria-label={t('pc.pointSize')}
          min={1}
          max={12}
          step={0.5}
          value={d.pointSize}
          onValueChange={next => patchDisplay({ pointSize: next })}
        />
      </label>

      <label className="kv">
        <span>{t('pc.lodSubsample')} <b>{Math.round(d.subsample * 100)}%</b></span>
        <Slider
          className="min-w-[80px] flex-1"
          aria-label={t('pc.lodSubsample')}
          min={5}
          max={100}
          step={5}
          value={Math.round(d.subsample * 100)}
          onValueChange={next => patchDisplay({ subsample: next / 100 })}
        />
      </label>

      <div className="kv">
        <span>{t('pc.filterProperty')}</span>
        <Select
          value={d.filterProperty || '__none__'}
          onValueChange={val => {
            if (val === '__none__') clearFilter();
            else patchDisplay({ filterProperty: val });
          }}
        >
          <SelectTrigger className={FIELD} aria-label={t('pc.filterProperty')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__none__">{t('pc.filterNone')}</SelectItem>
            {filterOptions.map(opt => <SelectItem key={opt} value={opt}>{opt}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {d.filterProperty && (
        <div className="kv" style={{ gap: 6 }}>
          <input
            type="number"
            step="any"
            className={FIELD}
            aria-label={t('pc.filterMin')}
            placeholder={t('pc.minPlaceholder')}
            value={filterMinText}
            onKeyDown={e => { if (e.key === 'Enter') applyFilter(); e.stopPropagation(); }}
            onChange={e => setFilterMinText(e.currentTarget.value)}
          />
          <input
            type="number"
            step="any"
            className={FIELD}
            aria-label={t('pc.filterMax')}
            placeholder={t('pc.maxPlaceholder')}
            value={filterMaxText}
            onKeyDown={e => { if (e.key === 'Enter') applyFilter(); e.stopPropagation(); }}
            onChange={e => setFilterMaxText(e.currentTarget.value)}
          />
          <Button type="button" variant="outline" size="xs" onClick={applyFilter}>{t('pc.apply')}</Button>
          <Button type="button" variant="outline" size="xs" onClick={clearFilter}>{t('pc.clear')}</Button>
        </div>
      )}

      <div className="kv">
        <span>{t('pc.actions')}</span>
        <span style={{ display: 'inline-flex', gap: 6 }}>
          {onFit && <Button type="button" variant="outline" size="xs" onClick={() => onFit(body.mesh.bounds)}>{t('pc.fit')}</Button>}
          <Button
            type="button"
            variant="outline" size="xs"
            onClick={() => {
              setFilterMinText('');
              setFilterMaxText('');
              patchDisplay({
                colorMode: pc.hasRgb ? 'rgb' : pc.hasIntensity ? 'intensity' : 'elevation',
                colorProperty: undefined,
                pointSize: 3,
                subsample: 1,
                filterProperty: undefined,
                filterMin: undefined,
                filterMax: undefined,
              });
            }}
          >
            Reset
          </Button>
        </span>
      </div>
    </div>
  );
}
