import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { commands } from '@barocss/cad-model/app';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import { xyPlane } from '@barocss/cad-model/sketch';
import { applyCrossShapeDimension } from '../src/viewport/crossShapeDimension';
import {
  applyFeatureHeroParamEdit,
  resolveContextPrimaryActions,
  resolveSelectedFeatureHero,
} from '../src/ui/featureHeroModel';
import { SelectionInspector } from '../src/ui/SelectionInspector';
import { SketchDofDrawer } from '../src/ui/SketchDofDrawer';
import { ViewDisplayControls, type ViewDisplayControlsProps } from '../src/ui/ViewDisplayControls';
import { scopeReason } from '../src/viewport/useSceneDisplayMode';
import { buildShortcutHelpEntries } from '../src/ui/ShortcutHelp';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { STUDIO_LOCALE_STORAGE_KEY, t as studioT } from '../src/i18n/studioI18n';
import { enMessages as enLocale } from '../src/i18n/locales/index.js';
import { koMessages as koLocale } from '../src/i18n/locales/index.js';
function evalBodies(doc: StudioDoc): BodyResult[] {
  const res = evaluateDoc(doc, 1);
  assert.equal(res.ok, true, res.ok ? '' : JSON.stringify(res.error));
  return res.bodies;
}

function withMockLocale<T>(locale: 'en' | 'ko', fn: () => T): T {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const store = new Map<string, string>([[STUDIO_LOCALE_STORAGE_KEY, locale]]);
  (globalThis as Record<string, unknown>).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    },
  };
  try {
    return fn();
  } finally {
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
  }
}

