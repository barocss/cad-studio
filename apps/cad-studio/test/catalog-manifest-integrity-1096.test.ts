import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc } from '@barocss/cad-model/doc';
import {
  ASSEMBLY_TEMPLATES,
  BUILT_IN,
  PARAMETRIC_TEMPLATES,
} from '../src/app/templates.ts';
import { ROBOT_SAMPLES } from '../src/app/samples.ts';
import {
  CATALOG_MANIFEST,
  CATALOG_MANIFEST_VERSION,
  CATALOG_MANIFEST_VERSION_STORAGE_KEY,
  REMOVED_OR_REPLACED_CATALOG_ITEMS,
  acknowledgeCatalogVersion,
  buildCatalogManifest,
  computeCatalogHash,
  detectCatalogVersionChange,
  findRemovedCatalogMatches,
  verifyCatalogManifestIntegrity,
  type CatalogVersionStorage,
} from '../src/templates/catalogManifest.ts';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext.tsx';
import { TemplateGalleryModal } from '../src/ui/TemplateGalleryModal.tsx';

const STUDIO_ROOT = existsSync(resolve(process.cwd(), 'src/samples/robots'))
  ? process.cwd()
  : resolve(process.cwd(), 'apps/cad-studio');

function makeMemoryStorage(initial: Record<string, string> = {}): CatalogVersionStorage & { data: Map<string, string> } {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

test('#1096 catalog manifest has 1:1 builder/file integrity, zero duplicates, and deterministic version hash', () => {
  const report = verifyCatalogManifestIntegrity(CATALOG_MANIFEST);
  assert.equal(report.ok, true, `Expected integrity ok, got: ${JSON.stringify(report)}`);
  assert.deepEqual(report.duplicateIds, []);
  assert.deepEqual(report.missingBuilders, []);
  assert.deepEqual(report.uncategorizedRobots, []);
  assert.equal(report.hashMatches, true);
  assert.equal(report.coverageCountMatches, true);

  assert.match(CATALOG_MANIFEST_VERSION, /^v1-[0-9a-f]{8}$/);
  assert.equal(CATALOG_MANIFEST_VERSION, CATALOG_MANIFEST.version);

  const expectedCount =
    PARAMETRIC_TEMPLATES.length +
    ASSEMBLY_TEMPLATES.length +
    ROBOT_SAMPLES.length +
    BUILT_IN.length;
  assert.equal(CATALOG_MANIFEST.entries.length, expectedCount);

  // Verify every declared robot sample file exists on disk and parses as valid JSON.
  for (const sample of ROBOT_SAMPLES) {
    const filePath = resolve(STUDIO_ROOT, 'src/samples/robots', sample.file);
    assert.equal(existsSync(filePath), true, `Missing robot sample file: ${sample.file}`);
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as Record<string, unknown>;
    assert.equal(typeof parsed, 'object');
  }

  // Verify every template entry has a callable builder returning a StudioDoc-shaped object.
  for (const entry of [...PARAMETRIC_TEMPLATES, ...ASSEMBLY_TEMPLATES, ...BUILT_IN]) {
    assert.equal(typeof entry.doc, 'function', `Template ${entry.name} is missing builder`);
  }

  // Deterministic hash stability and sensitivity to catalog changes.
  const rebuilt = buildCatalogManifest();
  assert.equal(rebuilt.version, CATALOG_MANIFEST_VERSION);
  const alteredHash = computeCatalogHash([...CATALOG_MANIFEST.entries.map(e => e.id), 'starters:Extra']);
  assert.notEqual(alteredHash, CATALOG_MANIFEST.hash);
});

test('#1096 robot mechanism coverage accurately distinguishes covered vs uncovered categories', () => {
  const byId = new Map(CATALOG_MANIFEST.robotCoverage.map(item => [item.id, item]));

  const serial = byId.get('serial');
  assert.ok(serial, 'Expected serial category');
  assert.equal(serial.covered, true);
  assert.equal(serial.count, 4);
  assert.deepEqual([...serial.sampleIds], ['arm-2r', 'scara', 'arm-6r', 'pan-tilt']);

  assert.equal(byId.get('cartesian')?.covered, true);
  assert.equal(byId.get('cartesian')?.count, 1);
  assert.equal(byId.get('gripper')?.covered, true);
  assert.equal(byId.get('gripper')?.count, 1);
  assert.equal(byId.get('closed-loop')?.covered, true);
  assert.equal(byId.get('closed-loop')?.count, 1);
  assert.equal(byId.get('geared')?.covered, true);
  assert.equal(byId.get('geared')?.count, 1);

  // Explicitly uncovered categories must report 0 / covered: false.
  for (const uncoveredId of ['parallel', 'cam-follower', 'mobile-wheeled'] as const) {
    const entry = byId.get(uncoveredId);
    assert.ok(entry, `Expected ${uncoveredId} category`);
    assert.equal(entry.covered, false);
    assert.equal(entry.count, 0);
    assert.deepEqual([...entry.sampleIds], []);
  }

  const totalCoveredSamples = CATALOG_MANIFEST.robotCoverage.reduce((sum, item) => sum + item.count, 0);
  assert.equal(totalCoveredSamples, ROBOT_SAMPLES.length);
});

test('#1096 session catalog version-change detection handles first visit, same version, changed version, and SSR', () => {
  // SSR / null storage
  const ssrRes = detectCatalogVersionChange(CATALOG_MANIFEST_VERSION, null);
  assert.equal(ssrRes.changed, false);
  assert.equal(ssrRes.previousVersion, null);

  // First visit: persists baseline and reports unchanged.
  const storage = makeMemoryStorage();
  const firstVisit = detectCatalogVersionChange(CATALOG_MANIFEST_VERSION, storage);
  assert.equal(firstVisit.changed, false);
  assert.equal(firstVisit.previousVersion, null);
  assert.equal(storage.data.get(CATALOG_MANIFEST_VERSION_STORAGE_KEY), CATALOG_MANIFEST_VERSION);

  // Same version in next session: unchanged.
  const sameSession = detectCatalogVersionChange(CATALOG_MANIFEST_VERSION, storage);
  assert.equal(sameSession.changed, false);
  assert.equal(sameSession.previousVersion, CATALOG_MANIFEST_VERSION);

  // Previous session had an older catalog version: changed!
  const staleStorage = makeMemoryStorage({ [CATALOG_MANIFEST_VERSION_STORAGE_KEY]: 'v1-00000000' });
  const changed = detectCatalogVersionChange(CATALOG_MANIFEST_VERSION, staleStorage);
  assert.equal(changed.changed, true);
  assert.equal(changed.previousVersion, 'v1-00000000');
  assert.equal(changed.currentVersion, CATALOG_MANIFEST_VERSION);

  // Acknowledging updates persisted version so subsequent session reports unchanged.
  assert.equal(acknowledgeCatalogVersion(CATALOG_MANIFEST_VERSION, staleStorage), true);
  const afterAck = detectCatalogVersionChange(CATALOG_MANIFEST_VERSION, staleStorage);
  assert.equal(afterAck.changed, false);
  assert.equal(afterAck.previousVersion, CATALOG_MANIFEST_VERSION);
});

test('#1096 removed/replaced catalog search returns actionable guidance with valid live replacements', () => {
  const liveIds = new Set(CATALOG_MANIFEST.entries.map(e => e.id));
  for (const item of REMOVED_OR_REPLACED_CATALOG_ITEMS) {
    if (item.replacementId) {
      assert.equal(
        liveIds.has(item.replacementId),
        true,
        `Removed item ${item.legacyId} points to missing replacement ${item.replacementId}`,
      );
    }
  }

  assert.deepEqual(findRemovedCatalogMatches(''), []);
  assert.deepEqual(findRemovedCatalogMatches('a'), []);

  const camMatches = findRemovedCatalogMatches('cam-follower');
  assert.equal(camMatches.length, 1);
  assert.equal(camMatches[0].legacyId, 'sample-cam-follower');
  assert.equal(camMatches[0].replacementId, 'robot:gear-joint');

  const koCamMatches = findRemovedCatalogMatches('캠 팔로워');
  assert.equal(koCamMatches.length, 1);
  assert.equal(koCamMatches[0].legacyId, 'sample-cam-follower');

  const deltaMatches = findRemovedCatalogMatches('delta robot');
  assert.equal(deltaMatches.length, 1);
  assert.equal(deltaMatches[0].legacyId, 'sample-delta-parallel');

  const bracketMatches = findRemovedCatalogMatches('simple bracket');
  assert.equal(bracketMatches.length, 1);
  assert.equal(bracketMatches[0].replacementId, 'starters:Plate with a hole');
});

function renderGallery(
  locale: 'en' | 'ko',
  overrides: Partial<Parameters<typeof TemplateGalleryModal>[0]> = {},
): string {
  const noop = () => {};
  return renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: locale },
      createElement(TemplateGalleryModal, {
        doc: emptyDoc(),
        templateName: '',
        setTemplateName: noop,
        onClose: noop,
        onTemplate: noop,
        open: async () => true,
        onNotice: noop,
        originFocus: { current: null },
        focusOnOpen: { current: false },
        ...overrides,
      }),
    ),
  );
}

