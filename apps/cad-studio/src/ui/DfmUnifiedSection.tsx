/**
 * 1-Call 6-Process Manufacturing DFM & Automated Quote Section (`@barocss/cad-cae/dfm`).
 * Renders process selector (`CNC 3-Axis | CNC 5-Axis | Injection Mold | Sheet Metal | FDM 3D Print | SLA 3D Print`),
 * `0..100` manufacturability score badge, clickable findings that highlight/frame violated faces & edges in 3D,
 * and itemized `1 / 10 / 100` instant quote pricing tiers.
 */
import { useMemo, useState } from 'react';
import type { DfmFinding, DfmMaterialId, DfmProcess } from '@barocss/cad-cae/dfm';
import type { Selection } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { describeMinWallBasis } from '../manufacturing/manufactureQuoteSync';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DFM_UNIFIED_PROCESSES,
  dfmScoreTone,
  evaluateStudioUnifiedDfm,
  resolveDfmFindingFocusTarget,
} from './dfmUnifiedPanelModel';

export interface DfmUnifiedSectionProps {
  readonly doc: StudioDoc;
  readonly bodies: readonly BodyResult[];
  readonly material: DfmMaterialId;
  readonly quantity: number;
  readonly boundingBoxMM?: readonly [number, number, number];
  readonly onFocusFinding?: (
    selection: Selection,
    bounds?: { readonly min: [number, number, number]; readonly max: [number, number, number] },
  ) => void;
}

const SCORE_TONE_CLASSES: Readonly<Record<'ok' | 'warn' | 'error', string>> = Object.freeze({
  ok: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  warn: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  error: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
});

const SEVERITY_BADGE_VARIANT: Readonly<Record<DfmFinding['severity'], 'destructive' | 'secondary' | 'outline'>> = Object.freeze({
  error: 'destructive',
  warning: 'secondary',
  info: 'outline',
});

