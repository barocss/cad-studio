import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import {
  createCommandStack,
  currentDoc,
  emptyDoc,
  pushSnapshot,
  redo as redoStack,
  starterDoc,
  undo as undoStack,
  withNode,
  type ModelNode,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import { evaluateDoc, MemoryTrustedCacheStore } from '@barocss/cad-model/engine';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { STUDIO_LOCALE_STORAGE_KEY } from '../src/i18n/studioI18n';
import {
  listClosedCellSketches,
  patchCellGridNode,
  TierAKernelControls,
} from '../src/ui/TierAKernelControls';
import {
  DEFAULT_NAVIGATION_PREFERENCES,
  DEFAULT_SIX_DOF_PREFERENCES,
  isValidOpenAxisUrl,
  sanitizeNavigationPreferences,
  type NavigationPreferencesState,
} from '../src/viewport/navigationPreferences';
import { NavigationPreferencesPanel } from '../src/ui/NavigationPreferencesDialog';
import { OrbitCamera } from '../src/viewport/camera';
import {
  createStudioSixDofController,
  type WebHidDeviceLike,
  type WebHidInputReportEventLike,
  type WebSocketLike,
} from '../src/viewport/sixDofViewportController';
import { clampZoomFactorAtSurface } from '../src/viewport/viewportPointerInput';
import {
  activateNamedDisplayStateOnDoc,
  addDocumentContactPair,
  encodeDocumentWithStudioCache,
  getDocumentContactSetsSummary,
  getSessionTrustedCacheStore,
  listDocumentDisplayStates,
  readCacheSaveMode,
  readDocumentFileWithSessionCache,
  removeDocumentContactPair,
  removeNamedDisplayStateOnDoc,
  saveNamedDisplayStateOnDoc,
  setDocumentContactAllComponents,
  toggleDocumentContactSets,
  writeCacheSaveMode,
} from '../src/app/v0524DocumentStates';
import { ExportMenu } from '../src/ui/ExportMenu';
import { ContactStopToolbarChip } from '../src/ui/ContactStopControl';

function withLocale<T>(locale: 'en' | 'ko', fn: () => T): T {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const store = new Map<string, string>([[STUDIO_LOCALE_STORAGE_KEY, locale]]);
  (globalThis as Record<string, unknown>).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  try {
    return fn();
  } finally {
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
  }
}

test('v0.5.24 #3861: Cell-Grid custom sketch + anisotropic pitch + stagger/flip/clip real B-Rep eval & KO UI', () => {
  const baseNodes: ModelNode[] = [
    { kind: 'sketch', name: 'Base Plate', profile: 'rectangle', min: [-30, -20], max: [30, 20] },
    { kind: 'extrude', sketch: 0, height: 6 },
    {
      kind: 'sketch',
      name: 'Custom Cell',
      profile: 'polygon',
      points: [[-3, -2], [3, -2], [4, 2], [-2, 2]],
    },
    {
      kind: 'sketch',
      name: 'Open Path Ignored',
      profile: 'polygon',
      points: [[0, 0], [5, 0], [5, 5]],
      closed: false,
    },
  ];

  const baseCellGrid: Extract<ModelNode, { kind: 'cell-grid' }> = {
    kind: 'cell-grid',
    parent: { node: 1, side: 'solid' },
    face: 'n1.top',
    mode: 'cut',
    cellShape: 'diamond',
    pitch: 12,
    wallWidth: 2,
    depth: 3,
    margin: 4,
  };

  const candidates = listClosedCellSketches([...baseNodes, baseCellGrid], 4);
  assert.deepEqual(
    candidates.map(c => c.index),
    [0, 2],
    'only earlier closed sketches are eligible as custom cell sketches',
  );

  const patched = patchCellGridNode(
    baseCellGrid,
    {
      cellShape: 'sketch',
      cellSketch: 2,
      pitchX: 14,
      pitchY: 11,
      web: 2,
      stagger: 0.5,
      cellAngle: 15,
      flip: true,
      clip: 'free',
    },
    2,
  );
  assert.equal(patched.cellShape, 'sketch');
  assert.equal(patched.cellSketch, 2);
  assert.equal(patched.pitchX, 14);
  assert.equal(patched.pitchY, 11);
  assert.equal(patched.web, 2);
  assert.equal(patched.stagger, 0.5);
  assert.equal(patched.cellAngle, 15);
  assert.equal(patched.flip, true);
  assert.equal(patched.clip, 'free');

  // Verify real kernel evaluation succeeds with custom sketch + stagger + flip + free clip
  let doc: StudioDoc = emptyDoc();
  for (const n of baseNodes) doc = withNode(doc, n);
  const extrudeId = doc.nodes[1]?.id ?? 'n2';
  doc = withNode(doc, { ...patched, face: `${extrudeId}.top` });
  const ev = evaluateDoc(doc);
  assert.equal(ev.ok, true, ev.ok ? '' : `cell-grid eval failed: ${ev.error.detail}`);
  if (ev.ok) {
    assert.ok(ev.bodies.length >= 1, 'cell-grid produces solid body');
    assert.ok((ev.bodies[0].volume ?? 0) > 0, 'cell-grid solid has positive volume');
  }

  // Switching away from sketch clears cellSketch cleanly
  const backToHex = patchCellGridNode(patched, { cellShape: 'hex', flip: false, stagger: 0, cellAngle: 0 });
  assert.equal(backToHex.cellShape, 'hex');
  assert.equal(backToHex.cellSketch, undefined);
  assert.equal(backToHex.flip, undefined);
  assert.equal(backToHex.stagger, undefined);
  assert.equal(backToHex.cellAngle, undefined);

  // Verify KO UI renders all custom sketch / stagger / flip / clip controls cleanly
  const html = withLocale('ko', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(TierAKernelControls, {
          node: patched,
          nodes: [...baseNodes, patched],
          nodeIndex: 4,
          parameters: {},
          onPatch: () => {},
        }),
      ),
    ),
  );
  assert.ok(html.includes('data-tier-a-control="cell-grid"'));
  assert.ok(html.includes('셀 그리드 격자'));
  assert.ok(html.includes('사용자 스케치'));
  assert.ok(html.includes('Custom Cell (#3)'));
  assert.ok(html.includes('온전한 셀만'));
  assert.ok(html.includes('경계 자유 자르기'));
  assert.ok(html.includes('교대 미러 반전'));
  assert.ok(html.includes('교대 반전'));
});

