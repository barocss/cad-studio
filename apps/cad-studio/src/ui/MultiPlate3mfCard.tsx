import { useMemo, useState } from 'react';
import {
  arrangeBuildPlates,
  exportMultiPlate3mf,
  type BuildPlateLayoutManifest,
  type BuildPlatePartInput,
  type PrinterProfile,
  type ThreeMfObjectsMode,
} from '@barocss/cad-model/mfg';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { Button } from '@/components/ui/button';
import { FieldRow } from '@/components/ui/fields';
import { Input } from '@/components/ui/input';
import { PanelHeader, StatusBanner } from '@/components/ui/panel';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { formatStudioBodyName } from '../app/humanizeEntityIds';
import { downloadBytes } from './files';
import { Icon } from './atoms';

const DEFAULT_BED_VOLUME: readonly [number, number, number] = [220, 220, 250];
const MAX_MARGIN_MM = 100;

export interface MultiPlate3mfCardProps {
  doc: StudioDoc;
  bodies: readonly BodyResult[];
  fileName: string;
  printerId?: string;
  printers?: readonly PrinterProfile[];
  objectsMode?: ThreeMfObjectsMode;
}

/** Resolves the active printer's build volume `[X, Y, Z]` (mm), falling back to a 220×220×250 mm default bed. */
export function resolveActiveBedVolume(
  printerId?: string,
  printers?: readonly PrinterProfile[],
): { bedVolume: readonly [number, number, number]; printerLabel: string | null } {
  const matched = printerId && printers ? printers.find(p => p.id === printerId) : undefined;
  if (matched && matched.buildVolume.length === 3 && matched.buildVolume.every(v => Number.isFinite(v) && v > 0)) {
    return { bedVolume: matched.buildVolume, printerLabel: matched.label };
  }
  return { bedVolume: DEFAULT_BED_VOLUME, printerLabel: null };
}

/** Builds deterministic `arrangeBuildPlates` inputs from evaluated bodies using humanized Studio names. */
export function buildMultiPlateInputs(
  doc: StudioDoc,
  bodies: readonly BodyResult[],
  locale: 'en' | 'ko',
): BuildPlatePartInput[] {
  return bodies.map(b => ({
    id: b.key,
    name: formatStudioBodyName(doc, b, bodies, locale),
    positionBuffers: b.mesh?.positions?.length ? [b.mesh.positions] : [],
  }));
}