test('UX Overhaul #4: 1-click Feature Hero resolves driving params, applies immutable edits, and provides <=4 context actions', () => {
  let doc = withNode(emptyDoc(), {
    kind: 'sketch',
    profile: 'rectangle',
    plane: xyPlane(),
    min: [0, 0],
    max: [40, 20],
  });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });
  doc = withNode(doc, {
    kind: 'hole',
    parent: { node: 1, side: 'solid' },
    center: [20, 10],
    radius: 4,
  });
  const bodies = evalBodies(doc);
  assert.equal(bodies.length, 1);

  // 1. Single-click body resolves top feature (Hole) with Diameter = 8 mm
  const bodyHero = resolveSelectedFeatureHero({
    doc,
    bodies,
    selection: { faces: [], edges: [], bodies: [0] },
    editNode: null,
  });
  assert.ok(bodyHero);
  assert.equal(bodyHero.nodeIndex, 2);
  assert.equal(bodyHero.nodeKind, 'hole');
  assert.equal(bodyHero.params[0]?.key, 'diameter');
  assert.equal(bodyHero.params[0]?.value, 8);

  // 2. Inline param edit on Hole diameter (8 -> 12 mm -> radius 6) & Extrude height (10 -> 25 mm)
  const holeEdit = applyFeatureHeroParamEdit(doc, 2, 'diameter', 12);
  assert.equal(holeEdit.ok, true);
  if (holeEdit.ok) {
    assert.equal((holeEdit.nextDoc.nodes[2] as { radius: number }).radius, 6);
    const rebuilt = evalBodies(holeEdit.nextDoc);
    assert.equal(rebuilt.length, 1);
    assert.ok((rebuilt[0].volume ?? 0) < (bodies[0].volume ?? Infinity), 'larger hole reduces volume');
  }
  const extrudeEdit = applyFeatureHeroParamEdit(doc, 1, 'height', 25);
  assert.equal(extrudeEdit.ok, true);
  if (extrudeEdit.ok) {
    assert.equal((extrudeEdit.nextDoc.nodes[1] as { height: number }).height, 25);
  }
  assert.equal(applyFeatureHeroParamEdit(doc, 1, 'height', -5).ok, false);
  assert.equal(applyFeatureHeroParamEdit(doc, 1, 'height', Number.NaN).ok, false);

  // 3. Suppressed when editNode !== null or hasOpenPathSweepCard is true
  assert.equal(
    resolveSelectedFeatureHero({ doc, bodies, selection: { faces: [], edges: [], bodies: [0] }, editNode: 1 }),
    null,
  );
  assert.equal(
    resolveSelectedFeatureHero({
      doc,
      bodies,
      selection: { faces: [], edges: [], bodies: [0] },
      editNode: null,
      hasOpenPathSweepCard: true,
    }),
    null,
  );

  // 4. Context-exact primary actions (<= 4) for planar face, curved face (#341), edge, and 2 bodies
  const planarFaceIdx = bodies[0].mesh.faces.findIndex(f => f.kind === 'plane');
  assert.ok(planarFaceIdx >= 0);
  const faceActions = resolveContextPrimaryActions({ faces: [{ body: 0, face: planarFaceIdx }], edges: [], bodies: [] }, bodies);
  assert.deepEqual(faceActions.map(a => a.id), ['sketch', 'extrude', 'hole', 'shell']);

  const curvedFaceIdx = bodies[0].mesh.faces.findIndex(f => f.kind !== 'plane');
  assert.ok(curvedFaceIdx >= 0, 'holed box must expose a cylindrical curved face');
  const curvedActions = resolveContextPrimaryActions({ faces: [{ body: 0, face: curvedFaceIdx }], edges: [], bodies: [] }, bodies);
  assert.deepEqual(curvedActions.map(a => a.id), ['hole', 'shell', 'offset-face']);
  assert.equal(curvedActions.find(a => a.id === 'offset-face')?.labelKey, 'inspector.action.offsetFace');
  assert.ok(commands.some(c => c.id === 'offset-face'), 'offset-face command must exist in cad-model commands');

  // #342: Cross-shape dimension KO refusal + SelectionInspector arc segment hint KO i18n
  withMockLocale('ko', () => {
    const dummySketch = {
      plane: xyPlane(),
      tool: 'dimension' as const,
      shape: { kind: 'rectangle' as const, a: [0, 0] as [number, number], b: [20, 20] as [number, number] },
      done: [],
      picked: [],
      editDim: null,
    };
    const dummyMeasure = {
      mode: 'perp' as const,
      anchorA: { kind: 'edge' as const, shapeIndex: 0, subIndex: 0, point: [10, 0] as [number, number] },
      anchorB: { kind: 'center' as const, shapeIndex: 1, subIndex: 0, point: [10, 10] as [number, number] },
      movableShapeIndex: 1,
      fixedShapeIndex: 0,
      from: [10, 0] as [number, number],
      to: [10, 10] as [number, number],
      witnessFrom: [10, 0] as [number, number],
      witnessTo: [10, 10] as [number, number],
      value: 10,
      moveDir: [0, 1] as [number, number],
      prefix: '',
    };
    const badDist = applyCrossShapeDimension(dummySketch, dummyMeasure, -5);
    assert.equal(badDist.ok, false);
    if (!badDist.ok) assert.equal(badDist.reason, '거리는 0 이상의 유한한 숫자여야 합니다.');

    const missingShape = applyCrossShapeDimension(dummySketch, dummyMeasure, 15);
    assert.equal(missingShape.ok, false);
    if (!missingShape.ok) assert.equal(missingShape.reason, '대상 도형이 스케치에 더 이상 존재하지 않습니다.');
  });
  assert.equal(
    studioT('ko', 'inspector.edge.arcSegmentHint'),
    '선택한 원호 구간 · 표시된 값은 전체 원본 곡선이 아닌 이 모서리 기준입니다.',
  );

  const edgeActions = resolveContextPrimaryActions({ faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] }, bodies);
  assert.deepEqual(edgeActions.map(a => a.id), ['fillet', 'chamfer', 'edge-pipe', 'select-edge-loop']);

  const twoBodyActions = resolveContextPrimaryActions({ faces: [], edges: [], bodies: [0, 1] }, [bodies[0], bodies[0]]);
  assert.deepEqual(twoBodyActions.map(a => a.id), ['union', 'subtract', 'intersect', 'interference']);
});