test('v0.5.24 #3876: Navigation preferences 6-DoF + Surface Pivot + stopZoomAtModel math & KO dialog', () => {
  assert.equal(DEFAULT_NAVIGATION_PREFERENCES.tracedPivot, true);
  assert.equal(DEFAULT_NAVIGATION_PREFERENCES.stopZoomAtModel, true);
  assert.equal(DEFAULT_NAVIGATION_PREFERENCES.keepHorizonLevel, true);
  assert.equal(DEFAULT_NAVIGATION_PREFERENCES.sixDof.enabled, false);
  assert.equal(DEFAULT_NAVIGATION_PREFERENCES.sixDof.transport, 'auto');

  assert.equal(isValidOpenAxisUrl('ws://127.0.0.1:8181'), true);
  assert.equal(isValidOpenAxisUrl('wss://localhost:9443/axis'), true);
  assert.equal(isValidOpenAxisUrl('http://127.0.0.1:8181'), false);
  assert.equal(isValidOpenAxisUrl('not-a-url'), false);

  const sanitized = sanitizeNavigationPreferences({
    tracedPivot: false,
    stopZoomAtModel: false,
    keepHorizonLevel: false,
    sixDof: {
      enabled: true,
      transport: 'openaxis',
      openAxisUrl: 'https://bad-protocol.example',
      translationSensitivity: 99,
      rotationSensitivity: -3,
      deadzone: 0.9,
      invertZoom: true,
    },
  });
  assert.equal(sanitized.tracedPivot, false);
  assert.equal(sanitized.stopZoomAtModel, false);
  assert.equal(sanitized.keepHorizonLevel, false);
  assert.equal(sanitized.sixDof.enabled, true);
  assert.equal(sanitized.sixDof.transport, 'openaxis');
  assert.equal(sanitized.sixDof.openAxisUrl, DEFAULT_SIX_DOF_PREFERENCES.openAxisUrl);
  assert.equal(sanitized.sixDof.translationSensitivity, 5);
  assert.equal(sanitized.sixDof.rotationSensitivity, 0.1);
  assert.equal(sanitized.sixDof.deadzone, 0.45);
  assert.equal(sanitized.sixDof.invertZoom, true);

  // stopZoomAtModel exact math:
  // Zooming out (factor >= 1) is never restricted
  assert.equal(clampZoomFactorAtSurface(1.25, 100, 1.0, 2.5), 1.25);
  // Already at or inside min clearance -> factor clamped to 1 (stops cleanly)
  assert.equal(clampZoomFactorAtSurface(0.8, 100, 2.0, 2.5), 1);
  // Surface 12.5 mm away with 2.5 mm clearance -> max travel 10 mm out of 100 mm -> min factor 0.9
  assert.ok(Math.abs(clampZoomFactorAtSurface(0.5, 100, 12.5, 2.5) - 0.9) < 1e-9);
  // Requested zoom-in step smaller than remaining clearance -> unchanged
  assert.equal(clampZoomFactorAtSurface(0.95, 100, 12.5, 2.5), 0.95);

  const navState: NavigationPreferencesState = {
    preferences: { ...DEFAULT_NAVIGATION_PREFERENCES, sixDof: { ...DEFAULT_SIX_DOF_PREFERENCES, enabled: true } },
    persistent: true,
    setPreferences: () => {},
    setPreset: () => {},
    setFreeOrbit: () => {},
    setOrbitAround: () => {},
    setViewAngleLock: () => {},
    setSpaceToPan: () => {},
    setAutoLookAtSketch: () => {},
    setTracedPivot: () => {},
    setStopZoomAtModel: () => {},
    setKeepHorizonLevel: () => {},
    setSixDof: () => {},
    setButtonOverride: () => {},
    clearButtonOverride: () => {},
    resetOverrides: () => {},
  };

  const html = withLocale('ko', () =>
    renderToStaticMarkup(
      createElement(StudioLocaleProvider, null, createElement(NavigationPreferencesPanel, { navigation: navState })),
    ),
  );
  assert.ok(html.includes('data-nav-v0524-section="true"'));
  assert.ok(html.includes('표면 피벗 · 줌 정지'));
  assert.ok(html.includes('모델 표면에서 줌 정지'));
  assert.ok(html.includes('6-DoF 컨트롤러 (WebHID · OpenAxis)'));
  assert.ok(html.includes('OpenAxis WebSocket URL'));
});

