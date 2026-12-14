/**
 * Official BaroCSS Verification & CAE Labs `CadPluginV3` Pack Manifest (Stage 1A).
 *
 * Splits the monolithic `barocss.studio.labs` view list into 4 disjoint official
 * `CadPluginV3` plugin packs while preserving zero static Lab / `@barocss/cad-cae`
 * imports (0 KB cold-boot impact) and full backwards compatibility with `barocss.studio.labs`:
 *
 *   1. `barocss.studio.labs.core`         (10 Core CAD & Platform Labs — enabled by default)
 *   2. `barocss.studio.labs.extensions`   ( 7 Official CAD Extension Labs — enabled by default)
 *   3. `barocss.studio.labs.cae-showcase` (26 Non-Core CAE & Showcase Labs — opt-in)
 *   4. `barocss.studio.labs.kernel-qa`    (16 Dev Kernel QA Fixtures — opt-in)
 */
import type { ComponentType } from 'react';
import {
  defineCadPluginV3,
  PLUGIN_SPI_V3_VERSION,
  type CadPluginV3,
  type LazyViewSpec,
} from '@barocss/cad/plugin';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { VerificationLabId } from '../ui/verificationLabsSearchModel';

export interface StudioLabViewComponentProps {
  readonly doc: StudioDoc;
  readonly onCommit: (next: StudioDoc, reset?: boolean) => boolean;
}

export type StudioLabViewModule = {
  readonly default: ComponentType<StudioLabViewComponentProps>;
};

export type LabsPluginPackId =
  | 'barocss.studio.labs.core'
  | 'barocss.studio.labs.extensions'
  | 'barocss.studio.labs.cae-showcase'
  | 'barocss.studio.labs.kernel-qa';

export type LabsPluginPackTier = 'core' | 'extension' | 'cae-showcase' | 'kernel-qa';

export interface LabsPluginPackManifest {
  readonly id: LabsPluginPackId;
  readonly name: string;
  readonly version: string;
  readonly tier: LabsPluginPackTier;
  readonly enabledByDefault: boolean;
  readonly description: string;
  readonly labIds: readonly VerificationLabId[];
}

export const LABS_ENABLED_PACKS_STORAGE_KEY = 'studio.labs.enabledPacks.v1';

export const LABS_PLUGIN_PACK_ORDER: readonly LabsPluginPackId[] = Object.freeze([
  'barocss.studio.labs.core',
  'barocss.studio.labs.extensions',
  'barocss.studio.labs.cae-showcase',
  'barocss.studio.labs.kernel-qa',
]);

export const DEFAULT_ENABLED_LAB_PACK_IDS: readonly LabsPluginPackId[] = Object.freeze([
  'barocss.studio.labs.core',
  'barocss.studio.labs.extensions',
]);

export const OPTIONAL_LAB_PACK_IDS: readonly LabsPluginPackId[] = Object.freeze([
  'barocss.studio.labs.cae-showcase',
  'barocss.studio.labs.kernel-qa',
]);

const VALID_LAB_PACK_IDS: ReadonlySet<string> = Object.freeze(new Set<string>(LABS_PLUGIN_PACK_ORDER));

const CORE_LAB_IDS: readonly VerificationLabId[] = Object.freeze([
  'direct-modeling',
  'behavioral-modeling',
  'assembly-preview-scaling',
  'open-cad-scripting',
  'ai-copilot',
  'multiplayer-collab',
  'local-visual-review',
  'webmcp-policy',
  'multi-agent-delivery',
  'agent-benchmark',
]);

const EXTENSION_LAB_IDS: readonly VerificationLabId[] = Object.freeze([
  'associative-drawing',
  'sheet-metal-nesting',
  'mold-design',
  'tolerance-stackup',
  'reverse-engineering',
  'structural-fea',
  'fem-solid-validation',
]);

const CAE_SHOWCASE_LAB_IDS: readonly VerificationLabId[] = Object.freeze([
  'assembly-kinematics',
  'additive-tpms-simp',
  'ecad-mcad-harness',
  'robotics-urdf-ik',
  'piping-hvac',
  'composite-ply-draping',
  'bim-ergo-twin',
  'gpu-physics-xr',
  'engineering-calculators',
  'space-frame-dsm',
  'shrink-fit-vessel',
  'battery-hx-thermal',
  'rotor-vibration',
  'aero-acoustics',
  'contact-springs',
  'optics-photonics',
  'precision-drives',
  'power-vacuum',
  'thermal-ultrasonic',
  'fluid-hvac',
  'brakes-clutches',
  'magnetic-piezo',
  'linkages-hoists',
  'steel-viv',
  'mounts-seals',
  'girders-cfs',
]);

