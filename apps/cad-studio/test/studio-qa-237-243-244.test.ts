/**
 * Regression tests for Studio QA Issues #237, #243, and #244:
 * - #237: OpfsBinaryGeometryCache bounded LRU L1 memory cap, memoized OPFS dir handle, & leak-free clear()
 * - #243: 100% EN/KO i18n coverage across ViewDisplayControls, StudioTopBar, CanvasVectorNetworkOverlay, & Quick Extrude errors
 * - #244: 1024x768 desktop left-panel resize clamp with open AI Copilot & clamped Right Dock drag persistence
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { emptyDoc } from '@barocss/cad-model/doc';
import { xyPlane, type SketchState } from '@barocss/cad-model/sketch';
import {
  OpfsBinaryGeometryCache,
  computeGeometryCacheKey,
} from '../src/files/opfsBinaryGeometryCache';
import {
  DOCK_MAX,
  DOCK_MIN,
  DOCK_STAGE_MIN,
  LEFT_PANEL_MAX,
  LEFT_PANEL_MIN,
  computeEffectiveDockWidth,
  computeEffectiveLeftPanelWidth,
  computeMaxDockWidth,
  computeMaxLeftPanelWidth,
} from '../src/layout/useLayout';
import { buildInSketchExtrudeDoc } from '../src/sketch/sketchRegionShade';
import { findMissingI18nKeys, t as translate, type StudioI18nKey } from '../src/i18n/studioI18n';

const STUDIO_SRC = path.resolve(import.meta.dirname, '../src');

interface MockOpfsEnv {
  readonly files: Map<string, Uint8Array>;
  readonly counters: { getDirectory: number; getDirectoryHandle: number; rootRemoveDir: number; dirRemoveEntry: number };
  restore(): void;
}

function installMockOpfs(opts?: {
  readonly seedFiles?: Record<string, Uint8Array>;
  readonly rejectRecursiveRootRemove?: boolean;
}): MockOpfsEnv {
  const files = new Map<string, Uint8Array>(Object.entries(opts?.seedFiles ?? {}));
  const counters = { getDirectory: 0, getDirectoryHandle: 0, rootRemoveDir: 0, dirRemoveEntry: 0 };

  const dirHandle = {
    async getDirectoryHandle() {
      return dirHandle;
    },
    async getFileHandle(name: string, options?: { create?: boolean }) {
      if (!options?.create && !files.has(name)) {
        throw new Error(`NotFoundError: ${name}`);
      }
      return {
        async createWritable() {
          let buf = new Uint8Array(0);
          return {
            async write(data: Uint8Array) {
              buf = new Uint8Array(data);
            },
            async close() {
              files.set(name, buf);
            },
          };
        },
        async getFile() {
          const data = files.get(name);
          if (!data) throw new Error(`NotFoundError: ${name}`);
          return {
            async arrayBuffer() {
              return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
            },
          };
        },
      };
    },
    async removeEntry(name: string) {
      counters.dirRemoveEntry += 1;
      files.delete(name);
    },
    async *keys() {
      for (const k of [...files.keys()]) yield k;
    },
  };

  const rootHandle = {
    async getDirectoryHandle() {
      counters.getDirectoryHandle += 1;
      return dirHandle;
    },
    async removeEntry(_name: string, options?: { recursive?: boolean }) {
      if (opts?.rejectRecursiveRootRemove || !options?.recursive) {
        throw new Error('NotSupportedError');
      }
      counters.rootRemoveDir += 1;
      files.clear();
    },
  };

  const navDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      storage: {
        async getDirectory() {
          counters.getDirectory += 1;
          return rootHandle;
        },
      },
    },
  });

  return {
    files,
    counters,
    restore() {
      if (navDesc) Object.defineProperty(globalThis, 'navigator', navDesc);
      else Reflect.deleteProperty(globalThis, 'navigator');
    },
  };
}

test('#237 OpfsBinaryGeometryCache: bounded LRU L1 cap, memoized OPFS handle, and leak-free clear()', async () => {
  const mock = installMockOpfs({
    seedFiles: {
      'stale-previous-session-1.bcadbin': new Uint8Array([1, 2, 3]),
      'stale-previous-session-2.bcadbin': new Uint8Array([4, 5, 6]),
    },
  });
  try {
    // Allow at most 2 entries / 260 bytes in L1 memory while OPFS retains all entries
    const cache = new OpfsBinaryGeometryCache({ maxMemoryBytes: 260, maxEntries: 2 });
    const k1 = computeGeometryCacheKey('part-1', 'h1');
    const k2 = computeGeometryCacheKey('part-2', 'h2');
    const k3 = computeGeometryCacheKey('part-3', 'h3');
    const p1 = new Uint8Array(100).fill(11);
    const p2 = new Uint8Array(100).fill(22);
    const p3 = new Uint8Array(100).fill(33);

    await cache.put(k1, p1);
    await cache.put(k2, p2);
    // Touch k1 so k2 becomes LRU
    const hit1 = await cache.get(k1);
    assert.ok(hit1 && hit1[0] === 11);

    // Putting k3 must evict LRU (k2) from heap L1, keeping k1 & k3 in memory while OPFS keeps all 3
    await cache.put(k3, p3);
    const statsAfterPut = cache.getStats();
    assert.equal(statsAfterPut.backend, 'opfs');
    assert.equal(statsAfterPut.entryCount, 2);
    assert.ok(statsAfterPut.totalBytes <= 260);
    assert.ok(statsAfterPut.evictions >= 1);

    // k2 is still persisted in OPFS and reloads cleanly without inflating L1 past 2 entries
    assert.equal(await cache.has(k2), true);
    const restored2 = await cache.get(k2);
    assert.ok(restored2 && restored2[0] === 22);
    assert.equal(cache.getStats().entryCount, 2);

    // Oversized entry (> maxMemoryBytes) persists to OPFS without bloating L1 memoryStore
    const kBig = computeGeometryCacheKey('part-big', 'hbig');
    const pBig = new Uint8Array(512).fill(77);
    await cache.put(kBig, pBig);
    assert.ok(cache.getStats().totalBytes <= 260);
    const restoredBig = await cache.get(kBig);
    assert.ok(restoredBig && restoredBig.byteLength === 512 && restoredBig[0] === 77);
    assert.ok(cache.getStats().totalBytes <= 260);

    // Directory handle resolution must be memoized (resolved once across all put/get/has operations)
    assert.equal(mock.counters.getDirectory, 1, 'navigator.storage.getDirectory should be memoized');
    assert.equal(mock.counters.getDirectoryHandle, 1, 'getDirectoryHandle should be memoized');

    // clear() must remove BOTH current-session AND previous-session OPFS files
    assert.equal(mock.files.has('stale-previous-session-1.bcadbin'), true);
    assert.equal(mock.files.has('stale-previous-session-2.bcadbin'), true);
    await cache.clear();
    assert.equal(mock.files.size, 0, 'clear() must leave 0 leaked files in OPFS');
    assert.equal(cache.getStats().entryCount, 0);
    assert.equal(cache.getStats().totalBytes, 0);
  } finally {
    mock.restore();
  }

  // Also verify clear() fallback via dir.keys() when recursive root removal is unsupported
  const mockFallback = installMockOpfs({
    seedFiles: {
      'legacy-orphan-a.bcadbin': new Uint8Array([9, 9]),
      'legacy-orphan-b.bcadbin': new Uint8Array([8, 8]),
    },
    rejectRecursiveRootRemove: true,
  });
  try {
    const cache = new OpfsBinaryGeometryCache();
    await cache.clear();
    assert.equal(mockFallback.files.size, 0, 'keys() fallback must clear all previous-session OPFS entries');
    assert.equal(mockFallback.counters.dirRemoveEntry, 2);
  } finally {
    mockFallback.restore();
  }
});

test('#243 Desktop EN/KO i18n: zero hardcoded English in viewport tooltips, DOF popover, vertex-delete toast, & Quick Extrude errors', () => {
  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `EN/KO i18n parity failed: ${JSON.stringify(parity)}`);

  const requiredKeys: readonly StudioI18nKey[] = [
    'viewport.previewsGroup',
    'viewport.displaySections',
    'viewport.normalToSketch',
    'viewport.lookAtAndFitSketch',
    'viewport.lookAtAndFitSketchTip',
    'viewport.frameAllTip',
    'viewport.sectionView',
    'viewport.sectionViewDesc',
    'viewport.aoTip',
    'viewport.aoRequiresShaded',
    'viewport.toggleThemeTip',
    'viewport.toggleThemeAria',
    'viewport.selectionFilter',
    'viewport.selectionFilterDesc',
    'viewport.selectMenu',
    'viewport.selectMenuDesc',
    'viewport.snapInspectAria',
    'viewport.snapInspect',
    'viewport.snapInspectDesc',
    'topbar.lookAtTip',
    'sketch.dof.closeSolverStatus',
    'sketch.dof.activeEntitiesLabel',
    'sketch.extrudePreview.operationGroup',
    'sketch.extrudePreview.finishAndExtrudeTip',
    'sketch.extrudePreview.errorInvalidDepth',
    'sketch.extrudePreview.errorNoClosedRegion',
    'sketch.extrudePreview.errorResolveProfile',
    'sketch.extrudePreview.errorCommandUnavailable',
    'sketch.topology.vertexDeleted',
    'sketch.topology.edgeDeleted',
    'sketch.topology.rawCutSegment',
    'sketch.topology.mergedRegionPreserved',
    'sketch.topology.mergedSeamVertex',
    'sketch.topology.remainingPathPreservedHint',
  ];

  const hangulRe = /[\uAC00-\uD7A3]/;
  for (const key of requiredKeys) {
    const en = translate('en', key, { count: 2, key: 'N' });
    const ko = translate('ko', key, { count: 2, key: 'N' });
    assert.notEqual(en, key, `Missing EN translation for ${key}`);
    assert.notEqual(ko, key, `Missing KO translation for ${key}`);
    assert.ok(hangulRe.test(ko), `Expected Korean text for ${key}, got "${ko}"`);
  }

  // Verify buildInSketchExtrudeDoc returns structured i18n errorKey for both invalid depth and missing closed region
  const emptySketch: SketchState = {
    plane: xyPlane,
    shape: { kind: 'rectangle', a: [0, 0], b: [0, 0] },
    done: [],
    drawing: false,
    tool: 'select',
  };
  const badDepth = buildInSketchExtrudeDoc(emptyDoc(), [], emptySketch, { depthMm: 0, op: 'new', symmetric: false });
  assert.equal(badDepth.ok, false);
  if (!badDepth.ok) {
    assert.equal(badDepth.errorKey, 'sketch.extrudePreview.errorInvalidDepth');
    assert.ok(hangulRe.test(translate('ko', badDepth.errorKey!)));
  }

  const noRegion = buildInSketchExtrudeDoc(emptyDoc(), [], emptySketch, { depthMm: 10, op: 'new', symmetric: false });
  assert.equal(noRegion.ok, false);
  if (!noRegion.ok) {
    assert.equal(noRegion.errorKey, 'sketch.extrudePreview.errorNoClosedRegion');
    assert.ok(hangulRe.test(translate('ko', noRegion.errorKey!)));
  }

  // Verify none of the hardcoded English strings from #243 remain in UI source files
  const viewDisplaySrc = readFileSync(path.join(STUDIO_SRC, 'ui/ViewDisplayControls.tsx'), 'utf8');
  const topBarSrc = readFileSync(path.join(STUDIO_SRC, 'ui/StudioTopBar.tsx'), 'utf8');
  const overlaySrc = readFileSync(path.join(STUDIO_SRC, 'ui/CanvasVectorNetworkOverlay.tsx'), 'utf8');

  assert.equal(viewDisplaySrc.includes('aria-label="Previews"'), false);
  assert.equal(viewDisplaySrc.includes('aria-label="Display sections"'), false);
  assert.equal(viewDisplaySrc.includes('title="Normal to sketch"'), false);
  assert.equal(viewDisplaySrc.includes('title="Look at & fit sketch plane (N)"'), false);
  assert.equal(viewDisplaySrc.includes("'Ambient occlusion'"), false);
  assert.equal(viewDisplaySrc.includes("'Requires shaded view'"), false);
  assert.equal(viewDisplaySrc.includes('data-tip="Selection filter"'), false);
  assert.equal(topBarSrc.includes('aria-label="Close solver status"'), false);
  assert.equal(topBarSrc.includes('Active entities:'), false);
  assert.equal(topBarSrc.includes('Finish sketch and immediately extrude the closed profile (E)'), false);
  assert.equal(overlaySrc.includes('Remaining path preserved'), false);
  assert.equal(overlaySrc.includes('aria-label="Operation"'), false);
});

test('#244 1024x768 layout safety: left panel clamp accounts for AI Copilot width and Dock clamps drag before persisting', () => {
  // Exact #244 reproduction: 1024x768 with AI Copilot open (360px) + left panel dragged to 440px
  const leftAt1024WithChat = computeEffectiveLeftPanelWidth({
    desiredWidth: LEFT_PANEL_MAX,
    windowWidth: 1024,
    chatShownWidth: 360,
  });
  assert.equal(leftAt1024WithChat, 344);
  assert.ok(
    1024 - 360 - leftAt1024WithChat >= DOCK_STAGE_MIN,
    `Expected central 3D viewport >= ${DOCK_STAGE_MIN}px, got ${1024 - 360 - leftAt1024WithChat}px`,
  );

  // When AI Copilot is closed at 1024px, left panel still respects LEFT_PANEL_MAX (440px) with >= 320px stage
  assert.equal(
    computeEffectiveLeftPanelWidth({ desiredWidth: 440, windowWidth: 1024, chatShownWidth: 0 }),
    440,
  );

  // Exhaustive desktop matrix: central viewport stays >= DOCK_STAGE_MIN whenever physically possible
  for (const windowWidth of [1024, 1280, 1440, 1920]) {
    for (const chatShownWidth of [0, 360, 480]) {
      const maxLeft = computeMaxLeftPanelWidth({ windowWidth, chatShownWidth });
      for (const desiredLeft of [200, 260, 340, 440]) {
        const effLeft = computeEffectiveLeftPanelWidth({ desiredWidth: desiredLeft, windowWidth, chatShownWidth });
        assert.ok(effLeft >= LEFT_PANEL_MIN && effLeft <= maxLeft);
        if (LEFT_PANEL_MIN + chatShownWidth + DOCK_STAGE_MIN <= windowWidth) {
          assert.ok(
            effLeft + chatShownWidth + DOCK_STAGE_MIN <= windowWidth,
            `Left panel squeezed stage below ${DOCK_STAGE_MIN}px at w=${windowWidth}, chat=${chatShownWidth}, left=${effLeft}`,
          );
        }
      }

      // Dock maxAllowedWidth prevents storing unclamped 760px in sheet/docked narrow views
      const maxDockSheet = computeMaxDockWidth({
        windowWidth,
        leftPanelShownWidth: maxLeft,
        chatShownWidth,
        docked: false,
      });
      assert.ok(maxDockSheet >= DOCK_MIN && maxDockSheet <= DOCK_MAX);
      assert.ok(maxDockSheet + chatShownWidth <= windowWidth);
      assert.equal(
        computeEffectiveDockWidth({
          desiredWidth: DOCK_MAX,
          windowWidth,
          leftPanelShownWidth: maxLeft,
          chatShownWidth,
          docked: false,
        }),
        maxDockSheet,
      );
    }
  }

  // At 1024px with AI Copilot (360px) open in sheet mode, maxAllowedDockWidth is 648px (NOT 760px!)
  const maxDock1024Sheet = computeMaxDockWidth({
    windowWidth: 1024,
    leftPanelShownWidth: 344,
    chatShownWidth: 360,
    docked: false,
  });
  assert.equal(maxDock1024Sheet, 648);
  assert.ok(maxDock1024Sheet < DOCK_MAX);

  // Verify Dock.tsx and LeftNavigationPanel.tsx clamp dragged widths to maxWidth before calling onWidth
  const dockSrc = readFileSync(path.join(STUDIO_SRC, 'layout/Dock.tsx'), 'utf8');
  const leftSrc = readFileSync(path.join(STUDIO_SRC, 'ui/LeftNavigationPanel.tsx'), 'utf8');
  const appSrc = readFileSync(path.join(STUDIO_SRC, 'App.tsx'), 'utf8');
  assert.match(dockSrc, /clampToAllowed\(w0 - \(m\.clientX - x0\)\)/);
  assert.match(leftSrc, /clampToAllowed\(w0 \+ \(m\.clientX - x0\)\)/);
  assert.match(appSrc, /maxWidth=\{maxAllowedDockWidth\}/);
});
