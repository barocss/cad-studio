/**
 * Unit tests for Labs Plugin Separation Stage 1A:
 * - Disjoint 4-pack partition of all 59 Labs (10 Core + 7 Extensions + 26 CAE/Showcase + 16 Kernel QA = 59)
 * - All 4 official pack IDs + backward-compatible `barocss.studio.labs` umbrella registered on
 *   `studioPluginHostV3` AND protected inside `RESERVED_OFFICIAL_PLUGIN_IDS`
 * - Default opt-in state shows lean Core + Extensions (17 Labs); toggling `cae-showcase` (+26 -> 43)
 *   and `kernel-qa` (+16 -> 59) persists cleanly and surfaces disabled-pack search prompts
 * - Zero static Lab / `@barocss/cad-cae` imports, dark-mode token hygiene, 100% EN/KO parity, zero trademarks
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { InspectorSection } from '@barocss/studio-ui/inspector';
import { PLUGIN_SPI_V3_VERSION } from '@barocss/cad/plugin';
import {
  CAE_SHOWCASE_LAB_IDS,
  CAE_SHOWCASE_LAB_VIEWS_V3,
  STUDIO_CAE_SHOWCASE_LABS_PLUGIN_V3,
} from '@barocss/studio-plugin-labs-cae-showcase';
import {
  KERNEL_QA_LAB_VIEWS_V3,
  STUDIO_KERNEL_QA_LABS_PLUGIN_V3,
} from '@barocss/studio-plugin-labs-kernel-qa';
import {
  DEFAULT_ENABLED_LAB_PACK_IDS,
  getLabPackId,
  LABS_ENABLED_PACKS_STORAGE_KEY,
  LABS_PLUGIN_PACK_MANIFEST_MAP,
  LABS_PLUGIN_PACK_MANIFESTS,
  loadEnabledLabPacks,
  registerLocalDevPluginV3,
  RESERVED_OFFICIAL_PLUGIN_IDS,
  saveEnabledLabPacks,
  STUDIO_LAB_PACK_PLUGINS_V3,
  STUDIO_LAB_VIEWS_V3,
  STUDIO_VERIFICATION_LABS_PLUGIN_V3,
  studioPluginHostV3,
  toggleOptionalLabPack,
  unregisterLocalDevPluginV3,
} from '../src/plugins/studioPluginHostV3';
import {
  countVerificationLabsByCategory,
  countVerificationLabsByScope,
  filterVerificationLabs,
  findMatchingDisabledLabPacks,
  getVerificationLabsForPacks,
  resolveCategorySelection,
  VERIFICATION_LAB_ENTRIES,
} from '../src/ui/verificationLabsSearchModel';
import { findMissingI18nKeys, t as translate } from '../src/i18n/studioI18n';

const STUDIO_SRC = path.resolve(import.meta.dirname, '../src');

test('Stage 1A: 4 official Lab Plugin Packs form an exact disjoint partition of all 59 Labs (10 + 7 + 26 + 16)', () => {
  assert.equal(LABS_PLUGIN_PACK_MANIFESTS.length, 4);
  assert.equal(STUDIO_LAB_PACK_PLUGINS_V3.length, 4);

  assert.equal(LABS_PLUGIN_PACK_MANIFEST_MAP['barocss.studio.labs.core'].labIds.length, 10);
  assert.equal(LABS_PLUGIN_PACK_MANIFEST_MAP['barocss.studio.labs.extensions'].labIds.length, 7);
  assert.equal(LABS_PLUGIN_PACK_MANIFEST_MAP['barocss.studio.labs.cae-showcase'].labIds.length, 26);
  assert.equal(LABS_PLUGIN_PACK_MANIFEST_MAP['barocss.studio.labs.kernel-qa'].labIds.length, 16);

  const seen = new Set<string>();
  let totalViews = 0;
  for (const packPlugin of STUDIO_LAB_PACK_PLUGINS_V3) {
    assert.equal(packPlugin.apiVersion, PLUGIN_SPI_V3_VERSION);
    assert.equal(packPlugin.channel, 'lab');
    const views = packPlugin.contributes.views ?? [];
    totalViews += views.length;
    for (const v of views) {
      assert.equal(seen.has(v.id), false, `Duplicate lab view "${v.id}" across packs`);
      seen.add(v.id);
    }
  }
  assert.equal(totalViews, 59);
  assert.equal(seen.size, VERIFICATION_LAB_ENTRIES.length);
  assert.equal(STUDIO_LAB_VIEWS_V3.length, 59);

  for (const entry of VERIFICATION_LAB_ENTRIES) {
    const packId = getLabPackId(entry.id);
    assert.ok(LABS_PLUGIN_PACK_MANIFEST_MAP[packId], `Missing pack mapping for "${entry.id}"`);
  }
});

test('Stage 1A: All 4 pack IDs and umbrella barocss.studio.labs are registered & locked in RESERVED_OFFICIAL_PLUGIN_IDS', () => {
  const officialIds = [
    STUDIO_VERIFICATION_LABS_PLUGIN_V3.id,
    'barocss.studio.labs.core',
    'barocss.studio.labs.extensions',
    'barocss.studio.labs.cae-showcase',
    'barocss.studio.labs.kernel-qa',
  ];

  for (const id of officialIds) {
    assert.equal(RESERVED_OFFICIAL_PLUGIN_IDS.has(id), true, `Expected "${id}" in RESERVED_OFFICIAL_PLUGIN_IDS`);
    assert.ok(studioPluginHostV3.getPlugin(id), `Expected "${id}" registered on studioPluginHostV3`);
    assert.equal(unregisterLocalDevPluginV3(id), false, `Local dev unregistration must not remove "${id}"`);
    assert.throws(
      () =>
        registerLocalDevPluginV3(
          {
            apiVersion: PLUGIN_SPI_V3_VERSION,
            id,
            name: 'Spoofed Pack',
            version: '9.9.9',
            channel: 'experimental',
            contributes: {},
          },
          'http://127.0.0.1:4173/spoof.mjs',
        ),
      /PLUGIN_RESERVED_ID/,
    );
  }
});

test('Stage 1A: Default enabled packs show lean 17 Core+Extensions labs; opt-in toggles & disabled-pack search work cleanly', () => {
  // Default = Core (10) + Extensions (7) = 17
  const defaultLabs = getVerificationLabsForPacks(DEFAULT_ENABLED_LAB_PACK_IDS);
  assert.equal(defaultLabs.length, 17);
  assert.equal(countVerificationLabsByScope('all', DEFAULT_ENABLED_LAB_PACK_IDS).all, 17);
  assert.equal(countVerificationLabsByCategory('all', DEFAULT_ENABLED_LAB_PACK_IDS).kernel, 0);

  // Searching for "battery" while CAE & Showcase is off returns 0 active hits + 1 disabled-pack hit for cae-showcase
  const activeBattery = filterVerificationLabs('battery', 'all', 'all', undefined, DEFAULT_ENABLED_LAB_PACK_IDS);
  assert.equal(activeBattery.entries.length, 0);
  const disabledBattery = findMatchingDisabledLabPacks('battery', DEFAULT_ENABLED_LAB_PACK_IDS);
  assert.equal(disabledBattery.length, 1);
  assert.equal(disabledBattery[0]?.packId, 'barocss.studio.labs.cae-showcase');
  assert.equal(disabledBattery[0]?.firstLab.id, 'battery-hx-thermal');

  // Toggle CAE & Showcase on -> 17 + 26 = 43 labs
  const withCae = toggleOptionalLabPack(DEFAULT_ENABLED_LAB_PACK_IDS, 'barocss.studio.labs.cae-showcase');
  assert.equal(getVerificationLabsForPacks(withCae).length, 43);
  assert.equal(filterVerificationLabs('battery', 'all', 'all', undefined, withCae).entries.length >= 1, true);

  // Toggle Kernel QA on -> 43 + 16 = 59 labs
  const withAll = toggleOptionalLabPack(withCae, 'barocss.studio.labs.kernel-qa');
  assert.equal(getVerificationLabsForPacks(withAll).length, 59);
  assert.equal(countVerificationLabsByCategory('all', withAll).kernel, 16);

  // Toggle CAE off -> 17 + 16 = 33 labs
  const kernelOnlyOptIn = toggleOptionalLabPack(withAll, 'barocss.studio.labs.cae-showcase');
  assert.equal(getVerificationLabsForPacks(kernelOnlyOptIn).length, 33);

  // Storage persistence round-trip & failure safety
  const mem = new Map<string, string>();
  const fakeStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
  };
  assert.deepEqual(loadEnabledLabPacks(fakeStorage), DEFAULT_ENABLED_LAB_PACK_IDS);
  saveEnabledLabPacks(withCae, fakeStorage);
  assert.ok(mem.has(LABS_ENABLED_PACKS_STORAGE_KEY));
  assert.deepEqual(loadEnabledLabPacks(fakeStorage), withCae);

  const throwingStorage = {
    getItem: () => { throw new Error('blocked'); },
    setItem: () => { throw new Error('quota'); },
  };
  assert.deepEqual(loadEnabledLabPacks(throwingStorage), DEFAULT_ENABLED_LAB_PACK_IDS);
  assert.doesNotThrow(() => saveEnabledLabPacks(withAll, throwingStorage));
});

test('Stage 1A: Zero static Lab/cad-cae imports, dark-mode token hygiene, 100% EN/KO i18n parity & zero trademarks', () => {
  const manifestSrc = readFileSync(path.join(STUDIO_SRC, 'plugins/labsPluginManifest.ts'), 'utf8');
  const drawerSrc = readFileSync(path.join(STUDIO_SRC, 'ui/VerificationLabsDrawer.tsx'), 'utf8');

  assert.doesNotMatch(manifestSrc, /^import\s+.*LabPanel/m, 'labsPluginManifest must not statically import any LabPanel');
  assert.doesNotMatch(manifestSrc, /^import\s+.*from\s+['"]@barocss\/cad-cae/m, 'labsPluginManifest must not statically import @barocss/cad-cae');
  assert.doesNotMatch(drawerSrc, /<button\b/, 'VerificationLabsDrawer must use shadcn <Button>');
  assert.doesNotMatch(drawerSrc, /text-accent\b|border-accent\b|fill-accent\b|stroke-accent\b/, 'Dark-mode token safety');

  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `EN/KO parity failed: ${JSON.stringify(parity)}`);
  assert.notEqual(translate('en', 'labsWorkbench.packs.caeShowcase'), 'labsWorkbench.packs.caeShowcase');
  assert.notEqual(translate('ko', 'labsWorkbench.packs.caeShowcase'), 'labsWorkbench.packs.caeShowcase');
  assert.notEqual(translate('en', 'labsWorkbench.packs.kernelQa'), 'labsWorkbench.packs.kernelQa');
  assert.notEqual(translate('ko', 'labsWorkbench.packs.kernelQa'), 'labsWorkbench.packs.kernelQa');

  const trademarkRx = /\b(figma|solidworks|fusion360|shapr|plasticity)\b/i;
  assert.equal(trademarkRx.test(manifestSrc), false, 'Zero third-party trademarks in labsPluginManifest.ts');
  assert.equal(trademarkRx.test(drawerSrc), false, 'Zero third-party trademarks in VerificationLabsDrawer.tsx');
});

test('Stage 1B-1: All 16 Dev Kernel QA Fixtures are physically extracted into @barocss/studio-plugin-labs-kernel-qa and load lazily', async () => {
  const pkgRoot = path.resolve(STUDIO_SRC, '../../../packages/studio-plugin-labs-kernel-qa/src');
  const extractedPanels = [
    'NativePointTangentPanel.tsx',
    'BooleanContactPanel.tsx',
    'NurbsSurfaceJoinPanel.tsx',
    'DirectManipulationPanel.tsx',
    'ExactThickenPanel.tsx',
    'CertifiedPredicatesPanel.tsx',
    'NonManifoldBooleanPanel.tsx',
    'KernelThroughputPanel.tsx',
    'ProfileSimilarityPanel.tsx',
    'SmoothScrewPanel.tsx',
    'StepNamedUcsPanel.tsx',
    'StepHealingDiagnosticsPanel.tsx',
    'RigidBlockPanel.tsx',
    'FitCouponPanel.tsx',
    'HingeCablePanel.tsx',
    'BatchFastenerPanel.tsx',
  ] as const;

  for (const panel of extractedPanels) {
    assert.equal(
      existsSync(path.join(STUDIO_SRC, 'ui', panel)),
      false,
      `Extracted fixture panel "${panel}" must no longer exist in apps/cad-studio/src/ui/`,
    );
    assert.equal(
      existsSync(path.join(pkgRoot, 'panels', panel)),
      true,
      `Extracted fixture panel "${panel}" must exist in packages/studio-plugin-labs-kernel-qa/src/panels/`,
    );
  }
  assert.equal(existsSync(path.join(STUDIO_SRC, 'app/kernelLabDemos.ts')), false);
  assert.equal(existsSync(path.join(STUDIO_SRC, 'ui/classASeamAuditModel.ts')), false);
  assert.equal(existsSync(path.join(pkgRoot, 'kernelLabDemos.ts')), true);
  assert.equal(existsSync(path.join(pkgRoot, 'classASeamAuditModel.ts')), true);

  assert.equal(STUDIO_KERNEL_QA_LABS_PLUGIN_V3.id, 'barocss.studio.labs.kernel-qa');
  assert.equal(KERNEL_QA_LAB_VIEWS_V3.length, 16);

  const pkgEntrySrc = readFileSync(path.join(pkgRoot, 'index.ts'), 'utf8');
  assert.doesNotMatch(pkgEntrySrc, /^import\s+.*Panel['"]/m, 'Plugin pack entry must never statically import fixture panels');

  // Verify lazy dynamic import() resolves cleanly to a React component
  const sampleView = KERNEL_QA_LAB_VIEWS_V3.find(v => v.id === 'rigid-block');
  assert.ok(sampleView);
  const loaded = (await sampleView.load()) as { default?: unknown };
  assert.equal(typeof loaded.default, 'function', 'Lazy-loaded fixture panel must resolve to a React component');
});

test('Stage 1B-2: All 26 Non-Core CAE & Showcase Labs are physically extracted into @barocss/studio-plugin-labs-cae-showcase and load lazily', async () => {
  const pkgRoot = path.resolve(STUDIO_SRC, '../../../packages/studio-plugin-labs-cae-showcase/src');
  const extractedPanels = [
    'AssemblyKinematicsLabPanel.tsx',
    'AdditiveTpmsSimpLabPanel.tsx',
    'EcadMcadHarnessLabPanel.tsx',
    'RoboticsUrdfIkLabPanel.tsx',
    'PipingHvacLabPanel.tsx',
    'CompositePlyDrapingLabPanel.tsx',
    'BimErgoTwinLabPanel.tsx',
    'GpuEngineShowcaseLabPanel.tsx',
    'EngineeringCalculatorsLabPanel.tsx',
    'SpaceFrameDsmLabPanel.tsx',
    'ShrinkFitVesselLabPanel.tsx',
    'BatteryHxThermalLabPanel.tsx',
    'RotorVibrationLabPanel.tsx',
    'AeroAcousticsLabPanel.tsx',
    'ContactSpringsLabPanel.tsx',
    'OpticsPhotonicsLabPanel.tsx',
    'PrecisionDrivesLabPanel.tsx',
    'PowerVacuumLabPanel.tsx',
    'ThermalUltrasonicLabPanel.tsx',
    'FluidHvacLabPanel.tsx',
    'BrakesClutchesLabPanel.tsx',
    'MagneticPiezoLabPanel.tsx',
    'LinkagesHoistsLabPanel.tsx',
    'SteelVivLabPanel.tsx',
    'MountsSealsLabPanel.tsx',
    'GirdersCfsLabPanel.tsx',
  ] as const;

  for (const panel of extractedPanels) {
    assert.equal(
      existsSync(path.join(STUDIO_SRC, 'ui', panel)),
      false,
      `Extracted CAE/Showcase panel "${panel}" must no longer exist in apps/cad-studio/src/ui/`,
    );
    assert.equal(
      existsSync(path.join(pkgRoot, 'ui', panel)),
      true,
      `Extracted CAE/Showcase panel "${panel}" must exist in packages/studio-plugin-labs-cae-showcase/src/ui/`,
    );
  }

  assert.equal(STUDIO_CAE_SHOWCASE_LABS_PLUGIN_V3.id, 'barocss.studio.labs.cae-showcase');
  assert.equal(CAE_SHOWCASE_LAB_IDS.length, 26);
  assert.equal(CAE_SHOWCASE_LAB_VIEWS_V3.length, 26);

  const pkgEntrySrc = readFileSync(path.join(pkgRoot, 'index.ts'), 'utf8');
  assert.doesNotMatch(pkgEntrySrc, /^import\s+.*LabPanel['"]/m, 'Plugin pack entry must never statically import CAE/Showcase panels');
  assert.doesNotMatch(pkgEntrySrc, /^import\s+.*from\s+['"]@barocss\/cad-cae/m, 'Plugin pack entry must never statically import @barocss/cad-cae');

  // Verify lazy dynamic import() resolves cleanly to a React component
  const sampleView = CAE_SHOWCASE_LAB_VIEWS_V3.find(v => v.id === 'battery-hx-thermal');
  assert.ok(sampleView);
  const loaded = (await sampleView.load()) as { default?: unknown };
  assert.equal(typeof loaded.default, 'function', 'Lazy-loaded CAE/Showcase panel must resolve to a React component');
});

test('#265: Workbench Kernel (+16) auto-enable under live-model/solver resets scope to all & Labs toggle button is 100% i18n', () => {
  for (const activeScope of ['live-model', 'solver'] as const) {
    const res = resolveCategorySelection('kernel', DEFAULT_ENABLED_LAB_PACK_IDS, activeScope);
    assert.equal(res.packsChanged, true, `Expected kernel-qa auto-enable under scope "${activeScope}"`);
    assert.equal(res.nextPacks.includes('barocss.studio.labs.kernel-qa'), true);
    assert.equal(
      res.nextScopeFilter,
      'all',
      `Expected scopeFilter to reset from "${activeScope}" to "all" so all 16 kernel labs remain visible`,
    );
    assert.equal(res.preferredLab?.category, 'kernel');
    assert.equal(res.preferredLab?.id, 'native-point-tangent');

    const visible = filterVerificationLabs('', 'kernel', res.nextScopeFilter, undefined, res.nextPacks);
    assert.equal(visible.entries.length, 16, `Expected 16 visible kernel labs after auto-enable under "${activeScope}"`);
    assert.equal(countVerificationLabsByCategory(res.nextScopeFilter, res.nextPacks).kernel, 16);
  }

  // Fixture scope already matches all 16 kernel labs, so it must stay 'fixture'
  const fixtureRes = resolveCategorySelection('kernel', DEFAULT_ENABLED_LAB_PACK_IDS, 'fixture');
  assert.equal(fixtureRes.packsChanged, true);
  assert.equal(fixtureRes.nextScopeFilter, 'fixture');
  assert.equal(
    filterVerificationLabs('', 'kernel', fixtureRes.nextScopeFilter, undefined, fixtureRes.nextPacks).entries.length,
    16,
  );

  // 'all' scope stays 'all'
  const allRes = resolveCategorySelection('kernel', DEFAULT_ENABLED_LAB_PACK_IDS, 'all');
  assert.equal(allRes.packsChanged, true);
  assert.equal(allRes.nextScopeFilter, 'all');
  assert.equal(filterVerificationLabs('', 'kernel', allRes.nextScopeFilter, undefined, allRes.nextPacks).entries.length, 16);

  // Selecting an already-populated category preserves active scopeFilter
  const domainLiveRes = resolveCategorySelection('domain', DEFAULT_ENABLED_LAB_PACK_IDS, 'live-model');
  assert.equal(domainLiveRes.packsChanged, false);
  assert.equal(domainLiveRes.nextScopeFilter, 'live-model');
  assert.equal(domainLiveRes.preferredLab?.category, 'domain');
  assert.equal(domainLiveRes.preferredLab?.scope, 'live-model');

  // Verify VerificationLabsDrawer delegates both Drawer & Workbench category clicks to resolveCategorySelection
  // and has zero hardcoded English drawer toggle labels
  const drawerSrc = readFileSync(path.join(STUDIO_SRC, 'ui/VerificationLabsDrawer.tsx'), 'utf8');
  assert.match(drawerSrc, /selectWorkbenchCategory\s*=\s*\(/);
  assert.match(drawerSrc, /onClick=\{\(\)\s*=>\s*selectWorkbenchCategory\(cat\.id\)\}/);
  assert.doesNotMatch(drawerSrc, /'Hide Labs'/);
  assert.doesNotMatch(drawerSrc, /`Open \(\$\{/);
  assert.doesNotMatch(drawerSrc, /aria-label="Verification Lab Categories"/);

  // Verify EN/KO translations for toggle labels
  assert.equal(translate('en', 'labsWorkbench.hideLabs'), 'Hide Labs');
  assert.equal(translate('ko', 'labsWorkbench.hideLabs'), '랩 숨기기');
  assert.equal(translate('en', 'labsWorkbench.openCount', { count: 17 }), 'Open (17)');
  assert.equal(translate('ko', 'labsWorkbench.openCount', { count: 17 }), '열기 (17)');

  // All 26 CAE Showcase labs have localized EN & KO catalog titles in labs.json
  for (const id of CAE_SHOWCASE_LAB_IDS) {
    const key = `labsWorkbench.label.${id}` as Parameters<typeof translate>[1];
    const enLabel = translate('en', key);
    const koLabel = translate('ko', key);
    assert.notEqual(enLabel, key, `Missing EN label key for ${id}`);
    assert.notEqual(koLabel, key, `Missing KO label key for ${id}`);
    assert.match(koLabel, /[\uAC00-\uD7A3]/, `KO label for ${id} should contain Korean text: ${koLabel}`);
  }

  // InspectorSection header wraps cleanly instead of clipping solver titles with ellipsis
  const sectionHtml = renderToStaticMarkup(
    createElement(InspectorSection, {
      title: 'Contact Pressure, Torque & Oven Temp',
      meta: createElement('span', null, 'SAFE'),
    }),
  );
  assert.match(sectionHtml, /flex-wrap/);
  assert.match(sectionHtml, /whitespace-normal/);
  assert.equal(sectionHtml.includes('truncate'), false, 'InspectorSection title must not clip with truncate');
});
