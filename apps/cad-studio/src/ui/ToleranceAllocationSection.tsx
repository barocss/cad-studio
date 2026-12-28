import { useMemo, useState } from 'react';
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
import {
  evaluateToleranceAllocationPanel,
  TOLERANCE_ALLOC_DEFAULTS,
  TOLERANCE_ALLOC_PRESETS,
  type ToleranceAllocPresetId,
} from './toleranceAllocationPanelModel';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioMessageKey } from '../i18n/studioI18n';

export function ToleranceAllocationSection() {
  const t = useStudioT();
  const [presetId, setPresetId] = useState<ToleranceAllocPresetId>(
    TOLERANCE_ALLOC_DEFAULTS.presetId,
  );
  const [targetCpk, setTargetCpk] = useState(TOLERANCE_ALLOC_DEFAULTS.targetCpk);
  const [samples, setSamples] = useState(TOLERANCE_ALLOC_DEFAULTS.samples);
  const [view, setView] = useState<'optimized' | 'baseline'>(
    TOLERANCE_ALLOC_DEFAULTS.view,
  );

  const res = useMemo(
    () =>
      evaluateToleranceAllocationPanel({
        presetId,
        targetCpk,
        samples,
        view,
      }),
    [presetId, targetCpk, samples, view],
  );

  const svgUri = useMemo(
    () =>
      res.histogramSvg
        ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(res.histogramSvg)}`
        : '',
    [res.histogramSvg],
  );

  const alloc = res.allocation;
  const baseCpk = res.baseline?.rss.capability.cpk ?? 0;

  return (
    <div className="flex flex-col gap-2.5" data-tolerance-alloc-section="true">
      <InspectorSection
        title={t('tolAlloc.title')}
        meta={
          alloc && (
            <Badge
              variant={
                alloc.achievedCpk >= targetCpk - 0.05 ? 'secondary' : 'destructive'
              }
              className="font-mono text-[10px]"
            >
              Cpk {alloc.achievedCpk.toFixed(2)}
            </Badge>
          )
        }
      >
        <div className="flex flex-col gap-1.5">
          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('tolAlloc.presetLabel')}</span>
            <Select
              value={presetId}
              onValueChange={(v) => setPresetId(v as ToleranceAllocPresetId)}
            >
              <SelectTrigger aria-label={t('tolAlloc.presetAria')} className="h-7 w-full text-[11px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TOLERANCE_ALLOC_PRESETS.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {t(`tolAlloc.preset.${p.id}` as StudioMessageKey)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('tolAlloc.targetCpk')}</span>
              <Input
                type="number"
                min="0.8"
                max="3.0"
                step="0.1"
                value={targetCpk}
                onChange={(e) =>
                  setTargetCpk(
                    Math.max(0.8, Math.min(3.0, Number(e.target.value) || 1.67)),
                  )
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('tolAlloc.mcSamples')}</span>
              <Input
                type="number"
                min="500"
                max="10000"
                step="500"
                value={samples}
                onChange={(e) =>
                  setSamples(
                    Math.max(500, Math.min(10000, Number(e.target.value) || 3000)),
                  )
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-1">
            <Button
              type="button"
              size="xs"
              variant={view === 'optimized' ? 'secondary' : 'outline'}
              onClick={() => setView('optimized')}
              data-cad-action="tol-alloc-view-optimized"
            >
              {t('tolAlloc.viewOptimized')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={view === 'baseline' ? 'secondary' : 'outline'}
              onClick={() => setView('baseline')}
              data-cad-action="tol-alloc-view-baseline"
            >
              {t('tolAlloc.viewBaseline')}
            </Button>
          </div>

          {res.valid && alloc ? (
            <>
              <MetricGrid>
                <MetricCard label={t('tolAlloc.baseCpk')} value={baseCpk.toFixed(2)} />
                <MetricCard
                  label={t('tolAlloc.optCpk')}
                  value={alloc.achievedCpk.toFixed(2)}
                />
                <MetricCard
                  label={t('tolAlloc.costDelta')}
                  value={`${alloc.costChangePct > 0 ? '+' : ''}${alloc.costChangePct.toFixed(1)}%`}
                />
                <MetricCard
                  label={t('tolAlloc.optCost')}
                  value={alloc.totalCostAfter.toFixed(0)}
                />
              </MetricGrid>

              {svgUri && (
                <img
                  src={svgUri}
                  alt={t('tolAlloc.chartAlt')}
                  className="w-full rounded border border-border/60 bg-[#0f172a]"
                />
              )}

              <div className="flex flex-col gap-1 rounded border border-border/60 bg-background/40 p-1.5">
                <div className="flex items-center justify-between text-[10px] font-semibold text-muted-foreground">
                  <span>{t('tolAlloc.colFeature')}</span>
                  <span>{t('tolAlloc.colBeforeOpt')}</span>
                </div>
                {alloc.items.map((it) => (
                  <div
                    key={it.id}
                    className="flex items-center justify-between gap-1 text-[10.5px]"
                  >
                    <span className="truncate text-foreground">{it.name}</span>
                    <div className="flex shrink-0 items-center gap-1 font-mono text-[10px]">
                      <span className="text-muted-foreground">
                        ±{it.originalHalfTolMM.toFixed(3)}→±
                        {it.allocatedHalfTolMM.toFixed(3)}
                      </span>
                      <Badge
                        variant={
                          it.action === 'relax'
                            ? 'secondary'
                            : it.action === 'tighten'
                              ? 'destructive'
                              : 'outline'
                        }
                        className="px-1 py-0 text-[9px] uppercase"
                      >
                        {t(`tolAlloc.action.${it.action}` as StudioMessageKey)}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="m-0 text-[11px] text-destructive">
              {res.error ?? t('tolAlloc.failed')}
            </p>
          )}
        </div>
      </InspectorSection>
    </div>
  );
}
