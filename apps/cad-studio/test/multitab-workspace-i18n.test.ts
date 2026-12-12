import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addDocumentTab,
  createDefaultDocumentTabs,
  deleteDocumentTab,
  duplicateDocumentTab,
  renameDocumentTab,
  reorderDocumentTab,
  selectDocumentTab,
  workspaceTargetForTabKind,
} from '../src/app/documentTabs';
import {
  findMissingI18nKeys,
  formatKernelDiagnostic,
  STUDIO_I18N_DICTIONARY,
  t,
} from '../src/i18n/studioI18n';

test('multi-tab document workspace supports create, rename, duplicate, reorder, select, and delete', () => {
  const initial = createDefaultDocumentTabs('2026-12-13T00:00:00.000Z');
  assert.equal(initial.tabs.length, 4);
  assert.deepEqual(
    initial.tabs.map((tab) => tab.kind),
    ['part', 'assembly', 'drawing', 'bom'],
  );
  assert.equal(workspaceTargetForTabKind('part'), 'Design');
  assert.equal(workspaceTargetForTabKind('assembly'), 'Assemble');
  assert.equal(workspaceTargetForTabKind('drawing'), 'Draw');
  assert.equal(workspaceTargetForTabKind('bom'), 'Design');

  const added = addDocumentTab(initial, 'part', 'Top Cover');
  assert.equal(added.tabs.length, 5);
  assert.equal(added.tabs[4].title, 'Top Cover');
  assert.equal(added.activeTabId, added.tabs[4].id);

  const renamed = renameDocumentTab(added, added.activeTabId, 'Top Cover Rev2');
  assert.equal(renamed.tabs[4].title, 'Top Cover Rev2');

  const duplicated = duplicateDocumentTab(renamed, renamed.activeTabId);
  assert.equal(duplicated.tabs.length, 6);
  assert.equal(duplicated.tabs[5].title, 'Top Cover Rev2 Copy');
  assert.equal(duplicated.activeTabId, duplicated.tabs[5].id);

  const reordered = reorderDocumentTab(duplicated, 5, 1);
  assert.equal(reordered.tabs[1].title, 'Top Cover Rev2 Copy');

  const selected = selectDocumentTab(reordered, reordered.tabs[0].id);
  assert.equal(selected.activeTabId, reordered.tabs[0].id);

  // Delete all tabs down to 1; deleting the last remaining tab is a no-op
  let reduced = selected;
  while (reduced.tabs.length > 1) {
    reduced = deleteDocumentTab(reduced, reduced.tabs[reduced.tabs.length - 1].id);
  }
  assert.equal(reduced.tabs.length, 1);
  const stillOne = deleteDocumentTab(reduced, reduced.tabs[0].id);
  assert.equal(stillOne.tabs.length, 1);
});

test('EN and KO i18n dictionaries have 100% key parity with zero missing or empty entries', () => {
  const enToKo = findMissingI18nKeys('en', 'ko');
  assert.equal(enToKo.ok, true, `Missing/empty KO keys: ${JSON.stringify(enToKo)}`);
  assert.deepEqual(enToKo.missingInTarget, []);
  assert.deepEqual(enToKo.extraInTarget, []);
  assert.deepEqual(enToKo.emptyInTarget, []);

  const koToEn = findMissingI18nKeys('ko', 'en');
  assert.equal(koToEn.ok, true, `Missing/empty EN keys: ${JSON.stringify(koToEn)}`);
  assert.ok(Object.keys(STUDIO_I18N_DICTIONARY.en).length >= 50);
});

test('i18n translation helper and KernelDiagnostic localization format EN/KO accurately', () => {
  assert.equal(t('en', 'cmd.extrude'), 'Extrude');
  assert.equal(t('ko', 'cmd.extrude'), '돌출');
  assert.equal(t('ko', 'tabs.part'), '파트 스튜디오');
  assert.equal(
    t('ko', 'diag.underConstrained', { count: 3 }),
    '스케치가 미구속 상태입니다 (남은 자유도: 3).',
  );
  assert.equal(
    formatKernelDiagnostic('en', 'NON_MANIFOLD'),
    'Non-manifold geometry detected: edges share more than two faces.',
  );
  assert.equal(
    formatKernelDiagnostic('ko', 'fillet-radius-too-large'),
    '선택한 모서리에 비해 필렛 반경이 너무 큽니다. 더 작은 값을 입력하세요.',
  );
  assert.equal(
    formatKernelDiagnostic('ko', 'UNKNOWN_CODE'),
    '피처 재생성에 실패했습니다: UNKNOWN_CODE',
  );
});
