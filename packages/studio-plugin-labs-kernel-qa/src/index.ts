/**
 * Official BaroCSS Studio SPI v3 Plugin Pack: Dev Kernel QA Fixtures (`barocss.studio.labs.kernel-qa`).
 *
 * Hosts all 16 deterministic B-Rep kernel, NURBS, STEP healing, and fixture verification panels
 * strictly via dynamic `import()` factories so cold-boot impact stays 0 KB.
 */
import type { ComponentType } from 'react';
import {
  defineCadPluginV3,
  PLUGIN_SPI_V3_VERSION,
  type CadPluginV3,
  type LazyViewSpec,
} from '@barocss/cad/plugin';
import type { StudioDoc } from '@barocss/cad-model/doc';

export type KernelQaTranslateFn = (key: string, vars?: Record<string, string | number>) => string;

export interface KernelQaLabViewProps {
  readonly doc: StudioDoc;
  readonly onCommit: (next: StudioDoc, reset?: boolean) => boolean;
  readonly t?: KernelQaTranslateFn;
  readonly sandboxIsolated?: boolean;
  readonly isOriginDocIntact?: () => boolean;
}

export type KernelQaLabViewModule = {
  readonly default: ComponentType<KernelQaLabViewProps>;
};

export const KERNEL_QA_PLUGIN_PACK_ID = 'barocss.studio.labs.kernel-qa' as const;

export const KERNEL_QA_LAB_IDS = Object.freeze([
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
] as const);

export type KernelQaLabId = (typeof KERNEL_QA_LAB_IDS)[number];

function kernelQaLabView(
  id: KernelQaLabId,
  label: string,
  order: number,
  load: () => Promise<KernelQaLabViewModule>,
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
 * All 16 Dev Kernel QA Fixture lazy views (zero static panel imports).
 */
export const KERNEL_QA_LAB_VIEWS_V3: readonly LazyViewSpec[] = Object.freeze([
  kernelQaLabView('native-point-tangent', 'Native Point Tangent', 44, () =>
    import('./panels/NativePointTangentPanel').then(m => ({ default: m.NativePointTangentPanel })),
  ),
  kernelQaLabView('boolean-contact', 'Boolean Contact', 45, () =>
    import('./panels/BooleanContactPanel').then(m => ({ default: m.BooleanContactPanel })),
  ),
  kernelQaLabView('nurbs-surface-join', 'NURBS Surface Join', 46, () =>
    import('./panels/NurbsSurfaceJoinPanel').then(m => ({ default: m.NurbsSurfaceJoinPanel })),
  ),
  kernelQaLabView('direct-manipulation', 'Direct Manipulation', 47, () =>
    import('./panels/DirectManipulationPanel').then(m => ({ default: m.DirectManipulationPanel })),
  ),
  kernelQaLabView('exact-thicken', 'Exact Thicken', 48, () =>
    import('./panels/ExactThickenPanel').then(m => ({ default: m.ExactThickenPanel })),
  ),
  kernelQaLabView('certified-predicates', 'Certified Predicates', 49, () =>
    import('./panels/CertifiedPredicatesPanel').then(m => ({ default: m.CertifiedPredicatesPanel })),
  ),
  kernelQaLabView('non-manifold-boolean', 'Non-Manifold Boolean', 50, () =>
    import('./panels/NonManifoldBooleanPanel').then(m => ({ default: m.NonManifoldBooleanPanel })),
  ),
  kernelQaLabView('kernel-throughput', 'Kernel Throughput', 51, () =>
    import('./panels/KernelThroughputPanel').then(m => ({ default: m.KernelThroughputPanel })),
  ),
  kernelQaLabView('profile-similarity', 'Profile Similarity', 52, () =>
    import('./panels/ProfileSimilarityPanel').then(m => ({ default: m.ProfileSimilarityPanel })),
  ),
  kernelQaLabView('smooth-screw', 'Smooth Screw', 53, () =>
    import('./panels/SmoothScrewPanel').then(m => ({ default: m.SmoothScrewPanel })),
  ),
  kernelQaLabView('step-named-ucs', 'STEP Named UCS', 54, () =>
    import('./panels/StepNamedUcsPanel').then(m => ({ default: m.StepNamedUcsPanel })),
  ),
  kernelQaLabView('step-healing', 'STEP Healing Diagnostics', 55, () =>
    import('./panels/StepHealingDiagnosticsPanel').then(m => ({ default: m.StepHealingDiagnosticsPanel })),
  ),
  kernelQaLabView('rigid-block', 'Rigid Block', 56, () =>
    import('./panels/RigidBlockPanel').then(m => ({ default: m.RigidBlockPanel })),
  ),
  kernelQaLabView('fit-coupon', 'Fit Coupon', 57, () =>
    import('./panels/FitCouponPanel').then(m => ({ default: m.FitCouponPanel })),
  ),
  kernelQaLabView('hinge-cable', 'Hinge Cable', 58, () =>
    import('./panels/HingeCablePanel').then(m => ({ default: m.HingeCablePanel })),
  ),
  kernelQaLabView('batch-fastener', 'Batch Fastener', 59, () =>
    import('./panels/BatchFastenerPanel').then(m => ({ default: m.BatchFastenerPanel })),
  ),
]);

/** Official `CadPluginV3` pack descriptor for the 16 Dev Kernel QA Fixtures. */
export const STUDIO_KERNEL_QA_LABS_PLUGIN_V3: Readonly<CadPluginV3> = defineCadPluginV3({
  apiVersion: PLUGIN_SPI_V3_VERSION,
  id: KERNEL_QA_PLUGIN_PACK_ID,
  name: 'BaroCSS Dev Kernel QA Fixtures',
  version: '0.5.15',
  channel: 'lab',
  description: '16 opt-in deterministic B-Rep kernel, NURBS, STEP healing, and qualification test fixtures.',
  author: 'BaroCSS',
  contributes: {
    views: KERNEL_QA_LAB_VIEWS_V3,
  },
});