const KERNEL_QA_LAB_IDS: readonly VerificationLabId[] = Object.freeze([
  'native-point-tangent',
  'boolean-contact',
  'nurbs-surface-join',
  'direct-manipulation',
  'exact-thicken',
  'certified-predicates',
  'non-manifold-boolean',
  'kernel-throughput',
  'profile-similarity',
  'smooth-screw',
  'step-named-ucs',
  'step-healing',
  'rigid-block',
  'fit-coupon',
  'hinge-cable',
  'batch-fastener',
]);

export const LABS_PLUGIN_PACK_MANIFESTS: readonly LabsPluginPackManifest[] = Object.freeze([
  Object.freeze({
    id: 'barocss.studio.labs.core' as const,
    name: 'BaroCSS Core CAD & Platform Labs',
    version: '0.5.10',
    tier: 'core' as const,
    enabledByDefault: true,
    description: '10 core CAD modeling, LOD scaling, scripting, AI copilot, collaboration, and WebMCP workbenches.',
    labIds: CORE_LAB_IDS,
  }),
  Object.freeze({
    id: 'barocss.studio.labs.extensions' as const,
    name: 'BaroCSS Official CAD Extensions',
    version: '0.5.10',
    tier: 'extension' as const,
    enabledByDefault: true,
    description: '7 official Pro CAD extension panels for Drawing, Sheet Metal, Mold, Tolerance, Reverse Engineering, and Structural FEA.',
    labIds: EXTENSION_LAB_IDS,
  }),
  Object.freeze({
    id: 'barocss.studio.labs.cae-showcase' as const,
    name: 'BaroCSS CAE & Multiphysics Showcase',
    version: '0.5.10',
    tier: 'cae-showcase' as const,
    enabledByDefault: false,
    description: '26 opt-in specialty domain, multiphysics, mechanical calculator, and GPU showcase workbenches.',
    labIds: CAE_SHOWCASE_LAB_IDS,
  }),
  Object.freeze({
    id: 'barocss.studio.labs.kernel-qa' as const,
    name: 'BaroCSS Dev Kernel QA Fixtures',
    version: '0.5.10',
    tier: 'kernel-qa' as const,
    enabledByDefault: false,
    description: '16 opt-in deterministic B-Rep kernel, NURBS, STEP healing, and qualification test fixtures.',
    labIds: KERNEL_QA_LAB_IDS,
  }),
]);

export const LABS_PLUGIN_PACK_MANIFEST_MAP: Readonly<Record<LabsPluginPackId, LabsPluginPackManifest>> = Object.freeze({
  'barocss.studio.labs.core': LABS_PLUGIN_PACK_MANIFESTS[0]!,
  'barocss.studio.labs.extensions': LABS_PLUGIN_PACK_MANIFESTS[1]!,
  'barocss.studio.labs.cae-showcase': LABS_PLUGIN_PACK_MANIFESTS[2]!,
  'barocss.studio.labs.kernel-qa': LABS_PLUGIN_PACK_MANIFESTS[3]!,
});

export const LAB_ID_TO_PACK_ID: Readonly<Record<VerificationLabId, LabsPluginPackId>> = Object.freeze(
  Object.fromEntries(
    LABS_PLUGIN_PACK_MANIFESTS.flatMap(pack => pack.labIds.map(labId => [labId, pack.id] as const)),
  ) as Record<VerificationLabId, LabsPluginPackId>,
);

export function getLabPackId(labId: VerificationLabId): LabsPluginPackId {
  return LAB_ID_TO_PACK_ID[labId];
}

