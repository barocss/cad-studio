import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import { withLook } from '@barocss/cad-model/app';
import { xyPlane } from '@barocss/cad-model/sketch';
import { STUDIO_LOCALE_STORAGE_KEY, t as studioT } from '../src/i18n/studioI18n';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { enMessages as enLocale } from '../src/i18n/locales/index.js';
import { koMessages as koLocale } from '../src/i18n/locales/index.js';
import { withBodyLocked } from '../src/app/multiBodyActions';
import { DesignHealthPill } from '../src/ui/DesignHealthPill';
import { SelectionInspector } from '../src/ui/SelectionInspector';
import { BodyBrowserRows } from '../src/ui/BodyBrowserRows';
import { ModelBrowser } from '../src/ui/ModelBrowser';
import type { DesignHealthReport } from '../src/app/designHealth';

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

function makeTwoBodyDoc(): { doc: StudioDoc; bodies: readonly BodyResult[] } {
  let doc: StudioDoc = withNode(emptyDoc(), {
    kind: 'sketch',
    profile: 'rectangle',
    plane: xyPlane(),
    min: [-30, -10],
    max: [-10, 10],
  });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 15 });
  doc = withNode(doc, {
    kind: 'sketch',
    profile: 'circle',
    plane: xyPlane(),
    center: [25, 0],
    radius: 10,
  });
  doc = withNode(doc, { kind: 'extrude', sketch: 2, height: 20 });
  const ev = evaluateDoc(doc, 1);
  assert.equal(ev.ok, true);
  if (!ev.ok) throw new Error('evaluateDoc failed');
  assert.equal(ev.bodies.length, 2);
  return { doc, bodies: ev.bodies };
}

test('#333 [1]: ModelBrowser embedded stale badge and multi-select bulk toolbar render KO labels & titles', () => {
  const { doc, bodies } = makeTwoBodyDoc();
  const baseProps = {
    ref: null,
    embedded: true,
    state: { open: true, toggle: () => {}, blocked: null, onCollapse: () => {} },
    actions: {
      reveal: {
        feedback: null,
        openPaths: new Set<string>(),
        pointerDown: () => {},
        reveal: () => {},
        register: () => {},
        registerInstance: () => {},
        togglePath: () => {},
      },
      queryOwner: { kind: 'root' as const, label: 'Root', bodyCount: bodies.length },
      selectQueryMatches: () => {},
      isolationAction: { active: false, toggle: () => {} },
    },
    geometry: {
      bodies: {
        selection: { bodies: [0, 1], faces: [], edges: [] },
        rows: {
          expanded: new Set<string>(),
          setExpanded: () => {},
          renaming: null,
          setRenaming: () => {},
          editNode: () => {},
          setRowHover: () => {},
        },
        changes: {
          commit: () => true,
          commitVisibility: () => true,
          setSelection: () => {},
          setInstanceSel: () => {},
          openBodyMenu: () => {},
          deleteSelection: () => {},
        },
      },
      sketches: {
        doc,
        indices: [0, 2],
        sketch: null,
        selected: null,
        onSelect: () => {},
        onEdit: () => {},
        onToggleHidden: () => {},
        onRename: () => {},
      },
      instances: {
        selection: [],
        edit: null,
        onPick: () => {},
        onEdit: () => {},
        onEditInPlace: () => {},
        onToggleHidden: () => {},
        onToggleGhost: () => {},
      },
      cuts: { editing: null, onEdit: () => {}, onDelete: () => {} },
      direct: { selection: null, onPick: () => {}, onDelete: () => {} },
      locked: false,
    },
  };

  // Multi-body selection toolbar in KO (fresh=true)
  const multiHtml = withMockLocale('ko', () => renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(ModelBrowser, {
        ...baseProps,
        model: { doc, evaluated: doc, namesDoc: doc, bodies, generation: 1, fresh: true, busy: false },
      } as unknown as Parameters<typeof ModelBrowser>[0]),
    ),
  ));
  assert.ok(multiHtml.includes('2개 선택됨'), 'expected KO multi-select count');
  assert.ok(multiHtml.includes('title="선택 항목 모두 숨기기"'));
  assert.ok(multiHtml.includes('title="선택 항목 모두 잠금"'));
  assert.ok(multiHtml.includes('title="선택 항목 모두 삭제"'));
  assert.ok(!multiHtml.includes('>2 selected<'));
  assert.ok(!multiHtml.includes('Hide all selected'));

  // Stale badge in KO (fresh=false, busy=false)
  const staleHtml = withMockLocale('ko', () => renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(ModelBrowser, {
        ...baseProps,
        model: { doc, evaluated: doc, namesDoc: doc, bodies, generation: 1, fresh: false, busy: false },
      } as unknown as Parameters<typeof ModelBrowser>[0]),
    ),
  ));
  assert.ok(staleHtml.includes('>만료됨<'), 'expected KO stale badge');
  assert.ok(!staleHtml.includes('>stale<'));
});

