import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const STUDIO_ROOT = path.resolve(import.meta.dirname, '..');

function readStudioFile(relPath: string): string {
  return fs.readFileSync(path.join(STUDIO_ROOT, relPath), 'utf8');
}

const MODIFIED_SOURCE_FILES = [
  'src/ui/DocumentTabStrip.tsx',
  'src/ui/FeatureHistoryBar.tsx',
  'src/ui/LibraryPanel.tsx',
  'src/ui/ParametersEquationExtras.tsx',
  'src/storage/CloudWorkspaceSection.tsx',
  'src/ui/SketchPlanePickerOverlay.tsx',
  'src/ui/StudioTopBar.tsx',
  'src/ui/SketchToolDock.tsx',
  'src/ui/workspace-ia.css',
] as const;

const MODIFIED_LOCALE_DOMAINS = [
  'core',
  'inspector',
  'assemble',
  'studio-qa',
] as const;

test('Track C #993: DocumentTabStrip overflow menu, actions menu, vertical overflow guard, and history bar i18n', () => {
  const tabStrip = readStudioFile('src/ui/DocumentTabStrip.tsx');
  assert.match(tabStrip, /document-tab-overflow-trigger/);
  assert.match(tabStrip, /document-tab-actions-trigger/);
  assert.match(tabStrip, /overflow-x-auto overflow-y-hidden/);
  assert.match(tabStrip, /tabs\.ariaLabel/);
  assert.match(tabStrip, /tabs\.allTabs/);
  assert.match(tabStrip, /tabs\.actions/);
  assert.match(tabStrip, /data-locale-toggle="true"/);

  const historyBar = readStudioFile('src/ui/FeatureHistoryBar.tsx');
  assert.match(historyBar, /t\(historyLabels \? 'historyBar\.hideLabels' : 'historyBar\.showLabels'\)/);
  assert.match(historyBar, /t\('historyBar\.groupsAria'\)/);
  assert.match(historyBar, /t\('historyBar\.groupsTip'\)/);
  assert.doesNotMatch(historyBar, /aria-label="Show history step names"/);

  const css = readStudioFile('src/ui/workspace-ia.css');
  assert.match(css, /\.document-tab-strip\s*\{[\s\S]*?overflow:\s*hidden;/);
  assert.match(css, /\.document-tab-track\s*\{[\s\S]*?overflow-y:\s*hidden;/);
});

test('Track C #987: Library search/accordion/dedupe, CloudWorkspaceSection i18n, and equation jargon cleanup', () => {
  const libraryPanel = readStudioFile('src/ui/LibraryPanel.tsx');
  assert.match(libraryPanel, /library-search-input/);
  assert.match(libraryPanel, /function dedupeLibraryParts/);
  assert.match(libraryPanel, /<Collapsible[\s\S]*?library\.section\.manufacturing/);
  assert.match(libraryPanel, /<Collapsible[\s\S]*?library\.section\.standardTables/);
  assert.match(libraryPanel, /<Collapsible[\s\S]*?library\.section\.extensions/);
  assert.match(libraryPanel, /<Collapsible[\s\S]*?library\.section\.suppliers/);

  const cloud = readStudioFile('src/storage/CloudWorkspaceSection.tsx');
  assert.match(cloud, /useStudioT/);
  assert.doesNotMatch(cloud, /'api\.barocss\.com'/);
  assert.doesNotMatch(cloud, /'Untitled CAD Part'/);
  assert.doesNotMatch(cloud, /--accent-text/);
  assert.match(cloud, /t\('cloud\.defaultEndpoint'\)/);
  assert.match(cloud, /t\('cloud\.defaultPartName'\)/);

  const equations = readStudioFile('src/ui/ParametersEquationExtras.tsx');
  assert.match(equations, /useStudioT/);
  assert.doesNotMatch(equations, /Equations · DAG · OPFS/);
  assert.match(equations, /t\('equations\.title'\)/);

  const koAssemble = readStudioFile('src/i18n/locales/ko/assemble.json');
  assert.doesNotMatch(koAssemble, /채팅 서버/);
});

test('Track C #988: Sketch plane picker single-line clearance, Cancel Esc label, contrast, and status pill', () => {
  const picker = readStudioFile('src/ui/SketchPlanePickerOverlay.tsx');
  assert.match(picker, /flex-nowrap/);
  assert.match(picker, /overflow-x-auto/);
  assert.match(picker, /max-w-\[min\(calc\(100%-128px\),780px\)\]/);

  const topBar = readStudioFile('src/ui/StudioTopBar.tsx');
  assert.match(topBar, /t\('topbar\.cancelEsc'\)/);

  const dock = readStudioFile('src/ui/SketchToolDock.tsx');
  assert.match(dock, /border border-primary bg-primary\/20 text-foreground font-semibold/);
  assert.match(dock, /`\$\{snapStep\} mm`/);

  const css = readStudioFile('src/ui/workspace-ia.css');
  assert.match(css, /\.sketch-focus-pill \.sketch-exit-btn\s*\{[\s\S]*?width:\s*auto;/);
  assert.match(css, /\.corner-left-row > \.corner-status-text\s*\{[\s\S]*?border-radius:\s*999px;/);
});

test('Track C DoD: EN/KO split JSON parity (< 40 KB) and zero forbidden patterns', () => {
  for (const domain of MODIFIED_LOCALE_DOMAINS) {
    const enPath = path.join(STUDIO_ROOT, 'src/i18n/locales/en', `${domain}.json`);
    const koPath = path.join(STUDIO_ROOT, 'src/i18n/locales/ko', `${domain}.json`);
    const enSize = fs.statSync(enPath).size;
    const koSize = fs.statSync(koPath).size;
    assert.ok(enSize < 40 * 1024, `${domain} EN exceeds 40 KB (${enSize})`);
    assert.ok(koSize < 40 * 1024, `${domain} KO exceeds 40 KB (${koSize})`);

    const en = JSON.parse(fs.readFileSync(enPath, 'utf8')) as Record<string, string>;
    const ko = JSON.parse(fs.readFileSync(koPath, 'utf8')) as Record<string, string>;
    assert.deepEqual(Object.keys(en).sort(), Object.keys(ko).sort(), `${domain} EN/KO key parity mismatch`);
  }

  const forbiddenTerms = /\b(figma|solidworks|fusion360|shapr|plasticity|RonaldCAD|Mochi3D)\b/i;
  const forbiddenMarkers = /\b(TODO|FIXME|HACK|XXX|console\.log|@ts-ignore|@ts-nocheck|eslint-disable)\b/;
  const inlineKoCheck = /locale\s*===\s*'ko'/;

  for (const rel of MODIFIED_SOURCE_FILES) {
    const content = readStudioFile(rel);
    assert.doesNotMatch(content, forbiddenTerms, `Forbidden term found in ${rel}`);
    assert.doesNotMatch(content, forbiddenMarkers, `Forbidden marker found in ${rel}`);
    assert.doesNotMatch(content, inlineKoCheck, `Inline locale === 'ko' check found in ${rel}`);
  }
});
