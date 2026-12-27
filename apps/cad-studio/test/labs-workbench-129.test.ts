import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { findMissingI18nKeys, t as translate } from '../src/i18n/studioI18n';
import {
  countVerificationLabsByCategory,
  countVerificationLabsByScope,
  filterVerificationLabs,
  getVerificationLabIndexInCategory,
  LABS_WORKBENCH_MODE_STORAGE_KEY,
  loadLabsWorkbenchMode,
  pickKoreanWaGwa,
  saveLabsWorkbenchMode,
  stepVerificationLabInCategory,
  VERIFICATION_LAB_CATEGORIES,
  VERIFICATION_LAB_ENTRIES,
  VERIFICATION_LAB_SCOPES,
  type VerificationLabScope,
} from '../src/ui/verificationLabsSearchModel';

const STUDIO_ROOT = path.resolve(import.meta.dirname, '..');
const VALID_SCOPES = new Set<VerificationLabScope>(['live-model', 'solver', 'fixture']);

describe('#129 Labs Workbench Redesign: Scope Classification, EN/KO Summaries & Shell Hygiene', () => {
  it('classifies all 59 labs into valid scopes with 100% EN/KO 1-line summary coverage and parity', () => {
    assert.equal(VERIFICATION_LAB_ENTRIES.length, 59);
    const parity = findMissingI18nKeys('en', 'ko');
    assert.equal(parity.ok, true, `EN/KO parity failed: ${JSON.stringify(parity)}`);

    const seenIds = new Set<string>();
    for (const entry of VERIFICATION_LAB_ENTRIES) {
      assert.ok(!seenIds.has(entry.id), `Duplicate lab id: ${entry.id}`);
      seenIds.add(entry.id);
      assert.ok(VALID_SCOPES.has(entry.scope), `Invalid scope on ${entry.id}: ${entry.scope}`);
      assert.equal(entry.summaryKey, `labsWorkbench.summary.${entry.id}`);

      const enSummary = translate('en', entry.summaryKey);
      const koSummary = translate('ko', entry.summaryKey);
      assert.notEqual(enSummary, entry.summaryKey, `Missing EN summary for ${entry.id}`);
      assert.notEqual(koSummary, entry.summaryKey, `Missing KO summary for ${entry.id}`);
      assert.ok(enSummary.length >= 20 && enSummary.length <= 130, `EN summary length out of 1-line range for ${entry.id}: ${enSummary.length}`);
      assert.ok(koSummary.length >= 12 && koSummary.length <= 110, `KO summary length out of 1-line range for ${entry.id}: ${koSummary.length}`);
    }

    for (const meta of VERIFICATION_LAB_SCOPES) {
      assert.notEqual(translate('en', meta.labelKey), meta.labelKey);
      assert.notEqual(translate('ko', meta.labelKey), meta.labelKey);
      assert.notEqual(translate('en', meta.hintKey), meta.hintKey);
      assert.notEqual(translate('ko', meta.hintKey), meta.hintKey);
    }
  });

  it('computes accurate scope and category counts summing to all 59 labs', () => {
    const scopeCounts = countVerificationLabsByScope('all');
    assert.equal(scopeCounts.all, 59);
    assert.ok(scopeCounts['live-model'] >= 10, 'Expected live-model labs');
    assert.ok(scopeCounts.solver >= 15, 'Expected solver labs');
    assert.ok(scopeCounts.fixture >= 15, 'Expected fixture labs');
    assert.equal(
      scopeCounts['live-model'] + scopeCounts.solver + scopeCounts.fixture,
      scopeCounts.all,
    );

    for (const scope of ['all', 'live-model', 'solver', 'fixture'] as const) {
      const catCounts = countVerificationLabsByCategory(scope);
      assert.equal(
        catCounts.domain + catCounts.simulation + catCounts['ai-agents'] + catCounts.kernel,
        catCounts.all,
      );
      assert.equal(catCounts.all, scopeCounts[scope]);
    }
  });

  it('filters cleanly by scope, category, and localized EN/KO summary text', () => {
    const liveOnly = filterVerificationLabs('', 'all', 'live-model');
    assert.ok(liveOnly.entries.length > 0);
    assert.ok(liveOnly.entries.every(e => e.scope === 'live-model'));

    const simSolvers = filterVerificationLabs('', 'simulation', 'solver');
    assert.ok(simSolvers.entries.length > 0);
    assert.ok(simSolvers.entries.every(e => e.category === 'simulation' && e.scope === 'solver'));

    const koSummaryHit = filterVerificationLabs(
      '외팔보',
      'all',
      'fixture',
      key => translate('ko', key),
    );
    assert.equal(koSummaryHit.isGlobalSearch, true);
    assert.ok(koSummaryHit.entries.some(e => e.id === 'fem-solid-validation'));

    const enSummaryHit = filterVerificationLabs(
      'pareto',
      'all',
      'live-model',
      key => translate('en', key),
    );
    assert.ok(enSummaryHit.entries.some(e => e.id === 'behavioral-modeling'));

    const idx = getVerificationLabIndexInCategory('structural-fea', 'all', 'live-model');
    assert.ok(idx.index >= 1 && idx.index <= idx.total);
    const next = stepVerificationLabInCategory('structural-fea', 'all', 1, 'live-model');
    assert.equal(next.scope, 'live-model');
    assert.notEqual(next.id, 'structural-fea');
  });

  it('persists drawer <-> workbench mode safely across storage implementations', () => {
    const map = new Map<string, string>();
    const fakeStorage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => { map.set(k, v); },
    };

    assert.equal(loadLabsWorkbenchMode(fakeStorage), 'drawer');
    saveLabsWorkbenchMode('workbench', fakeStorage);
    assert.equal(map.get(LABS_WORKBENCH_MODE_STORAGE_KEY), 'workbench');
    assert.equal(loadLabsWorkbenchMode(fakeStorage), 'workbench');
    saveLabsWorkbenchMode('drawer', fakeStorage);
    assert.equal(loadLabsWorkbenchMode(fakeStorage), 'drawer');

    const throwingStorage = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('quota'); },
    };
    assert.equal(loadLabsWorkbenchMode(throwingStorage), 'drawer');
    assert.doesNotThrow(() => saveLabsWorkbenchMode('workbench', throwingStorage));
  });

  it('preserves 0 KB lazy-load boundary, dark-mode token safety, 460px drawer width & responsive workbench CSS', () => {
    const appSrc = readFileSync(path.join(STUDIO_ROOT, 'src/App.tsx'), 'utf8');
    const drawerSrc = readFileSync(path.join(STUDIO_ROOT, 'src/ui/VerificationLabsDrawer.tsx'), 'utf8');
    const cssSrc = readFileSync(path.join(STUDIO_ROOT, 'src/ui/workspace-ia.css'), 'utf8');

    assert.match(
      appSrc,
      /const VerificationLabsDrawer = lazy\(\(\) => import\('\.\/ui\/VerificationLabsDrawer'\)/,
      'VerificationLabsDrawer must stay lazy-loaded in App.tsx',
    );
    const layoutSrc = readFileSync(path.join(STUDIO_ROOT, 'src/layout/useLayout.ts'), 'utf8');
    assert.match(appSrc, /activeDockTab === 'labs' \? layout\.labsDockWidth : layout\.dockWidth/, 'Desktop Labs drawer must use persisted labsDockWidth');
    assert.match(layoutSrc, /DOCK_LABS_DEFAULT = 460/, 'Labs drawer default width must be 460px');

    assert.doesNotMatch(drawerSrc, /^import\s+.*LabPanel/m);
    assert.doesNotMatch(drawerSrc, /<button\b/);
    assert.doesNotMatch(drawerSrc, /text-accent\b|border-accent\b|fill-accent\b|stroke-accent\b/);
    assert.match(drawerSrc, /createPortal\(/, 'Wide 2-column workbench must render via portal');
    assert.match(drawerSrc, /<ShortcutKeys keys="Esc" \/>/, 'Workbench must render Esc shortcut via ShortcutKeys');
    assert.equal(VERIFICATION_LAB_CATEGORIES.length, 4);

    assert.match(cssSrc, /\.labs-workbench-shell\s*\{/);
    assert.match(cssSrc, /grid-template-columns:\s*280px minmax\(0, 1fr\)/);
    assert.match(cssSrc, /\.labs-scope-badge\[data-scope='live-model'\]/);
    assert.match(cssSrc, /\.labs-scope-badge\[data-scope='solver'\]/);
    assert.match(cssSrc, /\.labs-scope-badge\[data-scope='fixture'\]/);
    assert.match(cssSrc, /@media \(max-width: 768px\)/);

    const labsCssSlice = cssSrc.slice(cssSrc.indexOf('/* Verification Labs Workbench Redesign'));
    const trademarkRx = /\b(figma|solidworks|fusion360|shapr|plasticity)\b/i;
    assert.equal(trademarkRx.test(drawerSrc), false, 'Zero third-party trademarks in VerificationLabsDrawer.tsx');
    assert.equal(trademarkRx.test(labsCssSlice), false, 'Zero third-party trademarks in Labs Workbench CSS');
  });

  it('has 100% EN/KO lab title translations, persistent Drawer<->Workbench portal host, and sandbox instance cleanup (#1905)', () => {
    for (const entry of VERIFICATION_LAB_ENTRIES) {
      const labelKey = `labsWorkbench.label.${entry.id}` as Parameters<typeof translate>[1];
      const enLabel = translate('en', labelKey);
      const koLabel = translate('ko', labelKey);
      assert.notEqual(enLabel, labelKey, `Missing EN label for ${entry.id}`);
      assert.notEqual(koLabel, labelKey, `Missing KO label for ${entry.id}`);
    }

    const drawerSrc = readFileSync(path.join(STUDIO_ROOT, 'src/ui/VerificationLabsDrawer.tsx'), 'utf8');
    assert.match(drawerSrc, /labs-persistent-host/, 'Active lab must mount in a single persistent portal host to preserve results across Drawer<->Workbench');
    assert.match(drawerSrc, /cleanupStaleSandboxOnLabSwitch/, 'Switching labs must clean up leftover assembly/kinematics sandbox instances');
    assert.match(drawerSrc, /localizedCategoryLabel/, 'Category headers and dropdown summaries must use localized category labels');
  });

  it('supports Korean search for 연관/CFRP/FEM/접촉, batchim-safe 와/과 particle, FEM E warnings, and Contact/CFRP KO (#2051)', async () => {
    const assocHits = filterVerificationLabs('연관', 'all', 'all');
    assert.ok(assocHits.entries.some(e => e.id === 'associative-drawing'), 'searching 연관 must find associative-drawing');
    assert.equal(pickKoreanWaGwa('연관'), '과');
    assert.equal(pickKoreanWaGwa('도면'), '과');
    assert.equal(pickKoreanWaGwa('로보'), '와');
    assert.equal(
      translate('ko', 'labsWorkbench.noMatches', { query: '연관', particle: pickKoreanWaGwa('연관') }),
      '"연관"과 일치하는 랩이 없습니다',
    );
    assert.equal(
      translate('ko', 'labsWorkbench.noMatches', { query: '로보', particle: pickKoreanWaGwa('로보') }),
      '"로보"와 일치하는 랩이 없습니다',
    );

    const femPatchSrc = readFileSync(path.join(STUDIO_ROOT, 'src/ui/FemPatchTheorySection.tsx'), 'utf8');
    assert.match(femPatchSrc, /data-fem-modulus-warning="true"/);
    assert.match(femPatchSrc, /femLab\.patch\.eClampedLow/);
    assert.match(femPatchSrc, /ebMm < 0\.01 \? `\$\{ebMm\.toFixed\(4\)\} mm`/);

    const pluginUiRoot = path.resolve(STUDIO_ROOT, '../../packages/studio-plugin-labs-cae-showcase/src/ui');
    const contactSrc = readFileSync(path.join(pluginUiRoot, 'ContactSpringsLabPanel.tsx'), 'utf8');
    assert.match(contactSrc, /displayedHertzPresetId/);
    assert.match(contactSrc, /lt\('Custom'\)/);

    const labI18nSrc = readFileSync(path.join(pluginUiRoot, 'labI18n.ts'), 'utf8');
    assert.match(labI18nSrc, /'Sphere on Plane': '구-평면 접촉'/);
    assert.match(labI18nSrc, /'Fairing Suite': '페어링 해석'/);
    assert.match(labI18nSrc, /'Kinematic DXF': '기구학 DXF'/);
    assert.match(labI18nSrc, /'Laminate Status': '적층 상태'/);
  });
});
