import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, withNamedSelections } from '@barocss/cad-model/engine';
import { xyPlane } from '@barocss/cad-model/sketch';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { STUDIO_LOCALE_STORAGE_KEY, t as studioT } from '../src/i18n/studioI18n';
import { enMessages as enLocale } from '../src/i18n/locales/index.js';
import { koMessages as koLocale } from '../src/i18n/locales/index.js';
import { createHeroParamBlurHandlers } from '../src/ui/FeatureHeroCard';
import { applyFeatureHeroParamEdit, resolveSelectedFeatureHero } from '../src/ui/featureHeroModel';
import { NamedInspectionViews } from '../src/ui/NamedInspectionViews';
import { BodySelectionQuery } from '../src/ui/BodySelectionQuery';
import { SavedBodySelections } from '../src/ui/SavedBodySelections';
import { DesignHealthPill, formatDesignHealthBadge, formatDesignHealthSummary } from '../src/ui/DesignHealthPill';
import { SelectionInspector } from '../src/ui/SelectionInspector';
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

function makeExtrudeDoc(height = 20): StudioDoc {
  let doc = withNode(emptyDoc(), {
    kind: 'sketch',
    profile: 'rectangle',
    plane: xyPlane(),
    min: [0, 0],
    max: [40, 30],
  });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height });
  return doc;
}

test('#321: Enter commits once even when synchronous blur() fires before React re-render, and Escape never commits', () => {
  const doc = makeExtrudeDoc(20);
  const evalRes = evaluateDoc(doc, 1);
  assert.equal(evalRes.ok, true);
  if (!evalRes.ok) return;
  const hero = resolveSelectedFeatureHero({
    doc,
    bodies: evalRes.bodies,
    selection: { bodies: [0], faces: [], edges: [] },
    editNode: null,
  });
  assert.ok(hero, 'expected Extrude feature hero');
  const depthParam = hero.params[0];
  assert.ok(depthParam);

  let commitCalls = 0;
  let notifyCalls = 0;
  let cancelCalls = 0;
  let lastCommittedDoc: StudioDoc | null = null;
  const skipNextBlurRef = { current: false };

  const commitDraft = (raw: string) => {
    const parsed = Number(raw.trim());
    if (!Number.isFinite(parsed) || Math.abs(parsed - depthParam.value) < 1e-9) return;
    const res = applyFeatureHeroParamEdit(doc, hero.nodeIndex, depthParam.key, parsed);
    assert.equal(res.ok, true);
    if (!res.ok) return;
    commitCalls += 1;
    lastCommittedDoc = res.nextDoc;
    notifyCalls += 1;
  };

  const handlers = createHeroParamBlurHandlers({
    skipNextBlurRef,
    commitDraft,
    cancelDraft: () => { cancelCalls += 1; },
  });

  // 1) Enter triggers synchronous blur() while DOM value is still '35' and closure param.value is still 20
  let stopped = false;
  let prevented = false;
  const enterTarget = {
    value: '35',
    blur() {
      // Simulate real browser firing onBlur synchronously inside input.blur()
      handlers.onBlur({ currentTarget: enterTarget });
    },
  };
  handlers.onKeyDown({
    key: 'Enter',
    currentTarget: enterTarget,
    stopPropagation: () => { stopped = true; },
    preventDefault: () => { prevented = true; },
  });

  assert.equal(stopped, true);
  assert.equal(prevented, true);
  assert.equal(commitCalls, 1, 'Enter + synchronous blur must commit strictly ONCE (1 Undo entry)');
  assert.equal(notifyCalls, 1, 'Enter + synchronous blur must toast strictly ONCE');
  assert.equal(skipNextBlurRef.current, false, 'skip flag resets cleanly after consuming Enter blur');
  assert.equal((lastCommittedDoc?.nodes[1] as { height?: number })?.height, 35);

  // 2) Escape resets draft and fires synchronous blur() while DOM value is still '50' -> 0 commits!
  const escTarget = {
    value: '50',
    blur() {
      handlers.onBlur({ currentTarget: escTarget });
    },
  };
  handlers.onKeyDown({
    key: 'Escape',
    currentTarget: escTarget,
    stopPropagation: () => {},
    preventDefault: () => {},
  });

  assert.equal(cancelCalls, 1, 'Escape must invoke cancelDraft');
  assert.equal(commitCalls, 1, 'Escape + synchronous blur must NOT commit cancelled draft');
  assert.equal(notifyCalls, 1, 'Escape + synchronous blur must NOT emit toast');

  // 3) If blur() did not fire (synthetic/unfocused), focus/change resetSkip() still allows subsequent normal blur commit
  handlers.onKeyDown({
    key: 'Escape',
    currentTarget: { value: '99', blur() {} },
    stopPropagation: () => {},
    preventDefault: () => {},
  });
  assert.equal(skipNextBlurRef.current, true);
  handlers.resetSkip();
  handlers.onBlur({ currentTarget: { value: '42' } });
  assert.equal(commitCalls, 2, 'Normal blur after resetSkip commits once');
  assert.equal((lastCommittedDoc?.nodes[1] as { height?: number })?.height, 42);
});

