import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(HERE, '..');

function readAppFile(relPath: string): string {
  return readFileSync(path.join(APP_ROOT, relPath), 'utf8');
}

test('DocumentTabStrip renders the add-tab menu in a viewport-clamped portal with dismissal handlers', () => {
  const source = readAppFile('src/ui/DocumentTabStrip.tsx');
  assert.match(source, /import\s+\{\s*createPortal\s*\}\s+from\s+'react-dom'/);
  assert.match(source, /createPortal\(/);
  assert.match(source, /data-testid="document-tab-add-menu"/);
  assert.match(source, /className="fixed z-50 w-44 overflow-y-auto/);
  assert.match(source, /window\.innerWidth\s*-\s*menuWidth\s*-\s*margin/);
  assert.match(source, /window\.innerHeight\s*-\s*rect\.top/);
  assert.match(source, /event\.key\s*===\s*'Escape'/);
  assert.match(source, /document\.addEventListener\('pointerdown', onPointerDown\)/);
  assert.match(source, /window\.addEventListener\('resize', onResize\)/);
});

test('DrawingToolRail opens the checks inspector tab when standalone geometric controls are unmounted', () => {
  const rail = readAppFile('src/ui/drawing/DrawingToolRail.tsx');
  assert.match(rail, /button\[data-inspector-tab="checks"\],\s*#dw-tab-checks/);
  assert.match(rail, /checksTab\?\.click\(\)/);
  assert.match(rail, /details\[aria-label="Standalone geometric controls"\]/);
  assert.match(rail, /openStandaloneControls\(6\)/);
  assert.match(rail, /Add standalone frame/);
});

test('InPlaceEditStatus handles Escape via resolveHistoryEditKeyAction and measures document-tab-strip', () => {
  const source = readAppFile('src/ui/InPlaceEditStatus.tsx');
  assert.match(source, /resolveHistoryEditKeyAction/);
  assert.match(source, /resolveHistoryEditKeyAction\(event\.key,\s*true\)\s*!==\s*'cancel-edit'/);
  assert.match(source, /cancelButtonRef\.current\?\.click\(\)/);
  assert.match(source, /\.document-tab-strip/);
  assert.match(source, /event\.isComposing\s*\|\|\s*event\.keyCode\s*===\s*229/);
});

test('editInPlaceActions localizes notice titles and hints with EN/KO assemble.json parity', () => {
  const actions = readAppFile('src/app/editInPlaceActions.ts');
  assert.match(actions, /loadStudioLocale/);
  assert.match(actions, /translateStudioKey\(loadStudioLocale\(\),\s*key,\s*vars\)/);
  assert.doesNotMatch(actions, /'A part is being edited'/);
  assert.doesNotMatch(actions, /'Can’t edit this part now'/);
  assert.doesNotMatch(actions, /'Can’t finish yet'/);
  assert.doesNotMatch(actions, /'The part was not taken'/);
  assert.doesNotMatch(actions, /'Discard changes to this part\?'/);
  assert.doesNotMatch(actions, /locale\s*===\s*'ko'/);

  const enAssemble = JSON.parse(readAppFile('src/i18n/locales/en/assemble.json')) as Record<string, string>;
  const koAssemble = JSON.parse(readAppFile('src/i18n/locales/ko/assemble.json')) as Record<string, string>;
  const requiredKeys = [
    'inPlace.notice.editingTitle',
    'inPlace.notice.cannotEditNow',
    'inPlace.notice.cannotFinishYet',
    'inPlace.notice.notTakenTitle',
    'inPlace.notice.stillEditing',
    'inPlace.notice.looksHeldOne',
    'inPlace.notice.looksHeldMany',
    'inPlace.notice.updatedWithConflictsOne',
    'inPlace.notice.updatedWithConflictsMany',
    'inPlace.notice.updatedTitle',
    'inPlace.notice.updatedHintShared',
    'inPlace.notice.updatedHintSingle',
    'inPlace.notice.discardTitle',
  ];

  for (const key of requiredKeys) {
    assert.equal(typeof enAssemble[key], 'string', `Missing EN key: ${key}`);
    assert.equal(typeof koAssemble[key], 'string', `Missing KO key: ${key}`);
    assert.ok(enAssemble[key].trim().length > 0, `Empty EN key: ${key}`);
    assert.ok(koAssemble[key].trim().length > 0, `Empty KO key: ${key}`);
  }
  assert.deepEqual(Object.keys(enAssemble).sort(), Object.keys(koAssemble).sort());
});