export function MultiPlate3mfCard({
  doc,
  bodies,
  fileName,
  printerId,
  printers,
  objectsMode = 'body',
}: MultiPlate3mfCardProps) {
  const locale = useStudioLocale();
  const t = useStudioT();
  const [marginText, setMarginText] = useState('5');
  const [manifest, setManifest] = useState<BuildPlateLayoutManifest | null>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const { bedVolume, printerLabel } = useMemo(
    () => resolveActiveBedVolume(printerId, printers),
    [printerId, printers],
  );

  const parsedMargin = useMemo(() => {
    const trimmed = marginText.trim();
    const val = Number(trimmed);
    if (!trimmed || !Number.isFinite(val) || val < 0 || val > MAX_MARGIN_MM) return null;
    return val;
  }, [marginText]);

  const printableCount = useMemo(
    () => bodies.filter(b => b.mesh?.positions?.length > 0).length,
    [bodies],
  );

  const safeTitle = fileName.trim() || 'model';

  const handleArrangePreview = () => {
    setErrorText(null);
    setExportStatus(null);
    if (parsedMargin === null) {
      setErrorText(t('multiPlate.error.marginRange', { max: MAX_MARGIN_MM }));
      return;
    }
    if (printableCount === 0) {
      setErrorText(t('multiPlate.error.noBodies'));
      return;
    }
    try {
      const inputs = buildMultiPlateInputs(doc, bodies, locale);
      const next = arrangeBuildPlates(inputs, {
        bedVolume,
        marginMm: parsedMargin,
        edgeMarginMm: parsedMargin,
      });
      setManifest(next);
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : t('multiPlate.error.arrangeFailed'));
    }
  };

  const handleExportMultiPlate = async () => {
    setErrorText(null);
    setExportStatus(null);
    if (parsedMargin === null) {
      setErrorText(t('multiPlate.error.marginRange', { max: MAX_MARGIN_MM }));
      return;
    }
    if (printableCount === 0) {
      setErrorText(t('multiPlate.error.noBodies'));
      return;
    }
    setBusy(true);
    try {
      const result = await exportMultiPlate3mf(
        doc,
        [{ doc, bodies, name: safeTitle }],
        safeTitle,
        {
          objects: objectsMode,
          plateMode: 'auto-layout',
          plateMarginMm: parsedMargin,
          plateEdgeMarginMm: parsedMargin,
          bedVolume,
          printers,
        },
      );
      if ('error' in result) {
        setErrorText(result.error);
        return;
      }
      setManifest(result.manifest);
      for (const plate of result.plates) {
        downloadBytes(plate.bytes, plate.filename, 'model/3mf');
      }
      const manifestBytes = new TextEncoder().encode(result.manifestJson);
      downloadBytes(manifestBytes, `${safeTitle}-plates-manifest.json`, 'application/json');
      setExportStatus(
        t('multiPlate.exportSuccess', {
          plates: result.plates.length,
          unplaceable: result.manifest.unplaceable.length,
        }),
      );
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : t('multiPlate.error.exportFailed'));
    } finally {
      setBusy(false);
    }
  };

  const nameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of bodies) {
      map.set(b.key, formatStudioBodyName(doc, b, bodies, locale));
    }
    return map;
  }, [doc, bodies, locale]);

  return (
    <section
      className="flex flex-col gap-2 border-t border-border/60 pt-2.5"
      aria-label={t('multiPlate.title')}
      data-multi-plate-3mf-card="true"
    >
      <PanelHeader title={t('multiPlate.title')} />
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] leading-snug text-muted-foreground">
        <span>
          {printerLabel
            ? t('multiPlate.bedFromPrinter', { printer: printerLabel })
            : t('multiPlate.bedDefault')}
        </span>
        <span className="shrink-0 font-mono whitespace-nowrap text-foreground/80">
          {bedVolume[0]}×{bedVolume[1]}×{bedVolume[2]} mm
        </span>
      </div>
      <FieldRow label={t('multiPlate.marginLabel')}>
        <Input
          type="number"
          min={0}
          max={MAX_MARGIN_MM}
          step={1}
          aria-label={t('multiPlate.marginLabel')}
          aria-invalid={parsedMargin === null || undefined}
          data-multi-plate-margin="true"
          className="h-7 w-full font-mono text-[12px]"
          value={marginText}
          onChange={e => {
            setMarginText(e.target.value);
            setErrorText(null);
          }}
        />
      </FieldRow>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={busy || printableCount === 0}
          data-multi-plate-arrange="true"
          onClick={handleArrangePreview}
        >
          {t('multiPlate.arrangeBtn')}
        </Button>
        <Button
          type="button"
          size="xs"
          variant="default"
          disabled={busy || printableCount === 0}
          data-multi-plate-export="true"
          onClick={() => void handleExportMultiPlate()}
        >
          <Icon name="download" small />
          <span>{busy ? t('multiPlate.exportingBtn') : t('multiPlate.exportBtn')}</span>
        </Button>
      </div>
      {errorText && (
        <StatusBanner tone="danger" data-multi-plate-error="true">
          {errorText}
        </StatusBanner>
      )}
      {exportStatus && (
        <StatusBanner tone="ok" data-multi-plate-success="true">
          {exportStatus}
        </StatusBanner>
      )}
      {manifest && (
        <div className="flex flex-col gap-1.5 border-t border-border/60 pt-2 text-[11.5px]" data-multi-plate-manifest="true">
          <div className="flex items-center justify-between font-medium text-foreground">
            <span>{t('multiPlate.summaryTitle', { count: manifest.plateCount })}</span>
            <span className="font-mono text-[11px] text-muted-foreground">
              {t('multiPlate.marginSummary', { mm: manifest.marginMm })}
            </span>
          </div>
          {manifest.plates.map(plate => (
            <div
              key={plate.plateIndex}
              className="flex flex-col gap-0.5 border-t border-border/40 pt-1.5"
              data-multi-plate-row={plate.plateIndex}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground">
                  {t('multiPlate.plateRowTitle', { n: plate.plateIndex + 1, count: plate.partIds.length })}
                </span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {t('multiPlate.utilization', { pct: plate.utilizationPct.toFixed(1) })}
                </span>
              </div>
              <span className="break-words text-[11px] text-muted-foreground">
                {plate.partIds.map(id => nameById.get(id) ?? id).join(', ')}
              </span>
            </div>
          ))}
          {manifest.unplaceable.length > 0 && (
            <StatusBanner tone="warn" data-multi-plate-unplaceable="true">
              <div className="flex flex-col gap-0.5">
                <span className="font-medium">
                  {t('multiPlate.unplaceableTitle', { count: manifest.unplaceable.length })}
                </span>
                {manifest.unplaceable.map(item => (
                  <span key={item.id} className="text-[11px]">
                    {item.name}: {item.splitSuggested ? t('multiPlate.splitSuggested') : item.reason}
                  </span>
                ))}
              </div>
            </StatusBanner>
          )}
        </div>
      )}
    </section>
  );
}