test('v0.5.24 #3890: Named Display States save/activate/delete with 1-step Undo/Redo', () => {
  const initial: StudioDoc = {
    ...starterDoc(),
    bodies: { b0: { color: '#3b82f6', opacity: 1 } },
  };
  let stack = createCommandStack(initial);

  const saved1 = saveNamedDisplayStateOnDoc(currentDoc(stack), 'Default Look');
  stack = pushSnapshot(stack, saved1.doc, 'Save display state');
  assert.equal(listDocumentDisplayStates(currentDoc(stack)).states.length, 1);
  assert.equal(listDocumentDisplayStates(currentDoc(stack)).activeId, saved1.state.id);

  // Hide body and save second state
  const hiddenDoc: StudioDoc = {
    ...currentDoc(stack),
    bodies: { b0: { color: '#3b82f6', hidden: true, opacity: 0.4 } },
  };
  const saved2 = saveNamedDisplayStateOnDoc(hiddenDoc, 'Ghost Inspection');
  stack = pushSnapshot(stack, saved2.doc, 'Save ghost state');
  assert.equal(listDocumentDisplayStates(currentDoc(stack)).states.length, 2);

  // Switch back to Default Look
  const switched = activateNamedDisplayStateOnDoc(currentDoc(stack), saved1.state.id);
  stack = pushSnapshot(stack, switched.doc, 'Switch display state');
  assert.equal(currentDoc(stack).activeDisplayStateId, saved1.state.id);
  assert.equal(currentDoc(stack).bodies?.b0?.hidden, false);
  assert.equal(currentDoc(stack).bodies?.b0?.opacity, 1);

  // #381: Switching to a state without color/opacity overrides resets prior body overrides
  // AND restores hidden instances even when target occurrences is empty, and null clears back to default.
  const styledAsm: StudioDoc = {
    ...starterDoc(),
    bodies: { b0: { name: 'Main Body', color: '#ff3366', opacity: 0.35, hidden: true } },
    instances: [
      { id: 'inst1', name: 'Cover', doc: starterDoc(), position: [0, 0, 0], rotation: [0, 0, 0], hidden: true },
    ],
    displayStates: [
      { id: 'clean-state', name: 'Clean State', bodies: { b0: { hidden: false } } },
      { id: 'empty-state', name: 'Empty State' },
    ],
    activeDisplayStateId: 'styled',
  };
  const toClean = activateNamedDisplayStateOnDoc(styledAsm, 'clean-state');
  assert.equal(toClean.doc.bodies?.b0?.name, 'Main Body', 'preserves non-display-state body metadata');
  assert.equal(toClean.doc.bodies?.b0?.hidden, false, 'restores body visibility');
  assert.equal(toClean.doc.bodies?.b0?.color, undefined, 'clears stale color override');
  assert.equal(toClean.doc.bodies?.b0?.opacity, undefined, 'clears stale opacity override');
  assert.equal(Boolean(toClean.doc.instances?.[0]?.hidden), false, 'restores hidden instance when occurrences is empty');

  const toEmpty = activateNamedDisplayStateOnDoc(styledAsm, 'empty-state');
  assert.equal(Boolean(toEmpty.doc.bodies?.b0?.hidden), false, 'empty state restores hidden body');
  assert.equal(toEmpty.doc.bodies?.b0?.color, undefined, 'empty state clears stale color');
  assert.equal(Boolean(toEmpty.doc.instances?.[0]?.hidden), false, 'empty state restores hidden instance');

  const clearedDefault = activateNamedDisplayStateOnDoc(styledAsm, null);
  assert.equal(clearedDefault.doc.activeDisplayStateId, undefined, 'null clears activeDisplayStateId');
  assert.equal(Boolean(clearedDefault.doc.bodies?.b0?.hidden), false, 'null restores body visibility');
  assert.equal(clearedDefault.doc.bodies?.b0?.color, undefined, 'null clears stale body color');
  assert.equal(clearedDefault.doc.bodies?.b0?.opacity, undefined, 'null clears stale body opacity');
  assert.equal(Boolean(clearedDefault.doc.instances?.[0]?.hidden), false, 'null restores hidden instance');

  // Undo restores Ghost Inspection state cleanly
  stack = undoStack(stack);
  assert.equal(currentDoc(stack).activeDisplayStateId, saved2.state.id);
  assert.equal(currentDoc(stack).bodies?.b0?.hidden, true);

  // Redo reapplies Default Look
  stack = redoStack(stack);
  assert.equal(currentDoc(stack).activeDisplayStateId, saved1.state.id);

  // Delete removes state cleanly
  const afterDelete = removeNamedDisplayStateOnDoc(currentDoc(stack), saved1.state.id);
  assert.equal(listDocumentDisplayStates(afterDelete).states.length, 1);
  assert.equal(afterDelete.activeDisplayStateId, undefined);
});