test('#333 [2]: BodyBrowserRows localizes row title, locked suffix, eye/ghost/lock data-tips, opacity title & menu header', () => {
  const { doc: baseDoc, bodies } = makeTwoBodyDoc();
  const lockedDoc = withLook(withBodyLocked(baseDoc, bodies[0], true), bodies[0], { opacity: 0.65 });

  const html = withMockLocale('ko', () => renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(BodyBrowserRows, {
        model: { doc: lockedDoc, evaluated: lockedDoc, namesDoc: lockedDoc, bodies, fresh: true, busy: false },
        selection: { bodies: [0], faces: [], edges: [] },
        rows: {
          expanded: new Set<string>(),
          setExpanded: () => {},
          renaming: null,
          setRenaming: () => {},
          editNode: () => {},
          setRowHover: () => {},
        },
        changes: {
          commit: () => true,
          commitVisibility: () => true,
          setSelection: () => {},
          setInstanceSel: () => {},
          openBodyMenu: () => {},
          deleteBody: () => {},
        },
      }),
    ),
  ));

  assert.ok(html.includes('클릭 선택 · Shift/Cmd 클릭 다중 선택 · 더블클릭 이름 변경'));
  assert.ok(html.includes('[잠김]'));
  assert.ok(html.includes('data-tip="숨기기"'));
  assert.ok(html.includes('data-tip="반투명 통과"'));
  assert.ok(html.includes('data-tip="바디 잠금 해제"'));
  assert.ok(html.includes('data-tip="바디 잠금"'));
  assert.ok(html.includes('title="바디 불투명도"'));
  assert.ok(html.includes('잠금을 해제하세요'));
  assert.ok(html.includes('삭제"'));
  assert.ok(!html.includes('Click to select, Shift/Cmd-click'));
  assert.ok(!html.includes('[locked]'));
  assert.ok(!html.includes('title="Body opacity"'));
  assert.ok(!html.includes('before deleting'));
  assert.equal(studioT('ko', 'tree.bodiesMenuTitle', { count: 2 }), '바디 2개');
  assert.equal(studioT('en', 'tree.bodiesMenuTitle', { count: 2 }), '2 BODIES');
});

test('#333 [3]: DesignHealthPill localizes data-tip tooltip in KO and EN', () => {
  const report: DesignHealthReport = {
    status: 'ok',
    badgeText: '✓ Checks ok',
    counts: {
      specTotal: 0, specPass: 0, specFail: 0, clashes: 0,
      dfmErrors: 0, dfmWarnings: 0, interferenceFailures: 0,
      printWarnings: 0, refProblems: 0, assemblyProblems: 0,
      stabilityIssues: 0, evaluationFailed: false, failTotal: 0, warnTotal: 0,
    },
    items: [],
  };

  const koHtml = withMockLocale('ko', () => renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(DesignHealthPill, {
        report,
        onSelectEntities: () => {},
        onApplyQuickFix: () => {},
        onFixWithAi: () => {},
      }),
    ),
  ));
  assert.ok(koHtml.includes('data-tip="설계 상태 점검"'));
  assert.ok(!koHtml.includes('data-tip="Design health"'));

  const enHtml = withMockLocale('en', () => renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(DesignHealthPill, {
        report,
        onSelectEntities: () => {},
        onApplyQuickFix: () => {},
        onFixWithAi: () => {},
      }),
    ),
  ));
  assert.ok(enHtml.includes('data-tip="Design health"'));
});