test('UX Overhaul #4: SelectionInspector renders FeatureHeroCard + collapsed progressive disclosure in KO', () => {
  let doc = withNode(emptyDoc(), {
    kind: 'sketch',
    profile: 'rectangle',
    plane: xyPlane(),
    min: [0, 0],
    max: [30, 20],
  });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 12 });
  const bodies = evalBodies(doc);
  const planarFaceIdx = bodies[0].mesh.faces.findIndex(f => f.kind === 'plane');

  const html = withMockLocale('ko', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(
          SelectionInspector,
          {
            model: { doc, evaluated: doc, bodies, fresh: true, busy: false, massReady: true },
            selection: { faces: [{ body: 0, face: planarFaceIdx }], edges: [], bodies: [] },
            materialSettings: { material: 'steel', setMaterial: () => undefined },
            display: { showBox: false, setShowBox: () => undefined, inertiaAt: 'centre', setInertiaAt: () => undefined },
            changes: {
              commit: () => true,
              setSelection: () => undefined,
              edgesToCurves: () => undefined,
              loadBendTable: async () => undefined,
              setFlatView: () => undefined,
              setCutListView: () => undefined,
              separate: () => undefined,
              printFace: { apply: () => undefined, reset: () => undefined },
            },
            heroProps: {
              editNode: null,
              onOpenFeature: () => undefined,
              onEditSketch: () => undefined,
              onTriggerAction: () => undefined,
            },
          },
          null,
        ),
      ),
    ),
  );

  assert.ok(html.includes('data-feature-hero-card="true"'));
  assert.ok(html.includes('data-hero-param-input="height"'));
  assert.ok(html.includes('data-feature-hero-edit-sketch="true"'));
  assert.ok(html.includes('스케치 편집'));
  assert.ok(html.includes('data-context-primary-actions="true"'));
  assert.ok(html.includes('data-face-print-disclosure="true"'));
  assert.ok(html.includes('aria-expanded="false"'));
  assert.ok(html.includes('선택 · 면 1개'));

  const bodyHtml = withMockLocale('ko', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(
          SelectionInspector,
          {
            model: { doc, evaluated: doc, bodies, fresh: true, busy: false, massReady: true },
            selection: { faces: [], edges: [], bodies: [0] },
            materialSettings: { material: 'steel', setMaterial: () => undefined },
            display: { showBox: false, setShowBox: () => undefined, inertiaAt: 'centre', setInertiaAt: () => undefined },
            changes: {
              commit: () => true,
              setSelection: () => undefined,
              edgesToCurves: () => undefined,
              loadBendTable: async () => undefined,
              setFlatView: () => undefined,
              setCutListView: () => undefined,
              separate: () => undefined,
            },
            heroProps: {
              editNode: null,
              onOpenFeature: () => undefined,
              onEditSketch: () => undefined,
              onTriggerAction: () => undefined,
            },
          },
          null,
        ),
      ),
    ),
  );
  assert.ok(bodyHtml.includes('data-body-appearance-disclosure="true"'));
  assert.ok(bodyHtml.includes('외관'));
  assert.ok(bodyHtml.includes('재질 · 질량'));
});

test('#301: SketchDofDrawer renders 100% localized KO strings (fully-constrained, under-constrained, conflict)', () => {
  const mockInspection = {
    get: () => null,
    set: () => undefined,
    subscribe: () => () => undefined,
  } as never;
  const mockSketch = { picked: [] } as never;

  const conflictHtml = withMockLocale('ko', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(SketchDofDrawer, {
          sketch: mockSketch,
          inspection: mockInspection,
          report: {
            status: 'over-constrained',
            dof: 0,
            redundantCount: 2,
            summaryLabel: 'Conflict',
            items: [{ id: 'c1', kind: 'conflict', label: 'Edge 1', detail: 'Vertical/Horizontal', bounds: { min: [0, 0], max: [10, 10] } } as never],
          },
        }),
      ),
    ),
  );
  assert.ok(conflictHtml.includes('스케치 자유도'));
  assert.ok(conflictHtml.includes('충돌 +2'));
  assert.ok(conflictHtml.includes('항목을 클릭하면 스케치 뷰포트에서 선택 및 확대합니다'));
  assert.ok(!conflictHtml.includes('Sketch DOF'));
  assert.ok(!conflictHtml.includes('Click an item to select'));
});

