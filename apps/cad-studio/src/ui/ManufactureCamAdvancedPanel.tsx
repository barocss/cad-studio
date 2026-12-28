import { useMemo, useState } from 'react';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';
import type { FiveAxisRtcpDialect } from '@barocss/cad-cae';
import type {
  EdmWorkpieceMaterial,
  LaserCuttingMaterial,
  MachiningMaterialId,
  NdtAcousticMaterial,
  TurningWorkpieceMaterialId,
} from '@barocss/cad-cae/manufacturing';
import type { BodyResult } from '@barocss/cad-model/engine';
import { evaluateStudioWorkholdingAndCam } from '../viewport/manufactureLiveEngine';
import {
  validateKienzleCutDraft,
  type KienzleCutDraftText,
  type KienzleCutFieldKey,
} from '../cam/camCutParamValidation';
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
  CUTTING_MATERIAL_OPTIONS,
  DEFAULT_CUTTING_PHYSICS_INPUT,
  END_MILL_DIAMETER_PRESETS,
  runMillingCuttingPhysics,
  type CuttingPhysicsInput,
} from './manufactureCuttingPhysicsModel';
import {
  LASER_MATERIAL_OPTIONS,
  LASER_SOURCE_PRESETS,
  TURNING_MATERIAL_OPTIONS,
  runLaserOpticsCalc,
  runTurningOperationCalc,
} from './manufactureTurningLaserModel';
import {
  EDM_MATERIAL_OPTIONS,
  NDT_MATERIAL_OPTIONS,
  ULTRASONIC_NDT_PRESETS,
  WIRE_EDM_PRESETS,
  runUltrasonicNdtCalc,
  runWireEdmCalc,
} from './manufactureEdmNdtModel';
import { StudioGcodeGateBar } from './StudioGcodeGateBar';

export interface ManufactureCamAdvancedPanelProps {
  bodies: readonly BodyResult[];
}

type CamAdvancedSection = 'cutting-physics' | 'lathe-laser' | 'fixture-5axis' | 'edm-ndt';

const CAM_ADVANCED_SECTIONS: readonly { readonly id: CamAdvancedSection; readonly labelKey: StudioI18nKey }[] = Object.freeze([
  { id: 'cutting-physics', labelKey: 'cam.adv.section.mill' },
  { id: 'lathe-laser', labelKey: 'cam.adv.section.lathe' },
  { id: 'fixture-5axis', labelKey: 'cam.adv.section.fiveAxis' },
  { id: 'edm-ndt', labelKey: 'cam.adv.section.edmNdt' },
]);

