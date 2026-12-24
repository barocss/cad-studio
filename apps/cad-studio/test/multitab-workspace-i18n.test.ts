import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { emptyDoc, type StudioDoc } from '@barocss/cad-model/doc';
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
import { createDocumentTabDocStore } from '../src/app/documentTabDocs';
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

test('#1335: new Part Studio tab isolates undo/redo stacks and invalidates cross-tab workOwnership reservation', () => {
  const tabs0 = createDefaultDocumentTabs('2026-12-24T00:00:00.000Z');
  const store = createDocumentTabDocStore(tabs0);
  const bracketDoc: StudioDoc = {
    ...emptyDoc(),
    nodes: [{ id: 'sk0', kind: 'sketch', plane: 'XY', profile: 'rectangle', width: 64, height: 32 }],
  };
  store.setSlotMeta('root', {
    dirty: true,
    undoStack: [{ doc: emptyDoc(), marker: null }],
    redoStack: [{ doc: bracketDoc, marker: null }],
  });

  const tabs1 = addDocumentTab(tabs0, 'part', 'Part Studio 18');
  const part18Tab = tabs1.tabs.find(tab => tab.id === tabs1.activeTabId)!;
  const transition = store.addTab(part18Tab, bracketDoc, emptyDoc());
  assert.equal(transition.changed, true);
  assert.equal(transition.nextDoc?.nodes.length, 0);

  const part18Meta = store.getSlotMeta(transition.activeSlotId);
  assert.equal(part18Meta.dirty, false);
  assert.deepEqual(part18Meta.undoStack, []);
  assert.deepEqual(part18Meta.redoStack, []);

  // Root slot's undo/redo remain intact and never leak into Part Studio 18.
  const rootMeta = store.getSlotMeta('root');
  assert.equal(rootMeta.undoStack?.length, 1);
  assert.equal(rootMeta.redoStack?.length, 1);

  const sessionSrc = readFileSync(resolve(import.meta.dirname, '../src/app/controllers/useStudioSessionController.ts'), 'utf8');
  assert.match(
    sessionSrc,
    /workOwnership\.current = invalidateWork\(workOwnership\.current\);/,
    '#1335: switchDocumentTabSlot must invalidate cross-tab workOwnership reservations',
  );
});

test('#1479: document tab closable guard, close-other-tabs, per-tab active command preservation, and close/context menu UI', async () => {
  const { isDocumentTabClosable, closeOtherDocumentTabs } = await import('../src/app/documentTabs');
  const tabs0 = createDefaultDocumentTabs('2026-12-24T00:00:00.000Z');
  const part1 = tabs0.tabs.find(tab => tab.kind === 'part')!;
  const asm1 = tabs0.tabs.find(tab => tab.kind === 'assembly')!;

  // Single remaining Part tab cannot be closed via inline close button; Assembly/Drawing/BOM can.
  assert.equal(isDocumentTabClosable(tabs0, part1.id), false);
  assert.equal(isDocumentTabClosable(tabs0, asm1.id), true);

  // Adding a second Part tab makes both Part tabs closable.
  const tabs1 = addDocumentTab(tabs0, 'part', 'Part Studio 2');
  const part2 = tabs1.tabs.find(tab => tab.id === tabs1.activeTabId)!;
  assert.equal(isDocumentTabClosable(tabs1, part1.id), true);
  assert.equal(isDocumentTabClosable(tabs1, part2.id), true);

  // Close other tabs from Part 2 keeps only Part 2.
  const onlyPart2 = closeOtherDocumentTabs(tabs1, part2.id);
  assert.deepEqual(onlyPart2.tabs.map(t => t.id), [part2.id]);
  assert.equal(onlyPart2.activeTabId, part2.id);

  // Close other tabs from Assembly 1 keeps Assembly 1 + preserves first Part tab.
  const keepAsm = closeOtherDocumentTabs(tabs1, asm1.id);
  assert.equal(keepAsm.tabs.some(t => t.id === asm1.id), true);
  assert.equal(keepAsm.tabs.some(t => t.kind === 'part'), true);

  // Per-slot active command snapshot is preserved in DocumentTabDocStore across tab switches.
  const store = createDocumentTabDocStore(tabs1);
  const fakeActive = { cmd: { id: 'offset-face', label: 'Offset face' }, values: { d: 5 }, preview: 'ok', ctx: { doc: emptyDoc(), bodies: [], selection: { faces: [{ body: 0, face: 2 }], edges: [], bodies: [] } } } as never;
  store.setSlotMeta('root', { savedActive: fakeActive, savedSelection: { faces: [{ body: 0, face: 2 }], edges: [], bodies: [] } });
  assert.equal(store.getSlotMeta('root').savedActive, fakeActive);
  assert.equal(store.getSlotMeta(part2.id).savedActive, null);

  // Verify DocumentTabStrip exposes inline close buttons, overflow close buttons, and right-click context menu.
  const stripSrc = readFileSync(resolve(process.cwd(), 'src/ui/DocumentTabStrip.tsx'), 'utf8');
  assert.match(stripSrc, /data-doc-tab-close=/);
  assert.match(stripSrc, /data-doc-tab-overflow-close=/);
  assert.match(stripSrc, /data-testid="document-tab-context-menu"/);
  assert.match(stripSrc, /tabs\.closeOtherTabs/);
  assert.equal(t('ko', 'tabs.closeTab'), '탭 닫기');
  assert.equal(t('ko', 'tabs.closeOtherTabs'), '다른 탭 모두 닫기');

  // #1521: Per-tab savedActiveDoc matches transition.nextDoc even when active.ctx.doc is a distinct evaluated commandDoc object.
  const doc23 = emptyDoc();
  const evaluatedCommandDoc23 = { ...doc23 };
  assert.notEqual(evaluatedCommandDoc23, doc23);
  const boxActive = {
    cmd: { id: 'box', label: 'Box' },
    values: { w: 40, d: 30, h: 20 },
    preview: 'ok',
    ctx: { doc: evaluatedCommandDoc23, bodies: [], selection: { faces: [], edges: [], bodies: [] } },
  } as never;
  const t24 = addDocumentTab(tabs1, 'part');
  const part23 = tabs1.tabs.find(t => t.id === tabs1.activeTabId)!;
  const part24 = t24.tabs.find(t => t.id === t24.activeTabId)!;
  const tabStore = createDocumentTabDocStore(tabs1);
  const leave = tabStore.switchToTab(part24, doc23);
  assert.equal(leave.changed, true);
  tabStore.setSlotMeta(leave.previousSlotId, {
    savedActive: boxActive,
    savedActiveDoc: doc23,
    savedSelection: { faces: [], edges: [], bodies: [] },
  });
  const back = tabStore.switchToTab(part23, emptyDoc());
  assert.equal(back.changed, true);
  assert.equal(back.nextDoc, doc23);
  const restoredMeta = tabStore.getSlotMeta(back.activeSlotId);
  assert.equal(restoredMeta.savedActive, boxActive);
  assert.equal(restoredMeta.savedActiveDoc, back.nextDoc, 'savedActiveDoc must match transition.nextDoc on return');

  // Verify switchDocumentTabSlot uses savedActiveDoc and re-binds commandDoc after tab re-evaluation.
  const ctrlSrc = readFileSync(resolve(process.cwd(), 'src/app/controllers/useStudioSessionController.ts'), 'utf8');
  assert.match(ctrlSrc, /incoming\.savedActiveDoc === transition\.nextDoc/);
  assert.match(ctrlSrc, /restoredTabActiveRef\.current = \{ doc: transition\.nextDoc, cmd: restoredActive\.cmd \}/);
});
