import { readSessionControllerSource } from './helpers/readSessionControllerSource';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadExportRuntime, type ExportRuntimeModule } from '../src/files/exportRuntimeLoader';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, type StudioDoc } from '@barocss/cad-model/doc';
import {
  StudioErrorBoundary,
  buildCacheBustedReloadUrl,
  tryRecoverStaleChunkReload,
} from '../src/StudioErrorBoundary';
import { ViewportErrorBoundary } from '../src/viewport/ViewportErrorBoundary';
import { STUDIO_LOCALE_STORAGE_KEY } from '../src/i18n/studioI18n';
import {
  consumeSeamlessReloadHandoff,
  SEAMLESS_RELOAD_HANDOFF_KEY,
  writeSeamlessReloadHandoff,
} from '../src/app/seamlessReloadHandoff';

test('StudioErrorBoundary renders children normally and captures thrown errors cleanly (#2877)', () => {
  const okHtml = renderToStaticMarkup(
    React.createElement(StudioErrorBoundary, null, React.createElement('div', null, 'Studio Ready')),
  );
  assert.match(okHtml, /Studio Ready/);

  const errState = StudioErrorBoundary.getDerivedStateFromError(new Error('Unexpected Inspector state'));
  assert.equal(errState.error?.message, 'Unexpected Inspector state');

  let caughtMessage: string | null = null;
  let resetCalls = 0;
  const boundary = new StudioErrorBoundary({
    children: React.createElement('div', null, 'Recovered Studio'),
    onError: err => { caughtMessage = err.message; },
    onReset: () => { resetCalls += 1; },
  });
  boundary.componentDidCatch(errState.error!, { componentStack: '' });
  assert.equal(caughtMessage, 'Unexpected Inspector state');

  boundary.state = errState;
  const fallbackEl = boundary.render() as React.ReactElement<{ children: React.ReactElement[] }>;
  const fallbackHtml = renderToStaticMarkup(fallbackEl);
  assert.match(fallbackHtml, /role="alert"/);
  assert.match(fallbackHtml, /Unexpected Inspector state/);
  assert.match(fallbackHtml, /autosave recovery snapshot/);
  assert.match(fallbackHtml, /Retry workspace/);

  let nextState: { error: Error | null } | null = null;
  boundary.setState = (s => { nextState = s as { error: Error | null }; }) as typeof boundary.setState;
  const actionsRow = fallbackEl.props.children[3] as React.ReactElement<{ children: React.ReactElement<{ onClick: () => void }>[] }>;
  actionsRow.props.children[0].props.onClick();
  assert.equal(resetCalls, 1);
  assert.equal(nextState?.error, null);
});

test('#929: StudioErrorBoundary and ViewportErrorBoundary localize recovery UI in KO and survive broken storage', () => {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = {
    localStorage: {
      getItem: (k: string) => (k === STUDIO_LOCALE_STORAGE_KEY ? 'ko' : null),
      setItem: () => {},
      removeItem: () => {},
    },
  };
  try {
    const studioBoundary = new StudioErrorBoundary({
      children: React.createElement('div', null, 'OK'),
    });
    studioBoundary.state = StudioErrorBoundary.getDerivedStateFromError(new Error(''));
    const studioKoHtml = renderToStaticMarkup(studioBoundary.render() as React.ReactElement);
    assert.match(studioKoHtml, /예기치 않은 오류에서 복구되었습니다/);
    assert.match(studioKoHtml, /작업 공간 다시 시도/);
    assert.match(studioKoHtml, /페이지 새로고침/);

    const viewportBoundary = new ViewportErrorBoundary({
      children: React.createElement('div', null, 'OK'),
    });
    viewportBoundary.state = ViewportErrorBoundary.getDerivedStateFromError(new Error(''));
    const viewportKoHtml = renderToStaticMarkup(viewportBoundary.render() as React.ReactElement);
    assert.match(viewportKoHtml, /3D 뷰포트가 렌더링 오류에서 복구되었습니다/);
    assert.match(viewportKoHtml, /aria-label="3D 뷰포트 다시 불러오기"/);
    assert.match(viewportKoHtml, /뷰포트 다시 불러오기/);
  } finally {
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
  }
});