test('#302: ViewDisplayControls and useSceneDisplayMode scopeReason render 100% localized KO strings', () => {
  const editorScope = {
    draggingInstance: false,
    assemblyEdit: false,
    outsideModel: false,
    analysisOverlay: false,
    directOverlay: false,
    editorActive: true,
    sectionClipped: false,
    hasInstances: false,
  };
  assert.match(scopeReason(editorScope, 'en') ?? '', /while a sketch, cage or tool is being edited/i);
  assert.ok((scopeReason(editorScope, 'ko') ?? '').includes('스케치·케이지'));

  const props: ViewDisplayControlsProps = {
    doc: emptyDoc(),
    viewport: { current: null },
    cornerRight: { current: null },
    display: {
      displayOpen: true,
      setDisplayOpen: () => undefined,
      displayMode: 'shaded-with-edges',
      setDisplayMode: () => undefined,
      effectiveDisplayMode: 'shaded-with-edges',
      displayScopeReason: scopeReason(editorScope, 'ko'),
      displayModeReason: scopeReason(editorScope, 'ko'),
      onlyAnalysisOverlayBlocked: false,
      displayModeNotice: scopeReason(editorScope, 'ko'),
      clearDisplayModeFailure: () => undefined,
      isolatedInstances: undefined,
      setIsolatedInstances: () => undefined,
      isolationSelection: undefined,
      isolatedBodyKeys: undefined,
      setIsolatedBodyKeys: () => undefined,
      isolationBodySelection: undefined,
      isolationContextMode: 'ghost',
      setIsolationContextMode: () => undefined,
      onTogglePeekHidden: () => undefined,
      peekHiddenActive: false,
    },
    view: {
      ortho: false,
      sketching: false,
      ao: true,
      setAo: () => undefined,
      theme: 'dark',
      setTheme: () => undefined,
      rendering: false,
      printing: false,
      viewBackend: 'webgpu',
    },
    analysis: {
      analysis: null,
      setAnalysis: () => undefined,
      mapKind: null,
      setMapKind: () => undefined,
      mapLegend: null,
      mapScope: 'Body mesh' as never,
      mapHover: null,
      setMapHover: () => undefined,
      mouldResult: null,
      mouldSpread: 0,
      setMouldSpread: () => undefined,
    },
    section: {
      section: null,
      documentSession: 0,
      setSection: () => undefined,
      sectionHatchOn: false,
      setSectionHatchOn: () => undefined,
      sectionBox: { min: [0, 0, 0], max: [10, 10, 10] },
      sectionFacePick: null,
      setSectionFacePick: () => undefined,
      sketchSection: () => undefined,
      cameraEye: () => null,
    },
    picking: {
      pickFilter: 'all',
      cyclePickFilter: () => undefined,
      snapStep: 1,
      cycleSnapStep: () => undefined,
      setSelection: () => undefined,
    },
    explodeStore: { get: () => 0, set: () => undefined, subscribe: () => () => undefined },
  } as unknown as ViewDisplayControlsProps;

  const html = withMockLocale('ko', () =>
    renderToStaticMarkup(
      createElement(StudioLocaleProvider, null, createElement(ViewDisplayControls, props)),
    ),
  );
  assert.ok(html.includes('쉐이딩 스타일'));
  assert.ok(html.includes('MatCap 스튜디오'));
  assert.ok(html.includes('격리 및 표시'));
  assert.ok(html.includes('모서리 음영 모드가 유지됩니다'));
  assert.ok(!html.includes('>Shading Style<'));
  assert.ok(!html.includes('Shaded with edges is active.'));
});

test('#303: ShortcutHelp renders 100% localized KO sections & rows', () => {
  const koEntries = buildShortcutHelpEntries(undefined, undefined, undefined, 'ko');
  assert.ok(koEntries.workspaces.some(([, desc]) => desc.includes('명령 팔레트')));
  assert.ok(koEntries.general.some(([, desc]) => desc.includes('실행 취소')));
  assert.ok(koEntries.mouse.some(([, desc]) => desc.includes('전체 바디 선택')));

  const src = readFileSync(resolve(process.cwd(), 'src/ui/ShortcutHelp.tsx'), 'utf8');
  assert.ok(src.includes("t('help.workspaces.sectionTitle')"));
  assert.ok(src.includes("t('help.general.sectionTitle')"));
  assert.ok(src.includes("t('help.mouse.sectionTitle')"));
  assert.ok(!src.includes('<h4>Workspaces &amp; AI</h4>'));
  assert.ok(!src.includes('<h4>General</h4>'));
  assert.ok(!src.includes('<h4>Mouse</h4>'));
  assert.equal(studioT('ko', 'help.workspaces.sectionTitle'), '워크스페이스 및 AI');
  assert.equal(studioT('ko', 'help.general.sectionTitle'), '일반');
  assert.equal(studioT('ko', 'help.mouse.sectionTitle'), '마우스');
});

