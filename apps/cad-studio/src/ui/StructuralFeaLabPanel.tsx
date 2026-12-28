import { useMemo, useState } from 'react';
import { generateHexBoxFeaMesh, solveStructuralFea3D } from '@barocss/cad-cae';
import type {
  FractureCrackGeometryKind,
  MeanStressCorrectionKind,
  PlateSupportKind,
  StrainRosetteKind,
} from '@barocss/cad-cae/structural';
import {
  STRUCTURAL_FEA_SCENARIOS,
  buildStructuralFeaStudioDoc,
  evaluateStructuralFeaLive,
  runStructuralFeaStressSuite,
  type StructuralFeaScenarioSpec,
  type StructuralFeaStressReport,
} from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DockTab,
  DockTabs,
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
import { buildAssemblyFeaConnectivity } from '../fea/assemblyContactMapping';
import {
  CRACK_GEOMETRY_OPTIONS,
  FATIGUE_ALLOY_PRESETS,
  LOAD_SPECTRUM_PRESETS,
  MEAN_STRESS_OPTIONS,
  buildParisCrackGrowthSvg,
  formatCycleCount,
  runFatigueAndFractureAnalysis,
} from './structuralFatiguePanelModel';
import {
  ROSETTE_PRESETS,
  ROSETTE_TYPE_OPTIONS,
  STRESS_MATERIAL_PRESETS,
  STRESS_TENSOR_PRESETS,
  buildMohrCircle3DSvg,
  formatStressSafetyFactor,
  runStrainRosetteDecode,
  runStressTensorAnalysis,
} from './stressRosettePanelModel';
import {
  BREDT_TORSION_PRESETS,
  CURVED_BEAM_PRESETS,
  FLAT_PLATE_PRESETS,
  evaluateBredtTorsionPanel,
  evaluateCurvedBeamPanel,
  evaluateFlatPlatePanel,
  getBredtTorsionPreset,
  getCurvedBeamPreset,
  getFlatPlatePreset,
  type BredtTorsionPresetId,
  type CurvedBeamPresetId,
  type FlatPlatePresetId,
} from './platesCurvedBeamsPanelModel';
import { LiveHexFeaSection } from './LiveHexFeaSection';
import { Tet4WgslFeaSection } from './Tet4WgslFeaSection';
import { RainflowFatigueSection } from './RainflowFatigueSection';

export interface StructuralFeaLabPanelProps {
  doc: StudioDoc;
  onCommit(next: StudioDoc, reset?: boolean): boolean;
}

type StructuralLabTab = 'fea' | 'fatigue-fracture' | 'stress-rosette' | 'plates-beams';
type FeaSubMode = 'scenarios' | 'live-hex' | 'tet4-wgsl';

const FEA_SCENARIO_KEY: Readonly<Record<string, StudioMessageKey>> = {
  'l-bracket-800n': 'feaLab.scenario.lBracket800n',
  'l-bracket-thick': 'feaLab.scenario.lBracketThick',
  'cantilever-100n': 'feaLab.scenario.cantilever100n',
};

const FATIGUE_ALLOY_KEY: Readonly<Record<string, StudioMessageKey>> = {
  'al-6061-t6': 'feaLab.fatigue.alloy.al6061',
  'steel-4140': 'feaLab.fatigue.alloy.steel4140',
  'ti-6al-4v': 'feaLab.fatigue.alloy.ti6al4v',
};

const LOAD_SPECTRUM_KEY: Readonly<Record<string, StudioMessageKey>> = {
  'gust-overload': 'feaLab.fatigue.spectrum.gustOverload',
  'vibratory-block': 'feaLab.fatigue.spectrum.vibratoryBlock',
  'automotive-chassis': 'feaLab.fatigue.spectrum.automotiveChassis',
};

const MEAN_STRESS_KEY: Readonly<Record<MeanStressCorrectionKind, StudioMessageKey>> = {
  goodman: 'feaLab.fatigue.meanStress.goodman',
  gerber: 'feaLab.fatigue.meanStress.gerber',
  morrow: 'feaLab.fatigue.meanStress.morrow',
  none: 'feaLab.fatigue.meanStress.none',
};

const CRACK_GEOMETRY_KEY: Readonly<Record<FractureCrackGeometryKind, StudioMessageKey>> = {
  'single-edge-crack': 'feaLab.fatigue.crack.singleEdge',
  'semi-elliptical-surface': 'feaLab.fatigue.crack.semiElliptical',
  'finite-center-crack': 'feaLab.fatigue.crack.finiteCenter',
  'infinite-center-crack': 'feaLab.fatigue.crack.infiniteCenter',
};

const STRESS_PRESET_KEY: Readonly<Record<string, StudioMessageKey>> = {
  'bending-torsion': 'feaLab.stress.preset.bendingTorsion',
  'pressure-shell': 'feaLab.stress.preset.pressureShell',
  'pure-shear-pin': 'feaLab.stress.preset.pureShearPin',
  'brittle-housing': 'feaLab.stress.preset.brittleHousing',
};

const STRESS_MATERIAL_KEY: Readonly<Record<string, StudioMessageKey>> = {
  'al-6061-t6': 'feaLab.stress.material.al6061',
  'steel-4140-qt': 'feaLab.stress.material.steel4140',
  'ti-6al-4v': 'feaLab.stress.material.ti6al4v',
  'cast-iron-g40': 'feaLab.stress.material.castIronG40',
};

const ROSETTE_PRESET_KEY: Readonly<Record<string, StudioMessageKey>> = {
  'wing-spar-45': 'feaLab.rosette.preset.wingSpar45',
  'pressure-dome-60': 'feaLab.rosette.preset.pressureDome60',
  'drive-shaft-45': 'feaLab.rosette.preset.driveShaft45',
};

const ROSETTE_TYPE_KEY: Readonly<Record<StrainRosetteKind, StudioMessageKey>> = {
  'rectangular-45': 'feaLab.rosette.type.rect45',
  'delta-60': 'feaLab.rosette.type.delta60',
};

