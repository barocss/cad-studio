import { readSessionControllerSource } from './helpers/readSessionControllerSource';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { commands, type Selection, type Values } from '@barocss/cad-model/app';
import { defaultRender, emptyDoc, type PartInstance, type StudioDoc } from '@barocss/cad-model/doc';
import type { Mate } from '@barocss/cad-model/assembly';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { findMissingI18nKeys, saveStudioLocale } from '../src/i18n/studioI18n';
import { createValueStore } from '../src/state/valueStore';
import { shouldAllowClampedPreviewFallback } from '../src/state/useCommandPreview';
import { resolveFeatureDiagnostic } from '../src/app/featureDiagnostic';
import { evaluateDoc } from '@barocss/cad-model/engine';
import type { Active } from '../src/app/commandState';
import {
  patchRenderPanelSession,
  patchSimulatePanelSession,
  useRenderPanelSession,
  useSimulatePanelSession,
} from '../src/app/workspacePanelSession';
import { Hud } from '../src/ui/Hud';
import { ManufactureWorkspacePanel } from '../src/ui/ManufactureWorkspacePanel';
import { ModelTools } from '../src/ui/ModelTools';
import { RenderPanel } from '../src/ui/RenderPanel';
import { SelectionInspector } from '../src/ui/SelectionInspector';

const STUDIO_ROOT = resolve(import.meta.dirname, '..');
const readSrc = (rel: string) => readFileSync(resolve(STUDIO_ROOT, rel), 'utf8');

function withLocale<T>(locale: 'en' | 'ko', fn: () => T): T {
  const store = new Map<string, string>();
  const prevWin = (globalThis as { window?: unknown }).window;
  const prevLs = (globalThis as { localStorage?: Storage }).localStorage;
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: mockStorage });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: mockStorage } });
  saveStudioLocale(locale);
  try {
    return fn();
  } finally {
    saveStudioLocale('en');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: prevLs });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: prevWin });
  }
}

const EMPTY_SEL: Selection = { faces: [], edges: [], bodies: [] };

test('Clamped Preview (#1122): Hud holds last valid 3D preview on boundary limit and enables 1-click Clamped Apply', () => {
  const filletCmd = commands.find(c => c.id === 'fillet');
  assert.ok(filletCmd, 'expected fillet command');
  const doc = emptyDoc();
  const mockBody = {
    key: 'b0',
    family: 'upright',
    ref: { node: 0, side: 'solid' },
    volume: 800,
    mesh: {
      positions: new Float32Array(0),
      normals: new Float32Array(0),
      indices: new Uint32Array(0),
      bounds: { min: [0, 0, 0], max: [10, 10, 8] },
      faces: [{ name: 'n0.top', area: 100, centroid: [5, 5, 8], normal: [0, 0, 1], planar: true }],
      edges: [{ names: ['n0.top|n0.side1'], straight: true, faces: [0], a: [0, 0, 8], b: [10, 0, 8], polyline: [[0, 0, 8], [10, 0, 8]] }],
    },
  } as never;
  const active: Active = {
    cmd: filletCmd,
    ctx: { doc, bodies: [mockBody], selection: { faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] } },
    values: { radius: 9.5, endRadius: 0, radiusControls: 'ends', section: 'circular' },
    preview: 'error',
    error: {
      title: 'Value exceeds the safe face limit',
      hint: 'Reduce the fillet radius to stay within the adjacent face.',
      detail: 'Measured: 9.5 mm Safe max: 8 mm',
      code: 'RADIUS_EXCEEDS_FACE',
    },
    clampedPreview: {
      values: { radius: 8, endRadius: 0, radiusControls: 'ends', section: 'circular' },
      key: 'radius',
      value: 8,
    },
    fillet: { type: 'edge', radiusMode: 'constant' },
  };
  const activeStore = createValueStore<Active | null>(active);

  const koHtml = withLocale('ko', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: 'ko' },
        createElement(Hud, {
          store: activeStore,
          onChange: () => {},
          onPatchValues: () => {},
          onExpressionDraft: () => {},
          onApply: () => {},
          onCancel: () => {},
          onFilletType: () => {},
          onRadiusMode: () => {},
          onHoleOptions: () => false,
          onBoxPreset: () => false,
        }),
      ),
    ),
  );
  assert.match(koHtml, /data-hud-clamped-preview="true"/);
  assert.match(koHtml, /8 mm/);
  assert.match(koHtml, /data-hud-clamped-apply="true"/);
  assert.match(koHtml, /유효값 적용 \(8 mm\)/);
  assert.doesNotMatch(koHtml, /data-hud-clamped-apply="true"[^>]*disabled/);

  const previewSrc = readSrc('src/state/useCommandPreview.ts');
  assert.match(previewSrc, /lastGoodPreviewRef/);
  assert.match(previewSrc, /setPreviewBodies\(fallback\.bodies\)/);
});