function downloadText(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ManufactureCamAdvancedPanel({ bodies }: ManufactureCamAdvancedPanelProps) {
  const t = useStudioT();
  const [openSection, setOpenSection] = useState<CamAdvancedSection | null>(null);
  const [dialect, setDialect] = useState<FiveAxisRtcpDialect>('fanuc-g43.4');
  const [cutInput, setCutInput] = useState<CuttingPhysicsInput>(DEFAULT_CUTTING_PHYSICS_INPUT);
  const [cutDraft, setCutDraft] = useState<KienzleCutDraftText>(() => ({
    spindleRpm: String(DEFAULT_CUTTING_PHYSICS_INPUT.spindleRpm),
    axialDepthMM: String(DEFAULT_CUTTING_PHYSICS_INPUT.axialDepthMM),
    radialEngagementMM: String(DEFAULT_CUTTING_PHYSICS_INPUT.radialEngagementMM),
    feedPerToothMM: String(DEFAULT_CUTTING_PHYSICS_INPUT.feedPerToothMM),
    fluteCount: String(DEFAULT_CUTTING_PHYSICS_INPUT.fluteCount),
    toolOverhangMM: String(DEFAULT_CUTTING_PHYSICS_INPUT.toolOverhangMM),
  }));
  const cutValidation = useMemo(
    () => validateKienzleCutDraft(cutDraft, cutInput.toolDiameterMM),
    [cutDraft, cutInput.toolDiameterMM],
  );
  const cutErrorEntries = useMemo(
    () => Object.entries(cutValidation.errors) as [KienzleCutFieldKey, NonNullable<typeof cutValidation.errors[KienzleCutFieldKey]>][],
    [cutValidation.errors],
  );

  // CNC Turning inputs
  const [turnMaterial, setTurnMaterial] = useState<TurningWorkpieceMaterialId>('aisi-1045-steel');
  const [turnDiaMM, setTurnDiaMM] = useState<number>(50);
  const [turnLenMM, setTurnLenMM] = useState<number>(120);
  const [turnVc, setTurnVc] = useState<number>(180);
  const [turnFeed, setTurnFeed] = useState<number>(0.22);
  const [turnAp, setTurnAp] = useState<number>(1.5);
  const [turnNoseR, setTurnNoseR] = useState<number>(0.8);

  // ISO 11146 Laser Cutting Optics inputs
  const [laserSourceId, setLaserSourceId] = useState<string>(LASER_SOURCE_PRESETS[0].id);
  const [laserMaterial, setLaserMaterial] = useState<LaserCuttingMaterial>('mild-steel');
  const [laserPowerW, setLaserPowerW] = useState<number>(3000);
  const [laserThickMM, setLaserThickMM] = useState<number>(4.0);
  const [laserFocalMM, setLaserFocalMM] = useState<number>(125);
  const [laserBeamMM, setLaserBeamMM] = useState<number>(20);

  // Wire EDM & Ultrasonic NDT inputs
  const initEdm = WIRE_EDM_PRESETS[0];
  const [edmPresetId, setEdmPresetId] = useState<string>(initEdm.id);
  const [edmMaterial, setEdmMaterial] = useState<EdmWorkpieceMaterial>(initEdm.material);
  const [edmThickMM, setEdmThickMM] = useState<number>(initEdm.workpieceThicknessMM);
  const [edmWireMM, setEdmWireMM] = useState<number>(initEdm.wireDiameterMM);
  const [edmCurrentA, setEdmCurrentA] = useState<number>(initEdm.peakCurrentA);
  const [edmTonUs, setEdmTonUs] = useState<number>(initEdm.pulseOnUs);
  const [edmToffUs, setEdmToffUs] = useState<number>(initEdm.pulseOffUs);
  const [edmLenMM, setEdmLenMM] = useState<number>(initEdm.profileLengthMM);
  const [edmTaperDeg, setEdmTaperDeg] = useState<number>(initEdm.taperAngleDeg);

  const initNdt = ULTRASONIC_NDT_PRESETS[0];
  const [ndtPresetId, setNdtPresetId] = useState<string>(initNdt.id);
  const [ndtMaterial, setNdtMaterial] = useState<NdtAcousticMaterial>(initNdt.testMaterial);
  const [ndtFreqMHz, setNdtFreqMHz] = useState<number>(initNdt.frequencyMHz);
  const [ndtDiaMM, setNdtDiaMM] = useState<number>(initNdt.elementDiameterMM);
  const [ndtWedgeDeg, setNdtWedgeDeg] = useState<number>(initNdt.wedgeIncidentAngleDeg);
  const [ndtThickMM, setNdtThickMM] = useState<number>(initNdt.plateThicknessMM);
  const [ndtFlawMM, setNdtFlawMM] = useState<number>(initNdt.flawSoundPathMM);

  const applyEdmPreset = (id: string) => {
    setEdmPresetId(id);
    const p = WIRE_EDM_PRESETS.find((x) => x.id === id);
    if (!p) return;
    setEdmMaterial(p.material);
    setEdmThickMM(p.workpieceThicknessMM);
    setEdmWireMM(p.wireDiameterMM);
    setEdmCurrentA(p.peakCurrentA);
    setEdmTonUs(p.pulseOnUs);
    setEdmToffUs(p.pulseOffUs);
    setEdmLenMM(p.profileLengthMM);
    setEdmTaperDeg(p.taperAngleDeg);
  };

  const applyNdtPreset = (id: string) => {
    setNdtPresetId(id);
    const p = ULTRASONIC_NDT_PRESETS.find((x) => x.id === id);
    if (!p) return;
    setNdtMaterial(p.testMaterial);
    setNdtFreqMHz(p.frequencyMHz);
    setNdtDiaMM(p.elementDiameterMM);
    setNdtWedgeDeg(p.wedgeIncidentAngleDeg);
    setNdtThickMM(p.plateThicknessMM);
    setNdtFlawMM(p.flawSoundPathMM);
  };

  const report = useMemo(
    () => evaluateStudioWorkholdingAndCam(bodies, dialect),
    [bodies, dialect],
  );

  const physics = useMemo(() => {
    if (!cutValidation.valid || !cutValidation.parsed) return null;
    try {
      return runMillingCuttingPhysics({
        ...cutInput,
        ...cutValidation.parsed,
      });
    } catch {
      return null;
    }
  }, [cutInput, cutValidation]);

  const turningResult = useMemo(() => {
    try {
      return runTurningOperationCalc({
        material: turnMaterial,
        workpieceDiameterMM: turnDiaMM,
        cutLengthMM: turnLenMM,
        cuttingSpeedMPerMin: turnVc,
        feedPerRevMM: turnFeed,
        depthOfCutMM: turnAp,
        toolNoseRadiusMM: turnNoseR,
      });
    } catch {
      return null;
    }
  }, [turnMaterial, turnDiaMM, turnLenMM, turnVc, turnFeed, turnAp, turnNoseR]);

  const laserResult = useMemo(() => {
    try {
      return runLaserOpticsCalc({
        sourceId: laserSourceId,
        material: laserMaterial,
        laserPowerW,
        plateThicknessMM: laserThickMM,
        focalLengthMM: laserFocalMM,
        collimatedBeamMM: laserBeamMM,
      });
    } catch {
      return null;
    }
  }, [laserSourceId, laserMaterial, laserPowerW, laserThickMM, laserFocalMM, laserBeamMM]);

  const edmResult = useMemo(() => {
    try {
      return runWireEdmCalc({
        material: edmMaterial,
        workpieceThicknessMM: edmThickMM,
        wireDiameterMM: edmWireMM,
        peakCurrentA: edmCurrentA,
        pulseOnUs: edmTonUs,
        pulseOffUs: edmToffUs,
        profileLengthMM: edmLenMM,
        taperAngleDeg: edmTaperDeg,
      });
    } catch {
      return null;
    }
  }, [edmMaterial, edmThickMM, edmWireMM, edmCurrentA, edmTonUs, edmToffUs, edmLenMM, edmTaperDeg]);

  const ndtResult = useMemo(() => {
    try {
      return runUltrasonicNdtCalc({
        testMaterial: ndtMaterial,
        frequencyMHz: ndtFreqMHz,
        elementDiameterMM: ndtDiaMM,
        wedgeIncidentAngleDeg: ndtWedgeDeg,
        plateThicknessMM: ndtThickMM,
        flawSoundPathMM: ndtFlawMM,
      });
    } catch {
      return null;
    }
  }, [ndtMaterial, ndtFreqMHz, ndtDiaMM, ndtWedgeDeg, ndtThickMM, ndtFlawMM]);

  if (!report) return null;

  const updateCut = (patch: Partial<CuttingPhysicsInput>) => {
    setCutInput((prev) => ({ ...prev, ...patch }));
  };

  const updateCutDraftField = (field: KienzleCutFieldKey, rawValue: string) => {
    setCutDraft((prev) => {
      const next = { ...prev, [field]: rawValue };
      const checked = validateKienzleCutDraft(next, cutInput.toolDiameterMM);
      if (checked.valid && checked.parsed) {
        setCutInput((curr) => ({ ...curr, ...checked.parsed! }));
      }
      return next;
    });
  };

  const toggleSection = (id: CamAdvancedSection) => {
    setOpenSection((prev) => (prev === id ? null : id));
  };

  return (
    <div className="mt-2.5 flex flex-col gap-2" data-mfg-cam-advanced="true" data-mfg-cam-accordion="true">
      <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
        {t('cam.adv.heading')}
      </div>
      <div className="flex flex-col gap-1">
        {CAM_ADVANCED_SECTIONS.map((sec) => {
          const isOpen = openSection === sec.id;
          return (
            <Button
              key={sec.id}
              type="button"
              size="xs"
              variant={isOpen ? 'secondary' : 'outline'}
              className="w-full justify-between text-[11px]"
              aria-expanded={isOpen}
              data-cam-adv-toggle={sec.id}
              onClick={() => toggleSection(sec.id)}
            >
              <span>{t(sec.labelKey)}</span>
              <span>{isOpen ? '▾' : '▸'}</span>
            </Button>
          );
        })}
      </div>

      {openSection === 'cutting-physics' ? (
        <div className="flex flex-col gap-2.5" data-mfg-cutting-physics="true">
          <InspectorSection title={t('cam.adv.kienzleTitle')}>
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('cam.adv.workpieceMaterial')}</span>
              <Select
                value={cutInput.material}
                onValueChange={(v) => updateCut({ material: v as MachiningMaterialId })}
              >
                <SelectTrigger className="h-7 text-[11px]" data-cad-field="cam-cut-material">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CUTTING_MATERIAL_OPTIONS.map((m) => (
                    <SelectItem key={m.value} value={m.value}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>

            <div className="flex flex-wrap items-center gap-1">
              {END_MILL_DIAMETER_PRESETS.map((d) => (
                <Button
                  key={d}
                  type="button"
                  size="xs"
                  variant={cutInput.toolDiameterMM === d ? 'secondary' : 'outline'}
                  onClick={() => {
                    const nextAe = Math.min(cutInput.radialEngagementMM, d);
                    updateCut({
                      toolDiameterMM: d,
                      radialEngagementMM: nextAe,
                    });
                    setCutDraft((prev) => ({ ...prev, radialEngagementMM: String(nextAe) }));
                  }}
                >
                  Ø{d}
                </Button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>RPM</span>
                <Input
                  type="number"
                  min="500"
                  step="500"
                  value={cutDraft.spindleRpm}
                  aria-invalid={cutValidation.errors.spindleRpm ? true : undefined}
                  onChange={(e) => updateCutDraftField('spindleRpm', e.target.value)}
                  className="h-6 px-1.5 font-mono text-[11px]"
                  data-cad-field="cam-cut-rpm"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>ap (mm)</span>
                <Input
                  type="number"
                  min="0.2"
                  step="0.5"
                  value={cutDraft.axialDepthMM}
                  aria-invalid={cutValidation.errors.axialDepthMM ? true : undefined}
                  onChange={(e) => updateCutDraftField('axialDepthMM', e.target.value)}
                  className="h-6 px-1.5 font-mono text-[11px]"
                  data-cad-field="cam-cut-ap"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>ae (mm)</span>
                <Input
                  type="number"
                  min="0.2"
                  step="0.5"
                  value={cutDraft.radialEngagementMM}
                  aria-invalid={cutValidation.errors.radialEngagementMM ? true : undefined}
                  onChange={(e) => updateCutDraftField('radialEngagementMM', e.target.value)}
                  className="h-6 px-1.5 font-mono text-[11px]"
                  data-cad-field="cam-cut-ae"
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>fz (mm)</span>
                <Input
                  type="number"
                  min="0.005"
                  step="0.01"
                  value={cutDraft.feedPerToothMM}
                  aria-invalid={cutValidation.errors.feedPerToothMM ? true : undefined}
                  onChange={(e) => updateCutDraftField('feedPerToothMM', e.target.value)}
                  className="h-6 px-1.5 font-mono text-[11px]"
                  data-cad-field="cam-cut-fz"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('cam.adv.field.flutes')}</span>
                <Input
                  type="number"
                  min="1"
                  max="8"
                  step="1"
                  value={cutDraft.fluteCount}
                  aria-invalid={cutValidation.errors.fluteCount ? true : undefined}
                  onChange={(e) => updateCutDraftField('fluteCount', e.target.value)}
                  className="h-6 px-1.5 font-mono text-[11px]"
                  data-cad-field="cam-cut-flutes"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('cam.adv.field.stickout')}</span>
                <Input
                  type="number"
                  min="10"
                  step="5"
                  value={cutDraft.toolOverhangMM}
                  aria-invalid={cutValidation.errors.toolOverhangMM ? true : undefined}
                  onChange={(e) => updateCutDraftField('toolOverhangMM', e.target.value)}
                  className="h-6 px-1.5 font-mono text-[11px]"
                  data-cad-field="cam-cut-stickout"
                />
              </label>
            </div>

            {cutErrorEntries.length > 0 && (
              <ul
                className="flex flex-col gap-0.5 rounded border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-[11px] text-destructive"
                role="alert"
                data-cam-cut-validation-errors="true"
              >
                {cutErrorEntries.map(([field, msg]) => (
                  <li key={field} data-cam-cut-error={field}>
                    {t(msg.key, msg.params ? { ...msg.params } : undefined)}
                  </li>
                ))}
                <li className="text-[10.5px] text-muted-foreground">{t('cam.adv.blockedNotice')}</li>
              </ul>
            )}

            {physics && (
              <Button
                type="button"
                size="xs"
                variant="secondary"
                onClick={() => {
                  const optimal = Math.round(physics.economicOptimalRpm);
                  updateCut({ spindleRpm: optimal });
                  setCutDraft((prev) => ({ ...prev, spindleRpm: String(optimal) }));
                }}
                data-cad-action="cam-apply-optimal-rpm"
              >
                {t('cam.adv.applyOptimalRpm', { rpm: Math.round(physics.economicOptimalRpm).toLocaleString() })}
              </Button>
            )}
          </InspectorSection>

          {physics && (
            <InspectorSection
              title={t('cam.adv.forcesTitle')}
              meta={
                <Badge
                  variant={physics.withinMachineAndToleranceLimits ? 'secondary' : 'destructive'}
                  className="font-mono text-[10px]"
                >
                  {physics.withinMachineAndToleranceLimits ? t('cam.adv.safeCut') : t('cam.adv.limitExceeded')}
                </Badge>
              }
            >
              <MetricGrid>
                <MetricCard
                  label={t('cam.adv.metric.mrr')}
                  value={`${physics.materialRemovalRateCm3PerMin.toFixed(1)} cm³/min`}
                />
                <MetricCard
                  label={t('cam.adv.metric.spindlePower')}
                  value={`${physics.motorSpindlePowerKW.toFixed(2)} kW`}
                />
                <MetricCard
                  label={t('cam.adv.metric.peakLateralForce')}
                  value={`${physics.peakResultantLateralForceN.toFixed(0)} N`}
                />
                <MetricCard
                  label={t('cam.adv.metric.toolDeflection')}
                  value={`${physics.toolDeflectionMicrons.toFixed(1)} μm`}
                />
                <MetricCard
                  label={t('cam.adv.metric.taylorToolLife')}
                  value={`${physics.taylorToolLifeMin.toFixed(0)} min`}
                />
                <MetricCard
                  label={t('cam.adv.metric.surfaceRa')}
                  value={`${physics.theoreticalRoughnessRaMicrons.toFixed(2)} μm`}
                />
                <MetricCard
                  label={t('cam.adv.metric.feedSpeed')}
                  value={`${Math.round(physics.feedRateMMPerMin)} mm/min · Vc ${physics.cuttingSpeedMPerMin.toFixed(0)} m/min`}
                  wide
                />
              </MetricGrid>
            </InspectorSection>
          )}
        </div>
      ) : openSection === 'lathe-laser' ? (
        <div className="flex flex-col gap-2.5" data-mfg-lathe-laser="true">
          <InspectorSection
            title={t('cam.adv.latheTitle')}
            meta={
              turningResult && (
                <Badge variant="secondary" className="font-mono text-[10px]">
                  Ra {turningResult.theoreticalRoughnessRaUM.toFixed(2)} μm
                </Badge>
              )
            }
          >
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('cam.adv.workpieceAlloy')}</span>
              <Select value={turnMaterial} onValueChange={(v) => setTurnMaterial(v as TurningWorkpieceMaterialId)}>
                <SelectTrigger className="h-7 text-[11px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TURNING_MATERIAL_OPTIONS.map((opt) => (
                    <SelectItem key={opt.id} value={opt.id}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>

            <div className="grid grid-cols-3 gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('cam.adv.field.diaD')}</span>
                <Input
                  type="number"
                  min="6"
                  step="5"
                  value={turnDiaMM}
                  onChange={(e) => setTurnDiaMM(Math.max(6, Number(e.target.value) || 40))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('cam.adv.field.lenL')}</span>
                <Input
                  type="number"
                  min="5"
                  step="10"
                  value={turnLenMM}
                  onChange={(e) => setTurnLenMM(Math.max(5, Number(e.target.value) || 100))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>Vc (m/min)</span>
                <Input
                  type="number"
                  min="20"
                  step="15"
                  value={turnVc}
                  onChange={(e) => setTurnVc(Math.max(20, Number(e.target.value) || 150))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('cam.adv.field.feedF')}</span>
                <Input
                  type="number"
                  min="0.04"
                  step="0.04"
                  value={turnFeed}
                  onChange={(e) => setTurnFeed(Math.max(0.04, Number(e.target.value) || 0.2))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('cam.adv.field.depthAp')}</span>
                <Input
                  type="number"
                  min="0.2"
                  step="0.25"
                  value={turnAp}
                  onChange={(e) => setTurnAp(Math.max(0.2, Number(e.target.value) || 1.5))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('cam.adv.field.noseR')}</span>
                <Input
                  type="number"
                  min="0.2"
                  step="0.2"
                  value={turnNoseR}
                  onChange={(e) => setTurnNoseR(Math.max(0.2, Number(e.target.value) || 0.8))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
            </div>

            {turningResult && (
              <>
                {turningResult.minCostCuttingSpeedMPerMin != null && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => setTurnVc(Math.round(turningResult.minCostCuttingSpeedMPerMin!))}
                  >
                    {t('cam.adv.applyMinCostVc', { vc: Math.round(turningResult.minCostCuttingSpeedMPerMin) })}
                  </Button>
                )}
                <MetricGrid>
                  <MetricCard
                    label={t('cam.adv.metric.tangentialFc')}
                    value={`${Math.round(turningResult.tangentialForceFcN)} N`}
                  />
                  <MetricCard
                    label={t('cam.adv.metric.motorPower')}
                    value={`${turningResult.requiredMotorPowerKW.toFixed(2)} kW`}
                  />
                  <MetricCard
                    label={t('cam.adv.metric.toolLifeParts')}
                    value={t('cam.adv.value.toolLifeParts', {
                      min: turningResult.taylorToolLifeMin.toFixed(1),
                      pcs: Math.floor(turningResult.partsPerCuttingEdge),
                    })}
                    wide
                  />
                  <MetricCard
                    label={t('cam.adv.metric.spindleMrr')}
                    value={`${Math.round(turningResult.spindleRPM)} rpm · ${turningResult.mrrCm3PerMin.toFixed(1)} cm³/m`}
                    wide
                  />
                  {turningResult.costPerPart != null && (
                    <MetricCard
                      label={t('cam.adv.metric.estCostPart')}
                      value={`$${turningResult.costPerPart.toFixed(2)}`}
                      wide
                    />
                  )}
                </MetricGrid>
              </>
            )}
          </InspectorSection>

          <InspectorSection
            title={t('cam.adv.laserTitle')}
            meta={
              laserResult && (
                <Badge
                  variant={laserResult.depthOfFocusCoversPlate ? 'secondary' : 'warn'}
                  className="font-mono text-[10px]"
                >
                  {laserResult.depthOfFocusCoversPlate ? t('cam.adv.badge.dofOk') : t('cam.adv.badge.thickPlate')}
                </Badge>
              )
            }
          >
            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('cam.adv.laserSource')}</span>
              <Select value={laserSourceId} onValueChange={setLaserSourceId}>
                <SelectTrigger className="h-7 text-[11px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LASER_SOURCE_PRESETS.map((src) => (
                    <SelectItem key={src.id} value={src.id}>
                      {src.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>

            <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
              <span>{t('cam.adv.sheetMaterial')}</span>
              <Select value={laserMaterial} onValueChange={(v) => setLaserMaterial(v as LaserCuttingMaterial)}>
                <SelectTrigger className="h-7 text-[11px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LASER_MATERIAL_OPTIONS.map((opt) => (
                    <SelectItem key={opt.id} value={opt.id}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('cam.adv.field.laserPower')}</span>
                <Input
                  type="number"
                  min="100"
                  step="500"
                  value={laserPowerW}
                  onChange={(e) => setLaserPowerW(Math.max(100, Number(e.target.value) || 2000))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('cam.adv.field.thicknessT')}</span>
                <Input
                  type="number"
                  min="0.5"
                  step="1"
                  value={laserThickMM}
                  onChange={(e) => setLaserThickMM(Math.max(0.5, Number(e.target.value) || 3))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('cam.adv.field.focalLen')}</span>
                <Input
                  type="number"
                  min="50"
                  step="25"
                  value={laserFocalMM}
                  onChange={(e) => setLaserFocalMM(Math.max(50, Number(e.target.value) || 125))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('cam.adv.field.beamDia')}</span>
                <Input
                  type="number"
                  min="6"
                  step="2"
                  value={laserBeamMM}
                  onChange={(e) => setLaserBeamMM(Math.max(6, Number(e.target.value) || 20))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
            </div>

            {laserResult && (
              <MetricGrid>
                <MetricCard
                  label={t('cam.adv.metric.estCutSpeed')}
                  value={`${laserResult.estimatedCutSpeedMPerMin.toFixed(1)} m/min`}
                />
                <MetricCard
                  label={t('cam.adv.metric.focusSpot')}
                  value={`${laserResult.focusedSpotDiameterUm.toFixed(1)} μm`}
                />
                <MetricCard
                  label={t('cam.adv.metric.dofKerf')}
                  value={`${laserResult.depthOfFocusMM.toFixed(2)} mm · ${laserResult.effectiveKerfWidthMM.toFixed(3)} mm`}
                  wide
                />
                <MetricCard
                  label={t('cam.adv.metric.peakIrradiance')}
                  value={`${(laserResult.peakIrradianceWPerCm2 / 1e6).toFixed(1)} MW/cm²`}
                  wide
                />
              </MetricGrid>
            )}
          </InspectorSection>
        </div>
      ) : openSection === 'fixture-5axis' ? (
        <InspectorSection title={t('cam.adv.workholdingTitle')}>
          <MetricGrid>
            <MetricCard
              label={t('cam.adv.metric.fixture321')}
              value={report.formClosure.deterministic6Dof ? t('cam.adv.badge.sixDofLocked') : t('cam.adv.badge.underConstrained')}
            />
            <MetricCard
              label={t('cam.adv.metric.clampDeflection')}
              value={`${report.workholding.maxClampingDeflectionMM.toFixed(4)} mm`}
            />
            <MetricCard
              label={t('cam.adv.metric.fiveAxisSwarf')}
              value={t('cam.adv.value.swarfStatus', {
                count: report.fiveAxis.waypoints.length,
                status: report.fiveAxis.collisionFree ? t('cam.adv.status.clear') : t('cam.adv.status.check'),
              })}
              wide
            />
            <MetricCard
              label={t('cam.adv.metric.cmmDmis')}
              value={t('cam.adv.value.cmmStatus', {
                count: report.cmmFeatureCount,
                status: report.cmm.allPassed ? t('cam.adv.status.as9102Pass') : t('cam.adv.status.check'),
              })}
              wide
            />
          </MetricGrid>

          <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
            <span>{t('cam.adv.rtcpDialect')}</span>
            <Select value={dialect} onValueChange={(v) => setDialect(v as FiveAxisRtcpDialect)}>
              <SelectTrigger aria-label={t('cam.adv.rtcpDialect')} className="h-7 text-[11px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="fanuc-g43.4">Fanuc G43.4 (TCPM)</SelectItem>
                <SelectItem value="siemens-traori">Siemens 840D TRAORI</SelectItem>
              </SelectContent>
            </Select>
          </label>

          <StudioGcodeGateBar
            inputSignature={`5axis:${report.bodyKey}:${dialect}:${report.fiveAxis.waypoints.length}`}
            filename={dialect === 'fanuc-g43.4' ? 'part-5axis-fanuc.nc' : 'part-5axis-siemens.mpf'}
            previewArtifact={report.rtcpPreviewArtifact}
            buildReleaseArtifact={report.buildRtcpReleaseArtifact}
            buildBypassArtifact={report.buildRtcpBypassArtifact}
            downloadActionAttr="download-5axis-gcode"
          />

          <div className="flex flex-wrap gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-mfg-download-dmis="true"
              onClick={() => downloadText('part-inspection.dmi', report.cmm.dmisProgram)}
            >
              {t('cam.adv.exportDmis')}
            </Button>
          </div>
        </InspectorSection>
      ) : openSection === 'edm-ndt' ? (
        <div className="flex flex-col gap-2.5" data-mfg-edm-ndt="true">
          <InspectorSection
            title={t('cam.adv.edmTitle')}
            meta={
              edmResult ? (
                <Badge
                  variant={edmResult.wireBreakRisk ? 'destructive' : 'secondary'}
                  className="font-mono text-[10px]"
                >
                  {edmResult.wireBreakRisk ? t('cam.adv.badge.wireBreakRisk') : `Ra ${edmResult.estimatedRaUm.toFixed(2)} μm`}
                </Badge>
              ) : null
            }
          >
            <div className="flex flex-col gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                {t('cam.adv.edmPreset')}
                <Select value={edmPresetId} onValueChange={applyEdmPreset}>
                  <SelectTrigger size="sm" aria-label={t('cam.adv.aria.edmPreset')} className="h-6 w-full text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {WIRE_EDM_PRESETS.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                {t('cam.adv.workpieceMaterial')}
                <Select value={edmMaterial} onValueChange={(v) => setEdmMaterial(v as EdmWorkpieceMaterial)}>
                  <SelectTrigger size="sm" aria-label={t('cam.adv.aria.edmMaterial')} className="h-6 w-full text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EDM_MATERIAL_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  {t('cam.adv.field.heightMm')}
                  <Input
                    type="number"
                    min="2"
                    step="5"
                    value={edmThickMM}
                    onChange={(e) => setEdmThickMM(Math.max(2, Number(e.target.value) || 25))}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  {t('cam.adv.field.wireDia')}
                  <Input
                    type="number"
                    min="0.05"
                    step="0.05"
                    value={edmWireMM}
                    onChange={(e) => setEdmWireMM(Math.max(0.05, Number(e.target.value) || 0.25))}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  {t('cam.adv.field.taperDeg')}
                  <Input
                    type="number"
                    min="0"
                    max="45"
                    step="1"
                    value={edmTaperDeg}
                    onChange={(e) => setEdmTaperDeg(Math.max(0, Math.min(45, Number(e.target.value) || 0)))}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  Ip (A)
                  <Input
                    type="number"
                    min="1"
                    step="2"
                    value={edmCurrentA}
                    onChange={(e) => setEdmCurrentA(Math.max(1, Number(e.target.value) || 10))}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  Ton (μs)
                  <Input
                    type="number"
                    min="1"
                    step="1"
                    value={edmTonUs}
                    onChange={(e) => setEdmTonUs(Math.max(1, Number(e.target.value) || 8))}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  {t('cam.adv.field.lengthMm')}
                  <Input
                    type="number"
                    min="10"
                    step="20"
                    value={edmLenMM}
                    onChange={(e) => setEdmLenMM(Math.max(10, Number(e.target.value) || 120))}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
              </div>
            </div>

            {edmResult && (
              <MetricGrid>
                <MetricCard
                  label={t('cam.adv.metric.kerfOffset')}
                  value={`${edmResult.kerfWidthMM.toFixed(3)} / ${edmResult.toolpathOffsetMM.toFixed(3)} mm`}
                  wide
                />
                <MetricCard
                  label={t('cam.adv.metric.arealRate')}
                  value={`${edmResult.arealCuttingRateMM2PerMin.toFixed(0)} mm²/m`}
                />
                <MetricCard
                  label={t('cam.adv.metric.cutTime')}
                  value={`${edmResult.estimatedCutTimeMin.toFixed(1)} min`}
                />
                <MetricCard
                  label={t('cam.adv.metric.uvSpan')}
                  value={`${edmResult.totalUvSpanMM.toFixed(2)} mm`}
                />
                <MetricCard
                  label={t('cam.adv.metric.wireSf')}
                  value={`${edmResult.wireSafetyFactor.toFixed(2)}×`}
                />
              </MetricGrid>
            )}
          </InspectorSection>

          <InspectorSection
            title={t('cam.adv.ndtTitle')}
            meta={
              ndtResult ? (
                <Badge
                  variant={ndtResult.pureShearZone || ndtResult.activeWaveMode === 'longitudinal' ? 'secondary' : 'destructive'}
                  className="font-mono text-[10px]"
                >
                  {ndtResult.activeWaveMode}
                </Badge>
              ) : null
            }
          >
            <div className="flex flex-col gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                {t('cam.adv.ndtPreset')}
                <Select value={ndtPresetId} onValueChange={applyNdtPreset}>
                  <SelectTrigger size="sm" aria-label={t('cam.adv.ndtPreset')} className="h-6 w-full text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ULTRASONIC_NDT_PRESETS.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                {t('cam.adv.testMaterial')}
                <Select value={ndtMaterial} onValueChange={(v) => setNdtMaterial(v as NdtAcousticMaterial)}>
                  <SelectTrigger size="sm" aria-label={t('cam.adv.aria.ndtMaterial')} className="h-6 w-full text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {NDT_MATERIAL_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  {t('cam.adv.field.freqMhz')}
                  <Input
                    type="number"
                    min="0.5"
                    step="0.5"
                    value={ndtFreqMHz}
                    onChange={(e) => setNdtFreqMHz(Math.max(0.5, Number(e.target.value) || 4))}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  {t('cam.adv.field.wedgeDeg')}
                  <Input
                    type="number"
                    min="0"
                    max="80"
                    step="2"
                    value={ndtWedgeDeg}
                    onChange={(e) => setNdtWedgeDeg(Math.max(0, Math.min(80, Number(e.target.value) || 0)))}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  {t('cam.adv.field.plateT')}
                  <Input
                    type="number"
                    min="2"
                    step="2"
                    value={ndtThickMM}
                    onChange={(e) => setNdtThickMM(Math.max(2, Number(e.target.value) || 20))}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
              </div>
            </div>

            {ndtResult && (
              <MetricGrid>
                <MetricCard
                  label={t('cam.adv.metric.refractedBeam')}
                  value={
                    ndtResult.activeWaveMode === 'shear' && ndtResult.refractedShearAngleDeg !== null
                      ? t('cam.adv.ndt.shearAngle', { angle: ndtResult.refractedShearAngleDeg.toFixed(1) })
                      : ndtResult.refractedLongitudinalAngleDeg !== null
                        ? t('cam.adv.ndt.longAngle', { angle: ndtResult.refractedLongitudinalAngleDeg.toFixed(1) })
                        : t('cam.adv.ndt.surfaceWave')
                  }
                />
                <MetricCard
                  label={t('cam.adv.metric.nearField')}
                  value={`${ndtResult.nearFieldLengthMM.toFixed(1)} mm`}
                />
                <MetricCard
                  label={t('cam.adv.metric.halfFullSkip')}
                  value={
                    ndtResult.halfSkipSurfaceMM !== null && ndtResult.fullSkipSurfaceMM !== null
                      ? `${ndtResult.halfSkipSurfaceMM.toFixed(1)} / ${ndtResult.fullSkipSurfaceMM.toFixed(1)} mm`
                      : t('cam.adv.ndt.straightBeam')
                  }
                  wide
                />
                {ndtResult.flawLocation && (
                  <MetricCard
                    label={t('cam.adv.ndt.flawLeg', { leg: ndtResult.flawLocation.legNumber })}
                    value={t('cam.adv.ndt.flawDepthSurf', {
                      depth: ndtResult.flawLocation.depthFromTopMM.toFixed(1),
                      surf: ndtResult.flawLocation.surfaceDistanceMM.toFixed(1),
                    })}
                    wide
                  />
                )}
              </MetricGrid>
            )}
          </InspectorSection>
        </div>
      ) : null}
    </div>
  );
}
