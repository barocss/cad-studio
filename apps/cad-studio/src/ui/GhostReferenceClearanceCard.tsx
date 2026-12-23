import type { MouseEvent } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { StatusPill, type StatusPillTone } from '@/components/ui/status-pill';
import { UnitInput } from '@/components/ui/unit-input';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type {
  GhostReferenceInstance,
  ReferenceClearanceResult,
  ReferenceClearanceStatus,
} from '../assembly/ghostReferenceWorkflow';

export interface GhostReferenceClearanceCardProps {
  readonly ghostReferences: readonly GhostReferenceInstance[];
  readonly clearance: ReferenceClearanceResult;
  readonly targetClearanceMm: number;
  readonly onTargetClearanceChange: (nextMm: number) => void;
  readonly onSketchOnReferencePlane?: (event: MouseEvent<HTMLButtonElement>) => void;
  readonly onExportReplacementPartOnly?: () => void;
  readonly onUnpinReference?: (instanceId: string) => void;
}

const STATUS_TONE: Readonly<Record<ReferenceClearanceStatus, StatusPillTone>> = Object.freeze({
  ok: 'ok',
  'below-target': 'warn',
  interference: 'danger',
});

/**
 * Compact replacement-part design card shown whenever at least one imported STEP/mesh envelope
 * is pinned as a locked ghost reference (#1100). Displays live clearance/interference readout,
 * configurable target clearance, BOM/Mass/Export exclusion badge, sketch-on-reference entry,
 * and replacement-part-only export.
 */
export function GhostReferenceClearanceCard({
  ghostReferences,
  clearance,
  targetClearanceMm,
  onTargetClearanceChange,
  onSketchOnReferencePlane,
  onExportReplacementPartOnly,
  onUnpinReference,
}: GhostReferenceClearanceCardProps) {
  const t = useStudioT();

  if (ghostReferences.length === 0) return null;

  const primaryRef = ghostReferences[0];
  const statusTone = STATUS_TONE[clearance.status];
  const statusLabel =
    clearance.status === 'interference'
      ? t('ghostRef.status.interference')
      : clearance.status === 'below-target'
        ? t('ghostRef.status.belowTarget')
        : t('ghostRef.status.ok');

  const formattedClearance =
    clearance.status === 'interference'
      ? `-${clearance.interferenceMm.toFixed(2)}`
      : clearance.minClearanceMm.toFixed(2);

  const handleTargetChange = (raw: string) => {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) {
      onTargetClearanceChange(parsed);
    }
  };

  return (
    <section
      className="card box-border flex w-[288px] max-w-full flex-col gap-2 border border-border/80 bg-[var(--studio-surface-elevated)] p-3 text-[12px] text-foreground shadow-md"
      aria-label={t('ghostRef.cardAria')}
      data-ghost-reference-card="true"
      data-ghost-clearance-status={clearance.status}
      data-ghost-clearance-mm={formattedClearance}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-[13px] font-semibold text-foreground">
            {t('ghostRef.cardTitle')}
          </span>
          <Badge variant="outline" className="shrink-0 font-mono text-[10px]">
            {ghostReferences.length}
          </Badge>
        </div>
        <StatusPill
          tone={statusTone}
          dot
          data-ghost-clearance-badge={clearance.status}
        >
          {statusLabel}
        </StatusPill>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="truncate text-[12px] text-muted-foreground" title={primaryRef.name}>
          {primaryRef.name}
        </span>
        <Badge
          variant="secondary"
          className="shrink-0 text-[10.5px] font-medium text-foreground"
          data-ghost-ref-excluded-badge="true"
        >
          {t('ghostRef.excludedBadge')}
        </Badge>
      </div>

      <div className="grid grid-cols-2 gap-2 rounded-md border border-border/70 bg-[var(--studio-field)] p-2">
        <div className="flex flex-col gap-0.5">
          <span className="text-[11px] text-muted-foreground">
            {clearance.status === 'interference'
              ? t('ghostRef.interferenceLabel')
              : t('ghostRef.minClearanceLabel')}
          </span>
          <span
            className="font-mono text-[13px] font-semibold tabular-nums text-foreground"
            data-ghost-clearance-readout="true"
          >
            {formattedClearance} mm
          </span>
        </div>

        <div className="flex flex-col gap-0.5">
          <label
            htmlFor="ghost-ref-target-clearance"
            className="text-[11px] text-muted-foreground"
          >
            {t('ghostRef.targetClearanceLabel')}
          </label>
          <UnitInput
            id="ghost-ref-target-clearance"
            type="number"
            min={0}
            step={0.1}
            unit="mm"
            aria-label={t('ghostRef.targetClearanceAria')}
            value={String(targetClearanceMm)}
            onChange={e => handleTargetChange(e.currentTarget.value)}
            data-ghost-target-input="true"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {onSketchOnReferencePlane && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="flex-1 whitespace-nowrap text-[12px]"
            onClick={onSketchOnReferencePlane}
            data-ghost-ref-sketch-btn="true"
          >
            {t('ghostRef.sketchOnPlane')}
          </Button>
        )}
        {onExportReplacementPartOnly && (
          <Button
            type="button"
            variant="default"
            size="sm"
            className="primary flex-1 whitespace-nowrap text-[12px]"
            onClick={onExportReplacementPartOnly}
            data-ghost-ref-export-btn="true"
          >
            {t('ghostRef.exportReplacementOnly')}
          </Button>
        )}
      </div>

      {onUnpinReference && (
        <div className="flex justify-end">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="text-[11px] text-muted-foreground"
            onClick={() => onUnpinReference(primaryRef.id)}
            data-ghost-ref-unpin-btn="true"
          >
            {t('ghostRef.unpinAction')}
          </Button>
        </div>
      )}
    </section>
  );
}