test('#996: Entering Manufacture on a 2-instance + 2-mate Assembly renders cleanly without ejecting to empty Part Studio', () => {
  const overlaysSrc = readSrc('src/app/controllers/stageOverlays/useStageDocumentTabs.ts');
  assert.match(
    overlaysSrc,
    /current\?\.kind === 'assembly'[\s\S]{0,160}workspace === 'Manufacture'/,
    'StudioStageOverlays must keep active Assembly tab when entering Manufacture/Render/Simulate',
  );
  const inspectorColSrc = readSrc('src/app/controllers/StudioInspectorColumn.tsx');
  assert.match(inspectorColSrc, /data-inspector-recovery-card="true"/);

  const instA: PartInstance = { id: 'p1', name: '베이스 브래킷', doc: emptyDoc(), grounded: true };
  const instB: PartInstance = { id: 'p2', name: '샤프트 하우징', doc: emptyDoc() };
  const mates: readonly Mate[] = [
    { id: 'm1', kind: 'coincident', a: { part: 'p1', face: 'n1.top' }, b: { part: 'p2', face: 'n1.bottom' } },
    { id: 'm2', kind: 'concentric', a: { part: 'p1', face: 'n1.hole' }, b: { part: 'p2', face: 'n1.hole' } },
  ];
  const asmDoc: StudioDoc = { ...emptyDoc(), instances: [instA, instB], mates: [...mates] };

  const koHtml = withLocale('ko', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: 'ko' },
        createElement(ManufactureWorkspacePanel, {
          tab: 'print',
          onTab: () => {},
          doc: asmDoc,
          bodies: [],
          ctx: { doc: asmDoc, bodies: [], selection: EMPTY_SEL },
          onStartCommand: () => {},
          onOpenDesign: () => {},
          onOpenAssemble: () => {},
          print: {
            options: { layer: 0, supports: true, printed: true },
            onOptions: () => {},
            onDirection: () => {},
            state: { stage: 'idle', count: 0, display: null, error: null } as never,
            reason: 'Print layers currently support root part solids. Placed assemblies are not supported.',
          },
          cam: {
            options: { step: 0, showStock: true, showToolpath: true } as never,
            onOptions: () => {},
            state: { stage: 'idle', display: null, error: null } as never,
            reason: 'Placed assemblies are not supported.',
          },
          exports: {
            threeMf: () => {},
            stl: () => {},
          },
          sheet: { openFlatPattern: () => {}, hasSheetBody: false },
          frame: { openCutList: () => {}, hasFrameBody: false },
          mould: { mapKind: null, onMapKind: () => {}, hasPull: false },
        }),
      ),
    ),
  );
  assert.match(koHtml, /data-manufacture-panel/);
  assert.match(koHtml, /data-mfg-assembly-context="true"/);
  assert.match(koHtml, /배치 부품 2개/);
  assert.match(koHtml, /data-mfg-open-design="true"/);
  assert.match(koHtml, /data-mfg-open-assemble="true"/);
});