test('v0.5.24 #3862: Assembly Contact Sets toggle, scope switch, pair add/remove, Undo/Redo & KO toolbar chip', () => {
  const part = starterDoc();
  const asmDoc: StudioDoc = {
    ...emptyDoc(),
    instances: [
      { id: 'p1', name: 'Housing', doc: part, position: [0, 0, 0], rotation: [0, 0, 0] },
      { id: 'p2', name: 'Cover', doc: part, position: [40, 0, 0], rotation: [0, 0, 0] },
      { id: 'p3', name: 'Bracket', doc: part, position: [80, 0, 0], rotation: [0, 0, 0] },
    ],
  };

  let stack = createCommandStack(asmDoc);
  assert.equal(getDocumentContactSetsSummary(currentDoc(stack)).enabled, false);

  const enabled = toggleDocumentContactSets(currentDoc(stack), true, { allComponents: true, clearanceMm: 0.5 });
  stack = pushSnapshot(stack, enabled.doc, 'Enable contact sets');
  assert.equal(getDocumentContactSetsSummary(currentDoc(stack)).enabled, true);
  assert.equal(getDocumentContactSetsSummary(currentDoc(stack)).resolvedPairs.length, 3);

  // Switch to selected pairs and add one pair
  const scoped = setDocumentContactAllComponents(currentDoc(stack), false);
  const paired = addDocumentContactPair(scoped.doc, 'p1', 'p2');
  assert.equal(paired.ok, true);
  if (paired.ok) {
    stack = pushSnapshot(stack, paired.doc, 'Select contact pair');
    assert.equal(getDocumentContactSetsSummary(currentDoc(stack)).resolvedPairs.length, 1);
    const removed = removeDocumentContactPair(currentDoc(stack), 'p2', 'p1');
    assert.equal(removed.ok, true);
    if (removed.ok) {
      assert.equal(removed.summary.resolvedPairs.length, 0);
    }
  }

  // Undo restores all-components 3 active pairs
  stack = undoStack(stack);
  assert.equal(getDocumentContactSetsSummary(currentDoc(stack)).allComponents, true);
  assert.equal(getDocumentContactSetsSummary(currentDoc(stack)).resolvedPairs.length, 3);

  // KO render of ContactStopToolbarChip with assembly doc
  const html = withLocale('ko', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(ContactStopToolbarChip, {
          controller: {
            enabled: true,
            clearanceMm: 0.5,
            feedback: null,
            toggle: () => {},
            setEnabled: () => {},
            setClearanceMm: () => {},
            setFeedback: () => {},
          },
          doc: currentDoc(stack),
          onCommitDoc: () => {},
        }),
      ),
    ),
  );
  assert.ok(html.includes('data-assembly-contact-sets="true"'));
  assert.ok(html.includes('접촉 세트 비활성화'));
  assert.ok(html.includes('모든 컴포넌트'));
  assert.ok(html.includes('활성 접촉 쌍 3개'));
});