test('#333 [4]: SelectionInspector localizes Print Face tooltips, 2-vertex labels, and Bounds/Type labels in KO', () => {
  const { doc, bodies } = makeTwoBodyDoc();
  const baseInspectorProps = {
    model: { doc, evaluated: doc, bodies, fresh: true, busy: false, massReady: true },
    materialSettings: { material: 'steel' as const, setMaterial: () => undefined },
    display: { showBox: false, setShowBox: () => undefined, inertiaAt: 'centre' as const, setInertiaAt: () => undefined },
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
  };

  // Planar face (body 0 = box, face 0 is planar)
  const planarHtml = withMockLocale('ko', () => renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(SelectionInspector, {
        ...baseInspectorProps,
        selection: { bodies: [], faces: [{ body: 0, face: 0 }], edges: [], vertices: [] },
      }),
    ),
  ));
  assert.ok(planarHtml.includes('data-tip="프린트 바닥면 (Ctrl+B)"'));
  assert.ok(planarHtml.includes('data-tip-desc="이 평면 면을 Z=0 프린트 베드에 평평하게 정렬합니다"'));
  assert.ok(!planarHtml.includes('data-tip="Print Face (Ctrl+B)"'));
  assert.ok(!planarHtml.includes('Orient this planar face flat'));

  // Non-planar cylindrical face (body 1 = cylinder)
  const curvedFaceIdx = bodies[1].mesh.faces.findIndex(f => f.kind !== 'plane');
  assert.ok(curvedFaceIdx >= 0, 'expected cylindrical non-planar face');
  const curvedHtml = withMockLocale('ko', () => renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(SelectionInspector, {
        ...baseInspectorProps,
        selection: { bodies: [], faces: [{ body: 1, face: curvedFaceIdx }], edges: [], vertices: [] },
      }),
    ),
  ));
  assert.ok(curvedHtml.includes('data-tip="프린트 바닥면 (Ctrl+B)"'));
  assert.ok(curvedHtml.includes('data-tip-desc="평면 면이 필요합니다"'));
  assert.ok(!curvedHtml.includes('Requires a planar face'));

  // Two-vertex selection -> 점 1, 점 2, 거리
  const vtxHtml = withMockLocale('ko', () => renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(SelectionInspector, {
        ...baseInspectorProps,
        selection: {
          bodies: [],
          faces: [],
          edges: [],
          vertices: [
            { body: 0, at: [0, 0, 0] },
            { body: 0, at: [3, 4, 0] },
          ],
        },
      }),
    ),
  ));
  assert.ok(vtxHtml.includes('점 1'));
  assert.ok(vtxHtml.includes('점 2'));
  assert.ok(vtxHtml.includes('거리'));
  assert.ok(!vtxHtml.includes('Point 1'));
  assert.ok(!vtxHtml.includes('Point 2'));
  assert.ok(!vtxHtml.includes('>Distance<'));

  // Multi-body bounds -> 크기
  const multiBodyHtml = withMockLocale('ko', () => renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(SelectionInspector, {
        ...baseInspectorProps,
        selection: { bodies: [0, 1], faces: [], edges: [], vertices: [] },
      }),
    ),
  ));
  assert.ok(multiBodyHtml.includes('크기'));
  assert.ok(!multiBodyHtml.includes('>Bounds '));

  // 100% EN/KO key parity
  const enKeys = Object.keys(enLocale).sort();
  const koKeys = Object.keys(koLocale).sort();
  assert.deepEqual(enKeys, koKeys, 'en.json and ko.json must have identical keys');
});