test('#1021: Empty Assemble workspace shows Empty Assembly onboarding & CTAs instead of Empty Part Studio', () => {
  const emptyAsmDoc = emptyDoc();
  const renderInspector = (doc: StudioDoc, workspace: 'Design' | 'Assemble') =>
    withLocale('ko', () =>
      renderToStaticMarkup(
        createElement(
          StudioLocaleProvider,
          { initialLocale: 'ko' },
          createElement(
            SelectionInspector,
            {
              model: { doc, evaluated: doc, bodies: [], fresh: true, busy: false, massReady: true },
              selection: EMPTY_SEL,
              materialSettings: { material: 'al-6061', setMaterial: () => {} },
              display: { showBox: false, setShowBox: () => {}, inertiaAt: 'centre', setInertiaAt: () => {} },
              workspace,
              assemblyActions: {
                onInsertPart: () => {},
                onAddMate: () => {},
                onOpenDesign: () => {},
              },
              changes: {
                commit: () => true,
                setSelection: () => {},
                edgesToCurves: () => {},
                onStartSketch: () => {},
                loadBendTable: async () => {},
                setFlatView: () => {},
                setCutListView: () => {},
                separate: () => {},
              },
            },
            null,
          ),
        ),
      ),
    );

  const assembleEmptyHtml = renderInspector(emptyAsmDoc, 'Assemble');
  assert.match(assembleEmptyHtml, /data-empty-assembly-inspector="true"/);
  assert.match(assembleEmptyHtml, /빈 어셈블리/);
  assert.match(assembleEmptyHtml, /data-empty-assembly-insert-part="true"/);
  assert.match(assembleEmptyHtml, /부품 삽입/);
  assert.doesNotMatch(assembleEmptyHtml, /빈 파트 스튜디오/);

  const populatedAsmDoc: StudioDoc = {
    ...emptyDoc(),
    instances: [{ id: 'p1', name: '파트 A', doc: emptyDoc(), grounded: true }],
    mates: [],
  };
  const assembleOverviewHtml = renderInspector(populatedAsmDoc, 'Assemble');
  assert.match(assembleOverviewHtml, /data-assembly-overview="true"/);
  assert.match(assembleOverviewHtml, /어셈블리 개요/);
  assert.doesNotMatch(assembleOverviewHtml, /빈 파트 스튜디오/);

  const designEmptyHtml = renderInspector(emptyAsmDoc, 'Design');
  assert.match(designEmptyHtml, /data-empty-doc-inspector="true"/);
  assert.match(designEmptyHtml, /빈 파트 스튜디오/);
});

test('#1022: Workspace round-trip preserves per-kind active tab, isolates Design face selection, and persists Simulate/Render session state', () => {
  const overlaysSrc = readSrc('src/app/controllers/stageOverlays/useStageDocumentTabs.ts');
  assert.match(overlaysSrc, /lastTabIdByKindRef\.current\[targetKind\]/);
  const ctrlSrc = readSessionControllerSource();
  assert.match(ctrlSrc, /stashedDesignSelectionRef/);

  patchSimulatePanelSession({ advancedStudy: 'modal', draftDirection: '+x', draftForceText: '420' });
  patchRenderPanelSession({ tab: 'camera', showPostControls: true });

  function Probe() {
    const [sim] = useSimulatePanelSession();
    const [rnd] = useRenderPanelSession();
    return createElement('div', {
      'data-sim-study': sim.advancedStudy,
      'data-sim-dir': sim.draftDirection,
      'data-sim-force': sim.draftForceText,
      'data-render-tab': rnd.tab,
      'data-render-post': String(rnd.showPostControls),
    });
  }
  const probeHtml = renderToStaticMarkup(createElement(Probe));
  assert.match(probeHtml, /data-sim-study="modal"/);
  assert.match(probeHtml, /data-sim-dir="\+x"/);
  assert.match(probeHtml, /data-sim-force="420"/);
  assert.match(probeHtml, /data-render-tab="camera"/);
  assert.match(probeHtml, /data-render-post="true"/);

  const renderPanelHtml = withLocale('ko', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: 'ko' },
        createElement(RenderPanel, {
          render: defaultRender(),
          selectedKeys: [],
          onChange: () => {},
          onSaveCamera: () => {},
          onUseCamera: () => {},
          onExport: () => {},
          available: false,
          geometryReady: true,
          fov: 35,
          onFov: () => {},
          onPickFocus: () => undefined,
          onCreatePathTrace: () => Promise.reject(new Error('unused')),
          imageName: 'test.png',
        }),
      ),
    ),
  );
  assert.match(renderPanelHtml, /카메라 · 출력/);

  // Restore defaults after test
  patchSimulatePanelSession({ advancedStudy: 'static', draftDirection: '-z', draftForceText: '250' });
  patchRenderPanelSession({ tab: 'look', showPostControls: false });
});

