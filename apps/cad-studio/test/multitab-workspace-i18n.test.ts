import { readSessionControllerSource } from './helpers/readSessionControllerSource';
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
import { localizeDrawingIssueMessage } from '../src/ui/drawing/IssuesList';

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

  const sessionSrc = readSessionControllerSource();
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
  const ctrlSrc = readSessionControllerSource();
  assert.match(ctrlSrc, /incoming\.savedActiveDoc === transition\.nextDoc/);
  assert.match(ctrlSrc, /restoredTabActiveRef\.current = \{ doc: transition\.nextDoc, cmd: restoredActive\.cmd \}/);
});

test('Studio UI header/tabs/ribbon overflow, AI Copilot toggle, VariantExplorer, ChatPanel, Toast, BOM, LeftPanel & theme polish', () => {
  const readSrc = (rel: string) => readFileSync(resolve(process.cwd(), rel), 'utf8');

  // 1. DocumentTabs clipping + crisp 16x16 square close button + RibbonToolbar flex scroll separation
  const tabStripSrc = readSrc('src/ui/DocumentTabStrip.tsx');
  assert.match(tabStripSrc, /data-doc-tabs-scroll-strip="true"/);
  assert.match(tabStripSrc, /overflow-x-auto overflow-y-hidden/);
  assert.match(tabStripSrc, /h-4 w-4 ml-0\.5 mr-1 shrink-0 self-center/);
  assert.match(tabStripSrc, /rounded-sm/);

  const hudCss = readSrc('src/ui/viewport-hud-layout.css');
  assert.match(hudCss, /\.document-tab-strip button:not\(\[data-doc-tab-close\]\)/);
  assert.match(hudCss, /\.document-tab-strip button\[data-doc-tab-close\]/);
  assert.match(hudCss, /\.floating-pill-toolbar \.ribbon-scroll-btn\s*\{[\s\S]*?position:\s*relative;/);

  // 2. [P0] AI Copilot toggle never reverted by editNode/inspector effects & ChatColumn opens cleanly
  const appSrc = readSrc('src/App.tsx');
  assert.match(appSrc, /const prevEditNodeRef = useRef<number \| null>\(null\);/);
  assert.match(appSrc, /if \(editNode === null \|\| editNode === prevEditNode\) return;/);
  assert.match(appSrc, /<ChatColumn[\s\S]*?open=\{chat\}/);

  // 3. VariantExplorerOverlay stays clear of ChatPanel / Right Dock
  const variantCss = readSrc('src/ui/variantExplorer.css');
  assert.match(variantCss, /left:\s*max\(12px,\s*var\(--left-floating-end/);
  assert.match(variantCss, /right:\s*max\(12px,\s*var\(--inspector-open-w/);

  // 4. ChatPanel unified 28x28 header buttons, localized Agent Chat strings, no duplicate starter label
  const chatSrc = readSrc('src/ui/ChatPanel.tsx');
  assert.match(chatSrc, /h-7 w-7 min-h-7 min-w-7/);
  assert.match(chatSrc, /t\('chat\.externalOffTitle'\)/);
  assert.match(chatSrc, /t\('chat\.recheckMcp'\)/);
  assert.match(chatSrc, /className="primary chat-send-btn h-7"[^>]*>\{t\('chat\.send'\)\}/);
  assert.equal(t('ko', 'chat.externalOffTitle'), '외부 에이전트 채팅이 꺼져 있습니다.');
  assert.equal(t('ko', 'chat.recheckMcp'), 'MCP 다시 확인');

  const copilotSrc = readSrc('src/ui/LocalParametricCopilotPane.tsx');
  assert.doesNotMatch(copilotSrc, /className="instant-starter-label"/);
  assert.match(copilotSrc, /instant-meta-btn rounded-md border border-border\/60/);
  assert.match(copilotSrc, /instant-send-btn chat-send-btn h-7/);

  // 5. Bottom-center notice slot, bordered BOM export button + scrollable table, LeftPanel mini-pill & keep-all hint
  assert.match(hudCss, /\.viewport-notice-slot\s*\{[\s\S]*?top:\s*auto;[\s\S]*?bottom:\s*calc\(/);
  assert.match(hudCss, /\.browser-mini-pill-trigger\s*\{[\s\S]*?flex-direction:\s*column;[\s\S]*?height:\s*auto;/);

  const bomSrc = readSrc('src/ui/BomPanel.tsx');
  assert.match(bomSrc, /<Button variant="outline" size="sm" aria-label=\{t\('bom\.exportPurchaseList'\)\}/);
  assert.match(bomSrc, /className="bom-table min-w-\[560px\] w-full"/);

  const layersSrc = readSrc('src/ui/SketchLayersPanel.tsx');
  assert.match(layersSrc, /\[word-break:keep-all\]/);

  // 6. Final Studio UI polish: ribbon clipped-item hiding, drawing issue localization (curly apostrophe & hole size), ChatPanel offline i18n & cohesive dark accent
  const modelToolsSrc = readSrc('src/ui/ModelTools.tsx');
  assert.match(modelToolsSrc, /function syncClippedRibbonItems\(/);
  assert.match(modelToolsSrc, /data-ribbon-clipped/);
  assert.match(hudCss, /\.floating-pill-toolbar \[data-ribbon-clipped='true'\]\s*\{[\s\S]*?visibility:\s*hidden;/);

  const koT = ((key: Parameters<typeof t>[1], vars?: Parameters<typeof t>[2]) => t('ko', key, vars)) as Parameters<typeof localizeDrawingIssueMessage>[1];
  const enT = ((key: Parameters<typeof t>[1], vars?: Parameters<typeof t>[2]) => t('en', key, vars)) as Parameters<typeof localizeDrawingIssueMessage>[1];
  assert.equal(
    localizeDrawingIssueMessage('6 holes have no size on the drawing.', koT),
    '도면에 구멍 6개의 크기(직경) 치수가 기입되지 않았습니다.',
  );
  assert.equal(
    localizeDrawingIssueMessage('1 hole has no size on the drawing.', koT),
    '도면에 구멍 1개의 크기(직경) 치수가 기입되지 않았습니다.',
  );
  assert.equal(
    localizeDrawingIssueMessage('6 holes have no size on the drawing.', enT),
    '6 hole(s) have no size on the drawing.',
  );
  assert.equal(
    localizeDrawingIssueMessage('The part’s overall width, height, depth are not given.', koT),
    '부품의 전체 치수(너비, 높이, 깊이)가 기입되지 않았습니다.',
  );
  assert.equal(
    localizeDrawingIssueMessage("The part's overall width, height, depth are not given.", koT),
    '부품의 전체 치수(너비, 높이, 깊이)가 기입되지 않았습니다.',
  );

  assert.match(chatSrc, /t\('chat\.composerOfflinePlaceholder'\)/);
  assert.match(chatSrc, /t\('chat\.composerOfflineHint'\)/);
  assert.match(chatSrc, /border-primary\/60 bg-primary\/15 text-foreground hover:bg-primary\/20/);
  assert.equal(t('ko', 'chat.composerOfflineHint'), '오프라인 · ⚙을 눌러 연결');
  assert.equal(
    t('ko', 'chat.composerOfflinePlaceholder'),
    '채팅이 꺼져 있습니다 — BYOK / MCP를 연결하거나 컨텍스트를 첨부해 작성하세요…',
  );

  // 7. #1639: 1024x768 topbar clipped-tab hiding, compact search button, and hidden VTK file input
  const docTabsSrc = readSrc('src/ui/DocumentTabStrip.tsx');
  assert.match(docTabsSrc, /data-doc-tab-clipped/);
  assert.match(hudCss, /\.document-tab-strip \[data-doc-tab-clipped='true'\]\s*\{[\s\S]*?visibility:\s*hidden;/);
  assert.match(hudCss, /@media \(max-width:\s*1024px\)\s*\{[\s\S]*?\[data-topbar-palette-btn='true'\]\s*\{[\s\S]*?min-width:\s*0;/);
  const simAdvSrc = readSrc('src/ui/SimulateAdvancedSolverSection.tsx');
  assert.match(simAdvSrc, /accept="\.vtk,\.txt"[\s\S]*?className="hidden"/);
});

test('#1886: multi-tab create/rename/duplicate/close preserves Part Studio 5 solids across Assembly round-trip and localizes copy suffix', async () => {
  const { formatDocumentTabTitle } = await import('../src/ui/DocumentTabStrip');

  // 1. i18n copy suffix in EN & KO
  assert.equal(t('en', 'tabs.copySuffix'), 'Copy');
  assert.equal(t('ko', 'tabs.copySuffix'), '사본');
  assert.equal(formatDocumentTabTitle({ title: 'Part Studio 5' }, 'ko'), '파트 5');
  assert.equal(formatDocumentTabTitle({ title: 'Part Studio 5 사본' }, 'ko'), '파트 5 사본');
  assert.equal(formatDocumentTabTitle({ title: 'Part Studio 5 사본' }, 'en'), 'Part Studio 5 Copy');
  assert.equal(formatDocumentTabTitle({ title: 'QA 테스트 탭 사본' }, 'ko'), 'QA 테스트 탭 사본');
  assert.equal(formatDocumentTabTitle({ title: 'QA 테스트 탭 사본' }, 'en'), 'QA 테스트 탭 Copy');

  // 2. Exact #1886 multi-tab sequence:
  //    Part Studio 5 (2 solids) -> + Part Studio 6 -> rename 'QA 테스트 탭' -> duplicate ('QA 테스트 탭 사본')
  //    -> close duplicate -> close 'QA 테스트 탭' -> Part Studio 5 still has all nodes -> Assembly 1 -> Part Studio 5
  const runSequence = (closeOrder: 'copy-first' | 'original-first') => {
    const base = createDefaultDocumentTabs('2026-12-25T00:00:00.000Z');
    const store = createDocumentTabDocStore(base);
    let currentDoc: StudioDoc = emptyDoc();

    // Add Part Studio 5 and author 2 solids (Box 1 + Fillet R2, Box 2)
    let state = addDocumentTab(base, 'part', 'Part Studio 5');
    const part5 = state.tabs.find(tab => tab.id === state.activeTabId)!;
    const tr5 = store.addTab(part5, currentDoc, emptyDoc());
    assert.equal(tr5.changed, true);

    const part5Doc: StudioDoc = {
      ...emptyDoc(),
      nodes: [
        { id: 'box-1', kind: 'box', width: 40, depth: 30, height: 20 } as never,
        { id: 'fillet-1', kind: 'fillet', radius: 2, edges: [0, 1] } as never,
        { id: 'box-2', kind: 'box', width: 20, depth: 20, height: 15 } as never,
      ],
    };
    currentDoc = part5Doc;

    // Click '+' to add Part Studio 6
    state = addDocumentTab(state, 'part', 'Part Studio 6');
    const part6 = state.tabs.find(tab => tab.id === state.activeTabId)!;
    const tr6 = store.addTab(part6, currentDoc, emptyDoc());
    assert.equal(tr6.changed, true);
    currentDoc = tr6.nextDoc!;
    assert.equal(currentDoc.nodes.length, 0);

    // Rename Part Studio 6 -> 'QA 테스트 탭'
    state = renameDocumentTab(state, part6.id, 'QA 테스트 탭');
    const renamedPart6 = state.tabs.find(tab => tab.id === part6.id)!;
    assert.equal(renamedPart6.title, 'QA 테스트 탭');

    // Duplicate 'QA 테스트 탭' with localized KO copy suffix
    state = duplicateDocumentTab(state, part6.id, '2026-12-25T00:01:00.000Z', t('ko', 'tabs.copySuffix'));
    const dupTab = state.tabs.find(tab => tab.id === state.activeTabId)!;
    assert.equal(dupTab.title, 'QA 테스트 탭 사본');
    const trDup = store.duplicateTab(renamedPart6, dupTab, currentDoc);
    assert.equal(trDup.changed, true);
    currentDoc = trDup.nextDoc!;

    // Close both temporary tabs in the requested order
    const closeTab = (tabId: string) => {
      const deleted = state.tabs.find(tab => tab.id === tabId)!;
      state = deleteDocumentTab(state, tabId);
      const tr = store.deleteTab(deleted, state, currentDoc);
      if (tr.changed && tr.nextDoc) {
        assert.equal(tr.deletedPreviousSlot, true);
        currentDoc = tr.nextDoc;
      }
    };

    if (closeOrder === 'copy-first') {
      closeTab(dupTab.id);
      assert.equal(state.activeTabId, part6.id);
      closeTab(part6.id);
    } else {
      closeTab(part6.id);
      assert.equal(state.activeTabId, dupTab.id);
      closeTab(dupTab.id);
    }

    // Part Studio 5 must now be active with ALL 3 nodes (2 solids + fillet) intact!
    assert.equal(state.activeTabId, part5.id);
    assert.equal(currentDoc.nodes.length, 3);
    assert.deepEqual(
      currentDoc.nodes.map(n => n.id),
      ['box-1', 'fillet-1', 'box-2'],
    );

    // Switch to Assembly 1 and back to Part Studio 5 -> bodies remain intact
    const asm1 = state.tabs.find(tab => tab.kind === 'assembly')!;
    const trAsm = store.switchToTab(asm1, currentDoc);
    assert.equal(trAsm.changed, true);
    currentDoc = trAsm.nextDoc!;
    assert.equal(currentDoc.nodes.length, 0);

    const trBack = store.switchToTab(part5, currentDoc);
    assert.equal(trBack.changed, true);
    currentDoc = trBack.nextDoc!;
    assert.equal(currentDoc.nodes.length, 3);
    assert.deepEqual(
      currentDoc.nodes.map(n => n.id),
      ['box-1', 'fillet-1', 'box-2'],
    );
  };

  runSequence('copy-first');
  runSequence('original-first');

  // 3. Verify useStageDocumentTabs & StudioTopBar guard against stale closures, empty-draft docTabKey reset,
  //    hardcoded 'Copy', and topbar vs dropdown title drift.
  const stageTabsSrc = readFileSync(
    resolve(process.cwd(), 'src/app/controllers/stageOverlays/useStageDocumentTabs.ts'),
    'utf8',
  );
  assert.match(stageTabsSrc, /if \(!trimmed\) return true;/);
  assert.match(stageTabsSrc, /restoredDocTabKeyRef\.current = nextKey;/);
  assert.match(stageTabsSrc, /restoredDocTabKeyRef\.current = targetKey;/);
  assert.match(stageTabsSrc, /if \(effectiveTransition\.deletedPreviousSlot\) return;/);
  assert.match(stageTabsSrc, /const copySuffix = studioT\(studioLocale, 'tabs\.copySuffix'\);/);
  assert.match(stageTabsSrc, /const localizedTitle = formatDocumentTabTitle\(activeTab, studioLocale\);/);
  assert.match(
    stageTabsSrc,
    /const handleDeleteDocumentTab = useCallback\(\(tabId: string\) => \{\s*const prev = documentTabsRef\.current;/,
  );
  assert.match(
    stageTabsSrc,
    /documentTabsRef\.current = next;\s*if \(nextActive\) \{\s*lastTabIdByKindRef\.current\[nextActive\.kind\] = nextActive\.id;/,
  );

  const topBarSrc = readFileSync(resolve(process.cwd(), 'src/ui/StudioTopBar.tsx'), 'utf8');
  assert.match(topBarSrc, /const \[titleEditing, setTitleEditing\] = useState\(false\);/);
  assert.match(topBarSrc, /event\.currentTarget\.select\(\);/);
  assert.match(topBarSrc, /if \(!titleComposingRef\.current && next\.trim\(\)\.length > 0\)/);
});
