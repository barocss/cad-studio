import { useMemo, useState } from 'react';
import type { FeaElementKind } from '@barocss/cad-cae';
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
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  evaluateTet4WgslKernel,
  TET4_ELEMENT_OPTIONS,
  TET4_WGSL_DEFAULTS,
  TET4_WORKGROUP_OPTIONS,
} from './tet4WgslFeaPanelModel';

const TET4_ELEMENT_KEY: Readonly<Record<FeaElementKind, StudioMessageKey>> = {
  tet4: 'tet4Fea.element.tet4',
  hex8: 'tet4Fea.element.hex8',
};

export function Tet4WgslFeaSection() {
  const t = useStudioT();
  const [elementKind, setElementKind] = useState<FeaElementKind>(
    TET4_WGSL_DEFAULTS.elementKind,
  );
  const [nx, setNx] = useState(TET4_WGSL_DEFAULTS.nx);
  const [ny, setNy] = useState(TET4_WGSL_DEFAULTS.ny);
  const [nz, setNz] = useState(TET4_WGSL_DEFAULTS.nz);
  const [workgroupSize, setWorkgroupSize] = useState(
    TET4_WGSL_DEFAULTS.workgroupSize,
  );

  const res = useMemo(
    () =>
      evaluateTet4WgslKernel({
        elementKind,
        nx,
        ny,
        nz,
        workgroupSize,
      }),
    [elementKind, nx, ny, nz, workgroupSize],
  );

  const svgUri = useMemo(
    () =>
      res.meshSvg
        ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(res.meshSvg)}`
        : '',
    [res.meshSvg],
  );

  const downloadWgsl = () => {
    if (!res.wgslSource) return;
    const blob = new Blob([res.wgslSource], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fea-matvec-${elementKind}-wg${workgroupSize}.wgsl`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-2.5" data-tet4-wgsl-fea-section="true">
      <InspectorSection
        title={t('tet4Fea.title')}
        meta={
          res.valid && (
            <Badge variant="secondary" className="font-mono text-[10px]">
              {t('tet4Fea.badgeMeta', {
                elements: res.elementCount,
                kind: res.elementKind.toUpperCase(),
                dispatches: res.dispatches,
              })}
            </Badge>
          )
        }
      >
        <div className="flex flex-col gap-1.5">
          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('tet4Fea.elementFormulation')}</span>
              <Select
                value={elementKind}
                onValueChange={(v) => setElementKind(v as FeaElementKind)}
              >
                <SelectTrigger aria-label={t('tet4Fea.elementFormulationAria')} className="h-7 w-full text-[11px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TET4_ELEMENT_OPTIONS.map((opt) => (
                    <SelectItem key={opt.id} value={opt.id}>
                      {t(TET4_ELEMENT_KEY[opt.id])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('tet4Fea.workgroupSize')}</span>
              <Select
                value={String(workgroupSize)}
                onValueChange={(v) => setWorkgroupSize(Number(v) || 64)}
              >
                <SelectTrigger aria-label={t('tet4Fea.workgroupSizeAria')} className="h-7 w-full text-[11px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TET4_WORKGROUP_OPTIONS.map((wg) => (
                    <SelectItem key={wg} value={String(wg)}>
                      {t('tet4Fea.workgroupOption', { size: wg })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('tet4Fea.divNx')}</span>
              <Input
                type="number"
                aria-label={t('tet4Fea.divNxAria')}
                min="1"
                max="12"
                step="1"
                value={nx}
                onChange={(e) =>
                  setNx(Math.max(1, Math.min(12, Number(e.target.value) || 6)))
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('tet4Fea.divNy')}</span>
              <Input
                type="number"
                aria-label={t('tet4Fea.divNyAria')}
                min="1"
                max="8"
                step="1"
                value={ny}
                onChange={(e) =>
                  setNy(Math.max(1, Math.min(8, Number(e.target.value) || 3)))
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('tet4Fea.divNz')}</span>
              <Input
                type="number"
                aria-label={t('tet4Fea.divNzAria')}
                min="1"
                max="6"
                step="1"
                value={nz}
                onChange={(e) =>
                  setNz(Math.max(1, Math.min(6, Number(e.target.value) || 2)))
                }
                className="h-6 px-1.5 font-mono text-[11px]"
              />
            </label>
          </div>

          {res.valid ? (
            <>
              <MetricGrid>
                <MetricCard
                  label={t('tet4Fea.metric.elements')}
                  value={`${res.elementCount} ${res.elementKind.toUpperCase()}`}
                />
                <MetricCard
                  label={t('tet4Fea.metric.globalDof')}
                  value={t('tet4Fea.metric.globalDofValue', {
                    dof: res.dofCount,
                    nodes: res.nodeCount,
                  })}
                />
                <MetricCard
                  label={t('tet4Fea.metric.localKe')}
                  value={`${res.elemDof}×${res.elemDof} f32`}
                />
                <MetricCard
                  label={t('tet4Fea.metric.gpuDispatch')}
                  value={`${res.dispatches}×${workgroupSize}`}
                />
              </MetricGrid>

              {svgUri && (
                <img
                  src={svgUri}
                  alt={t('tet4Fea.diagramAlt')}
                  className="w-full rounded border border-border/60 bg-[#0f172a]"
                />
              )}

              <pre className="m-0 max-h-24 overflow-x-auto rounded border border-border/60 bg-[#0f172a] p-2 font-mono text-[9.5px] leading-tight text-slate-300">
                {res.wgslPreviewLines.join('\n')}
              </pre>

              <Button
                type="button"
                size="xs"
                variant="default"
                onClick={downloadWgsl}
                data-cad-action="download-fea-wgsl"
              >
                {t('tet4Fea.downloadBtn')}
              </Button>
            </>
          ) : (
            <p className="m-0 text-[11px] text-destructive">
              {res.error ?? t('tet4Fea.errorFallback')}
            </p>
          )}
        </div>
      </InspectorSection>
    </div>
  );
}