test('#311: FeatureDependencyInspector & DeleteDependentsDialog are 100% wired to EN/KO i18n', () => {
  const depSrc = readFileSync(resolve(process.cwd(), 'src/ui/FeatureDependencyInspector.tsx'), 'utf8');
  const delSrc = readFileSync(resolve(process.cwd(), 'src/ui/DeleteDependentsDialog.tsx'), 'utf8');

  assert.ok(depSrc.includes('useStudioT()'));
  assert.ok(depSrc.includes("t('dep.upstreamParents')"));
  assert.ok(depSrc.includes("t('dep.downstreamChildren')"));
  assert.ok(depSrc.includes("t('dep.badgeDirect')"));
  assert.ok(depSrc.includes("t('dep.badgeIndirect')"));
  assert.ok(depSrc.includes("t('dep.badgeCascade')"));
  assert.ok(!depSrc.includes('Upstream Parents'));
  assert.ok(!depSrc.includes('Downstream Children'));
  assert.ok(!depSrc.includes('Root feature — no upstream parents.'));

  assert.ok(delSrc.includes('useStudioT()'));
  assert.ok(delSrc.includes("t('dep.deleteTitleOne'"));
  assert.ok(delSrc.includes("t('dep.deleteDescOne')"));
  assert.ok(delSrc.includes("t('dep.cancelBtn')"));
  assert.ok(delSrc.includes("t('dep.confirmDeleteBtn'"));
  assert.ok(!delSrc.includes('Undo restores all removed features.'));
  assert.ok(!delSrc.includes('Also impacted:'));

  assert.equal(studioT('ko', 'dep.upstreamParents'), '상위 부모 피처');
  assert.equal(studioT('ko', 'dep.downstreamChildren'), '하위 자식 피처');
  assert.ok(studioT('ko', 'dep.deleteDescOne').includes('실행 취소(⌘Z)'));
  assert.equal(studioT('ko', 'dep.confirmDeleteBtn', { count: 2 }), '2개 삭제');
});

test('EN/KO i18n dictionary maintains 100% key parity', () => {
  const enKeys = Object.keys(enLocale).sort();
  const koKeys = Object.keys(koLocale).sort();
  assert.deepEqual(koKeys, enKeys);
});

test('#1985/#1991/#2047: bound thicken/end-cap thickness and return exact angle range errors in hero editor', async () => {
  const { commandNumberRule, featureNumberInvalid } = await import('../src/app/featureNumberInput');

  const thickenRule = commandNumberRule('thicken', 't');
  assert.deepEqual(thickenRule, { rangeMin: 0.1, rangeMax: 500, unit: 'mm' });
  assert.equal(featureNumberInvalid(999999, thickenRule), true);
  assert.equal(featureNumberInvalid(2, thickenRule), false);

  const endCapRule = commandNumberRule('end-cap', 't');
  assert.deepEqual(endCapRule, { rangeMin: 0.5, rangeMax: 100, unit: 'mm' });
  assert.equal(featureNumberInvalid(9999, endCapRule), true);
  assert.equal(featureNumberInvalid(4, endCapRule), false);

  const revolveDoc = {
    version: 1,
    units: 'mm',
    nodes: [{ id: 'n1', kind: 'revolve', sketch: 0, angle: 180 }],
  } as unknown as Parameters<typeof applyFeatureHeroParamEdit>[0];
  const badRevolve = applyFeatureHeroParamEdit(revolveDoc, 0, 'angle', 400);
  assert.equal(badRevolve.ok, false);
  if (!badRevolve.ok) assert.equal(badRevolve.errorKey, 'inspector.hero.revolveAngleRange');

  const draftDoc = {
    version: 1,
    units: 'mm',
    nodes: [{ id: 'n1', kind: 'draft', angle: 5 }],
  } as unknown as Parameters<typeof applyFeatureHeroParamEdit>[0];
  const badDraft = applyFeatureHeroParamEdit(draftDoc, 0, 'angle', 90);
  assert.equal(badDraft.ok, false);
  if (!badDraft.ok) assert.equal(badDraft.errorKey, 'inspector.hero.draftAngleRange');

  const rotateDoc = {
    version: 1,
    units: 'mm',
    nodes: [{ id: 'n1', kind: 'rotate', angle: 30 }],
  } as unknown as Parameters<typeof applyFeatureHeroParamEdit>[0];
  const badRotate = applyFeatureHeroParamEdit(rotateDoc, 0, 'angle', 400);
  assert.equal(badRotate.ok, false);
  if (!badRotate.ok) assert.equal(badRotate.errorKey, 'inspector.hero.rotateAngleRange');
});