test('#1024: Manufacture, Simulate, and Assemble command rails stay context-synchronized with strict active mutual exclusion', () => {
  const doc = emptyDoc();
  const baseProps = {
    sketch: null,
    setSketch: () => {},
    clearSketchProfile: () => {},
    sketchWorkspace: { request: () => {}, rememberFocus: () => {} },
    panels: {
      bomOpen: true,
      setBomOpen: () => {},
      rebuildOpen: false,
      setRebuildOpen: () => {},
      variantsOpen: false,
      setVariantsOpen: () => {},
    },
    domainPacks: {
      active: new Set(['robotics'] as const),
      toggle: () => {},
    },
  };

  // 1. Manufacture rail switches commands dynamically per sub-tab
  const mfgSheetHtml = withLocale('ko', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: 'ko' },
        createElement(ModelTools, {
          ...baseProps,
          workspace: 'Manufacture',
          manufactureControls: { tab: 'sheet' },
          command: {
            ctx: { doc, bodies: [], selection: EMPTY_SEL },
            current: true,
            activeId: null,
            startTool: () => {},
            toolDragStart: () => {},
            toolDragEnd: () => {},
          },
        }),
      ),
    ),
  );
  assert.match(mfgSheetHtml, /data-mfg-rail-tab="sheet"/);
  assert.match(mfgSheetHtml, /data-mfg-rail-active-discipline="sheet"/);
  assert.doesNotMatch(mfgSheetHtml, /data-mfg-rail-export="3mf"/);

  const mfgFrameHtml = withLocale('ko', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: 'ko' },
        createElement(ModelTools, {
          ...baseProps,
          workspace: 'Manufacture',
          manufactureControls: { tab: 'frame' },
          command: {
            ctx: { doc, bodies: [], selection: EMPTY_SEL },
            current: true,
            activeId: null,
            startTool: () => {},
            toolDragStart: () => {},
            toolDragEnd: () => {},
          },
        }),
      ),
    ),
  );
  assert.match(mfgFrameHtml, /data-mfg-rail-tab="frame"/);

  // 2. Simulate rail exposes Static / Modal / Buckling / Twin / Run Study synchronized with Simulate panel
  patchSimulatePanelSession({ advancedStudy: 'modal' });
  const simHtml = withLocale('ko', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: 'ko' },
        createElement(ModelTools, {
          ...baseProps,
          workspace: 'Simulate',
          simulateControls: { mode: 'fea', onMode: () => {}, onSolve: () => {} },
          command: {
            ctx: { doc, bodies: [], selection: EMPTY_SEL },
            current: true,
            activeId: null,
            startTool: () => {},
            toolDragStart: () => {},
            toolDragEnd: () => {},
          },
        }),
      ),
    ),
  );
  assert.match(simHtml, /data-simulate-study="modal"[^>]*aria-pressed="true"/);
  assert.match(simHtml, /data-simulate-rail-solve="true"/);
  patchSimulatePanelSession({ advancedStudy: 'static' });

  // 3. Assemble rail never highlights BOM or Joints while Mate or Align is active
  const asmDuringAlignHtml = withLocale('ko', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: 'ko' },
        createElement(ModelTools, {
          ...baseProps,
          workspace: 'Assemble',
          assembleActions: {
            mateActive: false,
            openMate: () => {},
            insertPartActive: false,
            openInsertPart: () => {},
            stepsActive: false,
            openSteps: () => {},
            clearanceActive: false,
            toggleClearance: () => {},
          },
          command: {
            ctx: { doc, bodies: [], selection: EMPTY_SEL },
            current: true,
            activeId: 'align',
            startTool: () => {},
            toolDragStart: () => {},
            toolDragEnd: () => {},
          },
        }),
      ),
    ),
  );
  assert.match(asmDuringAlignHtml, /aria-pressed="false"[^>]*aria-label="BOM"/);
  assert.match(asmDuringAlignHtml, /aria-pressed="false"[^>]*aria-label="조인트"/);

  const asmDuringMateHtml = withLocale('ko', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: 'ko' },
        createElement(ModelTools, {
          ...baseProps,
          panels: { ...baseProps.panels, bomOpen: false },
          workspace: 'Assemble',
          assembleActions: {
            mateActive: true,
            openMate: () => {},
            insertPartActive: false,
            openInsertPart: () => {},
            stepsActive: false,
            openSteps: () => {},
            clearanceActive: false,
            toggleClearance: () => {},
          },
          command: {
            ctx: { doc, bodies: [], selection: EMPTY_SEL },
            current: true,
            activeId: null,
            startTool: () => {},
            toolDragStart: () => {},
            toolDragEnd: () => {},
          },
        }),
      ),
    ),
  );
  assert.match(asmDuringMateHtml, /aria-pressed="true"[^>]*data-assemble-cta="mate"/);
  assert.match(asmDuringMateHtml, /aria-pressed="false"[^>]*aria-label="조인트"/);

  // 4. 100% EN/KO key parity
  const parityEnKo = findMissingI18nKeys('en', 'ko');
  const parityKoEn = findMissingI18nKeys('ko', 'en');
  assert.equal(parityEnKo.ok, true, JSON.stringify(parityEnKo));
  assert.equal(parityKoEn.ok, true, JSON.stringify(parityKoEn));
});