export function DfmUnifiedSection({
  doc,
  bodies,
  material,
  quantity,
  boundingBoxMM,
  onFocusFinding,
}: DfmUnifiedSectionProps) {
  const t = useStudioT();
  const [process, setProcess] = useState<DfmProcess>('cnc-3axis');
  const [activeFindingId, setActiveFindingId] = useState<string | null>(null);

  const report = useMemo(
    () => evaluateStudioUnifiedDfm(doc, { process, material, quantity }),
    [doc, process, material, quantity],
  );

  const handleClickFinding = (finding: DfmFinding) => {
    setActiveFindingId(finding.id);
    if (!onFocusFinding) return;
    const target = resolveDfmFindingFocusTarget(finding, bodies);
    if (target) {
      onFocusFinding(target.selection, target.bounds);
    }
  };

  const scoreTone = report ? dfmScoreTone(report.manufacturabilityScore) : 'warn';

  return (
    <div
      className="block mb-2 rounded-md border border-border/80 bg-background/60 p-2"
      data-dfm-unified-panel="true"
      aria-label="6-Process Manufacturing DFM & Quote"
    >
      <div className="mb-1.5 flex items-center justify-between gap-1.5">
        <span className="block-title mb-0 min-w-0 break-keep leading-tight">DFM &amp; INSTANT QUOTE (6-PROCESS)</span>
        {report && (
          <span
            data-dfm-score={report.manufacturabilityScore}
            data-dfm-pass={String(report.pass)}
            className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 font-mono text-[10.5px] font-semibold ${SCORE_TONE_CLASSES[scoreTone]}`}
          >
            {report.manufacturabilityScore}/100 · {report.pass ? 'PASS' : 'REVIEW'}
          </span>
        )}
      </div>

      <div
        className="grid grid-cols-3 gap-1"
        role="radiogroup"
        aria-label="DFM manufacturing process"
      >
        {DFM_UNIFIED_PROCESSES.map(item => {
          const active = item.id === process;
          return (
            <Button
              key={item.id}
              type="button"
              size="xs"
              variant={active ? 'default' : 'outline'}
              role="radio"
              aria-checked={active}
              data-dfm-process={item.id}
              className="h-6 px-1.5 text-[10px]"
              onClick={() => {
                setProcess(item.id);
                setActiveFindingId(null);
              }}
            >
              {item.shortLabel}
            </Button>
          );
        })}
      </div>

      {!report ? (
        <div className="empty mt-2">
          Evaluate a solid B-Rep body to run 6-process DFM &amp; instant quoting.
        </div>
      ) : (
        <div className="mt-2 flex flex-col gap-2">
          <div className="text-[11px] leading-snug text-muted-foreground" data-dfm-summary="true">
            {report.summary}
          </div>

          <div className="grid grid-cols-3 gap-1 rounded border border-border/60 bg-muted/20 p-1.5 text-center font-mono text-[10px]">
            {(() => {
              const basis = describeMinWallBasis(report.metrics.minWallMm, boundingBoxMM);
              return (
                <div
                  data-dfm-min-wall-basis="true"
                  title={t('mfg.cost.minWallBasis', { bboxMin: basis.bboxMinMm.toFixed(1) })}
                >
                  <div className="text-[9px] uppercase text-muted-foreground">Min Wall</div>
                  <div className="font-semibold text-foreground">{report.metrics.minWallMm.toFixed(2)} mm</div>
                  {basis.isAnalyticThinEstimate && (
                    <div className="text-[8.5px] text-muted-foreground">2·V/A · {basis.bboxMinMm.toFixed(1)}mm</div>
                  )}
                </div>
              );
            })()}
            <div>
              <div className="text-[9px] uppercase text-muted-foreground">Bores / Bosses</div>
              <div className="font-semibold text-foreground">{report.metrics.boreCount} / {report.metrics.bossCount}</div>
            </div>
            <div>
              <div className="text-[9px] uppercase text-muted-foreground">Setups / Cyc</div>
              <div className="font-semibold text-foreground">
                {report.quote.estimatedSetups}× · {report.quote.cycleTimeMinutes.toFixed(1)}m
              </div>
            </div>
          </div>

          {/* Clickable Findings List -> highlights & focuses violated faces/edges in 3D */}
          <div className="flex flex-col gap-1" data-dfm-findings-list="true">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
              <span>Findings ({report.findings.length})</span>
              {report.findings.length > 0 && (
                <span className="font-normal normal-case">Click to highlight in 3D</span>
              )}
            </div>
            {report.findings.length === 0 ? (
              <div className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] text-emerald-300">
                Zero DFM violations detected for {DFM_UNIFIED_PROCESSES.find(p => p.id === process)?.label}.
              </div>
            ) : (
              report.findings.map(finding => {
                const selected = activeFindingId === finding.id;
                const entityCount = (finding.faceNames?.length ?? 0) + (finding.edgeNames?.length ?? 0);
                return (
                  <button
                    key={finding.id}
                    type="button"
                    data-dfm-finding={finding.code}
                    aria-label={finding.title}
                    aria-pressed={selected}
                    onClick={() => handleClickFinding(finding)}
                    className={`flex w-full flex-col gap-0.5 rounded border px-2 py-1.5 text-left transition-colors ${
                      selected
                        ? 'border-sky-400 bg-sky-500/15'
                        : 'border-border/70 bg-background/70 hover:border-border hover:bg-muted/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-[11px] font-medium text-foreground">
                        {finding.title}
                      </span>
                      <Badge variant={SEVERITY_BADGE_VARIANT[finding.severity]} className="shrink-0 font-mono text-[9px]">
                        {finding.severity.toUpperCase()}
                      </Badge>
                    </div>
                    <div className="font-mono text-[10px] text-muted-foreground">
                      {finding.measured.toFixed(2)} {finding.unit} (limit {finding.limit.toFixed(2)} {finding.unit})
                      {entityCount > 0 ? ` · ${entityCount} ref${entityCount === 1 ? '' : 's'}` : ''}
                    </div>
                    <div className="text-[10.5px] leading-snug text-muted-foreground">
                      {finding.suggestion}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Itemized 1 / 10 / 100 Instant Quote Breakdown */}
          <div className="flex flex-col gap-1" data-dfm-tiers="true">
            <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
              <span>Instant Quote Tiers</span>
              <span className="font-mono font-normal normal-case">{report.quote.materialName}</span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {report.quote.tiers.map(tier => (
                <div
                  key={tier.quantity}
                  data-dfm-tier-qty={tier.quantity}
                  className="flex flex-col rounded border border-border/70 bg-muted/20 px-1.5 py-1 text-center font-mono"
                >
                  <span className="text-[9.5px] text-muted-foreground">Qty {tier.quantity}</span>
                  <span className="text-[11px] font-semibold text-foreground">
                    ${tier.unitPriceUsd.toFixed(2)}/u
                  </span>
                  <span className="text-[9px] text-muted-foreground">
                    ${tier.totalPriceUsd.toFixed(0)} · {tier.leadTimeDays}d
                  </span>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 pt-0.5 font-mono text-[10px] text-muted-foreground">
              <span>Material: ${report.quote.materialUsd.toFixed(2)}</span>
              <span>Machine: ${report.quote.machineUsd.toFixed(2)}</span>
              <span>Setup: ${report.quote.setupUsd.toFixed(2)}</span>
              <span>Tooling: ${report.quote.toolingUsd.toFixed(2)}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