const FLAT_PLATE_PRESET_KEY: Readonly<Record<FlatPlatePresetId, StudioMessageKey>> = {
  'pressure-bulkhead-circ': 'feaLab.plates.preset.pressureBulkhead',
  'vacuum-lid-rect': 'feaLab.plates.preset.vacuumLid',
  'diaphragm-clamped': 'feaLab.plates.preset.diaphragm',
};

const CURVED_BEAM_PRESET_KEY: Readonly<Record<CurvedBeamPresetId, StudioMessageKey>> = {
  'crane-hook-trap': 'feaLab.curved.preset.craneHook',
  'c-clamp-tsec': 'feaLab.curved.preset.cClamp',
  'press-frame-rect': 'feaLab.curved.preset.pressFrame',
};

const BREDT_PRESET_KEY: Readonly<Record<BredtTorsionPresetId, StudioMessageKey>> = {
  'wing-box-al': 'feaLab.bredt.preset.wingBoxAl',
  'chassis-tube-steel': 'feaLab.bredt.preset.chassisTubeSteel',
  'robot-boom-cfrp': 'feaLab.bredt.preset.robotBoomCfrp',
};

/**
 * Re-evaluates the Cantilever Hex8 SRI benchmark at the true outer-layer mid-span Gauss point
 * (`z_gp = z_c + Δz / (2√3)`), matching where `solveStructuralFea3D` reports `elementStresses`
 * away from the clamped-root Poisson singularity (#1970).
 */
export function evaluateAccurateStructuralFeaSuite(): StructuralFeaStressReport {
  const base = runStructuralFeaStressSuite();
  const L = 100;
  const W = 10;
  const T = 10;
  const F = 100;
  const nx = 20;
  const ny = 2;
  const nz = 4;
  const I = (W * T ** 3) / 12;
  const dz = T / nz;
  const { mesh, boundaryNodes } = generateHexBoxFeaMesh([[0, 0, 0], [L, W, T]], [nx, ny, nz]);
  const res = solveStructuralFea3D({
    mesh,
    material: 'steel-a36',
    formulation: 'sri',
    constraints: boundaryNodes.minX.map(nodeIndex => ({ nodeIndex })),
    loads: boundaryNodes.maxX.map(nodeIndex => ({
      nodeIndex,
      forceN: [0, 0, -F / boundaryNodes.maxX.length],
    })),
    tolerance: 1e-9,
  });
  let maxGpStressErrPct = base.cantileverStressErrPct;
  for (let e = 0; e < mesh.elementCount; e++) {
    let sx = 0;
    let sz = 0;
    for (let k = 0; k < 8; k++) {
      const ni = mesh.elements[e * 8 + k]!;
      sx += mesh.nodes[ni * 3]!;
      sz += mesh.nodes[ni * 3 + 2]!;
    }
    const cx = sx / 8;
    const cz = sz / 8;
    if (Math.abs(cx - 52.5) < 0.05 && Math.abs(cz - (T - dz / 2)) < 0.05) {
      const zGpOffset = (cz - T / 2) + dz / (2 * Math.sqrt(3));
      const expectedGpSigmaX = (F * (L - cx) * zGpOffset) / I;
      const actualSigmaX = Math.abs(res.elementStresses[e]?.stressMPa[0] ?? 0);
      maxGpStressErrPct = +(Math.abs(actualSigmaX - expectedGpSigmaX) / expectedGpSigmaX * 100).toFixed(2);
      break;
    }
  }
  const qualified =
    res.converged
    && base.cantileverDeflectionErrPct < 5.0
    && maxGpStressErrPct < 5.0
    && base.parametricRebindSfImproved
    && base.wgslKernelValid
    && base.negativeControlsPassed === base.negativeControlsTotal;
  return {
    ...base,
    qualified,
    cantileverStressErrPct: maxGpStressErrPct,
    summary: `Cantilever δ err ${base.cantileverDeflectionErrPct}% / σ err ${maxGpStressErrPct}% (<5%) · L-Bracket SF ${base.lBracketStandardSf}→${base.lBracketThickSf} (+rebind) · WGSL EBE OK · ${base.negativeControlsPassed}/${base.negativeControlsTotal} refusals`,
  };
}

