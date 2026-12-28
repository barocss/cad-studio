import { useMemo, useState } from 'react';
import type { FeaMaterialId } from '@barocss/cad-cae/fea';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
import type { StudioMessageKey } from '../i18n/studioI18n';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { formatDisplacementReadoutMm } from './MapLegend';
import {
  LIVE_FEA_MATERIALS,
  LIVE_FEA_SOURCES,
  LIVE_HEX_FEA_DEFAULTS,
  evaluateLiveHexFea,
  type LiveFeaSourceId,
} from './liveHexFeaPanelModel';

const LIVE_FEA_SOURCE_KEY: Readonly<Record<LiveFeaSourceId, StudioMessageKey>> = {
  'active-doc-brep': 'liveHexFea.source.activeDocBrep',
  'cantilever-beam': 'liveHexFea.source.cantileverBeam',
  'mounting-lug-block': 'liveHexFea.source.mountingLugBlock',
};

const LIVE_FEA_MATERIAL_KEY: Readonly<Partial<Record<FeaMaterialId, StudioMessageKey>>> = {
  'aluminum-6061': 'liveHexFea.material.aluminum6061',
  'steel-a36': 'liveHexFea.material.steelA36',
  'stainless-304': 'liveHexFea.material.stainless304',
  'titanium-ti6al4v': 'liveHexFea.material.titaniumTi6Al4V',
  abs: 'liveHexFea.material.abs',
};

export interface LiveHexFeaSectionProps {
  readonly doc: StudioDoc;
}

export function LiveHexFeaSection({ doc }: LiveHexFeaSectionProps) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const [sourceId, setSourceId] = useState<LiveFeaSourceId>(
    LIVE_HEX_FEA_DEFAULTS.sourceId,
  );
  const [material, setMaterial] = useState<FeaMaterialId>(
    LIVE_HEX_FEA_DEFAULTS.material,
  );
  const [loadZNewtons, setLoadZNewtons] = useState<number>(
    LIVE_HEX_FEA_DEFAULTS.loadZNewtons,
  );
  const [view, setView] = useState<'iso' | 'xz'>(LIVE_HEX_FEA_DEFAULTS.view);

  const selectSource = (nextId: LiveFeaSourceId) => {
    const meta = LIVE_FEA_SOURCES.find((s) => s.id === nextId);
    setSourceId(nextId);
    if (meta) setLoadZNewtons(meta.defaultLoadN);
  };

  const res = useMemo(
    () =>
      evaluateLiveHexFea(
        doc,
        {
          sourceId,
          material,
          loadZNewtons,
          voxelResolution: LIVE_HEX_FEA_DEFAULTS.voxelResolution,
          view,
        },
        locale,
      ),
    [doc, sourceId, material, loadZNewtons, view, locale],
  );

  const svgUri = useMemo(
    () =>
      res.heatmapSvg
        ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(res.heatmapSvg)}`
        : '',
    [res.heatmapSvg],
  );

  const sol = res.result;

  return (
    <div className="flex flex-col gap-2.5" data-live-hex-fea-section="true">
      <InspectorSection
        title={t('liveHexFea.title')}
        meta={
          sol && (
            <Badge
              variant={sol.minSafetyFactor >= 1.5 ? 'secondary' : 'destructive'}
              className="font-mono text-[10px]"
            >
              {t('liveHexFea.sfBadge', { value: sol.minSafetyFactor.toFixed(2) })}
            </Badge>
          )
        }
      >
        <div className="flex flex-col gap-1.5">
          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('liveHexFea.meshSource')}</span>
            <Select
              value={sourceId}
              onValueChange={(v) => selectSource(v as LiveFeaSourceId)}
            >
              <SelectTrigger aria-label={t('liveHexFea.meshSourceAria')} className="h-7 w-full text-[11px]" data-cad-field="live-fea-source">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LIVE_FEA_SOURCES.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {t(LIVE_FEA_SOURCE_KEY[s.id])}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('liveHexFea.material')}</span>
              <Select
                value={material}
                onValueChange={(v) => setMaterial(v as FeaMaterialId)}
              >
                <SelectTrigger aria-label={t('liveHexFea.materialAria')} className="h-7 w-full text-[10.5px]" data-cad-field="live-fea-material">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LIVE_FEA_MATERIALS.map((m) => (
                    <SelectItem key={m.value} value={m.value}>
                      {LIVE_FEA_MATERIAL_KEY[m.value]
                        ? t(LIVE_FEA_MATERIAL_KEY[m.value]!)
                        : m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('liveHexFea.tipLoad')}</span>
              <Input
                type="number"
                aria-label={t('liveHexFea.tipLoadAria')}
                min="10"
                max="50000"
                step="100"
                value={loadZNewtons}
                onChange={(e) =>
                  setLoadZNewtons(
                    Math.max(10, Math.min(50_000, Number(e.target.value) || 500)),
                  )
                }
                className="h-7 px-1.5 font-mono text-[11px]"
                data-cad-field="live-fea-load"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-1">
            <Button
              type="button"
              size="xs"
              variant={view === 'iso' ? 'secondary' : 'outline'}
              onClick={() => setView('iso')}
            >
              {t('liveHexFea.viewIso')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={view === 'xz' ? 'secondary' : 'outline'}
              onClick={() => setView('xz')}
            >
              {t('liveHexFea.viewSideXz')}
            </Button>
          </div>

          {svgUri && (
            <div className="overflow-hidden rounded-md border border-[var(--line-soft)] bg-[#0f172a]">
              <img
                src={svgUri}
                alt={t('liveHexFea.heatmapAlt')}
                className="block h-auto w-full"
              />
            </div>
          )}

          <MetricGrid>
            <MetricCard
              label={t('liveHexFea.metric.maxVonMises')}
              value={sol ? `${sol.maxVonMisesMPa.toFixed(1)} MPa` : '—'}
            />
            <MetricCard
              label={t('liveHexFea.metric.maxDeflect')}
              value={sol ? formatDisplacementReadoutMm(sol.maxDisplacementMM).mm : '—'}
            />
            <MetricCard
              label={t('liveHexFea.metric.hex8Mesh')}
              value={t('liveHexFea.metric.hex8MeshValue', {
                elements: res.elementCount,
                nodes: res.nodeCount,
              })}
            />
            <MetricCard
              label={t('liveHexFea.metric.pcgSolver')}
              value={
                sol
                  ? t('liveHexFea.metric.pcgSolverValue', {
                      status: sol.converged
                        ? t('liveHexFea.metric.pcgStatusOk')
                        : t('liveHexFea.metric.pcgStatusWarn'),
                      iterations: sol.iterations,
                    })
                  : '—'
              }
            />
          </MetricGrid>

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
    </div>
  );
}