test('#1335/#1336/#1342/#1345: seamless reload handoff preserves undo/redo, suppresses dirty beforeunload only on ok handoff, and isolates STEP/FlatPattern/Joint lazy panels', () => {
  const store = new Map<string, string>();
  const mockStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = {
    getItem: key => store.get(key) ?? null,
    setItem: (key, val) => { store.set(key, val); },
    removeItem: key => { store.delete(key); },
  };
  const baseDoc: StudioDoc = emptyDoc();
  const sketchDoc: StudioDoc = {
    ...baseDoc,
    nodes: [{ id: 'sk1', kind: 'sketch', plane: 'XY', profile: 'rectangle', width: 8.6, height: 39.5 }],
  };
  const sheetDoc: StudioDoc = {
    ...sketchDoc,
    nodes: [
      ...sketchDoc.nodes,
      { id: 'sh1', kind: 'sheet-base', sketch: 'sk1', thickness: 1.5, bendRadius: 1.5, kFactor: 0.5 },
    ],
  };

  const status = writeSeamlessReloadHandoff({
    fileName: 'Part Studio 19',
    doc: sheetDoc,
    dirty: true,
    workspace: 'Design',
    undoStack: [
      { doc: baseDoc, marker: null, documentBoundary: true },
      { doc: baseDoc, marker: null },
      { doc: sketchDoc, marker: null },
    ],
    redoStack: [{ doc: sheetDoc, marker: null }],
    now: 1_000_000,
  }, mockStorage);
  assert.equal(status, 'ok');
  assert.ok(store.has(SEAMLESS_RELOAD_HANDOFF_KEY));

  const consumed = consumeSeamlessReloadHandoff(mockStorage, 1_005_000);
  assert.ok(consumed);
  assert.equal(consumed.fileName, 'Part Studio 19');
  assert.equal(consumed.dirty, true);
  assert.equal(consumed.workspace, 'Design');
  assert.equal(consumed.doc.nodes.length, 2);
  // Boundary entries from cross-tab switches are stripped; intra-tab undo/redo survive reload.
  assert.equal(consumed.undoStack?.length, 2);
  assert.equal(consumed.undoStack?.[1]?.doc.nodes.length, 1);
  assert.equal(consumed.redoStack?.length, 1);

  const sessionSrc = readSessionControllerSource();
  assert.match(sessionSrc, /seamlessChunkReloadInFlightRef\.current = true/, '#1345: suppress beforeunload only after seamless handoff succeeds');
  assert.match(sessionSrc, /if \(seamlessChunkReloadInFlightRef\.current\) return;/, '#1345: beforeunload must yield to active seamless chunk reload');
  assert.match(sessionSrc, /replaceDocRef\.current\(handoff\.doc, 'project'\)/, '#1336: seamless reload effect must use stable replaceDocRef so mount re-renders never abort restoration');
  assert.doesNotMatch(
    sessionSrc,
    /consumeSeamlessReloadHandoff[\s\S]{0,1200}\[embedConfig\.embed,\s*replaceDoc,/,
    '#1336: unmemoized replaceDoc must not be in seamless reload useEffect dependencies',
  );

  const appSrc =
    readFileSync(resolve(import.meta.dirname, '../src/App.tsx'), 'utf8')
    + '\n'
    + readFileSync(resolve(import.meta.dirname, '../src/app/appLazyViews.ts'), 'utf8');
  assert.match(appSrc, /lazyNamed\(loadStepExportPanel,\s*'StepExportPanel'\)/, '#1342: StepExportPanel must use lazyNamed');
  assert.match(appSrc, /data-step-export-recovery-card="true"/, '#1342: StepExportPanel must be isolated in SilentLazyBoundary');

  const overlaysSrc = readFileSync(resolve(import.meta.dirname, '../src/app/controllers/stageOverlays/StageModalPortals.tsx'), 'utf8');
  assert.match(overlaysSrc, /lazyNamed\(loadFlatPatternDialog,\s*'FlatPatternDialog'\)/, '#1336: FlatPatternDialog must use lazyNamed');
  assert.match(overlaysSrc, /data-flat-pattern-recovery-card="true"/, '#1336: FlatPatternDialog must be isolated in SilentLazyBoundary');
  assert.match(overlaysSrc, /studioT\(studioLocale,\s*'flatPattern\.loading'\)/, '#1336: FlatPatternDialog Suspense fallback must be localized');

  const inspectorSrc = readFileSync(resolve(import.meta.dirname, '../src/app/controllers/StudioInspectorColumn.tsx'), 'utf8');
  assert.match(inspectorSrc, /void loadRobotInspector\(\)\.catch\(\(\) => \{\}\);/, '#1345: RobotInspector must idle-preload so Joint click never hits stale deploy chunks');
  assert.match(inspectorSrc, /key=\{`\$\{surface\}:\$\{recoveryResetCount\}`\}/, '#1354: SilentLazyBoundary must support deterministic recovery remount');

  // #1354: Hud lazy hardening + unified Enter/Apply commit path + IME/repeat guard + #1358 Drawing STEP export dock visibility
  assert.match(appSrc, /lazyNamed\(loadHud,\s*'Hud'\)/, '#1354: Hud must use resilient lazyNamed');
  assert.match(appSrc, /void loadHud\(\)\.catch\(\(\) => \{\}\);/, '#1354: Hud must idle-preload');
  assert.match(appSrc, /effectiveDockHidden = \(dockHidden \|\| dockHiddenByChatSlot\) && !stepAsk/, '#1358: STEP export dock must stay visible from Drawing workspace even when chat or drawing hides dock');
  assert.match(sessionSrc, /applyHudRef\.current\(cur\)/, '#1354: global Enter commit must route through applyHudRef for parity with Apply button');

  const keyboardSrc = readFileSync(resolve(import.meta.dirname, '../src/app/useStudioKeyboard.ts'), 'utf8');
  assert.match(keyboardSrc, /!event\.isComposing && event\.keyCode !== 229/, '#1354: Enter handler must guard IME composition');
  assert.match(keyboardSrc, /else if \(active\) \{\s*event\.preventDefault\(\);\s*if \(event\.repeat\) return;/, '#1354: held Enter key must not double-commit active command');
});

test('loadExportRuntime retries once when dynamic import resolves to undefined and guards missing exports (#1349)', async () => {
  const stubRuntime = {
    assessPartBodiesPrintFacePlacement: () => ({ status: 'none' }),
    isPngBytes: () => false,
    renderFallbackThreeMfThumbnail: async () => new Uint8Array(),
    threeMfModelOf: () => '',
    write3mf: async () => ({ error: 'stub' }),
  } as unknown as ExportRuntimeModule;

  // First call returns undefined (simulating vite:preloadError + preventDefault()), second call succeeds.
  let attempts = 0;
  const recovered = await loadExportRuntime(async () => {
    attempts++;
    return attempts === 1 ? undefined : stubRuntime;
  }, 0);
  assert.equal(attempts, 2);
  assert.equal(recovered, stubRuntime);

  // Persistent undefined or partial module throws a clean ChunkLoadError (never raw destructure TypeError).
  await assert.rejects(
    () => loadExportRuntime(async () => undefined, 0),
    /ChunkLoadError: export runtime module was unavailable/,
  );
  await assert.rejects(
    () => loadExportRuntime(async () => ({} as ExportRuntimeModule), 0),
    /ChunkLoadError: export runtime module was unavailable/,
  );

  // Verify useModelExports uses loadExportRuntime() and App.tsx idle-preloads it.
  const exportsSrc = readFileSync(resolve(import.meta.dirname, '../src/files/useModelExports.ts'), 'utf8');
  assert.doesNotMatch(exportsSrc, /import\('\.\/exportRuntime'\)/, '#1349: useModelExports must route all exportRuntime loads through loadExportRuntime()');
  assert.match(exportsSrc, /await loadExportRuntime\(\)/);
  const appSrc = readFileSync(resolve(import.meta.dirname, '../src/App.tsx'), 'utf8');
  assert.match(appSrc, /void loadExportRuntime\(\)\.catch\(\(\) => \{\}\);/, '#1349: App.tsx must idle-preload exportRuntime');
});

test('dark-mode contrast tokens and ViewCube full-face clipPath stay enforced (#1352)', () => {
  const stylesCss = readFileSync(resolve(import.meta.dirname, '../src/styles.css'), 'utf8');
  assert.match(stylesCss, /:root:not\(\[data-theme='light'\]\)\s+\.topbar\s+\.tool:not\(:disabled\)\s*\{\s*color:\s*var\(--studio-ink\)/);
  assert.match(stylesCss, /\.palette-list\s+\.pl-item\.off\s*\{\s*opacity:\s*0\.86/);
  assert.match(stylesCss, /\.pl-reason\s*\{[^}]*font-size:\s*12px/);

  const hudCss = readFileSync(resolve(import.meta.dirname, '../src/ui/viewport-hud-layout.css'), 'utf8');
  assert.match(hudCss, /\.studio\.ia-3panel\s+\.ol-row\s+\.ol-eye-vis\s*\{\s*opacity:\s*0\.78/);

  const viewCubeSrc = readFileSync(resolve(import.meta.dirname, '../src/viewport/ViewCube.tsx'), 'utf8');
  assert.match(viewCubeSrc, /p\.fullPts\s*\?\?\s*p\.pts/, '#1352: ViewCube clipPath must use fullPts so RIGHT never clips to IGH');
});

test('#1363 Hud mounts Box creation panel cleanly on an empty Part Studio tab (0 bodies, 0 nodes)', async () => {
  const { commands } = await import('@barocss/cad-model/app');
  const { StudioLocaleProvider } = await import('../src/i18n/StudioLocaleContext');
  const { Hud } = await import('../src/ui/Hud');
  const { createValueStore } = await import('../src/state/valueStore');

  const doc = emptyDoc();
  const boxCmd = commands.find(c => c.id === 'box')!;
  const ctx = { doc, bodies: [], selection: { faces: [], edges: [], bodies: [] } };
  const store = createValueStore({
    cmd: boxCmd,
    ctx,
    values: boxCmd.defaults!(ctx),
    preview: 'ok' as const,
  });

  const html = renderToStaticMarkup(
    React.createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      React.createElement(Hud, {
        store,
        onChange: () => {},
        onApply: () => {},
        onCancel: () => {},
        onFile: () => {},
        onBoxPreset: () => true,
        onHoleOptions: () => true,
        onLoadFastenerSizes: () => {},
      }),
    ),
  );
  assert.match(html, /data-cmd-id="box"/, 'Box HUD must mount cleanly on empty Part Studio');
  assert.match(html, /data-key="w"/, 'Box width input must render');
  assert.match(html, /data-key="d"/, 'Box depth input must render');
  assert.match(html, /data-key="h"/, 'Box height input must render');
});

test('#1433 live update stale-chunk resilience: StudioLeftPanel uses lazyNamed, seamless reload handoff peeks before clearing, and MatePanel idle-preloads', async () => {
  const {
    peekSeamlessReloadHandoff,
    clearSeamlessReloadHandoff,
    writeSeamlessReloadHandoff,
    SEAMLESS_RELOAD_HANDOFF_KEY,
  } = await import('../src/app/seamlessReloadHandoff');
  const { isStaleChunkError } = await import('../src/StudioErrorBoundary');

  // Stale chunk detector only matches genuine dynamic-import/ChunkLoadError failures, never ordinary runtime TypeErrors (#1964).
  assert.equal(isStaleChunkError(new TypeError("Cannot read properties of undefined (reading 'default')")), false);
  assert.equal(isStaleChunkError(new TypeError("Cannot read properties of undefined (reading 'SketchLayersPanel')")), false);
  assert.equal(isStaleChunkError(new Error('ChunkLoadError: lazy module export "MeshFileDialogs" was unavailable.')), true);

  // Seamless reload handoff peek does not delete before restore succeeds, and preserves displayLabel + designDomain (#1964).
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  };
  const doc = emptyDoc();
  const status = writeSeamlessReloadHandoff(
    {
      fileName: 'Bracket-01',
      displayLabel: '파트 57',
      doc,
      dirty: true,
      workspace: 'Design',
      designDomain: 'mesh',
      now: 1000,
    },
    mockStorage,
  );
  assert.equal(status, 'ok');
  const peeked1 = peekSeamlessReloadHandoff(mockStorage, 2000);
  const peeked2 = peekSeamlessReloadHandoff(mockStorage, 2000);
  assert.equal(peeked1?.fileName, 'Bracket-01');
  assert.equal(peeked1?.displayLabel, '파트 57');
  assert.equal(peeked1?.designDomain, 'mesh');
  assert.equal(peeked2?.displayLabel, '파트 57');
  clearSeamlessReloadHandoff(mockStorage);
  assert.equal(store.has(SEAMLESS_RELOAD_HANDOFF_KEY), false);

  // StudioLeftPanel & StageModalPortals use resilient lazyNamed (no raw React.lazy(.then(m => ({ default: ... })))).
  const leftPanelSrc = readFileSync(resolve(import.meta.dirname, '../src/app/controllers/StudioLeftPanel.tsx'), 'utf8');
  assert.match(leftPanelSrc, /lazyNamed\(loadSketchLayersPanel,\s*'SketchLayersPanel'\)/);
  assert.doesNotMatch(leftPanelSrc, /lazy\(\(\)\s*=>\s*import\(/);

  const stageModalsSrc = readFileSync(resolve(import.meta.dirname, '../src/app/controllers/stageOverlays/StageModalPortals.tsx'), 'utf8');
  assert.match(stageModalsSrc, /lazyNamed\(loadMeshFileDialogs,\s*'MeshFileDialogs'\)/);
  assert.doesNotMatch(stageModalsSrc, /lazy\(\(\)\s*=>\s*import\(/);

  // StudioInspectorColumn idle-preloads MatePanel so Assemble -> Joint never hangs on live deploy.
  const inspectorSrc = readFileSync(resolve(import.meta.dirname, '../src/app/controllers/StudioInspectorColumn.tsx'), 'utf8');
  assert.match(inspectorSrc, /void loadMatePanel\(\)\.catch\(\(\) => \{\}\);/);
});

test('#1964 Ribbon Repair Mesh action launches repairMesh cleanly, renders MeshFileDialogs without undefined.default, and StudioErrorBoundary shows truthful runtime copy in KO', async () => {
  const { diagnoseMesh, repairMesh } = await import('@barocss/cad');
  const { MESH_REPAIR_COMMAND } = await import('../src/app/studioConstants');
  const { launchStudioCommand } = await import('../src/app/studioCommandLaunch');
  const { MeshFileDialogs } = await import('../src/files/MeshFileDialogs');
  const { createMeshImportController } = await import('../src/files/meshImportController');
  const { withNode } = await import('@barocss/cad-model/doc');
  const { StudioLocaleProvider } = await import('../src/i18n/StudioLocaleContext');

  const cubePositions = [
    0, 0, 0,  10, 0, 0,  10, 10, 0,  0, 10, 0,
    0, 0, 10, 10, 0, 10, 10, 10, 10, 0, 10, 10,
  ];
  const cubeIndices = [
    0, 2, 1, 0, 3, 2,
    4, 5, 6, 4, 6, 7,
    0, 1, 5, 0, 5, 4,
    2, 3, 7, 2, 7, 6,
    1, 2, 6, 1, 6, 5,
    3, 0, 4, 3, 4, 7,
  ];
  let currentDoc: StudioDoc = withNode(emptyDoc(), {
    kind: 'mesh',
    name: 'Mesh Box',
    unit: 'mm',
    positions: cubePositions,
    indices: cubeIndices,
    representation: 'facets',
  });
  const controller = createMeshImportController(() => ({
    doc: currentDoc,
    captureOwner: () => ({ isCurrent: () => true }) as never,
    onStop: () => {},
    engine: {
      diagnose: async (p: ArrayLike<number>, i: ArrayLike<number>) => diagnoseMesh(p, i),
      repair: async (p: ArrayLike<number>, i: ArrayLike<number>, steps: never) => repairMesh(p, i, steps),
    } as never,
    nextRevision: () => 1,
    onNotice: () => {},
    onOpened: () => true,
    onCommit: next => {
      currentDoc = next;
      return true;
    },
  }));

  // Invoking exact Ribbon `복구` (`MESH_REPAIR_COMMAND`) through `launchStudioCommand` opens repair modal state cleanly.
  let repairTask: Promise<void> | null = null;
  const emptySelection = { faces: [], edges: [], bodies: [] };
  const mockCtx = { doc: currentDoc, bodies: [], curves: [], selection: emptySelection } as never;
  const launched = launchStudioCommand(MESH_REPAIR_COMMAND, undefined, {
    model: {
      doc: currentDoc,
      evaluated: currentDoc,
      ctx: mockCtx,
      selection: emptySelection,
      bodies: [],
      unavailable: false,
      fresh: true,
      busy: false,
      nativeVertexReady: true,
      hasPlacedSelection: false,
    },
    owner: {
      begin: () => 1,
      canChangeDocument: () => true,
      canUseEarlierCut: () => false,
      cutIntent: () => 'default' as never,
      canStartLinkedInset: () => false,
    },
    view: {
      closePalette: () => {},
      closeWorkspaceDrafts: () => {},
      notice: () => {},
      clearInputNotice: () => {},
    },
    entry: {
      repairMesh: () => {
        repairTask = controller.editRepair(0);
      },
    } as never,
  });
  assert.equal(launched, true);
  await repairTask;
  assert.ok(controller.repairAsk && controller.repairAsk.mode === 'edit', 'repairMesh must enter repair dialog state');

  const dialogHtml = renderToStaticMarkup(
    React.createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      React.createElement(MeshFileDialogs, {
        controller: controller as never,
      }),
    ),
  );
  assert.match(dialogHtml, /메시 복구: Mesh Box/);
  assert.match(dialogHtml, /복구 결과 확인/);

  await controller.checkRepair();
  const postCheckHtml = renderToStaticMarkup(
    React.createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      React.createElement(MeshFileDialogs, {
        controller: controller as never,
      }),
    ),
  );
  assert.match(postCheckHtml, /복구 적용/);

  // Runtime TypeError in KO must render unexpected error copy ("예기치 않은 오류"), NEVER "업데이트되었습니다".
  const prevStorage = (globalThis as Record<string, unknown>).localStorage;
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => (k === STUDIO_LOCALE_STORAGE_KEY ? 'ko' : null),
    setItem: () => {},
    removeItem: () => {},
  };
  try {
    const err = new TypeError("Cannot read properties of undefined (reading 'default')");
    const boundary = new StudioErrorBoundary({ children: React.createElement('div', null, 'ok') });
    boundary.state = StudioErrorBoundary.getDerivedStateFromError(err);
    const html = renderToStaticMarkup(boundary.render() as React.ReactElement);
    assert.match(html, /예기치 않은 오류에서 복구되었습니다/);
    assert.doesNotMatch(html, /업데이트되었습니다/);
  } finally {
    if (prevStorage === undefined) delete (globalThis as Record<string, unknown>).localStorage;
    else (globalThis as Record<string, unknown>).localStorage = prevStorage;
  }
});

test('#2001: loadPalette resolves Palette export and zero raw React.lazy(.then(m => ({ default: ... }))) remain in src/', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { loadPalette } = await import('../src/app/controllers/stageOverlays/StageModalPortals');
  const mod = await loadPalette();
  assert.equal(typeof mod?.Palette, 'function', 'loadPalette must resolve named Palette component');

  const srcRoot = path.resolve(process.cwd(), 'src');
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name)) {
        const text = fs.readFileSync(full, 'utf8');
        if (/\blazy\s*\(\s*\(\)\s*=>\s*import\(/.test(text)) {
          offenders.push(path.relative(srcRoot, full));
        }
      }
    }
  };
  walk(srcRoot);
  assert.deepEqual(offenders, [], `Expected all lazy imports to use resilient lazyNamed(), found: ${offenders.join(', ')}`);
});

test('#1717: stale-chunk reload uses cache-busted URL + retry cap and localizes curly-apostrophe Shell refusal & Edit Replace face', async () => {
  const busted = buildCacheBustedReloadUrl('https://cad.barocss.com/?renderer=cpu', 12345);
  assert.match(busted, /barocss_reload=12345/);
  assert.match(busted, /renderer=cpu/);

  const mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
  };
  let reloads = 0;
  assert.equal(tryRecoverStaleChunkReload(storage, () => { reloads++; }, 1000), true);
  assert.equal(tryRecoverStaleChunkReload(storage, () => { reloads++; }, 5000), false); // cooldown blocks
  assert.equal(tryRecoverStaleChunkReload(storage, () => { reloads++; }, 40_000), true); // 2nd retry allowed
  assert.equal(tryRecoverStaleChunkReload(storage, () => { reloads++; }, 80_000), false); // capped at 2 to prevent loop
  assert.equal(reloads, 2);

  const { localizeExtraValidationTitle, localizeExtraValidationHint } = await import('../src/ui/FeatureFailureNotice');
  assert.equal(
    localizeExtraValidationTitle('Shell can’t hollow this body yet', 'ko'),
    '이 바디는 아직 쉘로 비울 수 없습니다',
  );
  assert.match(
    localizeExtraValidationHint('Shell supports flat/cylindrical bodies; shell before adding loft or blend faces.', 'ko'),
    /쉘은 평면·원통 바디를 지원합니다/,
  );

  const { formatTreeFeatureLabel } = await import('../src/i18n/fieldsRibbonI18n');
  assert.equal(formatTreeFeatureLabel('Edit Replace face', 'ko'), '면 교체 편집');
  assert.equal(formatTreeFeatureLabel('Offset Face +10 mm', 'ko'), '면 이동 +10 mm');
  assert.equal(formatTreeFeatureLabel('Box · negative', 'ko'), '박스 · 음의 방향');
  assert.equal(formatTreeFeatureLabel('Surface Extrude 80 · SYM', 'ko'), '곡면 돌출 80 · 대칭');
  assert.equal(formatTreeFeatureLabel('Fillet 1 · Face', 'ko'), '필렛 1 · 면');
});

