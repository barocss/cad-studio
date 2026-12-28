import { useEffect, useMemo, useState } from 'react';
import type { BendProcessKind, SheetMaterialGrade } from '@barocss/cad-sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { InspectorSection, MetricCard, MetricGrid } from '@/components/ui/inspector';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { NumericDraftInput } from './NumericDraftInput';
import {
  BEND_ORDER_OPTIONS,
  BEND_PROCESS_OPTIONS,
  BRAKE_ENCLOSURE_PRESETS,
  SHEET_MATERIAL_GRADE_OPTIONS,
  evaluatePressBrakePanel,
  getBrakePreset,
  type BendOrderPresetId,
  type BrakePresetId,
} from './pressBrakeSeqPanelModel';

export interface PressBrakeSeqSectionProps {
  readonly syncedThicknessMM?: number;
  readonly syncedBendRadiusMM?: number;
}

export function PressBrakeSeqSection({
  syncedThicknessMM,
  syncedBendRadiusMM,
}: PressBrakeSeqSectionProps = {}) {
  const t = useStudioT();
  const init = BRAKE_ENCLOSURE_PRESETS[0];
  const [presetId, setPresetId] = useState<BrakePresetId>(init.id);
  const [orderId, setOrderId] = useState<BendOrderPresetId>('short-first');
  const [material, setMaterial] = useState<SheetMaterialGrade>(init.material);
  const [process, setProcess] = useState<BendProcessKind>(init.process);
  const [thicknessMM, setThicknessMM] = useState<number>(syncedThicknessMM ?? init.thicknessMM);
  const [bendRadiusMM, setBendRadiusMM] = useState<number>(syncedBendRadiusMM ?? init.bendRadiusMM);
  const [bendAngleDeg, setBendAngleDeg] = useState<number>(init.bendAngleDeg);
  const [punchHeightMM, setPunchHeightMM] = useState<number>(init.tooling.punchHeightMM);
  const [punchBodyWidthMM, setPunchBodyWidthMM] = useState<number>(init.tooling.punchBodyWidthMM);
  const [gooseneckReliefMM, setGooseneckReliefMM] = useState<number>(init.tooling.gooseneckReliefMM);

  useEffect(() => {
    if (typeof syncedThicknessMM === 'number' && Number.isFinite(syncedThicknessMM) && syncedThicknessMM > 0) {
      setThicknessMM(syncedThicknessMM);
    }
    if (typeof syncedBendRadiusMM === 'number' && Number.isFinite(syncedBendRadiusMM) && syncedBendRadiusMM > 0) {
      setBendRadiusMM(syncedBendRadiusMM);
    }
  }, [syncedThicknessMM, syncedBendRadiusMM]);

  const localizedOrderLabel = (value: BendOrderPresetId, fallback: string): string => {
    if (value === 'short-first') return t('sheetLab.brake.orderShortFirst');
    if (value === 'long-first') return t('sheetLab.brake.orderLongFirst');
    if (value === 'auto-recommended') return t('sheetLab.brake.orderAuto');
    return fallback;
  };

  const localizedProcessLabel = (value: BendProcessKind, fallback: string): string => {
    if (value === 'air-bending') return t('sheetLab.brake.procAirBending');
    if (value === 'bottoming') return t('sheetLab.brake.procBottoming');
    if (value === 'coining') return t('sheetLab.brake.procCoining');
    return fallback;
  };

  const selectPreset = (nextId: BrakePresetId) => {
    const p = getBrakePreset(nextId);
    setPresetId(p.id);
    setMaterial(p.material);
    setProcess(p.process);
    setThicknessMM(p.thicknessMM);
    setBendRadiusMM(p.bendRadiusMM);
    setBendAngleDeg(p.bendAngleDeg);
    setPunchHeightMM(p.tooling.punchHeightMM);
    setPunchBodyWidthMM(p.tooling.punchBodyWidthMM);
    setGooseneckReliefMM(p.tooling.gooseneckReliefMM);
  };

  const evalRes = useMemo(() => {
    try {
      return evaluatePressBrakePanel({
        presetId,
        orderId,
        material,
        process,
        thicknessMM,
        bendRadiusMM,
        bendAngleDeg,
        punchHeightMM,
        punchBodyWidthMM,
        gooseneckReliefMM,
      });
    } catch {
      return null;
    }
  }, [
    presetId,
    orderId,
    material,
    process,
    thicknessMM,
    bendRadiusMM,
    bendAngleDeg,
    punchHeightMM,
    punchBodyWidthMM,
    gooseneckReliefMM,
  ]);

  const maxAbsClear = evalRes
    ? Math.max(20, ...evalRes.simulation.steps.map((s) => Math.abs(s.clearanceMM)))
    : 40;

  return (
    <div className="flex flex-col gap-2.5" data-press-brake-seq-panel="true">
      <InspectorSection
        title={t('sheetLab.brake.title')}
        meta={
          evalRes && (
            <Badge
              variant={evalRes.simulation.collisionFree ? 'secondary' : 'destructive'}
              className="shrink-0 font-mono text-[10px]"
            >
              {evalRes.simulation.collisionFree
                ? t('sheetLab.brake.badgeClear', { mm: evalRes.simulation.minClearanceMM.toFixed(1) })
                : t('sheetLab.brake.badgeClash', { step: (evalRes.simulation.collidingStepIndex ?? 0) + 1 })}
            </Badge>
          )
        }
      >
        <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
          <span>{t('sheetLab.brake.presetLabel')}</span>
          <Select value={presetId} onValueChange={(v) => selectPreset(v as BrakePresetId)}>
            <SelectTrigger className="h-7 text-[11px]" data-cad-field="brake-enclosure-preset">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {BRAKE_ENCLOSURE_PRESETS.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>

        <div className="flex flex-col gap-1.5">
          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('sheetLab.brake.bendOrder')}</span>
            <Select value={orderId} onValueChange={(v) => setOrderId(v as BendOrderPresetId)}>
              <SelectTrigger className="h-7 text-[11px]" data-cad-field="brake-order-select">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {BEND_ORDER_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {localizedOrderLabel(o.value, o.label)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('sheetLab.brake.sheetAlloy')}</span>
            <Select value={material} onValueChange={(v) => setMaterial(v as SheetMaterialGrade)}>
              <SelectTrigger className="h-7 text-[11px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SHEET_MATERIAL_GRADE_OPTIONS.map((m) => (
                  <SelectItem key={m.value} value={m.value}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('sheetLab.field.thickT')}</span>
            <NumericDraftInput
              commitOnChange
              ariaLabel={t('sheetLab.field.thickT')}
              rule={{ min: 0.4, step: 0.2 }}
              value={thicknessMM}
              onCommit={setThicknessMM}
              className="h-6 px-1.5 font-mono text-[11px]"
              dataAttr={{ 'data-cad-field': 'brake-thickness' }}
            />
          </label>
          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('sheetLab.brake.insideR')}</span>
            <NumericDraftInput
              commitOnChange
              ariaLabel={t('sheetLab.brake.insideR')}
              rule={{ min: 0.2, step: 0.5 }}
              value={bendRadiusMM}
              onCommit={setBendRadiusMM}
              className="h-6 px-1.5 font-mono text-[11px]"
              dataAttr={{ 'data-cad-field': 'brake-radius' }}
            />
          </label>
          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('sheetLab.brake.angleDeg')}</span>
            <NumericDraftInput
              commitOnChange
              ariaLabel={t('sheetLab.brake.angleDeg')}
              rule={{ min: 15, max: 165, step: 5 }}
              value={bendAngleDeg}
              onCommit={setBendAngleDeg}
              className="h-6 px-1.5 font-mono text-[11px]"
              dataAttr={{ 'data-cad-field': 'brake-angle' }}
            />
          </label>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('sheetLab.brake.punchH')}</span>
            <NumericDraftInput
              commitOnChange
              ariaLabel={t('sheetLab.brake.punchH')}
              rule={{ min: 40, step: 5 }}
              value={punchHeightMM}
              onCommit={setPunchHeightMM}
              className="h-6 px-1.5 font-mono text-[11px]"
            />
          </label>
          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('sheetLab.brake.punchW')}</span>
            <NumericDraftInput
              commitOnChange
              ariaLabel={t('sheetLab.brake.punchW')}
              rule={{ min: 15, step: 5 }}
              value={punchBodyWidthMM}
              onCommit={setPunchBodyWidthMM}
              className="h-6 px-1.5 font-mono text-[11px]"
            />
          </label>
          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('sheetLab.brake.relief')}</span>
            <NumericDraftInput
              commitOnChange
              ariaLabel={t('sheetLab.brake.relief')}
              rule={{ min: 0, step: 4 }}
              value={gooseneckReliefMM}
              onCommit={setGooseneckReliefMM}
              className="h-6 px-1.5 font-mono text-[11px]"
            />
          </label>
        </div>

        <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
          <span>{t('sheetLab.brake.processLabel')}</span>
          <Select value={process} onValueChange={(v) => setProcess(v as BendProcessKind)}>
            <SelectTrigger className="h-7 text-[11px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {BEND_PROCESS_OPTIONS.map((p) => (
                <SelectItem key={p.value} value={p.value}>
                  {localizedProcessLabel(p.value, p.label)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>

        {evalRes && (
          <>
            <div className="rounded-md border border-[var(--line-soft)] bg-[var(--panel-2)] p-2">
              <div className="mb-1 flex items-center justify-between text-[10px] text-[var(--muted)]">
                <span>{t('sheetLab.brake.gooseneckClearance')}</span>
                <span className="font-mono text-foreground">
                  {t('sheetLab.brake.minClearance', { mm: evalRes.simulation.minClearanceMM.toFixed(1) })}
                </span>
              </div>
              <svg
                viewBox="0 0 220 88"
                className="h-[88px] w-full"
                role="img"
                aria-label="Press brake bend step clearance bar chart"
              >
                <line x1={70} y1={6} x2={70} y2={82} stroke="var(--muted)" strokeWidth={0.9} strokeDasharray="3 2" />
                {evalRes.simulation.steps.map((st, idx) => {
                  const y = 10 + idx * 18;
                  const barPx = Math.min(130, (Math.abs(st.clearanceMM) / maxAbsClear) * 110);
                  const x = st.clearanceMM >= 0 ? 70 : Math.max(8, 70 - barPx);
                  return (
                    <g key={st.flangeId}>
                      <text
                        x={4}
                        y={y + 10}
                        fill="var(--muted)"
                        fontSize={8.5}
                        fontFamily="ui-monospace, monospace"
                      >
                        {idx + 1}. {st.side.toUpperCase()}
                      </text>
                      <rect
                        x={x}
                        y={y + 2}
                        width={Math.max(4, barPx)}
                        height={11}
                        rx={2}
                        fill={st.collision ? '#ef4444' : 'var(--accent)'}
                        fillOpacity={0.85}
                      />
                      <text
                        x={216}
                        y={y + 10}
                        textAnchor="end"
                        fill={st.collision ? '#fca5a5' : '#e2e8f0'}
                        fontSize={8.5}
                        fontFamily="ui-monospace, monospace"
                      >
                        {st.clearanceMM >= 0 ? '+' : ''}
                        {st.clearanceMM.toFixed(1)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {!evalRes.simulation.collisionFree && orderId !== 'auto-recommended' && (
              <Button
                type="button"
                size="xs"
                variant="default"
                onClick={() => setOrderId('auto-recommended')}
                className="w-full"
                data-cad-action="apply-recommended-bend-order"
              >
                {t('sheetLab.brake.applySafeOrder', {
                  order: evalRes.simulation.recommendedOrder.map((s) => s[0].toUpperCase()).join('→'),
                })}
              </Button>
            )}

            <MetricGrid>
              <MetricCard
                label={t('sheetLab.brake.kFactor')}
                value={`${evalRes.kLookup.kFactor.toFixed(3)} (${evalRes.kLookup.rOverT.toFixed(1)})`}
              />
              <MetricCard
                label={t('sheetLab.brake.bendAllowance')}
                value={`${evalRes.kLookup.bendAllowanceMM.toFixed(2)} mm`}
              />
              <MetricCard
                label={t('sheetLab.brake.outsideSetback')}
                value={`${evalRes.kLookup.outsideSetbackMM.toFixed(2)} mm`}
              />
              <MetricCard
                label={t('sheetLab.brake.bendDeduction')}
                value={`${evalRes.kLookup.bendDeductionMM.toFixed(2)} mm`}
              />
            </MetricGrid>
          </>
        )}
      </InspectorSection>
    </div>
  );
}
