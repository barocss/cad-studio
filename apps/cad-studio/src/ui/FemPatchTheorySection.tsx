import { useMemo, useState } from 'react';
import type { FemGridKey } from '@barocss/cad-cae';
import { Badge } from '@/components/ui/badge';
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
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  evaluateFemPatchTheoryPanel,
  FEM_PATCH_GRID_OPTIONS,
  FEM_PATCH_THEORY_DEFAULTS,
} from './femPatchTheoryPanelModel';

const FEM_E_MIN_MPA = 0.1;
const FEM_E_MAX_MPA = 300000;

export function FemPatchTheorySection() {
  const t = useStudioT();
  const [gridKey, setGridKey] = useState<FemGridKey>(
    FEM_PATCH_THEORY_DEFAULTS.gridKey,
  );
  const [youngsModulusMPa, setYoungsModulusMPa] = useState<number>(
    FEM_PATCH_THEORY_DEFAULTS.youngsModulusMPa,
  );
  const [poissonsRatio, setPoissonsRatio] = useState<number>(
    FEM_PATCH_THEORY_DEFAULTS.poissonsRatio,
  );

  const eOutOfRangeLow = !Number.isFinite(youngsModulusMPa) || youngsModulusMPa < FEM_E_MIN_MPA;
  const eOutOfRangeHigh = Number.isFinite(youngsModulusMPa) && youngsModulusMPa > FEM_E_MAX_MPA;
  const appliedEMPa = Number.isFinite(youngsModulusMPa)
    ? Math.max(FEM_E_MIN_MPA, Math.min(FEM_E_MAX_MPA, youngsModulusMPa))
    : FEM_E_MIN_MPA;

  const res = useMemo(
    () =>
      evaluateFemPatchTheoryPanel({
        gridKey,
        youngsModulusMPa,
        poissonsRatio,
      }),
    [gridKey, youngsModulusMPa, poissonsRatio],
  );

  const svgUri = useMemo(
    () =>
      res.chartSvg
        ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(res.chartSvg)}`
        : '',
    [res.chartSvg],
  );

  const ebMm = res.analytic ? Math.abs(res.analytic.tipDisplacementEB_M) * 1000 : 0;
  const ebFormatted = ebMm < 0.01 ? `${ebMm.toFixed(4)} mm` : `${ebMm.toFixed(2)} mm`;

  return (
    <div className="flex flex-col gap-2" data-fem-patch-theory-section="true">
      <InspectorSection
        title={t('femLab.patch.title')}
        meta={
          res.patchTests ? (
            <Badge
              variant={res.patchTests.allPassed ? 'secondary' : 'destructive'}
              className="font-mono text-[10px]"
            >
              {res.patchTests.allPassed ? t('femLab.patch.ok') : t('femLab.patch.fail')}
            </Badge>
          ) : null
        }
      >
        <div className="flex flex-col gap-1.5">
          <div className="grid grid-cols-3 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
              {t('femLab.patch.meshGrid')}
              <Select
                value={gridKey}
                onValueChange={(v) => setGridKey(v as FemGridKey)}
              >
                <SelectTrigger aria-label={t('femLab.patch.meshGrid')} className="h-6 w-full text-[11px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FEM_PATCH_GRID_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.value === '8x1x2' ? t('femLab.patch.gridCoarse') : t('femLab.patch.gridMedium')}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
              {t('femLab.patch.youngsModulus')}
              <Input
                type="number"
                min={FEM_E_MIN_MPA}
                max={FEM_E_MAX_MPA}
                step="0.5"
                value={youngsModulusMPa}
                aria-invalid={eOutOfRangeLow || eOutOfRangeHigh}
                onChange={(e) => setYoungsModulusMPa(e.target.value === '' ? Number.NaN : Number(e.target.value))}
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
              {t('femLab.patch.poisson')}
              <Input
                type="number"
                min="0.05"
                max="0.45"
                step="0.05"
                value={poissonsRatio}
                onChange={(e) => setPoissonsRatio(Number(e.target.value) || 0.3)}
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
          </div>

          {(eOutOfRangeLow || eOutOfRangeHigh) && (
            <div
              role="alert"
              data-fem-modulus-warning="true"
              className="rounded border border-amber-500/50 bg-amber-500/10 px-2 py-1 text-[10.5px] leading-snug text-foreground"
            >
              {eOutOfRangeLow
                ? t('femLab.patch.eClampedLow', { min: FEM_E_MIN_MPA, applied: appliedEMPa })
                : t('femLab.patch.eClampedHigh', { max: FEM_E_MAX_MPA, applied: appliedEMPa })}
            </div>
          )}

          {res.valid && res.hex8Qm6 && res.hex8Q1 && res.tet4 && res.analytic && svgUri ? (
            <>
              <div className="overflow-hidden rounded border border-border/60 bg-slate-950">
                <img
                  src={svgUri}
                  alt={t('femLab.patch.chartAlt')}
                  className="block h-auto w-full"
                />
              </div>
              <MetricGrid>
                <MetricCard
                  label={t('femLab.patch.h8Qm6Err')}
                  value={`${(res.hex8Qm6.tipErrorVsEBRatio * 100).toFixed(2)}%`}
                />
                <MetricCard
                  label={t('femLab.patch.h8Q1Err')}
                  value={`${(res.hex8Q1.tipErrorVsEBRatio * 100).toFixed(1)}%`}
                />
                <MetricCard
                  label={t('femLab.patch.tet4Err')}
                  value={`${(res.tet4.tipErrorVsEBRatio * 100).toFixed(1)}%`}
                />
                <MetricCard
                  label={t('femLab.patch.ebExact')}
                  value={ebFormatted}
                />
                <MetricCard
                  label={t('femLab.patch.qm6Dofs')}
                  value={`${res.hex8Qm6.dofCount}`}
                />
                <MetricCard
                  label={t('femLab.patch.solveTime')}
                  value={`${res.hex8Qm6.solveTimeMs.toFixed(1)} ms`}
                />
              </MetricGrid>
            </>
          ) : (
            <p className="text-[11px] text-destructive">{res.error}</p>
          )}
        </div>
      </InspectorSection>
    </div>
  );
}