test('v0.5.24 #3869: Trusted Geometry Cache mode persistence, encode modes & ExportMenu KO render', () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  };

  assert.equal(readCacheSaveMode(mockStorage), 'embedded');
  assert.equal(writeCacheSaveMode('store', mockStorage), true);
  assert.equal(readCacheSaveMode(mockStorage), 'store');
  assert.equal(writeCacheSaveMode('none', mockStorage), true);
  assert.equal(readCacheSaveMode(mockStorage), 'none');

  const doc = starterDoc();
  const evalRes = evaluateDoc(doc);
  assert.equal(evalRes.ok, true);
  const cachedBodies = evalRes.ok ? evalRes.bodies : [];

  const noneBytes = encodeDocumentWithStudioCache(doc, { mode: 'none', cachedBodies });
  assert.equal(noneBytes[0], 0x7b, 'none mode emits clean plain JSON .bcad');

  // #382: mode === 'store' forwards cachedBodies + writes content-addressed bodies & display meshes to cacheStore
  const isolatedStore = new MemoryTrustedCacheStore();
  let capturedMeshKey: string | null = null;
  const origPutDisplayMesh = isolatedStore.putDisplayMesh.bind(isolatedStore);
  isolatedStore.putDisplayMesh = (key: string, bytes: Uint8Array) => {
    capturedMeshKey = key;
    origPutDisplayMesh(key, bytes);
  };
  const storeBytes = encodeDocumentWithStudioCache(doc, { mode: 'store', cachedBodies, cacheStore: isolatedStore });
  assert.equal(storeBytes[0], 0x7b, 'store mode keeps .bcad pure reproducible JSON');
  assert.ok(isolatedStore.stats().manifestCount >= 1, 'store mode persists trusted cache manifest');
  assert.ok(isolatedStore.stats().bodyCount >= 1, 'store mode persists content-addressed B-Rep bodies');
  assert.ok(capturedMeshKey !== null && isolatedStore.getDisplayMesh(capturedMeshKey) !== null, 'store mode forwards cachedBodies display mesh to cacheStore');

  const memStore = getSessionTrustedCacheStore();
  assert.ok(memStore instanceof MemoryTrustedCacheStore);

  const embeddedBytes = encodeDocumentWithStudioCache(doc, { mode: 'embedded', cachedBodies });
  assert.ok(embeddedBytes.byteLength > noneBytes.byteLength, 'embedded mode includes binary trusted cache chunks');

  const html = withLocale('ko', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(ExportMenu, {
          defaultOpen: true,
          exchange: {
            stl: () => {},
            threeMf: () => {},
            step: () => {},
          },
        }),
      ),
    ),
  );
  assert.ok(html.includes('data-trusted-cache-section="true"'));
  assert.ok(html.includes('신뢰 지오메트리 캐시'));
  assert.ok(html.includes('파일 내장'));
  assert.ok(html.includes('로컬 저장소'));
  assert.ok(html.includes('사용 안 함'));
});