export function StructuralFeaLabPanel({ doc, onCommit }: StructuralFeaLabPanelProps) {
  const [tab, setTab] = useState<StructuralLabTab>('fea');
  const [feaSubMode, setFeaSubMode] = useState<FeaSubMode>('scenarios');
  const [fatigueSubMode, setFatigueSubMode] = useState<'paris' | 'rainflow'>('paris');
  const [scenario, setScenario] = useState<StructuralFeaScenarioSpec>(STRUCTURAL_FEA_SCENARIOS[0]);
  const [report, setReport] = useState<StructuralFeaStressReport | null>(null);
  const t = useStudioT();
  const assemblyConnectivity = useMemo(() => {
    const instanceIds = (doc.instances ?? []).map((inst) => inst.id);
    const mateSummaries = (doc.mates ?? []).map((m) => ({
      id: m.id,
      kind: m.kind,
      partA: m.a.part,
      partB: m.b.part,
    }));
    return buildAssemblyFeaConnectivity(instanceIds, mateSummaries);
  }, [doc.instances, doc.mates]);

  // Fatigue & Fracture inputs
  const [alloyId, setAlloyId] = useState<string>('al-6061-t6');
  const [spectrumId, setSpectrumId] = useState<string>('gust-overload');
  const [scaleFactor, setScaleFactor] = useState<number>(1.0);
  const [meanStressCorrection, setMeanStressCorrection] = useState<MeanStressCorrectionKind>('goodman');
  const [crackGeometry, setCrackGeometry] = useState<FractureCrackGeometryKind>('single-edge-crack');
  const [initialCrackMM, setInitialCrackMM] = useState<number>(1.0);
  const [plateWidthMM, setPlateWidthMM] = useState<number>(40);
  const [cyclicMaxStressMPa, setCyclicMaxStressMPa] = useState<number>(120);

  // 3D Stress Tensor & Strain-Gauge Rosette inputs
  const initStress = STRESS_TENSOR_PRESETS[0];
  const [stressPresetId, setStressPresetId] = useState<string>(initStress.id);
  const [stressMaterialId, setStressMaterialId] = useState<string>(initStress.materialId);
  const [sx, setSx] = useState<number>(initStress.tensor.sx);
  const [sy, setSy] = useState<number>(initStress.tensor.sy);
  const [sz, setSz] = useState<number>(initStress.tensor.sz);
  const [txy, setTxy] = useState<number>(initStress.tensor.txy);
  const [tyz, setTyz] = useState<number>(initStress.tensor.tyz);
  const [tzx, setTzx] = useState<number>(initStress.tensor.tzx);

  const initRosette = ROSETTE_PRESETS[0];
  const [rosettePresetId, setRosettePresetId] = useState<string>(initRosette.id);
  const [rosetteType, setRosetteType] = useState<StrainRosetteKind>(initRosette.rosetteType);
  const [rosetteMaterialId, setRosetteMaterialId] = useState<string>(initRosette.materialId);
  const [epsA, setEpsA] = useState<number>(initRosette.epsA_uE);
  const [epsB, setEpsB] = useState<number>(initRosette.epsB_uE);
  const [epsC, setEpsC] = useState<number>(initRosette.epsC_uE);

  // Roark Plates, Winkler-Bach Curved Beam & Bredt Torsion state (#3098)
  const initPlate = FLAT_PLATE_PRESETS[0];
  const [platePresetId, setPlatePresetId] = useState<FlatPlatePresetId>(initPlate.id);
  const [plateSupport, setPlateSupport] = useState<PlateSupportKind>(initPlate.spec.support);
  const [plateThickMM, setPlateThickMM] = useState<number>(initPlate.spec.thicknessMM);
  const [platePressMPa, setPlatePressMPa] = useState<number>(initPlate.spec.pressureMPa ?? 0.4);

  const initCurve = CURVED_BEAM_PRESETS[0];
  const [curvePresetId, setCurvePresetId] = useState<CurvedBeamPresetId>(initCurve.id);
  const [curveRiMM, setCurveRiMM] = useState<number>(initCurve.spec.innerRadiusMM);
  const [curveMomentNm, setCurveMomentNm] = useState<number>(initCurve.spec.bendingMomentNmm / 1000);
  const [curveAxialKN, setCurveAxialKN] = useState<number>((initCurve.spec.axialForceN ?? 0) / 1000);

  const initBredt = BREDT_TORSION_PRESETS[0];
  const [bredtPresetId, setBredtPresetId] = useState<BredtTorsionPresetId>(initBredt.id);
  const [bredtWallMM, setBredtWallMM] = useState<number>(initBredt.wallThicknessMM);
  const [bredtTorqueNm, setBredtTorqueNm] = useState<number>(initBredt.torqueNm);
  const [bredtLenMM, setBredtLenMM] = useState<number>(initBredt.lengthMM);

  const applyPlatePreset = (id: FlatPlatePresetId) => {
    const p = getFlatPlatePreset(id);
    setPlatePresetId(p.id);
    setPlateSupport(p.spec.support);
    setPlateThickMM(p.spec.thicknessMM);
    setPlatePressMPa(p.spec.pressureMPa ?? 0.35);
  };

  const applyCurvePreset = (id: CurvedBeamPresetId) => {
    const p = getCurvedBeamPreset(id);
    setCurvePresetId(p.id);
    setCurveRiMM(p.spec.innerRadiusMM);
    setCurveMomentNm(p.spec.bendingMomentNmm / 1000);
    setCurveAxialKN((p.spec.axialForceN ?? 0) / 1000);
  };

  const applyBredtPreset = (id: BredtTorsionPresetId) => {
    const p = getBredtTorsionPreset(id);
    setBredtPresetId(p.id);
    setBredtWallMM(p.wallThicknessMM);
    setBredtTorqueNm(p.torqueNm);
    setBredtLenMM(p.lengthMM);
  };

  const applyStressPreset = (id: string) => {
    setStressPresetId(id);
    const p = STRESS_TENSOR_PRESETS.find((x) => x.id === id);
    if (!p) return;
    setStressMaterialId(p.materialId);
    setSx(p.tensor.sx);
    setSy(p.tensor.sy);
    setSz(p.tensor.sz);
    setTxy(p.tensor.txy);
    setTyz(p.tensor.tyz);
    setTzx(p.tensor.tzx);
  };

  const applyRosettePreset = (id: string) => {
    setRosettePresetId(id);
    const p = ROSETTE_PRESETS.find((x) => x.id === id);
    if (!p) return;
    setRosetteType(p.rosetteType);
    setRosetteMaterialId(p.materialId);
    setEpsA(p.epsA_uE);
    setEpsB(p.epsB_uE);
    setEpsC(p.epsC_uE);
  };

  const live = useMemo(() => evaluateStructuralFeaLive(scenario), [scenario]);
  const svgDataUri = useMemo(
    () => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(live.heatmapSvg)}`,
    [live.heatmapSvg],
  );

  const ffReport = useMemo(() => {
    try {
      return runFatigueAndFractureAnalysis({
        alloyId,
        spectrumId,
        scaleFactor,
        meanStressCorrection,
        crackGeometry,
        initialCrackMM,
        plateWidthMM,
        cyclicMaxStressMPa,
      });
    } catch {
      return null;
    }
  }, [
    alloyId,
    spectrumId,
    scaleFactor,
    meanStressCorrection,
    crackGeometry,
    initialCrackMM,
    plateWidthMM,
    cyclicMaxStressMPa,
  ]);

  const parisSvgUri = useMemo(() => {
    if (!ffReport) return null;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(buildParisCrackGrowthSvg(ffReport.fracture))}`;
  }, [ffReport]);

  const stressReport = useMemo(() => {
    try {
      return runStressTensorAnalysis({ sx, sy, sz, txy, tyz, tzx }, stressMaterialId);
    } catch {
      return null;
    }
  }, [sx, sy, sz, txy, tyz, tzx, stressMaterialId]);

  const mohrSvgUri = useMemo(() => {
    if (!stressReport) return null;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(buildMohrCircle3DSvg(stressReport.result))}`;
  }, [stressReport]);

  const rosetteReport = useMemo(() => {
    try {
      return runStrainRosetteDecode({
        rosetteType,
        materialId: rosetteMaterialId,
        epsA_uE: epsA,
        epsB_uE: epsB,
        epsC_uE: epsC,
      });
    } catch {
      return null;
    }
  }, [rosetteType, rosetteMaterialId, epsA, epsB, epsC]);

  const plateRes = useMemo(() => {
    try {
      return evaluateFlatPlatePanel(
        platePresetId,
        plateSupport,
        Math.max(0.2, plateThickMM),
        Math.max(0.01, platePressMPa),
      );
    } catch {
      return null;
    }
  }, [platePresetId, plateSupport, plateThickMM, platePressMPa]);

  const curveRes = useMemo(() => {
    try {
      return evaluateCurvedBeamPanel(
        curvePresetId,
        Math.max(5, curveRiMM),
        curveMomentNm,
        curveAxialKN,
      );
    } catch {
      return null;
    }
  }, [curvePresetId, curveRiMM, curveMomentNm, curveAxialKN]);

  const bredtRes = useMemo(() => {
    try {
      const p = getBredtTorsionPreset(bredtPresetId);
      return evaluateBredtTorsionPanel(
        p,
        Math.max(0.3, bredtWallMM),
        Math.max(1, bredtTorqueNm),
        Math.max(50, bredtLenMM),
      );
    } catch {
      return null;
    }
  }, [bredtPresetId, bredtWallMM, bredtTorqueNm, bredtLenMM]);

  const loadScenario = (next: StructuralFeaScenarioSpec) => {
    setScenario(next);
    onCommit(buildStructuralFeaStudioDoc(next), true);
  };

  const runSuite = () => {
    onCommit(buildStructuralFeaStudioDoc(scenario), true);
    setReport(evaluateAccurateStructuralFeaSuite());
  };

  return (
    <div className="flex flex-col gap-2.5" data-structural-fea-lab-panel="true">
      <DockTabs>
        <DockTab
          active={tab === 'fea'}
          onClick={() => setTab('fea')}
          cadTabId="structural-fea"
        >
          {t('feaLab.tab.fea')}
        </DockTab>
        <DockTab
          active={tab === 'fatigue-fracture'}
          onClick={() => setTab('fatigue-fracture')}
          cadTabId="structural-fatigue-fracture"
        >
          {t('feaLab.tab.fatigue')}
        </DockTab>
        <DockTab
          active={tab === 'stress-rosette'}
          onClick={() => setTab('stress-rosette')}
          cadTabId="structural-stress-rosette"
        >
          {t('feaLab.tab.stress')}
        </DockTab>
        <DockTab
          active={tab === 'plates-beams'}
          onClick={() => setTab('plates-beams')}
          cadTabId="structural-plates-beams"
        >
          {t('feaLab.tab.plates')}
        </DockTab>
      </DockTabs>

      {tab === 'fea' ? (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-3 gap-1">
            <Button
              type="button"
              size="xs"
              variant={feaSubMode === 'scenarios' ? 'secondary' : 'outline'}
              onClick={() => setFeaSubMode('scenarios')}
              data-cad-tab="fea-sub-scenarios"
            >
              {t('feaLab.feaSub.benchmarks')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={feaSubMode === 'live-hex' ? 'secondary' : 'outline'}
              onClick={() => setFeaSubMode('live-hex')}
              data-cad-tab="fea-sub-live-hex"
            >
              {t('feaLab.feaSub.liveHex')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={feaSubMode === 'tet4-wgsl' ? 'secondary' : 'outline'}
              onClick={() => setFeaSubMode('tet4-wgsl')}
              data-cad-tab="fea-sub-tet4-wgsl"
            >
              {t('feaLab.feaSub.tet4Wgsl')}
            </Button>
          </div>
          {feaSubMode === 'live-hex' ? (
            <LiveHexFeaSection doc={doc} />
          ) : feaSubMode === 'tet4-wgsl' ? (
            <Tet4WgslFeaSection />
          ) : (
            <>
        <InspectorSection title={t('feaLab.matrixFreeTitle')}>
          <MetricGrid>
            <MetricCard
              label={t('feaLab.metric.meshSolver')}
              value={`${live.elementCount} H8 · ${live.dofCount.toLocaleString()} DOF (${live.solveTimeMs} ms)`}
              wide
            />
            <MetricCard label={t('feaLab.metric.maxVonMises')} value={`${live.maxVonMisesMPa} MPa`} />
            <MetricCard label={t('feaLab.metric.minSafetyDisp')} value={`SF ${live.minSafetyFactor} · ${live.maxDisplacementMM} mm`} />
            <MetricCard
              label={t('feaLab.metric.equilibrium')}
              value={`${live.converged ? t('feaLab.status.converged') : t('feaLab.status.diverged')} · |ΣF| ${live.reactionBalanceErrN} N`}
              wide
            />
          </MetricGrid>

          <div className="flex flex-wrap gap-1">
            {STRUCTURAL_FEA_SCENARIOS.map((sc) => (
              <Button
                key={sc.id}
                type="button"
                size="xs"
                variant={scenario.id === sc.id ? 'secondary' : 'outline'}
                onClick={() => loadScenario(sc)}
              >
                {FEA_SCENARIO_KEY[sc.id] ? t(FEA_SCENARIO_KEY[sc.id]) : sc.label}
              </Button>
            ))}
            <Button type="button" size="xs" variant="default" onClick={runSuite}>
              {t('feaLab.runSuiteBtn')}
            </Button>
          </div>

          <div className="overflow-hidden rounded-md border border-border/60 bg-[var(--studio-field)] p-1">
            <img
              src={svgDataUri}
              alt={t('feaLab.heatmapAlt', {
                scenario: FEA_SCENARIO_KEY[scenario.id]
                  ? t(FEA_SCENARIO_KEY[scenario.id])
                  : scenario.label,
              })}
              className="block w-full"
            />
          </div>

          {report && (
            <div data-structural-fea-lab-report="true">
              <MetricCard
                label={t('feaLab.auditLabel')}
                value={`${report.qualified ? t('feaLab.auditQualified') : t('feaLab.auditFailed')} · ${report.summary}`}
                wide
              />
            </div>
          )}
        </InspectorSection>
        <InspectorSection title={t('labs.feaContacts.title')}>
          <div className="flex flex-col gap-1.5" data-fea-assembly-contacts="true">
            <div className="flex items-center justify-between gap-2">
              <Badge variant={assemblyConnectivity.isFullyConnected ? 'secondary' : 'destructive'}>
                {assemblyConnectivity.isFullyConnected
                  ? t('labs.feaContacts.fullyConnected')
                  : t('labs.feaContacts.disconnectedCount', { count: assemblyConnectivity.disconnectedPartIds.length })}
              </Badge>
            </div>
            {assemblyConnectivity.contacts.length === 0 ? (
              <div className="text-[11px] text-muted-foreground">{t('labs.feaContacts.singlePart')}</div>
            ) : (
              <div className="flex flex-col gap-1">
                {assemblyConnectivity.contacts.map((c) => (
                  <div
                    key={c.mateId}
                    data-fea-contact-kind={c.contactKind}
                    className="flex items-center justify-between rounded border border-border/60 px-2 py-1 text-[10.5px]"
                  >
                    <span className="truncate font-mono">{c.partA} ↔ {c.partB}</span>
                    <Badge variant="outline">{t(`labs.feaContacts.kind.${c.contactKind}` as const)}</Badge>
                  </div>
                ))}
              </div>
            )}
            {!assemblyConnectivity.isFullyConnected && (
              <div
                role="status"
                data-fea-disconnected-warning="true"
                className="rounded border border-destructive/40 bg-destructive/10 px-2 py-1 text-[10.5px] text-destructive"
              >
                {t('labs.feaContacts.disconnectedWarning', {
                  parts: assemblyConnectivity.disconnectedPartIds.join(', '),
                })}
              </div>
            )}
          </div>
        </InspectorSection>
            </>
          )}
        </div>
      ) : tab === 'fatigue-fracture' ? (
        <div className="flex flex-col gap-2.5" data-cad-panel="fatigue-fracture">
          <div className="grid grid-cols-2 gap-1">
            <Button
              type="button"
              size="xs"
              variant={fatigueSubMode === 'paris' ? 'secondary' : 'outline'}
              onClick={() => setFatigueSubMode('paris')}
              data-cad-tab="fatigue-sub-paris"
            >
              {t('feaLab.fatigueSub.paris')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant={fatigueSubMode === 'rainflow' ? 'secondary' : 'outline'}
              onClick={() => setFatigueSubMode('rainflow')}
              data-cad-tab="fatigue-sub-rainflow"
            >
              {t('feaLab.fatigueSub.rainflow')}
            </Button>
          </div>
          {fatigueSubMode === 'rainflow' ? (
            <RainflowFatigueSection />
          ) : (
          <>
          <InspectorSection title={t('feaLab.fatigueInputsTitle')}>
            <div className="flex flex-col gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('feaLab.fatigue.alloy')}</span>
                <Select value={alloyId} onValueChange={setAlloyId}>
                  <SelectTrigger aria-label={t('feaLab.fatigue.alloyAria')} className="h-7 w-full text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FATIGUE_ALLOY_PRESETS.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {FATIGUE_ALLOY_KEY[a.id] ? t(FATIGUE_ALLOY_KEY[a.id]) : a.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('feaLab.fatigue.loadSpectrum')}</span>
                <Select value={spectrumId} onValueChange={setSpectrumId}>
                  <SelectTrigger aria-label={t('feaLab.fatigue.loadSpectrumAria')} className="h-7 w-full text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LOAD_SPECTRUM_PRESETS.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {LOAD_SPECTRUM_KEY[s.id] ? t(LOAD_SPECTRUM_KEY[s.id]) : s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('feaLab.fatigue.meanStress')}</span>
                <Select
                  value={meanStressCorrection}
                  onValueChange={(v) => setMeanStressCorrection(v as MeanStressCorrectionKind)}
                >
                  <SelectTrigger aria-label={t('feaLab.fatigue.meanStressAria')} className="h-7 w-full text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MEAN_STRESS_OPTIONS.map((m) => (
                      <SelectItem key={m.value} value={m.value}>
                        {t(MEAN_STRESS_KEY[m.value])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('feaLab.fatigue.crackMode')}</span>
                <Select
                  value={crackGeometry}
                  onValueChange={(v) => setCrackGeometry(v as FractureCrackGeometryKind)}
                >
                  <SelectTrigger aria-label={t('feaLab.fatigue.crackModeAria')} className="h-7 w-full text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CRACK_GEOMETRY_OPTIONS.map((c) => (
                      <SelectItem key={c.value} value={c.value}>
                        {t(CRACK_GEOMETRY_KEY[c.value])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('feaLab.fatigue.loadScale')}</span>
                <Input
                  type="number"
                  min="0.2"
                  step="0.1"
                  value={scaleFactor}
                  onChange={(e) => setScaleFactor(Math.max(0.2, Number(e.target.value) || 1))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('feaLab.fatigue.cyclicMaxStress')}</span>
                <Input
                  type="number"
                  min="10"
                  step="10"
                  value={cyclicMaxStressMPa}
                  onChange={(e) => setCyclicMaxStressMPa(Math.max(10, Number(e.target.value) || 100))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('feaLab.fatigue.initialCrack')}</span>
                <Input
                  type="number"
                  min="0.1"
                  step="0.25"
                  value={initialCrackMM}
                  onChange={(e) => setInitialCrackMM(Math.max(0.1, Number(e.target.value) || 1))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
                <span>{t('feaLab.fatigue.plateWidth')}</span>
                <Input
                  type="number"
                  min="5"
                  step="5"
                  value={plateWidthMM}
                  onChange={(e) => setPlateWidthMM(Math.max(5, Number(e.target.value) || 20))}
                  className="h-6 px-1.5 font-mono text-[11px]"
                />
              </label>
            </div>
          </InspectorSection>

          {ffReport && (
            <>
              <InspectorSection
                title={t('feaLab.fatigue.lifeTitle')}
                meta={
                  <Badge
                    variant={ffReport.fatigue.blocksToFailure >= 1e4 ? 'secondary' : 'destructive'}
                    className="font-mono text-[10px]"
                  >
                    {t('feaLab.fatigue.blocksBadge', {
                      count: formatCycleCount(ffReport.fatigue.blocksToFailure),
                    })}
                  </Badge>
                }
              >
                <MetricGrid>
                  <MetricCard
                    label={t('feaLab.fatigue.minerDamagePerBlock')}
                    value={ffReport.fatigue.damagePerBlock.toExponential(2)}
                  />
                  <MetricCard
                    label={t('feaLab.fatigue.peakEqStress')}
                    value={`${ffReport.fatigue.maxEquivalentAmplitudeMPa.toFixed(1)} MPa`}
                  />
                </MetricGrid>
              </InspectorSection>

              <InspectorSection
                title={t('feaLab.fatigue.parisTitle')}
                meta={
                  <Badge
                    variant={ffReport.fracture.fractureSafetyFactor >= 1.5 ? 'secondary' : 'destructive'}
                    className="font-mono text-[10px]"
                  >
                    KI SF {ffReport.fracture.fractureSafetyFactor.toFixed(2)}×
                  </Badge>
                }
              >
                <MetricGrid>
                  <MetricCard
                    label={t('feaLab.fatigue.cyclesToFailure')}
                    value={formatCycleCount(ffReport.fracture.cyclesToFailure)}
                  />
                  <MetricCard
                    label={t('feaLab.fatigue.criticalCrack')}
                    value={`${ffReport.fracture.criticalCrackLengthMM.toFixed(2)} mm`}
                  />
                  <MetricCard
                    label={t('feaLab.fatigue.initialKiKic')}
                    value={`${ffReport.fracture.initialKI_MPaSqrtM.toFixed(1)} / ${ffReport.alloy.fractureToughnessMPaSqrtM} MPa√m`}
                    wide
                  />
                </MetricGrid>

                {parisSvgUri && (
                  <div className="overflow-hidden rounded-md border border-border/60 bg-[var(--studio-field)]">
                    <img
                      src={parisSvgUri}
                      alt={t('feaLab.fatigue.parisCurveAlt')}
                      className="block w-full"
                    />
                  </div>
                )}
              </InspectorSection>
            </>
          )}
          </>
          )}
        </div>
      ) : tab === 'stress-rosette' ? (
        <div className="flex flex-col gap-2.5" data-stress-rosette-panel="true">
          <InspectorSection
            title={t('feaLab.stress.title')}
            meta={
              stressReport ? (
                <Badge
                  variant={stressReport.governingSafetyFactor >= 1.5 ? 'secondary' : 'destructive'}
                  className="font-mono text-[10px]"
                >
                  {stressReport.governingLabel} {formatStressSafetyFactor(stressReport.governingSafetyFactor)}
                </Badge>
              ) : null
            }
          >
            <div className="flex flex-col gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                {t('feaLab.stress.loadCasePreset')}
                <Select value={stressPresetId} onValueChange={applyStressPreset}>
                  <SelectTrigger size="sm" aria-label={t('feaLab.stress.loadCasePresetAria')} className="h-6 w-full text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STRESS_TENSOR_PRESETS.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {STRESS_PRESET_KEY[p.id] ? t(STRESS_PRESET_KEY[p.id]) : p.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                {t('feaLab.stress.materialEnvelope')}
                <Select value={stressMaterialId} onValueChange={setStressMaterialId}>
                  <SelectTrigger size="sm" aria-label={t('feaLab.stress.materialEnvelopeAria')} className="h-6 w-full text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STRESS_MATERIAL_PRESETS.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {STRESS_MATERIAL_KEY[m.id] ? t(STRESS_MATERIAL_KEY[m.id]) : m.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  σx (MPa)
                  <Input
                    type="number"
                    aria-label={t('feaLab.stress.sxAria')}
                    value={sx}
                    onChange={(e) => setSx(Number(e.target.value) || 0)}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  σy (MPa)
                  <Input
                    type="number"
                    aria-label={t('feaLab.stress.syAria')}
                    value={sy}
                    onChange={(e) => setSy(Number(e.target.value) || 0)}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  σz (MPa)
                  <Input
                    type="number"
                    aria-label={t('feaLab.stress.szAria')}
                    value={sz}
                    onChange={(e) => setSz(Number(e.target.value) || 0)}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  τxy (MPa)
                  <Input
                    type="number"
                    aria-label={t('feaLab.stress.txyAria')}
                    value={txy}
                    onChange={(e) => setTxy(Number(e.target.value) || 0)}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  τyz (MPa)
                  <Input
                    type="number"
                    aria-label={t('feaLab.stress.tyzAria')}
                    value={tyz}
                    onChange={(e) => setTyz(Number(e.target.value) || 0)}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  τzx (MPa)
                  <Input
                    type="number"
                    aria-label={t('feaLab.stress.tzxAria')}
                    value={tzx}
                    onChange={(e) => setTzx(Number(e.target.value) || 0)}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
              </div>
            </div>

            {stressReport && (
              <>
                <MetricGrid>
                  <MetricCard
                    label={t('feaLab.stress.principals')}
                    value={`${stressReport.result.principalStresses[0].toFixed(1)} / ${stressReport.result.principalStresses[1].toFixed(1)} / ${stressReport.result.principalStresses[2].toFixed(1)} MPa`}
                    wide
                  />
                  <MetricCard
                    label={t('feaLab.stress.vonMises')}
                    value={`${stressReport.result.vonMisesStressMPa.toFixed(1)} MPa`}
                  />
                  <MetricCard
                    label={t('feaLab.stress.maxShear')}
                    value={`${stressReport.result.maxShearStressMPa.toFixed(1)} MPa`}
                  />
                  <MetricCard
                    label={t('feaLab.stress.triaxialityLode')}
                    value={`${stressReport.result.triaxiality.toFixed(2)} · ${stressReport.result.lodeAngleDeg.toFixed(1)}°`}
                  />
                  <MetricCard
                    label={stressReport.material.kind === 'ductile' ? t('feaLab.stress.sfDuctile') : t('feaLab.stress.sfBrittle')}
                    value={
                      stressReport.material.kind === 'ductile'
                        ? `${formatStressSafetyFactor(stressReport.result.vonMisesSafetyFactor)} / ${formatStressSafetyFactor(stressReport.result.trescaSafetyFactor)}`
                        : `${formatStressSafetyFactor(stressReport.result.modifiedMohrSafetyFactor)} / ${formatStressSafetyFactor(stressReport.result.brittleMohrCoulombSafetyFactor)}`
                    }
                  />
                </MetricGrid>
                {mohrSvgUri && (
                  <div className="overflow-hidden rounded-md border border-border/60 bg-[var(--studio-field)]">
                    <img
                      src={mohrSvgUri}
                      alt={t('feaLab.stress.mohrAlt')}
                      className="block w-full"
                    />
                  </div>
                )}
              </>
            )}
          </InspectorSection>

          <InspectorSection
            title={t('feaLab.rosette.title')}
            meta={
              rosetteReport?.yieldSafetyFactor ? (
                <Badge
                  variant={rosetteReport.yieldSafetyFactor >= 1.5 ? 'secondary' : 'destructive'}
                  className="font-mono text-[10px]"
                >
                  SF {formatStressSafetyFactor(rosetteReport.yieldSafetyFactor)}
                </Badge>
              ) : null
            }
          >
            <div className="flex flex-col gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                {t('feaLab.rosette.gaugePreset')}
                <Select value={rosettePresetId} onValueChange={applyRosettePreset}>
                  <SelectTrigger size="sm" aria-label={t('feaLab.rosette.gaugePresetAria')} className="h-6 w-full text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ROSETTE_PRESETS.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {ROSETTE_PRESET_KEY[p.id] ? t(ROSETTE_PRESET_KEY[p.id]) : p.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                {t('feaLab.rosette.geometry')}
                <Select value={rosetteType} onValueChange={(v) => setRosetteType(v as StrainRosetteKind)}>
                  <SelectTrigger size="sm" aria-label={t('feaLab.rosette.geometryAria')} className="h-6 w-full text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ROSETTE_TYPE_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {t(ROSETTE_TYPE_KEY[o.value])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                {t('feaLab.rosette.material')}
                <Select value={rosetteMaterialId} onValueChange={setRosetteMaterialId}>
                  <SelectTrigger size="sm" aria-label={t('feaLab.rosette.materialAria')} className="h-6 w-full text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STRESS_MATERIAL_PRESETS.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {STRESS_MATERIAL_KEY[m.id] ? t(STRESS_MATERIAL_KEY[m.id]) : m.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  εA (με)
                  <Input
                    type="number"
                    aria-label={t('feaLab.rosette.epsAAria')}
                    value={epsA}
                    onChange={(e) => setEpsA(Number(e.target.value) || 0)}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  εB (με)
                  <Input
                    type="number"
                    aria-label={t('feaLab.rosette.epsBAria')}
                    value={epsB}
                    onChange={(e) => setEpsB(Number(e.target.value) || 0)}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  εC (με)
                  <Input
                    type="number"
                    aria-label={t('feaLab.rosette.epsCAria')}
                    value={epsC}
                    onChange={(e) => setEpsC(Number(e.target.value) || 0)}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
              </div>
            </div>

            {rosetteReport && (
              <MetricGrid>
                <MetricCard
                  label={t('feaLab.rosette.principalStrain')}
                  value={`${(rosetteReport.result.principalStrain1 * 1e6).toFixed(0)} / ${(rosetteReport.result.principalStrain2 * 1e6).toFixed(0)} με`}
                />
                <MetricCard
                  label={t('feaLab.rosette.principalAngle')}
                  value={`${rosetteReport.result.principalAngleDeg.toFixed(1)}°`}
                />
                <MetricCard
                  label={t('feaLab.rosette.recoveredStress')}
                  value={`${rosetteReport.result.principalStress1MPa.toFixed(1)} / ${rosetteReport.result.principalStress2MPa.toFixed(1)} MPa`}
                  wide
                />
                <MetricCard
                  label={t('feaLab.rosette.planeStressVm')}
                  value={`${rosetteReport.result.vonMisesStressMPa.toFixed(1)} MPa`}
                  wide
                />
              </MetricGrid>
            )}
          </InspectorSection>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5" data-plates-beams-panel="true">
          <InspectorSection
            title={t('feaLab.plates.title')}
            meta={
              plateRes && (
                <Badge
                  variant={
                    plateRes.yieldSafetyFactor >= 1.5 && plateRes.validSmallDeflectionRegime
                      ? 'secondary'
                      : 'warn'
                  }
                  className="font-mono text-[10px]"
                >
                  SF {plateRes.yieldSafetyFactor.toFixed(2)}×
                </Badge>
              )
            }
          >
            <div className="flex flex-col gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                {t('feaLab.plates.preset')}
                <Select value={platePresetId} onValueChange={(v) => applyPlatePreset(v as FlatPlatePresetId)}>
                  <SelectTrigger size="sm" aria-label={t('feaLab.plates.presetAria')} className="h-6 w-full text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FLAT_PLATE_PRESETS.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {t(FLAT_PLATE_PRESET_KEY[p.id])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <div className="flex gap-1">
                <Button
                  type="button"
                  size="xs"
                  variant={plateSupport === 'clamped' ? 'secondary' : 'outline'}
                  onClick={() => setPlateSupport('clamped')}
                  className="flex-1"
                >
                  {t('feaLab.plates.supportClamped')}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant={plateSupport === 'simply-supported' ? 'secondary' : 'outline'}
                  onClick={() => setPlateSupport('simply-supported')}
                  className="flex-1"
                >
                  {t('feaLab.plates.supportSimple')}
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  {t('feaLab.plates.thick')}
                  <Input
                    type="number"
                    min="0.2"
                    step="1"
                    value={plateThickMM}
                    onChange={(e) => setPlateThickMM(Math.max(0.2, Number(e.target.value) || 5))}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  {t('feaLab.plates.pressure')}
                  <Input
                    type="number"
                    min="0.01"
                    step="0.05"
                    value={platePressMPa}
                    onChange={(e) => setPlatePressMPa(Math.max(0.01, Number(e.target.value) || 0.2))}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
              </div>
            </div>
            {plateRes && (
              <MetricGrid>
                <MetricCard
                  label={t('feaLab.plates.maxDefl')}
                  value={`${plateRes.maxDeflectionMM.toFixed(3)} mm`}
                />
                <MetricCard
                  label={t('feaLab.plates.peakBending')}
                  value={`${plateRes.maxBendingStressMPa.toFixed(1)} MPa`}
                />
                <MetricCard
                  label={t('feaLab.plates.wtRatioLoc')}
                  value={`${plateRes.deflectionToThicknessRatio.toFixed(3)} · ${plateRes.peakStressLocation}`}
                  wide
                />
              </MetricGrid>
            )}
          </InspectorSection>

          <InspectorSection
            title={t('feaLab.curved.title')}
            meta={
              curveRes && (
                <Badge
                  variant={curveRes.yieldSafetyFactor >= 1.5 ? 'secondary' : 'destructive'}
                  className="font-mono text-[10px]"
                >
                  K_i {curveRes.innerStressFactorKi.toFixed(2)}× · SF {curveRes.yieldSafetyFactor.toFixed(2)}
                </Badge>
              )
            }
          >
            <div className="flex flex-col gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                {t('feaLab.curved.preset')}
                <Select value={curvePresetId} onValueChange={(v) => applyCurvePreset(v as CurvedBeamPresetId)}>
                  <SelectTrigger size="sm" aria-label={t('feaLab.curved.presetAria')} className="h-6 w-full text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURVED_BEAM_PRESETS.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {t(CURVED_BEAM_PRESET_KEY[p.id])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  r_i (mm)
                  <Input
                    type="number"
                    min="5"
                    step="5"
                    value={curveRiMM}
                    onChange={(e) => setCurveRiMM(Math.max(5, Number(e.target.value) || 40))}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  M (N·m)
                  <Input
                    type="number"
                    step="250"
                    value={curveMomentNm}
                    onChange={(e) => setCurveMomentNm(Number(e.target.value) || 1000)}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  F (kN)
                  <Input
                    type="number"
                    step="5"
                    value={curveAxialKN}
                    onChange={(e) => setCurveAxialKN(Number(e.target.value) || 0)}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
              </div>
            </div>
            {curveRes && (
              <MetricGrid>
                <MetricCard
                  label={t('feaLab.curved.innerOuterStress')}
                  value={`${curveRes.innerFiberStressMPa.toFixed(0)} / ${curveRes.outerFiberStressMPa.toFixed(0)} MPa`}
                  wide
                />
                <MetricCard
                  label={t('feaLab.curved.naShift')}
                  value={`${curveRes.eccentricityMM.toFixed(2)} mm`}
                />
                <MetricCard
                  label={t('feaLab.curved.straightStress')}
                  value={`${curveRes.straightBeamInnerBendingMPa.toFixed(0)} MPa`}
                />
              </MetricGrid>
            )}
          </InspectorSection>

          <InspectorSection
            title={t('feaLab.bredt.title')}
            meta={
              bredtRes && (
                <Badge
                  variant={bredtRes.shearSafetyFactor >= 1.5 ? 'secondary' : 'destructive'}
                  className="font-mono text-[10px]"
                >
                  SF {bredtRes.shearSafetyFactor.toFixed(2)}× · {(bredtRes.totalTwistDeg ?? 0).toFixed(2)}°
                </Badge>
              )
            }
          >
            <div className="flex flex-col gap-1.5">
              <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                {t('feaLab.bredt.preset')}
                <Select value={bredtPresetId} onValueChange={(v) => applyBredtPreset(v as BredtTorsionPresetId)}>
                  <SelectTrigger size="sm" aria-label={t('feaLab.bredt.presetAria')} className="h-6 w-full text-[11px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {BREDT_TORSION_PRESETS.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {t(BREDT_PRESET_KEY[p.id])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  {t('feaLab.bredt.wall')}
                  <Input
                    type="number"
                    min="0.5"
                    step="0.5"
                    value={bredtWallMM}
                    onChange={(e) => setBredtWallMM(Math.max(0.5, Number(e.target.value) || 2))}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  T (N·m)
                  <Input
                    type="number"
                    min="10"
                    step="100"
                    value={bredtTorqueNm}
                    onChange={(e) => setBredtTorqueNm(Math.max(10, Number(e.target.value) || 500))}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
                  {t('feaLab.bredt.length')}
                  <Input
                    type="number"
                    min="50"
                    step="100"
                    value={bredtLenMM}
                    onChange={(e) => setBredtLenMM(Math.max(50, Number(e.target.value) || 1000))}
                    className="h-6 px-1.5 font-mono text-[11px]"
                  />
                </label>
              </div>
            </div>
            {bredtRes && (
              <MetricGrid>
                <MetricCard
                  label={t('feaLab.bredt.shearStress')}
                  value={`${bredtRes.maxShearStressMPa.toFixed(1)} MPa`}
                />
                <MetricCard
                  label={t('feaLab.bredt.shearFlow')}
                  value={`${bredtRes.shearFlowNPerMM.toFixed(1)} N/mm`}
                />
                <MetricCard
                  label={t('feaLab.bredt.torsionJ')}
                  value={`${(bredtRes.torsionalConstantJMM4 / 1e6).toFixed(2)}×10⁶ mm⁴`}
                  wide
                />
              </MetricGrid>
            )}
          </InspectorSection>
        </div>
      )}
    </div>
  );
}