export function loadEnabledLabPacks(
  storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage,
): readonly LabsPluginPackId[] {
  try {
    const raw = storage?.getItem(LABS_ENABLED_PACKS_STORAGE_KEY);
    if (!raw) return DEFAULT_ENABLED_LAB_PACK_IDS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_ENABLED_LAB_PACK_IDS;
    const filtered = parsed.filter((id): id is LabsPluginPackId => typeof id === 'string' && VALID_LAB_PACK_IDS.has(id));
    // Core + Extensions always remain baseline-enabled; optional packs layer cleanly on top.
    const merged = new Set<LabsPluginPackId>([...DEFAULT_ENABLED_LAB_PACK_IDS, ...filtered]);
    return LABS_PLUGIN_PACK_ORDER.filter(id => merged.has(id));
  } catch {
    return DEFAULT_ENABLED_LAB_PACK_IDS;
  }
}

export function saveEnabledLabPacks(
  packs: readonly LabsPluginPackId[],
  storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage,
): void {
  try {
    const merged = new Set<LabsPluginPackId>([...DEFAULT_ENABLED_LAB_PACK_IDS, ...packs]);
    const ordered = LABS_PLUGIN_PACK_ORDER.filter(id => merged.has(id));
    storage?.setItem(LABS_ENABLED_PACKS_STORAGE_KEY, JSON.stringify(ordered));
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

export function toggleOptionalLabPack(
  current: readonly LabsPluginPackId[],
  packId: LabsPluginPackId,
): readonly LabsPluginPackId[] {
  const next = new Set<LabsPluginPackId>([...DEFAULT_ENABLED_LAB_PACK_IDS, ...current]);
  if (packId === 'barocss.studio.labs.core' || packId === 'barocss.studio.labs.extensions') {
    return LABS_PLUGIN_PACK_ORDER.filter(id => next.has(id));
  }
  if (next.has(packId)) next.delete(packId);
  else next.add(packId);
  return LABS_PLUGIN_PACK_ORDER.filter(id => next.has(id));
}

function labView(
  id: VerificationLabId,
  label: string,
  order: number,
  load: () => Promise<StudioLabViewModule>,
): LazyViewSpec {
  return Object.freeze({
    id,
    slot: 'inspector' as const,
    label,
    order,
    channel: 'lab' as const,
    load,
  });
}

/**
 * All 59 Verification & CAE Labs registered as lazy `CadPluginV3` `inspector` views (`channel: 'lab'`).
 * Zero static imports: each chunk is fetched strictly on demand when opened by the user.
 */
export const STUDIO_LAB_VIEWS_V3: readonly LazyViewSpec[] = Object.freeze([
  // Domain & Plant Labs (14)
  labView('assembly-kinematics', 'Assembly Kinematics', 1, () =>
    import('../ui/AssemblyKinematicsLabPanel').then(m => ({ default: m.AssemblyKinematicsLabPanel })),
  ),
  labView('associative-drawing', 'Associative Drawing', 2, () =>
    import('../ui/AssociativeDrawingLabPanel').then(m => ({ default: m.AssociativeDrawingLabPanel })),
  ),
  labView('direct-modeling', 'Direct Modeling', 3, () =>
    import('../ui/DirectModelingLabPanel').then(m => ({ default: m.DirectModelingLabPanel })),
  ),
  labView('sheet-metal-nesting', 'Sheet Metal & Nesting', 4, () =>
    import('../ui/SheetMetalNestingLabPanel').then(m => ({ default: m.SheetMetalNestingLabPanel })),
  ),
  labView('additive-tpms-simp', 'Additive TPMS & SIMP', 5, () =>
    import('../ui/AdditiveTpmsSimpLabPanel').then(m => ({ default: m.AdditiveTpmsSimpLabPanel })),
  ),
  labView('ecad-mcad-harness', 'ECAD / MCAD Harness', 6, () =>
    import('../ui/EcadMcadHarnessLabPanel').then(m => ({ default: m.EcadMcadHarnessLabPanel })),
  ),
  labView('robotics-urdf-ik', 'Robotics URDF & IK', 7, () =>
    import('../ui/RoboticsUrdfIkLabPanel').then(m => ({ default: m.RoboticsUrdfIkLabPanel })),
  ),
  labView('reverse-engineering', 'Reverse Engineering', 8, () =>
    import('../ui/ReverseEngineeringLabPanel').then(m => ({ default: m.ReverseEngineeringLabPanel })),
  ),
  labView('mold-design', 'Mold Design', 9, () =>
    import('../ui/MoldDesignLabPanel').then(m => ({ default: m.MoldDesignLabPanel })),
  ),
  labView('tolerance-stackup', 'Tolerance Stack-Up', 10, () =>
    import('../ui/ToleranceStackUpLabPanel').then(m => ({ default: m.ToleranceStackUpLabPanel })),
  ),
  labView('piping-hvac', 'Piping & HVAC', 11, () =>
    import('../ui/PipingHvacLabPanel').then(m => ({ default: m.PipingHvacLabPanel })),
  ),
  labView('open-cad-scripting', 'Open CAD Scripting', 12, () =>
    import('../ui/OpenCadScriptingLabPanel').then(m => ({ default: m.OpenCadScriptingLabPanel })),
  ),
  labView('composite-ply-draping', 'Composite Ply Draping', 13, () =>
    import('../ui/CompositePlyDrapingLabPanel').then(m => ({ default: m.CompositePlyDrapingLabPanel })),
  ),
  labView('bim-ergo-twin', 'BIM / Ergo Twin', 14, () =>
    import('../ui/BimErgoTwinLabPanel').then(m => ({ default: m.BimErgoTwinLabPanel })),
  ),

  // Simulation & CAE Labs (23)
  labView('structural-fea', 'Structural FEA', 15, () =>
    import('../ui/StructuralFeaLabPanel').then(m => ({ default: m.StructuralFeaLabPanel })),
  ),
  labView('fem-solid-validation', 'FEM Solid Validation', 16, () =>
    import('../ui/FemSolidValidationPanel').then(m => ({ default: m.FemSolidValidationPanel })),
  ),
  labView('assembly-preview-scaling', 'Assembly Preview Scaling', 17, () =>
    import('../ui/AssemblyPreviewScalingPanel').then(m => ({ default: m.AssemblyPreviewScalingPanel })),
  ),
  labView('gpu-physics-xr', 'GPU Physics & XR', 18, () =>
    import('../ui/GpuEngineShowcaseLabPanel').then(m => ({ default: m.GpuEngineShowcaseLabPanel })),
  ),
  labView('behavioral-modeling', 'Behavioral Modeling', 19, () =>
    import('../ui/BehavioralModelingLabPanel').then(m => ({ default: m.BehavioralModelingLabPanel })),
  ),
  labView('engineering-calculators', 'Engineering Calculators', 20, () =>
    import('../ui/EngineeringCalculatorsLabPanel').then(m => ({ default: m.EngineeringCalculatorsLabPanel })),
  ),
  labView('space-frame-dsm', 'Space Frame DSM', 21, () =>
    import('../ui/SpaceFrameDsmLabPanel').then(m => ({ default: m.SpaceFrameDsmLabPanel })),
  ),
  labView('shrink-fit-vessel', 'Shrink Fit & Vessel', 22, () =>
    import('../ui/ShrinkFitVesselLabPanel').then(m => ({ default: m.ShrinkFitVesselLabPanel })),
  ),
  labView('battery-hx-thermal', 'Battery HX Thermal', 23, () =>
    import('../ui/BatteryHxThermalLabPanel').then(m => ({ default: m.BatteryHxThermalLabPanel })),
  ),
  labView('rotor-vibration', 'Rotor Vibration', 24, () =>
    import('../ui/RotorVibrationLabPanel').then(m => ({ default: m.RotorVibrationLabPanel })),
  ),
  labView('aero-acoustics', 'Aero Acoustics', 25, () =>
    import('../ui/AeroAcousticsLabPanel').then(m => ({ default: m.AeroAcousticsLabPanel })),
  ),
  labView('contact-springs', 'Contact & Springs', 26, () =>
    import('../ui/ContactSpringsLabPanel').then(m => ({ default: m.ContactSpringsLabPanel })),
  ),
  labView('optics-photonics', 'Optics & Photonics', 27, () =>
    import('../ui/OpticsPhotonicsLabPanel').then(m => ({ default: m.OpticsPhotonicsLabPanel })),
  ),
  labView('precision-drives', 'Precision Drives', 28, () =>
    import('../ui/PrecisionDrivesLabPanel').then(m => ({ default: m.PrecisionDrivesLabPanel })),
  ),
  labView('power-vacuum', 'Power & Vacuum', 29, () =>
    import('../ui/PowerVacuumLabPanel').then(m => ({ default: m.PowerVacuumLabPanel })),
  ),
  labView('thermal-ultrasonic', 'Thermal & Ultrasonic', 30, () =>
    import('../ui/ThermalUltrasonicLabPanel').then(m => ({ default: m.ThermalUltrasonicLabPanel })),
  ),
  labView('fluid-hvac', 'Fluid HVAC', 31, () =>
    import('../ui/FluidHvacLabPanel').then(m => ({ default: m.FluidHvacLabPanel })),
  ),
  labView('brakes-clutches', 'Brakes & Clutches', 32, () =>
    import('../ui/BrakesClutchesLabPanel').then(m => ({ default: m.BrakesClutchesLabPanel })),
  ),
  labView('magnetic-piezo', 'Magnetic & Piezo', 33, () =>
    import('../ui/MagneticPiezoLabPanel').then(m => ({ default: m.MagneticPiezoLabPanel })),
  ),
  labView('linkages-hoists', 'Linkages & Hoists', 34, () =>
    import('../ui/LinkagesHoistsLabPanel').then(m => ({ default: m.LinkagesHoistsLabPanel })),
  ),
  labView('steel-viv', 'Steel VIV', 35, () =>
    import('../ui/SteelVivLabPanel').then(m => ({ default: m.SteelVivLabPanel })),
  ),
  labView('mounts-seals', 'Mounts & Seals', 36, () =>
    import('../ui/MountsSealsLabPanel').then(m => ({ default: m.MountsSealsLabPanel })),
  ),
  labView('girders-cfs', 'Girders & CFS', 37, () =>
    import('../ui/GirdersCfsLabPanel').then(m => ({ default: m.GirdersCfsLabPanel })),
  ),

  // AI & Agents Labs (6)
  labView('ai-copilot', 'AI Copilot', 38, () =>
    import('../ui/AiCopilotLabPanel').then(m => ({ default: m.AiCopilotLabPanel })),
  ),
  labView('multiplayer-collab', 'Multiplayer Collab', 39, () =>
    import('../ui/MultiplayerCollabLabPanel').then(m => ({ default: m.MultiplayerCollabLabPanel })),
  ),
  labView('local-visual-review', 'Local Visual Review', 40, () =>
    import('../ui/LocalVisualReviewPanel').then(m => ({ default: m.LocalVisualReviewPanel })),
  ),
  labView('webmcp-policy', 'WebMCP Policy', 41, () =>
    import('../ui/WebMcpPolicyPanel').then(m => ({ default: m.WebMcpPolicyPanel })),
  ),
  labView('multi-agent-delivery', 'Multi-Agent Delivery', 42, () =>
    import('../ui/MultiAgentDeliveryPanel').then(m => ({ default: m.MultiAgentDeliveryPanel })),
  ),
  labView('agent-benchmark', 'Agent Benchmark', 43, () =>
    import('../ui/AgentBenchmarkPanel').then(m => ({ default: m.AgentBenchmarkPanel })),
  ),

  // Kernel & Geometry Qualification Labs (16)
  labView('native-point-tangent', 'Native Point Tangent', 44, () =>
    import('../ui/NativePointTangentPanel').then(m => ({ default: m.NativePointTangentPanel })),
  ),
  labView('boolean-contact', 'Boolean Contact', 45, () =>
    import('../ui/BooleanContactPanel').then(m => ({ default: m.BooleanContactPanel })),
  ),
  labView('nurbs-surface-join', 'NURBS Surface Join', 46, () =>
    import('../ui/NurbsSurfaceJoinPanel').then(m => ({ default: m.NurbsSurfaceJoinPanel })),
  ),
  labView('direct-manipulation', 'Direct Manipulation', 47, () =>
    import('../ui/DirectManipulationPanel').then(m => ({ default: m.DirectManipulationPanel })),
  ),
  labView('exact-thicken', 'Exact Thicken', 48, () =>
    import('../ui/ExactThickenPanel').then(m => ({ default: m.ExactThickenPanel })),
  ),
  labView('certified-predicates', 'Certified Predicates', 49, () =>
    import('../ui/CertifiedPredicatesPanel').then(m => ({ default: m.CertifiedPredicatesPanel })),
  ),
  labView('non-manifold-boolean', 'Non-Manifold Boolean', 50, () =>
    import('../ui/NonManifoldBooleanPanel').then(m => ({ default: m.NonManifoldBooleanPanel })),
  ),
  labView('kernel-throughput', 'Kernel Throughput', 51, () =>
    import('../ui/KernelThroughputPanel').then(m => ({ default: m.KernelThroughputPanel })),
  ),
  labView('profile-similarity', 'Profile Similarity', 52, () =>
    import('../ui/ProfileSimilarityPanel').then(m => ({ default: m.ProfileSimilarityPanel })),
  ),
  labView('smooth-screw', 'Smooth Screw', 53, () =>
    import('../ui/SmoothScrewPanel').then(m => ({ default: m.SmoothScrewPanel })),
  ),
  labView('step-named-ucs', 'STEP Named UCS', 54, () =>
    import('../ui/StepNamedUcsPanel').then(m => ({ default: m.StepNamedUcsPanel })),
  ),
  labView('step-healing', 'STEP Healing Diagnostics', 55, () =>
    import('../ui/StepHealingDiagnosticsPanel').then(m => ({ default: m.StepHealingDiagnosticsPanel })),
  ),
  labView('rigid-block', 'Rigid Block', 56, () =>
    import('../ui/RigidBlockPanel').then(m => ({ default: m.RigidBlockPanel })),
  ),
  labView('fit-coupon', 'Fit Coupon', 57, () =>
    import('../ui/FitCouponPanel').then(m => ({ default: m.FitCouponPanel })),
  ),
  labView('hinge-cable', 'Hinge Cable', 58, () =>
    import('../ui/HingeCablePanel').then(m => ({ default: m.HingeCablePanel })),
  ),
  labView('batch-fastener', 'Batch Fastener', 59, () =>
    import('../ui/BatchFastenerPanel').then(m => ({ default: m.BatchFastenerPanel })),
  ),
]);

const VIEW_BY_ID = new Map<string, LazyViewSpec>(STUDIO_LAB_VIEWS_V3.map(v => [v.id, v]));

/** Four disjoint official `CadPluginV3` Lab Packs contributing all 59 lazy views under `channel: 'lab'`. */
export const STUDIO_LAB_PACK_PLUGINS_V3: readonly Readonly<CadPluginV3>[] = Object.freeze(
  LABS_PLUGIN_PACK_MANIFESTS.map(manifest =>
    defineCadPluginV3({
      apiVersion: PLUGIN_SPI_V3_VERSION,
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
      channel: 'lab',
      description: manifest.description,
      author: 'BaroCSS',
      contributes: {
        views: Object.freeze(
          manifest.labIds
            .map(id => VIEW_BY_ID.get(id))
            .filter((spec): spec is LazyViewSpec => Boolean(spec)),
        ),
      },
    }),
  ),
);

/**
 * Backward-compatible umbrella descriptor (`id: 'barocss.studio.labs'`) summarizing all 59 lazy views.
 * Registered on `studioPluginHostV3` via `STUDIO_VERIFICATION_LABS_UMBRELLA_PLUGIN_V3` (no duplicated views).
 */
export const STUDIO_VERIFICATION_LABS_PLUGIN_V3: Readonly<CadPluginV3> = defineCadPluginV3({
  apiVersion: PLUGIN_SPI_V3_VERSION,
  id: 'barocss.studio.labs',
  name: 'BaroCSS Verification & CAE Labs',
  version: '0.5.10',
  channel: 'lab',
  description: 'Umbrella registry for the 4 official BaroCSS Lab Plugin Packs (59 lazy workbenches).',
  author: 'BaroCSS',
  contributes: {
    views: STUDIO_LAB_VIEWS_V3,
  },
});

/** Thin umbrella alias plugin registered on `studioPluginHostV3` so `getPlugin('barocss.studio.labs')` stays live without duplicating the 4 packs' views. */
export const STUDIO_VERIFICATION_LABS_UMBRELLA_PLUGIN_V3: Readonly<CadPluginV3> = defineCadPluginV3({
  apiVersion: PLUGIN_SPI_V3_VERSION,
  id: 'barocss.studio.labs',
  name: 'BaroCSS Verification & CAE Labs',
  version: '0.5.10',
  channel: 'lab',
  description: 'Backward-compatible umbrella alias backed by the 4 official Lab Plugin Packs.',
  author: 'BaroCSS',
  contributes: {},
});