test('v0.5.24 #384: store-mode save -> reopen hits getSessionTrustedCacheStore() with cachedBodies', async () => {
  const doc = starterDoc();
  const evalRes = evaluateDoc(doc);
  assert.equal(evalRes.ok, true);
  const cachedBodies = evalRes.ok ? evalRes.bodies : [];
  assert.ok(cachedBodies.length >= 1);

  const sessionStore = getSessionTrustedCacheStore();
  const savedBytes = encodeDocumentWithStudioCache(doc, {
    mode: 'store',
    cachedBodies,
    cacheStore: sessionStore,
  });
  assert.equal(savedBytes[0], 0x7b, 'store mode produces pure JSON .bcad');

  const reopened = await readDocumentFileWithSessionCache(savedBytes, sessionStore);
  assert.equal('error' in reopened, false);
  if (!('error' in reopened)) {
    assert.equal(reopened.cacheSource, 'store', 'reopening store-saved .bcad hits local session cacheStore');
    assert.ok(Array.isArray(reopened.cachedBodies) && reopened.cachedBodies.length === cachedBodies.length, 'hydrated cachedBodies restored from store');
  }

  // Reopening with an empty unrelated store cleanly falls back to cacheSource: 'none' without throwing
  const cold = await readDocumentFileWithSessionCache(savedBytes, new MemoryTrustedCacheStore());
  assert.equal('error' in cold, false);
  if (!('error' in cold)) {
    assert.equal(cold.cacheSource, 'none');
  }
});

