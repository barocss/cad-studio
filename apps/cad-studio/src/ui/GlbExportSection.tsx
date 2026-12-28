import { useMemo, useState } from 'react';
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
import {
  evaluateGlbExport,
  GLB_EXPORT_DEFAULTS,
  GLB_SOURCE_PRESETS,
  type GlbSourcePresetId,
} from './glbExportPanelModel';
import { NativeFaceGlbSection } from './NativeFaceGlbSection';
import { useStudioT } from '../i18n/StudioLocaleContext';

export interface GlbExportSectionProps {
  readonly doc: StudioDoc;
}

function downloadGlb(filename: string, bytes: Uint8Array): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([bytes as BlobPart], { type: 'model/gltf-binary' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function GlbExportSection({ doc }: GlbExportSectionProps) {
  const t = useStudioT();
  const [glbMode, setGlbMode] = useState<'preview' | 'native-face'>('preview');
  const [sourceId, setSourceId] = useState<GlbSourcePresetId>(
    GLB_EXPORT_DEFAULTS.sourceId,
  );
  const [revision, setRevision] = useState(GLB_EXPORT_DEFAULTS.revision);

  const res = useMemo(
    () => evaluateGlbExport(doc, { sourceId, revision }),
    [doc, sourceId, revision],
  );

  const svgUri = useMemo(
    () =>
      res.packetSummarySvg
        ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(res.packetSummarySvg)}`
        : '',
    [res.packetSummarySvg],
  );

  return (
    <div className="flex flex-col gap-2.5" data-glb-export-section="true">
      <div className="grid grid-cols-2 gap-1">
        <Button
          type="button"
          size="xs"
          variant={glbMode === 'preview' ? 'secondary' : 'outline'}
          className={glbMode === 'preview' ? 'border-primary/60 bg-primary/15 text-foreground font-semibold' : ''}
          onClick={() => setGlbMode('preview')}
          data-cad-tab="glb-sub-preview"
        >
          {t('glbExport.tabPreview')}
        </Button>
        <Button
          type="button"
          size="xs"
          variant={glbMode === 'native-face' ? 'secondary' : 'outline'}
          className={glbMode === 'native-face' ? 'border-primary/60 bg-primary/15 text-foreground font-semibold' : ''}
          onClick={() => setGlbMode('native-face')}
          data-cad-tab="glb-sub-native"
        >
          {t('glbExport.tabNativeFace')}
        </Button>
      </div>
      {glbMode === 'native-face' ? (
        <NativeFaceGlbSection doc={doc} />
      ) : (
      <InspectorSection
        title={t('glbExport.sectionTitle')}
        meta={
          res.valid && (
            <Badge
              variant={res.magicOk ? 'secondary' : 'destructive'}
              className="font-mono text-[10px]"
            >
              {res.magicOk ? t('glbExport.badgeOk') : t('glbExport.badgeInvalid')}
            </Badge>
          )
        }
      >
        <div className="flex flex-col gap-1.5">
          <div className="grid grid-cols-3 gap-1.5">
            <label className="col-span-2 flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('glbExport.exportGeometry')}</span>
              <Select
                value={sourceId}
                onValueChange={(v) => setSourceId(v as GlbSourcePresetId)}
              >
                <SelectTrigger aria-label={t('glbExport.sourceAria')} className="h-7 w-full text-[11px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {GLB_SOURCE_PRESETS.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('glbExport.revision')}</span>
              <Input
                type="number"
                min="0"
                max="9999"
                step="1"
                value={revision}
                onChange={(e) =>
                  setRevision(
                    Math.max(0, Math.min(9999, Number(e.target.value) || 0)),
                  )
                }
                className="h-7 px-1.5 font-mono text-[11px]"
              />
            </label>
          </div>

          {res.valid ? (
            <>
              <MetricGrid>
                <MetricCard
                  label={t('glbExport.size')}
                  value={`${(res.byteLength / 1024).toFixed(1)} KiB`}
                />
                <MetricCard
                  label={t('glbExport.triangles')}
                  value={`${res.triangleCount}`}
                />
                <MetricCard
                  label={t('glbExport.vertices')}
                  value={`${res.vertexCount}`}
                />
                <MetricCard
                  label={t('glbExport.source')}
                  value={res.sourceUsed === 'active-doc' ? t('glbExport.sourceLiveBrep') : t('glbExport.sourcePreset')}
                />
              </MetricGrid>

              {svgUri && (
                <img
                  src={svgUri}
                  alt={t('glbExport.packetAlt')}
                  className="w-full rounded border border-border/60 bg-[#0f172a]"
                />
              )}

              <Button
                type="button"
                size="xs"
                variant="default"
                disabled={!res.glbBytes}
                onClick={() => {
                  if (res.glbBytes) {
                    downloadGlb(`${res.surfaceId}_r${revision}.glb`, res.glbBytes);
                  }
                }}
                className="w-full"
                data-cad-action="download-glb-20"
              >
                {t('glbExport.downloadBtn')}
              </Button>
            </>
          ) : (
            <p className="m-0 text-[11px] text-destructive">
              {res.error ?? t('glbExport.failed')}
            </p>
          )}
        </div>
      </InspectorSection>
      )}
    </div>
  );
}
