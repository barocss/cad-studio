import { readSessionControllerSource } from './helpers/readSessionControllerSource';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { evaluateStudioSdkAssembly } from '../src/assembly/sdkAssemblyBridge';
import { enMessages as enLocale } from '../src/i18n/locales/index.js';
import { koMessages as koLocale } from '../src/i18n/locales/index.js';
const STUDIO_ROOT = resolve(import.meta.dirname, '..');
const readSrc = (rel: string) => readFileSync(resolve(STUDIO_ROOT, rel), 'utf8');

test('ASM-04: all 8 robot samples evaluate without false Solve: conflicting in SDK assembly bridge', () => {
  const index = JSON.parse(readSrc('src/samples/robots/index.json')) as Array<{ id: string; name: string; file: string }>;
  assert.equal(index.length, 8, 'expected 8 bundled robot samples');

  const expectedDof: Record<string, number> = {
    'arm-2r': 2,
    'arm-6r': 6,
    'gantry-ppp': 3,
    'pan-tilt': 2,
    'scara': 4,
  };

  for (const sample of index) {
    const doc = JSON.parse(readSrc(`src/samples/robots/${sample.file}`));
    const ev = evaluateDoc(doc, 5, 8, false);
    assert.equal(ev.ok, true, `${sample.id} should evaluate cleanly`);
    if (!ev.ok) continue;

    const report = evaluateStudioSdkAssembly(doc, ev.bodies, { assemblyName: sample.name, bomMode: 'flat' });
    assert.ok(report, `${sample.id} should produce an SDK assembly report`);
    assert.notEqual(
      report.solved.status,
      'conflicting',
      `${sample.id} must not falsely report Solve: conflicting (got status=${report.solved.status}, dof=${report.solved.degreesOfFreedom})`,
    );
    if (sample.id in expectedDof) {
      assert.equal(
        report.solved.degreesOfFreedom,
        expectedDof[sample.id],
        `${sample.id} expected degreesOfFreedom=${expectedDof[sample.id]} (got ${report.solved.degreesOfFreedom})`,
      );
    }
  }
});

test('ASM-05: Assembly i18n namespaces have full EN/KO parity and non-empty Korean translations', () => {
  const prefixes = [
    'assemble.toolbar.',
    'assemble.panel.',
    'assemble.pair.',
    'instancePanel.',
    'library.',
    'bom.',
    'steps.',
    'assemblyCut.',
    'jointsPanel.',
    'inPlace.',
  ];

  const enMap = enLocale as Record<string, string>;
  const koMap = koLocale as Record<string, string>;

  for (const prefix of prefixes) {
    const enKeys = Object.keys(enMap).filter(k => k.startsWith(prefix)).sort();
    const koKeys = Object.keys(koMap).filter(k => k.startsWith(prefix)).sort();
    assert.ok(enKeys.length > 0, `expected EN keys for ${prefix}`);
    assert.deepEqual(koKeys, enKeys, `EN/KO key mismatch for namespace ${prefix}`);
    for (const key of enKeys) {
      assert.ok(enMap[key].trim().length > 0, `empty EN value for ${key}`);
      assert.ok(koMap[key].trim().length > 0, `empty KO value for ${key}`);
    }
  }
});

test('ASM-03: Assemble ribbon 1st-class CTAs, single Ghost control, mutual exclusion, Esc dismissal, and in-place Design switch', () => {
  const modelTools = readSrc('src/ui/ModelTools.tsx');
  assert.match(modelTools, /data-assemble-cta="insert-part"/, 'Assemble ribbon must expose 1st-class Insert Part CTA');
  assert.match(modelTools, /data-assemble-cta="mate"/, 'Assemble ribbon must expose 1st-class Mate CTA');

  const instancePanel = readSrc('src/ui/InstancePanel.tsx');
  assert.match(instancePanel, /useStudioT/, 'InstancePanel must be localized');
  const ghostMatches = instancePanel.match(/toggleInstanceGhost|onGhost|instancePanel\.ghost/g) ?? [];
  assert.ok(ghostMatches.length >= 1, 'InstancePanel should still expose a single Ghost toggle');
  assert.doesNotMatch(instancePanel, />Ghost</, 'InstancePanel must not keep duplicate hardcoded English Ghost button');

  const appSrc = readSrc('src/App.tsx');
  assert.match(appSrc, /const dismissExclusiveInspectors = useCallback/, 'App must centralize mutually exclusive inspector dismissal');
  assert.match(appSrc, /prevDedicatedSurfaceRef/, 'App must restore Inspect tab when a dedicated surface closes');
  assert.match(appSrc, /workspace === 'Assemble' && previewMode === 'clearance'/, 'Clearance in Assemble must remain on Inspect tab');

  const ctrlSrc = readSessionControllerSource();
  assert.match(ctrlSrc, /inPlacePrevWorkspaceRef\.current = workspace;[\s\S]{0,300}if \(workspace !== 'Design'\) setWorkspace\('Design'\)/, 'In-place edit must remember prior workspace and auto-switch to Design');
  assert.match(ctrlSrc, /const prevWs = inPlacePrevWorkspaceRef\.current;[\s\S]{0,160}if \(prevWs && prevWs !== 'Design'\) setWorkspace\(prevWs\)/, 'In-place return must restore prior workspace');
  assert.match(
    ctrlSrc,
    /cancelAssembly:\s*\([\s\S]{0,600}assembly\.draft[\s\S]{0,120}cutDraft[\s\S]{0,120}libraryOpen[\s\S]{0,120}bomOpen[\s\S]{0,120}stepsShown[\s\S]{0,120}interference\.result[\s\S]{0,120}previewMode === 'clearance'/,
    'Escape must dismiss topmost Assembly surface in priority order',
  );
});

test('ASM-04: Unified BOM (no 2-tier duplicate table) and #589 bottom B tab stays in Assemble', () => {
  const overlays = [
    readSrc('src/app/controllers/stageOverlays/useStageDocumentTabs.ts'),
    readSrc('src/app/controllers/stageOverlays/StageModalPortals.tsx'),
  ].join('\n');
  assert.match(overlays, /openBomTabSurface/, 'StudioStageOverlays must route BOM document tab through openBomTabSurface');
  assert.match(overlays, /setWorkspace\('Assemble'\)/, 'Clicking BOM tab must keep/enter Assemble workspace');

  const inspectorCol = readSrc('src/app/controllers/StudioInspectorColumn.tsx');
  assert.match(inspectorCol, /surface === 'bom'[\s\S]{0,900}hideBomTable/, 'SDK inspector must suppress duplicate BOM table when BOM surface is open');

  const sdkSection = readSrc('src/ui/AssemblySdkInspectorSection.tsx');
  assert.match(sdkSection, /hideBomTable\?: boolean/, 'AssemblySdkInspectorSection must accept hideBomTable prop');
  assert.doesNotMatch(sdkSection, /\.slice\(0,\s*8\)/, 'AssemblySdkInspectorSection must not truncate BOM rows at 8');
  assert.match(sdkSection, /useStudioT/, 'AssemblySdkInspectorSection must localize solver/interference strings');
});
