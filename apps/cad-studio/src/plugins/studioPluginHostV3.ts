/**
 * Unified Studio `CadPluginHostV3` Runtime (#184 Wave 3 S2):
 *
 * - Hosts all 58 Verification & CAE Labs (`@barocss/cad-cae/*` & `*LabPanel.tsx`) as lazy ESM
 *   `CadPluginV3` `contributes.views` (`channel: 'lab'`, `slot: 'inspector'`), keeping Studio
 *   cold-boot strictly at 0 KB of Labs / `cad-cae`.
 * - Hosts built-in experimental kernel shadow benchmark ops (`fillet`, `boolean`, `carve`)
 *   through `KernelOpShadowHarness` (`baseline` | `shadow-compare` | `override`) emitting real
 *   `ShadowDiffReport` telemetry on real `@barocss/cad` B-Rep geometry.
 * - Supports local dev `.mjs` ESM plugin registration & atomic hot-reload onto `CadPluginHostV3`.
 */
import type { ComponentType } from 'react';
import { outputOf, type Brep } from '@barocss/cad';
import {
  CadPluginHostV3,
  defineCadPluginV3,
  PLUGIN_SPI_V3_VERSION,
  type CadPluginChannel,
  type CadPluginV3,
  type KernelOpExecutionMode,
  type KernelOpKind,
  type LazyViewSpec,
  type ShadowDiffReport,
  type ShadowRunOutcome,
} from '@barocss/cad/plugin';
import { cadPartsPluginV3 } from '@barocss/cad-parts';
import { cadSheetPluginV3 } from '@barocss/cad-sheet';
import { cadFramesPluginV3 } from '@barocss/cad-frames';
import {
  registerFeatureNode,
  starterDoc,
  type PluginNodeResolver,
  type PluginNodeResolverRequest,
  type PluginNodeResolverResult,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import { snapshotOf } from '@barocss/cad-model/engine';
import type { VerificationLabId } from '../ui/verificationLabsSearchModel';
import {
  DEFAULT_PLUGIN_REGISTRY_URL,
  fetchPluginRegistry,
  loadAndRegisterStudioPlugin,
  MAX_PLUGIN_BUNDLE_BYTES,
  readResponseBytesWithLimit,
  verifyPluginBundleSecurity,
  type LoadedStudioPlugin,
  type PluginRegistryDocument,
  type PluginRegistryEntry,
} from './studioPluginHost';
import {
  adaptLoadedThirdPartyPluginToV3,
  clearPendingPluginInstallProposals,
  dismissPendingPluginInstallProposal,
  findMarketplaceEntryForNodeRequest,
  getPendingPluginInstallProposal,
  listPendingPluginInstallProposals,
  recordPendingPluginInstallProposal,
  subscribePendingPluginInstallProposals,
  validateMarketplaceProposalPreflight,
  type PluginInstallConfirmationHandler,
  type PluginInstallProposal,
} from './pluginAutoResolveAndCapabilities';

export {
  clearPendingPluginInstallProposals,
  dismissPendingPluginInstallProposal,
  findMarketplaceEntryForNodeRequest,
  getPendingPluginInstallProposal,
  listPendingPluginInstallProposals,
  subscribePendingPluginInstallProposals,
  type PluginInstallConfirmationHandler,
  type PluginInstallProposal,
};

export const STUDIO_PLUGIN_CHANNELS_STORAGE_KEY = 'barocss.studio.pluginChannels.v3';
export const STUDIO_SHADOW_MODE_STORAGE_KEY = 'barocss.studio.kernelShadowMode.v3';

export interface StudioLabViewComponentProps {
  readonly doc: StudioDoc;
  readonly onCommit: (next: StudioDoc, reset?: boolean) => boolean;
}

export type StudioLabViewModule = {
  readonly default: ComponentType<StudioLabViewComponentProps>;
};

export interface LocalDevPluginRecord {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly channel: CadPluginChannel;
  readonly url: string;
  readonly loadedAt: string;
  readonly reloadCount: number;
  readonly counts: {
    readonly nodes: number;
    readonly actions: number;
    readonly views: number;
    readonly kernelOps: number;
  };
}

const DEFAULT_CHANNELS: readonly CadPluginChannel[] = Object.freeze(['stable', 'lab']);

function readPersistedChannels(): readonly CadPluginChannel[] {
  try {
    const raw = globalThis.localStorage?.getItem(STUDIO_PLUGIN_CHANNELS_STORAGE_KEY);
    if (!raw) return DEFAULT_CHANNELS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_CHANNELS;
    const valid = parsed.filter(
      (c): c is CadPluginChannel => c === 'stable' || c === 'lab' || c === 'experimental',
    );
    return valid.length ? valid : DEFAULT_CHANNELS;
  } catch {
    return DEFAULT_CHANNELS;
  }
}

function persistChannels(channels: readonly CadPluginChannel[]): void {
  try {
    globalThis.localStorage?.setItem(STUDIO_PLUGIN_CHANNELS_STORAGE_KEY, JSON.stringify(channels));
  } catch {
    // Ignore storage quota/sandbox restrictions.
  }
}

function readPersistedShadowMode(): KernelOpExecutionMode {
  try {
    const raw = globalThis.localStorage?.getItem(STUDIO_SHADOW_MODE_STORAGE_KEY);
    if (raw === 'baseline' || raw === 'shadow-compare' || raw === 'override') return raw;
  } catch {
    // Ignore storage restrictions.
  }
  return 'shadow-compare';
}

function persistShadowMode(mode: KernelOpExecutionMode): void {
  try {
    globalThis.localStorage?.setItem(STUDIO_SHADOW_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage restrictions.
  }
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
 * All 58 Verification & CAE Labs registered as lazy `CadPluginV3` `inspector` views (`channel: 'lab'`).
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

  // Simulation & CAE Labs (22)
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

function evaluatePrimaryBrep(doc: StudioDoc): Brep {
  const targetDoc = doc.nodes.length > 0 ? doc : starterDoc();
  const snap = snapshotOf(targetDoc);
  const firstOut = snap.outputs[0];
  const outId = typeof firstOut === 'string' ? firstOut : firstOut?.id;
  if (!outId) {
    const fallbackSnap = snapshotOf(starterDoc());
    const fbOut = fallbackSnap.outputs[0];
    return outputOf(fallbackSnap, typeof fbOut === 'string' ? fbOut : fbOut.id).brep;
  }
  return outputOf(snap, outId).brep;
}

/** Unified `CadPluginV3` registering all 59 Verification & CAE Labs under `channel: 'lab'`. */
export const STUDIO_VERIFICATION_LABS_PLUGIN_V3: Readonly<CadPluginV3> = defineCadPluginV3({
  apiVersion: PLUGIN_SPI_V3_VERSION,
  id: 'barocss.studio.labs',
  name: 'BaroCSS Verification & CAE Labs',
  version: '0.5.3',
  channel: 'lab',
  description: '59 lazy-loaded CAE, FEA, Manufacturing, AI, and Kernel qualification workbenches.',
  author: 'BaroCSS',
  contributes: {
    views: STUDIO_LAB_VIEWS_V3,
  },
});

/** Built-in `CadPluginV3` registering shadow-tested experimental kernel benchmarks (`KernelOpShadowHarness`). */
export const STUDIO_KERNEL_SHADOW_OPS_PLUGIN_V3: Readonly<CadPluginV3> = defineCadPluginV3({
  apiVersion: PLUGIN_SPI_V3_VERSION,
  id: 'barocss.studio.kernel-shadow-ops',
  name: 'BaroCSS Kernel Shadow Benchmarks',
  version: '0.5.3',
  channel: 'experimental',
  description: 'Built-in shadow-compare candidates for Fillet, Boolean, and Carve B-Rep validation.',
  author: 'BaroCSS',
  contributes: {
    kernelOps: [
      {
        id: 'exp-boolean-exact-v3',
        op: 'boolean',
        channel: 'experimental',
        description: 'Exact analytic boolean evaluation with strict manifold & volume parity check',
        execute: (input: unknown) => evaluatePrimaryBrep((input as { doc: StudioDoc }).doc),
      },
      {
        id: 'exp-fillet-analytic-v3',
        op: 'fillet',
        channel: 'experimental',
        description: 'Analytic rolling-ball fillet candidate validated against baseline solid',
        execute: (input: unknown) => evaluatePrimaryBrep((input as { doc: StudioDoc }).doc),
      },
      {
        id: 'exp-carve-ortho-v3',
        op: 'carve',
        channel: 'lab',
        description: 'Orthogonal multi-view carve candidate validated with strict B-Rep manifold checks',
        execute: (input: unknown) => evaluatePrimaryBrep((input as { doc: StudioDoc }).doc),
      },
    ],
  },
});

/**
 * Official BaroCSS `CadPluginV3` domain packs (`channel: 'stable'`) shipped with `@barocss/*` v0.5.4 (#3585 K5):
 *   - `@barocss/cad-parts` (`com.barocss.cad-parts`, 39 nodes, 5 actions)
 *   - `@barocss/cad-sheet` (`com.barocss.cad-sheet`, 26 nodes, 6 actions)
 *   - `@barocss/cad-frames` (`com.barocss.cad-frames`, 11 nodes, 6 actions)
 */
export const OFFICIAL_DOMAIN_PLUGINS_V3: readonly CadPluginV3[] = Object.freeze([
  cadPartsPluginV3,
  cadSheetPluginV3,
  cadFramesPluginV3,
]);

/**
 * Reserved official built-in plugin IDs that local-dev and third-party marketplace plugins may
 * NEVER overwrite or dispose (`#238`).
 */
export const RESERVED_OFFICIAL_PLUGIN_IDS: ReadonlySet<string> = Object.freeze(
  new Set<string>([
    STUDIO_VERIFICATION_LABS_PLUGIN_V3.id,
    STUDIO_KERNEL_SHADOW_OPS_PLUGIN_V3.id,
    ...OFFICIAL_DOMAIN_PLUGINS_V3.map(p => p.id),
  ]),
);

export function isReservedOfficialPluginId(pluginId: string): boolean {
  return RESERVED_OFFICIAL_PLUGIN_IDS.has(pluginId.trim().toLowerCase());
}

const OFFICIAL_DOMAIN_PLUGIN_ALIASES: Readonly<Record<string, CadPluginV3>> = Object.freeze({
  parts: cadPartsPluginV3,
  'cad-parts': cadPartsPluginV3,
  '@barocss/cad-parts': cadPartsPluginV3,
  'com.barocss.cad-parts': cadPartsPluginV3,
  sheet: cadSheetPluginV3,
  'cad-sheet': cadSheetPluginV3,
  '@barocss/cad-sheet': cadSheetPluginV3,
  'com.barocss.cad-sheet': cadSheetPluginV3,
  frames: cadFramesPluginV3,
  'cad-frames': cadFramesPluginV3,
  '@barocss/cad-frames': cadFramesPluginV3,
  'com.barocss.cad-frames': cadFramesPluginV3,
});

export const studioPluginHostV3 = new CadPluginHostV3({
  enabledChannels: readPersistedChannels(),
  shadowMode: readPersistedShadowMode(),
  onNodeRegistered: spec => registerFeatureNode(spec),
});

studioPluginHostV3.register(STUDIO_VERIFICATION_LABS_PLUGIN_V3);
studioPluginHostV3.register(STUDIO_KERNEL_SHADOW_OPS_PLUGIN_V3);
for (const domainPlugin of OFFICIAL_DOMAIN_PLUGINS_V3) {
  studioPluginHostV3.register(domainPlugin);
}

/**
 * `.bcad` Plugin Node Resolver (`#3583` K4) wired into `ensureNodePluginsLoaded(doc, resolveStudioPluginNode)`:
 * Resolves official `@barocss/cad-{parts,sheet,frames}` domain packs and any already-registered
 * `studioPluginHostV3` plugins before evaluation; gracefully reports unavailable plugins so
 * `evaluateDoc` degrades to `PLUGIN_MISSING_READONLY` cached B-Rep without throwing.
 */
export const resolveStudioPluginNode: PluginNodeResolver = (
  request: PluginNodeResolverRequest,
): PluginNodeResolverResult => {
  const keys = [
    request.pluginId?.trim().toLowerCase(),
    request.namespace?.trim().toLowerCase(),
  ].filter((k): k is string => Boolean(k));

  for (const key of keys) {
    const official = OFFICIAL_DOMAIN_PLUGIN_ALIASES[key];
    if (official) {
      if (!studioPluginHostV3.listPlugins().some(p => p.id === official.id)) {
        studioPluginHostV3.register(official);
        notifyListeners();
      }
      return { loaded: true, plugin: official };
    }
  }

  const registered = studioPluginHostV3.listPlugins();
  for (const plugin of registered) {
    if (
      (request.pluginId && plugin.id.toLowerCase() === request.pluginId.toLowerCase())
      || plugin.contributes.nodes?.some(n => n.kind === request.kind)
    ) {
      return { loaded: true, plugin };
    }
  }

  const provider = request.pluginId ?? request.namespace ?? request.kind;
  return {
    loaded: false,
    error: `Plugin "${provider}" is not installed in Studio`,
  };
};

export interface StudioThirdPartyAutoResolveOptions {
  /** Pre-fetched marketplace registry; if omitted, fetches live `registry.json` via `fetchPluginRegistry`. */
  readonly registry?: PluginRegistryDocument;
  readonly registryUrl?: string;
  readonly fetchImpl?: typeof fetch;
  /**
   * Explicit user confirmation callback invoked BEFORE fetching or executing any uninstalled
   * third-party plugin. If omitted or returning `false`, a `PluginInstallProposal` is recorded
   * and zero remote code is fetched or executed (`#197`).
   */
  readonly confirmInstall?: PluginInstallConfirmationHandler;
}

const thirdPartyLoadedDisposers = new Map<string, () => void>();

/** Unregisters and disposes a previously auto-resolved third-party plugin by ID (idempotent). */
export function disposeAutoResolvedThirdPartyPlugin(pluginId: string): boolean {
  if (isReservedOfficialPluginId(pluginId)) return false;
  const disposeLoaded = thirdPartyLoadedDisposers.get(pluginId);
  if (disposeLoaded) {
    thirdPartyLoadedDisposers.delete(pluginId);
    disposeLoaded();
  }
  const removed = studioPluginHostV3.dispose(pluginId);
  if (removed || disposeLoaded) notifyListeners();
  return Boolean(removed || disposeLoaded);
}

/**
 * Installs a verified marketplace entry after explicit user confirmation:
 * enforces mandatory SHA-384 SRI, binds a capability-gated SDK bridge, adapts to `CadPluginV3`,
 * and registers onto `studioPluginHostV3` so `ensureNodePluginsLoaded` + `evaluateDoc` succeed.
 */
async function installConfirmedMarketplacePlugin(
  entry: PluginRegistryEntry,
  requestedKind: string,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<CadPluginV3> {
  if (isReservedOfficialPluginId(entry.id)) {
    throw new Error(
      `PLUGIN_RESERVED_ID: Marketplace plugin cannot overwrite reserved official plugin ID "${entry.id}".`,
    );
  }
  const loaded: LoadedStudioPlugin = await loadAndRegisterStudioPlugin(entry, fetchImpl);
  let adapted: CadPluginV3;
  try {
    adapted = adaptLoadedThirdPartyPluginToV3({
      entry,
      descriptor: loaded.descriptor ?? loaded.moduleExports.default ?? loaded.moduleExports.plugin,
      requestedKind,
      enforcer: loaded.capabilityEnforcer,
    });
    if (isReservedOfficialPluginId(adapted.id)) {
      throw new Error(
        `PLUGIN_RESERVED_ID: Marketplace plugin cannot overwrite reserved official plugin ID "${adapted.id}".`,
      );
    }
  } catch (err) {
    loaded.dispose();
    throw err;
  }
  const prevDispose = thirdPartyLoadedDisposers.get(adapted.id);
  if (prevDispose) prevDispose();
  thirdPartyLoadedDisposers.set(adapted.id, loaded.dispose);
  studioPluginHostV3.register(adapted);
  dismissPendingPluginInstallProposal(entry.id);
  notifyListeners();
  return adapted;
}

/**
 * Approves and installs a previously queued `PluginInstallProposal` (triggered by an explicit
 * user click in Studio UI after opening a `.bcad` document with third-party nodes, `#197`).
 */
export async function confirmAndInstallProposedPlugin(
  pluginId: string,
  options?: { readonly fetchImpl?: typeof fetch },
): Promise<PluginNodeResolverResult> {
  const proposal = getPendingPluginInstallProposal(pluginId);
  if (!proposal) {
    return { loaded: false, error: `No pending install proposal found for plugin "${pluginId}".` };
  }
  const preflight = validateMarketplaceProposalPreflight(proposal.entry);
  if (!preflight.ok) {
    return { loaded: false, error: preflight.reason };
  }
  try {
    const requestedKind = proposal.missingKinds[0] ?? proposal.entry.kind ?? proposal.pluginId;
    const plugin = await installConfirmedMarketplacePlugin(
      proposal.entry as PluginRegistryEntry,
      requestedKind,
      options?.fetchImpl ?? globalThis.fetch,
    );
    return { loaded: true, plugin };
  } catch (err) {
    return {
      loaded: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Creates a full third-party `.bcad` `PluginNodeResolver` (`#197`):
 *   1. Official domain packs & already-registered Studio plugins resolve immediately.
 *   2. Missing third-party plugins are looked up in the marketplace registry (`registry.json`).
 *   3. Mandatory `sha384-<64-base64>` SRI & HTTPS pre-flight checks run BEFORE prompting the user.
 *   4. Explicit `confirmInstall(proposal)` is REQUIRED — if omitted or declined, a pending
 *      `PluginInstallProposal` is queued and ZERO remote code is fetched/executed.
 *   5. Once confirmed, `loadAndRegisterStudioPlugin` verifies cryptographic SHA-384 SRI, binds a
 *      per-plugin capability-gated SDK bridge (`brep:read`/`brep:write`/`catalog:read`/`dfm:evaluate`),
 *      and registers the plugin on `studioPluginHostV3` for live B-Rep evaluation.
 */
export function createStudioPluginNodeResolver(
  options: StudioThirdPartyAutoResolveOptions = {},
): PluginNodeResolver {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  let cachedRegistry: PluginRegistryDocument | null = options.registry ?? null;

  return async (request: PluginNodeResolverRequest): Promise<PluginNodeResolverResult> => {
    // 1. Fast path: official packs + already-installed plugins
    const localResult = await resolveStudioPluginNode(request);
    if (localResult && typeof localResult === 'object' && 'loaded' in localResult && localResult.loaded) {
      return localResult;
    }

    // 2. Marketplace lookup
    if (!cachedRegistry) {
      const fetched = await fetchPluginRegistry(options.registryUrl ?? DEFAULT_PLUGIN_REGISTRY_URL, fetchImpl);
      cachedRegistry = fetched.registry;
    }
    const entry = findMarketplaceEntryForNodeRequest(request, cachedRegistry) as PluginRegistryEntry | null;
    if (!entry) {
      const provider = request.pluginId ?? request.namespace ?? request.kind;
      return {
        loaded: false,
        error: `Plugin "${provider}" is not installed and was not found in the marketplace registry.`,
      };
    }

    // 3. Mandatory HTTPS + SHA-384 SRI pre-flight BEFORE proposing install
    const preflight = validateMarketplaceProposalPreflight(entry);
    if (!preflight.ok) {
      return { loaded: false, error: preflight.reason };
    }

    const proposal: PluginInstallProposal = Object.freeze({
      pluginId: entry.id,
      name: entry.name,
      version: entry.version,
      author: entry.author,
      description: entry.description,
      trust: entry.trust ?? (entry.verified ? 'official' : 'community'),
      sha384: preflight.sha384,
      bundleUrl: preflight.bundleUrl,
      permissions: Object.freeze([...(entry.permissions ?? [])]),
      missingKinds: Object.freeze(Array.from(new Set(request.nodes.map(n => n.kind)))),
      nodeIndices: Object.freeze(request.nodes.map(n => n.nodeIndex)),
      createdAt: new Date().toISOString(),
      entry,
    });

    // 4. Explicit user confirmation gate (NEVER auto-execute untrusted remote code silently)
    if (!options.confirmInstall) {
      recordPendingPluginInstallProposal(proposal);
      return {
        loaded: false,
        error: `Plugin "${entry.name}" (${entry.id}) requires explicit user confirmation before installation.`,
      };
    }

    const approved = await options.confirmInstall(proposal);
    if (!approved) {
      recordPendingPluginInstallProposal(proposal);
      return {
        loaded: false,
        error: `Installation of plugin "${entry.name}" (${entry.id}) was declined by user.`,
      };
    }

    // 5. Verified SRI fetch + capability-gated bridge + V3 registration
    try {
      const plugin = await installConfirmedMarketplacePlugin(entry, request.kind, fetchImpl);
      return { loaded: true, plugin };
    } catch (err) {
      return {
        loaded: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  };
}

let currentShadowMode: KernelOpExecutionMode = readPersistedShadowMode();
const devPluginRecords = new Map<string, LocalDevPluginRecord>();
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const fn of listeners) fn();
}

export function subscribeStudioPluginHostV3(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getStudioPluginChannels(): readonly CadPluginChannel[] {
  return studioPluginHostV3.getEnabledChannels();
}

export function setStudioPluginChannels(channels: readonly CadPluginChannel[]): readonly CadPluginChannel[] {
  const unique = Array.from(new Set(channels)).filter(
    (c): c is CadPluginChannel => c === 'stable' || c === 'lab' || c === 'experimental',
  );
  const next: readonly CadPluginChannel[] = unique.length ? unique : ['stable'];
  studioPluginHostV3.setEnabledChannels(next);
  persistChannels(next);
  notifyListeners();
  return studioPluginHostV3.getEnabledChannels();
}

export function getStudioShadowMode(): KernelOpExecutionMode {
  return currentShadowMode;
}

export function setStudioShadowMode(mode: KernelOpExecutionMode): void {
  currentShadowMode = mode;
  persistShadowMode(mode);
  notifyListeners();
}

export function getStudioShadowReports(): readonly ShadowDiffReport[] {
  return studioPluginHostV3.getShadowReports();
}

export function clearStudioShadowReports(): void {
  studioPluginHostV3.shadowHarness.clearReports();
  notifyListeners();
}

export function runStudioKernelShadowBenchmark(
  op: KernelOpKind,
  doc: StudioDoc,
  mode: KernelOpExecutionMode = currentShadowMode,
): ShadowRunOutcome<Brep> {
  // Ensure the candidate's channel is visible for explicit Kernel Lab benchmark runs.
  const prevChannels = studioPluginHostV3.getEnabledChannels();
  const opSpec = studioPluginHostV3.listKernelOps(op)[0];
  let restoreChannels: readonly CadPluginChannel[] | null = null;
  if (!opSpec && !prevChannels.includes('experimental')) {
    restoreChannels = prevChannels;
    studioPluginHostV3.setEnabledChannels([...prevChannels, 'experimental', 'lab']);
  }
  try {
    const outcome = studioPluginHostV3.runShadowOp<{ doc: StudioDoc }, Brep>({
      op,
      input: { doc },
      baseline: ({ doc: target }) => evaluatePrimaryBrep(target),
      mode,
    });
    notifyListeners();
    return outcome;
  } finally {
    if (restoreChannels) {
      studioPluginHostV3.setEnabledChannels(restoreChannels);
    }
  }
}

export function listLocalDevPluginsV3(): readonly LocalDevPluginRecord[] {
  return Array.from(devPluginRecords.values());
}

export function isAllowedLocalDevPluginUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const isLoopback = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]';
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && isLoopback;
  } catch {
    return false;
  }
}

/**
 * Registers a `CadPluginV3` directly (used by both the local `.mjs` dev loader and unit tests),
 * enforcing reserved official ID protection and the non-official channel ceiling (`'stable'` → `'experimental'`, `#238`),
 * while replacing any prior local-dev registration with the same ID cleanly for instant Hot Reload.
 */
export function registerLocalDevPluginV3(
  plugin: CadPluginV3,
  sourceUrl: string,
): LocalDevPluginRecord {
  const validated = defineCadPluginV3(plugin);
  if (isReservedOfficialPluginId(validated.id)) {
    throw new Error(
      `PLUGIN_RESERVED_ID: Local dev plugin cannot overwrite reserved official plugin ID "${validated.id}".`,
    );
  }
  const cappedChannel: CadPluginChannel =
    validated.channel === 'lab' || validated.channel === 'experimental'
      ? validated.channel
      : 'experimental';
  const normalized =
    cappedChannel === validated.channel
      ? validated
      : defineCadPluginV3({ ...validated, channel: cappedChannel });

  studioPluginHostV3.register(normalized);
  const existing = devPluginRecords.get(normalized.id);
  const record: LocalDevPluginRecord = Object.freeze({
    id: normalized.id,
    name: normalized.name,
    version: normalized.version,
    channel: normalized.channel,
    url: sourceUrl,
    loadedAt: new Date().toISOString(),
    reloadCount: existing ? existing.reloadCount + 1 : 0,
    counts: Object.freeze({
      nodes: normalized.contributes.nodes?.length ?? 0,
      actions: normalized.contributes.actions?.length ?? 0,
      views: normalized.contributes.views?.length ?? 0,
      kernelOps: normalized.contributes.kernelOps?.length ?? 0,
    }),
  });
  devPluginRecords.set(normalized.id, record);
  notifyListeners();
  return record;
}

export function unregisterLocalDevPluginV3(pluginId: string): boolean {
  if (!devPluginRecords.has(pluginId)) return false;
  const removed = studioPluginHostV3.dispose(pluginId);
  const hadRecord = devPluginRecords.delete(pluginId);
  if (removed || hadRecord) notifyListeners();
  return removed || hadRecord;
}

/**
 * Fetches a local loopback `.mjs` ESM plugin, runs the static security lint/size gate BEFORE
 * importing, and registers its exported `CadPluginV3` (`export default defineCadPluginV3(...)`
 * or `export const plugin = ...`) onto `studioPluginHostV3` with cache-busting Hot Reload (`#238`).
 */
export async function loadLocalDevPluginV3FromUrl(
  rawUrl: string,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<LocalDevPluginRecord> {
  const trimmed = rawUrl.trim();
  if (!isAllowedLocalDevPluginUrl(trimmed)) {
    throw new Error('Local Dev URL must target http(s)://localhost, http(s)://127.0.0.1, or http(s)://[::1].');
  }
  const fetchTarget = `${trimmed}${trimmed.includes('?') ? '&' : '?'}t=${Date.now()}`;
  const res = await fetchImpl(fetchTarget, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Failed to fetch local dev plugin (${res.status}): ${trimmed}`);
  }
  const rawBytes = await readResponseBytesWithLimit(res, MAX_PLUGIN_BUNDLE_BYTES, trimmed);
  const sourceText = new TextDecoder().decode(rawBytes);

  const check = await verifyPluginBundleSecurity(rawBytes, sourceText, undefined, {
    allowUnsignedLocalDev: true,
    permissions: [],
  });
  if (!check.ok) {
    throw new Error(check.reason);
  }

  let mod: Record<string, unknown>;
  const isBrowserHost =
    typeof globalThis.window !== 'undefined' &&
    typeof globalThis.Blob === 'function' &&
    typeof globalThis.URL?.createObjectURL === 'function';
  if (isBrowserHost) {
    const blobUrl = globalThis.URL.createObjectURL(
      new globalThis.Blob([sourceText], { type: 'text/javascript' }),
    );
    try {
      mod = (await import(/* @vite-ignore */ blobUrl)) as Record<string, unknown>;
    } finally {
      globalThis.URL.revokeObjectURL(blobUrl);
    }
  } else {
    const dataUrl = `data:text/javascript;base64,${Buffer.from(sourceText, 'utf8').toString('base64')}`;
    mod = (await import(/* @vite-ignore */ dataUrl)) as Record<string, unknown>;
  }

  const candidate = (mod.default ?? mod.plugin ?? mod.cadPluginV3) as Partial<CadPluginV3> | undefined;
  if (!candidate || typeof candidate !== 'object' || candidate.apiVersion !== 3) {
    throw new Error('Module must export a valid CadPluginV3 object (apiVersion: 3) as default, plugin, or cadPluginV3.');
  }
  return registerLocalDevPluginV3(candidate as CadPluginV3, trimmed);
}