test('#322 [1-3]: NamedInspectionViews, BodySelectionQuery, and SavedBodySelections render 100% localized KO strings', () => {
  const doc0 = makeExtrudeDoc(20);
  const evaluated = evaluateDoc(doc0, 1);
  assert.equal(evaluated.ok, true);
  const bodies = evaluated.ok ? evaluated.bodies : [];
  assert.ok(bodies.length > 0);
  const docWithSaved = withNamedSelections(doc0, [
    { id: 'sel-1', name: 'Bracket Group', bodyKeys: [bodies[0].key, 'missing-body-key'] },
  ]);

  const inspectionHtml = withMockLocale('ko', () => renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(NamedInspectionViews, {
        selectedKeys: [bodies[0].key],
        inspection: {
          rows: [
            { id: 'v1', name: 'Top', active: true, stale: false },
            { id: 'v2', name: 'Old', active: false, stale: true, staleReason: '원본 누락' },
          ],
          renameScope: {},
          canCapture: true,
          canRestore: true,
          reason: undefined,
          capture: () => true,
          apply: () => true,
          update: () => true,
          rename: () => true,
          remove: () => {},
          restore: () => true,
        } as unknown as Parameters<typeof NamedInspectionViews>[0]['inspection'],
      }),
    ),
  ));
  assert.ok(inspectionHtml.includes('· 활성'));
  assert.ok(inspectionHtml.includes('· 만료됨'));
  assert.ok(!inspectionHtml.includes('· active'));
  assert.ok(!inspectionHtml.includes('· stale'));
  assert.ok(!inspectionHtml.includes('Save up to two camera'));

  const queryHtml = withMockLocale('ko', () => renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(BodySelectionQuery, {
        doc: doc0,
        bodies,
        owner: {},
        blocked: null,
        onSelect: () => true,
      }),
    ),
  ));
  assert.ok(queryHtml.includes('현재 표시된 기본 바디만 대상입니다'));
  assert.ok(queryHtml.includes('이름 조건을 입력하거나 재질 조건을 선택하세요.'));
  assert.ok(queryHtml.includes('미지정'));
  assert.ok(!queryHtml.includes('Enter a name condition'));
  assert.ok(!queryHtml.includes('matching bodies'));

  const savedEmptyHtml = withMockLocale('ko', () => renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(SavedBodySelections, {
        doc: doc0,
        bodies,
        selectedBodyIndices: [0],
        owner: {},
        blocked: null,
        onSelect: () => true,
        onCommit: () => true,
      }),
    ),
  ));
  assert.ok(savedEmptyHtml.includes('하나 이상의 최상위 바디를 선택하면'));
  assert.ok(!savedEmptyHtml.includes('Select one or more top-level bodies'));

  const savedListHtml = withMockLocale('ko', () => renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(SavedBodySelections, {
        doc: docWithSaved,
        bodies,
        selectedBodyIndices: [0],
        owner: {},
        blocked: null,
        onSelect: () => true,
        onCommit: () => true,
      }),
    ),
  ));
  assert.ok(savedListHtml.includes('· 1개 누락'));
  assert.ok(!savedListHtml.includes('missing'));
});