test('#1387: Frame Apply 8-body inspector transition stays isolated from secondary lazy chunks and preserves focused input scroll', async () => {
  const { commands } = await import('@barocss/cad-model/app');
  const { evaluatePart } = await import('@barocss/cad-model/engine');
  const frameCmd = commands.find(c => c.id === 'frame');
  assert.ok(frameCmd && frameCmd.defaults && frameCmd.build);

  const baseDoc = emptyDoc();
  const baseCtx = { doc: baseDoc, bodies: [], selection: EMPTY_SEL };
  const nextDoc = frameCmd.build(baseCtx, frameCmd.defaults(baseCtx));
  const evaluated = evaluatePart(nextDoc);
  assert.equal(evaluated.ok, true);
  assert.equal(evaluated.bodies.length, 8);

  // Render SelectionInspector immediately post-Apply (both intermediate stale transition & settled fresh state)
  for (const state of [
    { evaluated: baseDoc, fresh: false, busy: true, massReady: false, selection: { faces: [], edges: [], bodies: [7] } },
    { evaluated: nextDoc, fresh: true, busy: false, massReady: true, selection: { faces: [], edges: [], bodies: [7] } },
    { evaluated: nextDoc, fresh: true, busy: false, massReady: true, selection: { faces: [], edges: [], bodies: [0, 1, 2, 3] } },
    { evaluated: nextDoc, fresh: true, busy: false, massReady: true, selection: EMPTY_SEL },
  ]) {
    const html = withLocale('ko', () =>
      renderToStaticMarkup(
        createElement(
          StudioLocaleProvider,
          { initialLocale: 'ko' },
          createElement(
            SelectionInspector,
            {
              model: {
                doc: nextDoc,
                evaluated: state.evaluated,
                bodies: evaluated.bodies,
                fresh: state.fresh,
                busy: state.busy,
                massReady: state.massReady,
              },
              selection: state.selection,
              materialSettings: { material: 'al6061', setMaterial: () => {} },
              display: { showBox: false, setShowBox: () => {}, inertiaAt: 'centre', setInertiaAt: () => {} },
              changes: {
                commit: () => true,
                setSelection: () => {},
                edgesToCurves: () => {},
                loadBendTable: async () => {},
                setFlatView: () => {},
                setCutListView: () => {},
                separate: () => {},
              },
            },
            null,
          ),
        ),
      ),
    );
    assert.ok(html.length > 0);
    assert.doesNotMatch(html, /작업공간 패널을 불러올 수 없습니다/);
  }

  // Secondary lazy panels in StudioInspectorColumn are conditionally mounted, preloaded, and individually isolated.
  const inspectorColSrc = readSrc('src/app/controllers/StudioInspectorColumn.tsx');
  assert.match(inspectorColSrc, /loadCotsPhysicalOverrideControls\(\)\.catch/);
  assert.match(inspectorColSrc, /key="step-assembly-check-panel"/);
  assert.match(inspectorColSrc, /key="reference-canvas-panel"/);
  assert.match(inspectorColSrc, /key="named-section-views"/);

  // Validation error notice preserves active input scroll inside inspector drawer instead of jumping to bottom.
  const failureNoticeSrc = readSrc('src/ui/FeatureFailureNotice.tsx');
  assert.match(failureNoticeSrc, /drawer\.contains\(activeEl\)/);
  assert.match(failureNoticeSrc, /activeEl\.scrollIntoView\(\{\s*block:\s*'nearest'\s*\}\)/);
});