test('v0.5.24 #385: keepHorizonLevel clamps camera roll & live 6-DoF controller drives camera via OpenAxis/WebHID and disposes cleanly', async () => {
  // 1. keepHorizonLevel + levelHorizon keeps roll at 0 even in Free Orbit
  const cam = new OrbitCamera();
  cam.freeOrbit = true;
  cam.rotateRoll(0.6, { freeOrbit: true, lock: { yaw: false, pitch: false, roll: false } });
  assert.ok(Math.abs(cam.basis().right[2]) > 0.05, 'unlocked roll tilts horizon');
  cam.levelHorizon();
  assert.ok(Math.abs(cam.basis().right[2]) < 1e-5, 'levelHorizon restores world-Z horizontal right vector');
  cam.orbit(45, 30, { freeOrbit: true, lock: { yaw: false, pitch: false, roll: true } });
  assert.ok(Math.abs(cam.basis().right[2]) < 1e-5, 'orbit with keepHorizonLevel keeps right.z == 0');

  // 2. Live 6-DoF controller connects OpenAxis + WebHID, drives camera, respects keepHorizonLevel/deadzone/sketchMode, and disposes cleanly
  const wsListeners = new Map<string, Set<(ev: unknown) => void>>();
  let wsClosed = false;
  let connectedUrl: string | null = null;
  const mockWs: WebSocketLike = {
    addEventListener(type, fn) {
      if (!wsListeners.has(type)) wsListeners.set(type, new Set());
      wsListeners.get(type)!.add(fn);
    },
    removeEventListener(type, fn) {
      wsListeners.get(type)?.delete(fn);
    },
    close() {
      wsClosed = true;
    },
  };
  const emitWs = (type: string, ev: unknown) => {
    for (const fn of wsListeners.get(type) ?? []) fn(ev);
  };

  let hidClosed = false;
  let hidInputListener: ((ev: WebHidInputReportEventLike) => void) | null = null;
  const mockHidDev: WebHidDeviceLike = {
    vendorId: 0x256f,
    productId: 0xc635,
    productName: 'Multi-Axis Test Controller',
    opened: false,
    async open() { (this as { opened: boolean }).opened = true; },
    async close() { (this as { opened: boolean }).opened = false; hidClosed = true; },
    addEventListener(_t, fn) { hidInputListener = fn; },
    removeEventListener() { hidInputListener = null; },
  };

  const sixCam = new OrbitCamera();
  let moveCount = 0;
  let sketchMode = false;
  let focused = true;

  const ctrl = createStudioSixDofController({
    host: {
      getCamera: () => sixCam,
      getViewportHeight: () => 800,
      pickCenterSurfaceDistance: () => 50,
      isSketchMode: () => sketchMode,
      isWindowFocused: () => focused,
      onCameraMoved: () => { moveCount += 1; },
    },
    config: {
      sixDof: {
        ...DEFAULT_SIX_DOF_PREFERENCES,
        enabled: true,
        transport: 'auto',
        openAxisUrl: 'ws://127.0.0.1:8181',
        deadzone: 0.1,
      },
      keepHorizonLevel: true,
      stopZoomAtModel: true,
      freeOrbit: true,
      viewAngleLock: { yaw: false, pitch: false, roll: false },
    },
    hid: {
      async getDevices() { return [mockHidDev]; },
    },
    createWebSocket: url => {
      connectedUrl = url;
      return mockWs;
    },
  });

  // Flush microtasks for hid.getDevices()
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(connectedUrl, 'ws://127.0.0.1:8181', 'connects to configured OpenAxis URL');
  emitWs('open', {});
  assert.equal(ctrl.getStatus().connectionState, 'connected');
  assert.equal(ctrl.getStatus().deviceCount, 2, 'tracks both WebHID and OpenAxis');

  // Deadzone suppresses tiny noise
  emitWs('message', { data: JSON.stringify({ tx: 0.05, ty: 0, tz: 0, rx: 0, ry: 0, rz: 0 }) });
  assert.equal(moveCount, 0, 'sub-deadzone OpenAxis frame ignored');

  // OpenAxis motion moves camera AND keepHorizonLevel blocks roll
  const distBefore = sixCam.distance;
  emitWs('message', { data: JSON.stringify({ tx: 0.5, ty: 0.2, tz: 0.6, rx: 0.4, ry: 0.5, rz: 0.9 }) });
  assert.equal(moveCount, 1);
  assert.ok(sixCam.distance < distBefore, 'positive tz zooms in');
  assert.ok(Math.abs(sixCam.basis().right[2]) < 1e-5, 'keepHorizonLevel blocks 6-DoF roll');

  // WebHID combined 12-byte report drives camera too
  assert.ok(hidInputListener !== null, 'WebHID inputreport listener attached');
  const buf = new ArrayBuffer(12);
  const view = new DataView(buf);
  view.setInt16(0, 200, true); // tx
  view.setInt16(8, 180, true); // ry
  hidInputListener!({ device: mockHidDev, reportId: 1, data: view });
  assert.equal(moveCount, 2);

  // Unfocused window drops input
  focused = false;
  assert.equal(ctrl.applyRawMotion({ tx: 300, ry: 200 }), false);
  focused = true;

  // Sketch mode blocks rotation while allowing pan
  sketchMode = true;
  const yawBeforeSketch = sixCam.yaw;
  ctrl.applyRawMotion({ ry: 250 });
  assert.equal(sixCam.yaw, yawBeforeSketch, '2D sketch mode blocks 6-DoF rotation');
  sketchMode = false;

  // Dispose closes WebSocket & WebHID device cleanly
  await ctrl.dispose();
  assert.equal(wsClosed, true, 'dispose closes OpenAxis WebSocket');
  assert.equal(hidClosed, true, 'dispose closes WebHID device');
  assert.equal(ctrl.getStatus().active, false);

  // #387: OpenAxis-only error followed immediately by close preserves 'error' state instead of resetting to 'idle'
  const errListeners = new Map<string, Set<(ev: unknown) => void>>();
  const errWs: WebSocketLike = {
    addEventListener(type, fn) {
      if (!errListeners.has(type)) errListeners.set(type, new Set());
      errListeners.get(type)!.add(fn);
    },
    removeEventListener(type, fn) { errListeners.get(type)?.delete(fn); },
    close() {},
  };
  const errCtrl = createStudioSixDofController({
    host: {
      getCamera: () => sixCam,
      getViewportHeight: () => 800,
      pickCenterSurfaceDistance: () => 50,
      isSketchMode: () => false,
      isWindowFocused: () => true,
      onCameraMoved: () => {},
    },
    config: {
      sixDof: { ...DEFAULT_SIX_DOF_PREFERENCES, enabled: true, transport: 'openaxis', openAxisUrl: 'ws://127.0.0.1:8181' },
      keepHorizonLevel: true,
      stopZoomAtModel: true,
      freeOrbit: true,
      viewAngleLock: { yaw: false, pitch: false, roll: false },
    },
    createWebSocket: () => errWs,
  });
  for (const fn of errListeners.get('error') ?? []) fn({});
  assert.equal(errCtrl.getStatus().connectionState, 'error');
  for (const fn of errListeners.get('close') ?? []) fn({});
  assert.equal(errCtrl.getStatus().connectionState, 'error', '#387: onClose after onError preserves error status');
  await errCtrl.dispose();
});