test('#2015: seamless reload handoff preserves active document title, zebra analysis state, surfaceAnalysisSettings, and right inspector open state', async () => {
  const {
    peekSeamlessReloadHandoff,
    clearSeamlessReloadHandoff,
    writeSeamlessReloadHandoff,
  } = await import('../src/app/seamlessReloadHandoff');

  const mem = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
  };
  const status = writeSeamlessReloadHandoff(
    {
      fileName: 'MyMotorMount',
      displayLabel: 'MyMotorMount',
      designDomain: 'frame',
      analysis: 'zebra',
      surfaceAnalysisSettings: {
        zebraAxis: 'vertical',
        zebraStripes: 18,
        draftPullAxis: 'z',
        draftAngle: 3,
        curvatureScale: 1.5,
        curvatureMetric: 'gaussian',
      },
      dockCollapsed: false,
      dockSheet: true,
      doc: emptyDoc(),
      dirty: true,
      workspace: 'Design',
      now: 5000,
    },
    mockStorage,
  );
  assert.equal(status, 'ok');
  const restored = peekSeamlessReloadHandoff(mockStorage, 6000);
  assert.ok(restored);
  assert.equal(restored.displayLabel, 'MyMotorMount');
  assert.equal(restored.designDomain, 'frame');
  assert.equal(restored.analysis, 'zebra');
  assert.deepEqual(restored.surfaceAnalysisSettings, {
    zebraAxis: 'vertical',
    zebraStripes: 18,
    draftPullAxis: 'z',
    draftAngle: 3,
    curvatureScale: 1.5,
    curvatureMetric: 'gaussian',
  });
  assert.equal(restored.dockCollapsed, false);
  assert.equal(restored.dockSheet, true);
  clearSeamlessReloadHandoff(mockStorage);

  // Lifecycle & restore hooks must persist and restore analysis + dock state cleanly.
  const lifecycleSrc = readFileSync(resolve(import.meta.dirname, '../src/app/controllers/session/useStudioDocumentLifecycle.ts'), 'utf8');
  assert.match(lifecycleSrc, /analysis:\s*analysisNowRef\.current/);
  assert.match(lifecycleSrc, /surfaceAnalysisSettings:\s*surfaceAnalysisSettingsNowRef\.current/);
  assert.match(lifecycleSrc, /dockCollapsed:\s*dockCollapsedNowRef\.current/);

  const tabsSrc = readFileSync(resolve(import.meta.dirname, '../src/app/controllers/session/useStudioTabsAndLabs.ts'), 'utf8');
  assert.match(tabsSrc, /setPreviewMode\('analysis'\)/);
  assert.match(tabsSrc, /setAnalysis\(handoff\.analysis\)/);
  assert.match(tabsSrc, /layout\.setDockCollapsed\(handoff\.dockCollapsed\)/);

  // Labs non-solid ribbon keeps opaque non-overlapping return-solid group separated from scroll container.
  const modelToolsSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/ModelTools.tsx'), 'utf8');
  assert.match(modelToolsSrc, /ribbon-return-solid-group[\s\S]*?bg-\[var\(--panel-solid\)\]/);

  // Corrupted / untrusted sessionStorage handoff fields must never leak through peekSeamlessReloadHandoff.
  const { SEAMLESS_RELOAD_HANDOFF_KEY } = await import('../src/app/seamlessReloadHandoff');
  mem.set(SEAMLESS_RELOAD_HANDOFF_KEY, JSON.stringify({
    fileName: 'ValidDoc',
    savedAt: 5000,
    doc: emptyDoc(),
    dirty: true,
    workspace: 'Design',
    displayLabel: 'X'.repeat(50_000),
    analysis: 'xss_evil_mode',
    dockCollapsed: 'yes',
    dockSheet: 123,
    surfaceAnalysisSettings: { zebraStripes: -99, zebraAxis: 'invalid' },
    injectedEvilField: 'should_be_stripped',
  }));
  const sanitized = peekSeamlessReloadHandoff(mockStorage, 6000);
  assert.ok(sanitized);
  assert.equal(sanitized.analysis, undefined, 'Invalid analysis mode must be dropped, not leaked');
  assert.equal(sanitized.dockCollapsed, undefined, 'Non-boolean dockCollapsed must be dropped');
  assert.equal(sanitized.dockSheet, undefined, 'Non-boolean dockSheet must be dropped');
  assert.equal(sanitized.displayLabel?.length, 256, 'Overlong displayLabel must be clamped to 256 chars');
  assert.equal(sanitized.surfaceAnalysisSettings?.zebraAxis, 'horizontal');
  assert.equal(sanitized.surfaceAnalysisSettings?.zebraStripes, 12);
  assert.equal('injectedEvilField' in sanitized, false, 'Unknown sessionStorage keys must not bleed through');
  clearSeamlessReloadHandoff(mockStorage);
});