test('#1547: Flat-face cam CAM_UNDERCUT refuses clampedPreview default reset, disables Apply, and shows KO undercut reason', () => {
  const camCmd = commands.find(c => c.id === 'cam');
  assert.ok(camCmd, 'expected cam command');
  const doc = emptyDoc();
  const ctx = { doc, bodies: [], selection: EMPTY_SEL };
  const defaults = camCmd.defaults!(ctx);
  const undercutValues: Values = { ...defaults, follower: 'flat', h: 20, br: 30 };
  const built = camCmd.build(ctx, undercutValues);
  const ev = evaluateDoc(built, 1);
  assert.equal(ev.ok, false);
  if (ev.ok) throw new Error('expected CAM_UNDERCUT failure');
  assert.equal(ev.error.code, 'CAM_UNDERCUT');

  // 1. Stale default fallback must be rejected for CAM_UNDERCUT and multi-field edits.
  assert.equal(
    shouldAllowClampedPreviewFallback({
      commandId: 'cam',
      errorCode: 'CAM_UNDERCUT',
      values: undercutValues,
      fallbackValues: { ...defaults, follower: 'flat' },
      probeVerifiedSafe: false,
    }),
    false,
  );
  // Single-field verified safe probe (e.g. Fillet) remains allowed.
  assert.equal(
    shouldAllowClampedPreviewFallback({
      commandId: 'fillet',
      errorCode: 'RADIUS_EXCEEDS_FACE',
      values: { radius: 9.5 },
      fallbackValues: { radius: 8 },
      probeVerifiedSafe: true,
    }),
    true,
  );

  // 2. Diagnostic localizes flat-face undercut in Korean with no silent safeRepair override.
  const koDiag = withLocale('ko', () =>
    resolveFeatureDiagnostic({
      error: ev.error,
      bodies: [],
      doc,
      commandId: 'cam',
      values: undercutValues,
      origin: 'hud',
    }),
  );
  assert.ok(koDiag, 'expected diagnostic for CAM_UNDERCUT');
  assert.equal(koDiag.safeRepair, null);
  assert.match(koDiag.summary, /평면 팔로워 캠 곡률반경이 0 이하\(언더컷\)/);

  // 3. Hud renders disabled Apply button with no clamped-apply bypass and displays undercut error.
  const active: Active = {
    cmd: camCmd,
    ctx,
    values: undercutValues,
    preview: 'error',
    error: ev.error,
    clampedPreview: undefined,
  };
  const activeStore = createValueStore<Active | null>(active);
  const koHtml = withLocale('ko', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: 'ko' },
        createElement(Hud, {
          store: activeStore,
          onChange: () => {},
          onPatchValues: () => {},
          onExpressionDraft: () => {},
          onApply: () => {},
          onCancel: () => {},
          onFilletType: () => {},
          onRadiusMode: () => {},
          onHoleOptions: () => false,
          onBoxPreset: () => false,
          errorDiagnostic: koDiag,
        }),
      ),
    ),
  );
  assert.doesNotMatch(koHtml, /data-hud-clamped-apply="true"/);
  assert.match(koHtml, /disabled=""[^>]*>적용<\/button>/);
  assert.match(koHtml, /평면 팔로워 캠 곡률반경이 0 이하\(언더컷\)/);
});
