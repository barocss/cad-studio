import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const STUDIO_ROOT = path.resolve(import.meta.dirname, '..');

const LEGACY_STACKED_PANELS = [
  'RigidBlockPanel',
  'FitCouponPanel',
  'HingeCablePanel',
  'BatchFastenerPanel',
  'SmoothScrewPanel',
  'StepNamedUcsPanel',
  'ProfileSimilarityPanel',
  'BooleanContactPanel',
  'NurbsSurfaceJoinPanel',
  'DirectManipulationPanel',
  'ExactThickenPanel',
  'CertifiedPredicatesPanel',
  'NonManifoldBooleanPanel',
  'KernelThroughputPanel',
  'WebMcpPolicyPanel',
  'MultiAgentDeliveryPanel',
  'AgentBenchmarkPanel',
  'AssemblyPreviewScalingPanel',
  'FemSolidValidationPanel',
] as const;

test('#1734 Inspector IA: default Design inspector mounts ZERO stacked qualification panels; all 19 migrated to categorized VerificationLabsDrawer', () => {
  const inspectorSrc = fs.readFileSync(
    path.join(STUDIO_ROOT, 'src/app/controllers/StudioInspectorColumn.tsx'),
    'utf8',
  );
  const drawerSrc = fs.readFileSync(
    path.join(STUDIO_ROOT, 'src/ui/VerificationLabsDrawer.tsx'),
    'utf8',
  );
  const pluginHostV3Src = fs.readFileSync(
    path.join(STUDIO_ROOT, 'src/plugins/studioPluginHostV3.ts'),
    'utf8',
  );
  const labsManifestSrc = fs.readFileSync(
    path.join(STUDIO_ROOT, 'src/plugins/labsPluginManifest.ts'),
    'utf8',
  );
  const kernelQaPkgSrc = fs.readFileSync(
    path.resolve(STUDIO_ROOT, '../../packages/studio-plugin-labs-kernel-qa/src/index.ts'),
    'utf8',
  );

  for (const panel of LEGACY_STACKED_PANELS) {
    assert.equal(
      inspectorSrc.includes(`<${panel}`),
      false,
      `Default Design inspector must not directly stack <${panel}>`,
    );
    assert.equal(
      drawerSrc.includes(`<${panel}`)
        || pluginHostV3Src.includes(`m.${panel}`)
        || labsManifestSrc.includes(`m.${panel}`)
        || kernelQaPkgSrc.includes(`m.${panel}`),
      true,
      `Migrated ${panel} must remain accessible inside VerificationLabsDrawer / CadPluginHostV3`,
    );
  }

  // Drawer must start collapsed by default and organize labs into 4 clean categories
  assert.ok(
    drawerSrc.includes('defaultOpen = false') || drawerSrc.includes('useState(false)'),
    'VerificationLabsDrawer must default to collapsed',
  );
  assert.ok(drawerSrc.includes('VERIFICATION_LAB_CATEGORIES'), 'VerificationLabsDrawer must expose category tabs');

  // Single primary CTA check on refactored panels
  for (const file of ['FemSolidValidationPanel.tsx', 'WebMcpPolicyPanel.tsx']) {
    const src = fs.readFileSync(path.join(STUDIO_ROOT, 'src/ui', file), 'utf8');
    const primaryCount = (src.match(/variant="default"/g) ?? []).length;
    assert.ok(primaryCount <= 1, `${file} has ${primaryCount} primary yellow CTAs (expected <= 1)`);
  }

  // Zero visible GitHub issue numbers (#1234) in VerificationLabsDrawer labels
  const visibleIssueMatch = drawerSrc.match(/label:\s*'[^']*#[1-9]\d{2,4}/);
  assert.equal(visibleIssueMatch, null, 'No GitHub issue numbers allowed in VerificationLabsDrawer labels');
});