test('#322 [4]: DesignHealthPill localizes all status badgeText, summaryCaption, categories & actions in KO', () => {
  const tKo = (key: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) => studioT('ko', key, vars);
  const baseCounts: DesignHealthReport['counts'] = {
    specTotal: 0,
    specPass: 0,
    specFail: 0,
    specUnknown: 0,
    clashes: 0,
    interferenceFailures: 0,
    printWarnings: 0,
    refProblems: 0,
    assemblyProblems: 0,
    stabilityIssues: 0,
    evaluationFailed: false,
    failTotal: 0,
    warnTotal: 0,
  };

  const failReport: DesignHealthReport = {
    status: 'fail',
    badgeText: '✗ 2 fails',
    counts: { ...baseCounts, specTotal: 2, specPass: 1, specFail: 1, clashes: 1, failTotal: 2, warnTotal: 1 },
    items: [
      { id: 'c1', category: 'interference', severity: 'fail', label: 'Clash A/B', detail: 'Overlap 2 mm³', bodyIndices: [0] },
      {
        id: 'd1',
        category: 'dfm',
        severity: 'warn',
        label: 'Thin wall',
        detail: '0.6 mm < 1.0 mm',
        quickFix: { kind: 'set-param', label: 'Thicken to 1.2 mm', paramName: 't', value: 1.2 },
      },
    ],
  };

  assert.equal(formatDesignHealthBadge(failReport, tKo), '✗ 오류 2건');
  assert.equal(formatDesignHealthSummary(failReport, tKo), '스펙 1/2 · 오류 2건 · 경고 1건');
  assert.equal(
    formatDesignHealthBadge({ ...failReport, status: 'warn', badgeText: '⚠ 1 check', counts: { ...baseCounts, failTotal: 0, warnTotal: 1 } }, tKo),
    '⚠ 경고 1건',
  );
  assert.equal(
    formatDesignHealthBadge({ ...failReport, status: 'ok', badgeText: '✓ Spec 2/2', counts: { ...baseCounts, specTotal: 2, specPass: 2 } }, tKo),
    '✓ 스펙 2/2',
  );
  assert.equal(
    formatDesignHealthBadge({ ...failReport, status: 'ok', badgeText: '✓ Checks ok', counts: baseCounts }, tKo),
    '✓ 점검 통과',
  );
  assert.equal(
    formatDesignHealthBadge({ ...failReport, status: 'idle', badgeText: 'Checking…', counts: baseCounts }, tKo),
    '점검 중…',
  );
  assert.equal(
    formatDesignHealthSummary({ ...failReport, status: 'ok', counts: baseCounts }, tKo),
    '모든 점검 통과',
  );
  assert.equal(
    formatDesignHealthSummary({ ...failReport, status: 'idle', counts: baseCounts }, tKo),
    '활성 점검 없음',
  );

  const html = withMockLocale('ko', () => renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(DesignHealthPill, {
        report: failReport,
        defaultOpen: true,
        onSelectEntities: () => {},
        onApplyQuickFix: () => {},
        onFixWithAi: () => {},
      }),
    ),
  ));
  assert.ok(html.includes('<span class="health-pill-text">✗ 오류 2건</span>'));
  assert.ok(html.includes('스펙 1/2 · 오류 2건 · 경고 1건'));
  assert.ok(html.includes('간섭'));
  assert.ok(html.includes('위치 찾기'));
  assert.ok(html.includes('빠른 수정'));
  assert.ok(html.includes('AI로 수정'));
  assert.ok(html.includes('AI로 모두 수정 (2)'));
  assert.ok(!html.includes('>✗ 2 fails<'));
});

test('#322 [5-6]: SelectionInspector Print Face / mixed selection / Diagnostics KO i18n + Construct ribbon key + 100% parity', () => {
  const doc = makeExtrudeDoc(20);
  const evaluated = evaluateDoc(doc, 1);
  assert.equal(evaluated.ok, true);
  if (!evaluated.ok) return;

  const mixedHtml = withMockLocale('ko', () => renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(SelectionInspector, {
        model: { doc, evaluated: doc, bodies: evaluated.bodies, fresh: true, busy: false, massReady: true },
        selection: {
          bodies: [],
          faces: [{ body: 0, face: 0 }],
          edges: [{ body: 0, edge: 0 }],
          vertices: [],
        },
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
      }),
    ),
  ));
  assert.ok(mixedHtml.includes('선택 · 면 1개, 모서리 1개'));
  assert.ok(mixedHtml.includes('Z=0 정렬 (Ctrl+B)'));
  assert.ok(!mixedHtml.includes('SELECTION ·'));
  assert.ok(!mixedHtml.includes('Set Z=0 (Ctrl+B)'));

  const bodyHtml = withMockLocale('ko', () => renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(SelectionInspector, {
        model: { doc, evaluated: doc, bodies: evaluated.bodies, fresh: true, busy: false, massReady: true },
        selection: { bodies: [0], faces: [], edges: [], vertices: [] },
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
      }),
    ),
  ));
  assert.ok(bodyHtml.includes('질량 계산 방식'));
  assert.ok(bodyHtml.includes('밀도 (SI)'));
  assert.ok(bodyHtml.includes('관성 모멘트'));
  assert.ok(bodyHtml.includes('질량 중심 기준'));
  assert.ok(bodyHtml.includes('식별자'));
  assert.ok(bodyHtml.includes('단위'));
  assert.ok(bodyHtml.includes('메시 면 수'));
  assert.ok(!bodyHtml.includes('>Mass method '));
  assert.ok(!bodyHtml.includes('>Density SI '));
  assert.ok(!bodyHtml.includes('>Identity '));
  assert.ok(!bodyHtml.includes('>Units '));

  assert.equal(studioT('en', 'ribbon.group.construct'), 'Construct');
  assert.equal(studioT('ko', 'ribbon.group.construct'), '구성');

  assert.deepEqual(Object.keys(koLocale).sort(), Object.keys(enLocale).sort());
});