test('Step A (#391, #394, #1421, #1433): active Display State delete cleanup, Contact Sets pair UI, ribbon order, offset-plane sketch sync', async () => {
  const { DESIGN_RIBBON_DOMAINS } = await import('../src/app/designRibbonDomains');
  const { freeSketchProfile } = await import('../src/app/freeSketchProfile');

  // #1421: Core geometry paradigms first (solid, surface, mesh, subd), then specialized domains
  assert.deepEqual(
    DESIGN_RIBBON_DOMAINS.map(d => d.id),
    ['solid', 'surface', 'mesh', 'subd', 'sheet', 'plastic', 'frames', 'parts'],
  );

  // #391: Deleting an ACTIVE Display State clears body & instance overrides cleanly
  const part = starterDoc();
  const withInst: StudioDoc = {
    ...part,
    bodies: { 'n1.solid': { name: 'Housing', hidden: true, color: '#ff0000', opacity: 0.35 } },
    instances: [{ id: 'occ-1', name: 'A', doc: part, at: [0, 0, 0], hidden: true } as unknown as NonNullable<StudioDoc['instances']>[number]],
  };
  const saved = saveNamedDisplayStateOnDoc(withInst, 'Hidden State');
  assert.equal(saved.doc.activeDisplayStateId, saved.state.id);
  const afterDelete = removeNamedDisplayStateOnDoc(saved.doc, saved.state.id);
  assert.equal(afterDelete.activeDisplayStateId, undefined);
  assert.equal(afterDelete.bodies?.['n1.solid']?.hidden, undefined, '#391: active delete clears body hidden');
  assert.equal(afterDelete.bodies?.['n1.solid']?.color, undefined, '#391: active delete clears body color');
  assert.equal(afterDelete.bodies?.['n1.solid']?.opacity, undefined, '#391: active delete clears body opacity');
  assert.equal(afterDelete.bodies?.['n1.solid']?.name, 'Housing', '#391: preserves non-display-state body name');
  assert.equal(afterDelete.instances?.[0]?.hidden, undefined, '#391: active delete clears instance hidden');

  // #394: Selected pairs mode renders pair add/remove controls and commits clearance sync
  const twoInstDoc: StudioDoc = {
    ...part,
    instances: [
      { id: 'occ-a', name: 'Bracket', doc: part, at: [0, 0, 0] } as unknown as NonNullable<StudioDoc['instances']>[number],
      { id: 'occ-b', name: 'Pin', doc: part, at: [40, 0, 0] } as unknown as NonNullable<StudioDoc['instances']>[number],
    ],
  };
  const enabled = toggleDocumentContactSets(twoInstDoc, true, { allComponents: false, clearanceMm: 1.5 });
  const paired = addDocumentContactPair(enabled.doc, 'occ-a', 'occ-b');
  assert.equal(paired.ok, true);
  if (paired.ok) {
    const html = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(ContactStopToolbarChip, {
          controller: {
            enabled: true,
            clearanceMm: 1.5,
            feedback: null,
            toggle: () => {},
            setEnabled: () => {},
            setClearanceMm: () => {},
            setFeedback: () => {},
          },
          doc: paired.doc,
          onCommitDoc: () => {},
        }),
      ),
    );
    assert.ok(html.includes('data-contact-sets-pair-editor="true"'), '#394: Selected pairs editor rendered');
    assert.ok(html.includes('data-contact-pair-add="true"'), '#394: Add pair button rendered');
    assert.ok(html.includes('data-contact-pair-remove="occ-a:occ-b"'), '#394: Remove pair button rendered');
  }

  // #1433: Sketch with planeRef pointing to Offset Plane Z=40 renders finished profile rings at Z=40!
  const offsetDoc: StudioDoc = {
    ...emptyDoc(),
    nodes: [
      {
        kind: 'offset-plane',
        source: { kind: 'plane', plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] } },
        offset: 40,
      } as unknown as StudioDoc['nodes'][number],
      { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 20], planeRef: 0 } as unknown as StudioDoc['nodes'][number],
    ],
  };
  const prof = freeSketchProfile(offsetDoc, 1);
  assert.ok(prof.rings.length > 0, '#1433: offset-plane sketch produces 3D profile rings');
  const firstZ = prof.rings[0][0][2];
  assert.ok(Math.abs(firstZ - 40) < 1e-6, `#1433: offset-plane sketch rings sit at Z=40 (got ${firstZ})`);
});