test('#1096 TemplateGalleryModal SSR renders version pill, coverage badges, version-change banner, and removed-item notice in EN and KO', () => {
  // EN: default view with version-change banner
  const enHtml = renderGallery('en', {
    initialCategory: 'robots',
    initialVersionChange: {
      changed: true,
      previousVersion: 'v1-00000000',
      currentVersion: CATALOG_MANIFEST_VERSION,
    },
  });
  assert.ok(enHtml.includes(`data-catalog-manifest-version="${CATALOG_MANIFEST_VERSION}"`));
  assert.ok(enHtml.includes(`Catalog ${CATALOG_MANIFEST_VERSION}`));
  assert.ok(enHtml.includes('data-catalog-version-changed="true"'));
  assert.ok(enHtml.includes('Template catalog updated'));
  assert.ok(enHtml.includes('data-catalog-coverage="true"'));
  assert.ok(enHtml.includes('data-coverage-category="serial"'));
  assert.ok(enHtml.includes('Serial · 4'));
  assert.ok(enHtml.includes('data-coverage-category="cam-follower"'));
  assert.ok(enHtml.includes('Cam-follower · 0 (Not included)'));

  // KO: default view with version-change banner
  const koHtml = renderGallery('ko', {
    initialCategory: 'robots',
    initialVersionChange: {
      changed: true,
      previousVersion: 'v1-00000000',
      currentVersion: CATALOG_MANIFEST_VERSION,
    },
  });
  assert.ok(koHtml.includes(`카탈로그 ${CATALOG_MANIFEST_VERSION}`));
  assert.ok(koHtml.includes('템플릿 카탈로그가 업데이트되었습니다'));
  assert.ok(koHtml.includes('로봇 메커니즘 포함 현황'));
  assert.ok(koHtml.includes('직렬(Serial) · 4'));
  assert.ok(koHtml.includes('캠-팔로워 · 0 (미포함)'));

  // Removed-item search guidance in EN & KO
  const enRemovedHtml = renderGallery('en', { initialSearchQuery: 'cam-follower' });
  assert.ok(enRemovedHtml.includes('data-catalog-removed-notice="true"'));
  assert.ok(enRemovedHtml.includes('data-removed-legacy-id="sample-cam-follower"'));
  assert.ok(enRemovedHtml.includes('Catalog item unavailable or renamed'));
  assert.ok(enRemovedHtml.includes('Search “Gear-driven joint”'));

  const koRemovedHtml = renderGallery('ko', { initialSearchQuery: '캠 팔로워' });
  assert.ok(koRemovedHtml.includes('data-catalog-removed-notice="true"'));
  assert.ok(koRemovedHtml.includes('카탈로그 항목이 제거되었거나 이름이 변경되었습니다'));
  assert.ok(koRemovedHtml.includes('“Gear-driven joint” 검색'));

  // Locale shard size guard (< 40 KB)
  const enSize = statSync(resolve(STUDIO_ROOT, 'src/i18n/locales/en/core.json')).size;
  const koSize = statSync(resolve(STUDIO_ROOT, 'src/i18n/locales/ko/core.json')).size;
  assert.ok(enSize < 40_960, `en/core.json exceeded 40 KB (${enSize} bytes)`);
  assert.ok(koSize < 40_960, `ko/core.json exceeded 40 KB (${koSize} bytes)`);
});
