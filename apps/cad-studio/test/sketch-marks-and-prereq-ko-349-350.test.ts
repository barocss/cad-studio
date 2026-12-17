import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import { commands, type Ctx } from '@barocss/cad-model/app';
import { xyPlane, type Polygon } from '@barocss/cad-model/sketch';
import { STUDIO_LOCALE_STORAGE_KEY, t as studioT } from '../src/i18n/studioI18n';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { enMessages as enLocale } from '../src/i18n/locales/index.js';
import { koMessages as koLocale } from '../src/i18n/locales/index.js';
import { classifyCommandPrereq } from '../src/app/commandPrereq';
import { wrapCombineCommand } from '../src/app/combineCommand';
import { InlineSketchDimension } from '../src/ui/InlineSketchDimension';
import { sketchMarks } from '../src/ui/SketchMarks';
import { SelectionInspector } from '../src/ui/SelectionInspector';
import type { SketchLengthLabelLayout } from '../src/viewport/sketchLengthLabelLayout';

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

function makeSingleBodyDoc(): { doc: StudioDoc; bodies: BodyResult[] } {
  let doc: StudioDoc = withNode(emptyDoc(), {
    kind: 'sketch',
    profile: 'rectangle',
    plane: xyPlane(),
    min: [-20, -15],
    max: [20, 15],
  });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 12 });
  const ev = evaluateDoc(doc, 1);
  assert.equal(ev.ok, true);
  if (!ev.ok) throw new Error('evaluateDoc failed');
  assert.equal(ev.bodies.length, 1);
  return { doc, bodies: ev.bodies };
}

test('#349 [1]: InlineSketchDimension renders localized KO tooltips and aria-labels for arc/driving/driven modes', () => {
  const htmlKo = withMockLocale('ko', () => renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(InlineSketchDimension, {
        at: [200, 150],
        area: { x: 0, y: 0, width: 800, height: 600 },
        value: 15,
        label: '반지름 1',
        driving: true,
        arc: true,
        onConfirm: () => {},
        onClose: () => {},
        onTabNext: () => {},
        onAxis: () => {},
      }),
    ),
  ));

  assert.match(htmlKo, /aria-label="원호 크기 모드"/);
  assert.match(htmlKo, /aria-label="반지름 모드"/);
  assert.match(htmlKo, /title="반지름 편집"/);
  assert.match(htmlKo, /aria-label="지름 모드"/);
  assert.match(htmlKo, /title="지름 편집"/);
  assert.match(htmlKo, /수식 또는 이름 = 값 입력, R \/ Ø 전환 · Esc 취소 · Tab 다음 치수 · A 정렬 · H 수평 · V 수직/);
  assert.doesNotMatch(htmlKo, /Arc size mode|Radius mode|Diameter mode|Edit radius|Edit diameter|Enter to set size|Type a value/);

  const htmlEn = withMockLocale('en', () => renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(InlineSketchDimension, {
        at: [200, 150],
        area: { x: 0, y: 0, width: 800, height: 600 },
        value: 15,
        label: 'Radius 1',
        driving: true,
        arc: true,
        onConfirm: () => {},
        onClose: () => {},
        onTabNext: () => {},
        onAxis: () => {},
      }),
    ),
  ));

  assert.match(htmlEn, /aria-label="Arc size mode"/);
  assert.match(htmlEn, /title="Edit radius"/);
  assert.match(htmlEn, /title="Edit diameter"/);
  assert.ok(htmlEn.includes(enLocale['sketch.dim.titleArc'] + enLocale['sketch.dim.titleTabNext'] + enLocale['sketch.dim.titleAxisKeys']));
});

test('#349 [2]: sketchMarks renders KO dimension chip tooltip and manual label reset aria/title', () => {
  const poly: Polygon = {
    kind: 'polygon',
    points: [[0, 0], [40, 0], [40, 20], [0, 20]],
    closed: true,
    lengths: { 0: 40 },
  };
  const project = (x: number, y: number): [number, number] => [200 + x * 4, 200 - y * 4];
  const outlinePath = (i: number): readonly [number, number][] => [
    project(poly.points[i][0], poly.points[i][1]),
    project(poly.points[(i + 1) % poly.points.length][0], poly.points[(i + 1) % poly.points.length][1]),
  ];
  const lengthLabelLayout: SketchLengthLabelLayout = {
    position: label => (label.index === 0 ? 12 : undefined),
    handlers: () => ({
      onPointerDown: () => {},
      onPointerMove: () => {},
      onPointerUp: () => {},
      onPointerCancel: () => {},
      onLostPointerCapture: () => {},
      onClick: () => {},
      onDoubleClick: () => {},
    }),
    reset: () => {},
  };

  const marksKo = withMockLocale('ko', () => sketchMarks({
    shape: poly,
    project,
    outlinePath,
    view: { width: 800, height: 600 },
    outlineLabels: [],
    referenceAnchors: new Map(),
    picked: [],
    hover: null,
    editDim: null,
    lengthLabelLayout,
    canDragLengthLabels: true,
  }));

  const svgMarkup = renderToStaticMarkup(createElement('svg', null, ...marksKo.svg));
  const htmlMarkup = renderToStaticMarkup(createElement('div', null, marksKo.html));

  assert.match(svgMarkup, /드래그하여 이동 · 더블클릭하여 편집/);
  assert.doesNotMatch(svgMarkup, /drag to move|double-click to edit/i);
  assert.match(htmlMarkup, /라벨 위치 초기화/);
  assert.doesNotMatch(htmlMarkup, /Reset .* label position/);
});

test('#349 [3]: Slot overlay labels and min-size refusals use i18n keys with KO strings', () => {
  assert.equal(studioT('ko', 'sketch.slot.centerLength'), '슬롯 중심 길이');
  assert.equal(studioT('ko', 'sketch.slot.width'), '슬롯 폭');
  assert.equal(studioT('ko', 'sketch.slot.errLengthMin'), '슬롯 길이는 0.5 mm 이상이어야 합니다.');
  assert.equal(studioT('ko', 'sketch.slot.errWidthMin'), '슬롯 폭은 0.5 mm 이상이어야 합니다.');

  const overlaySrc = readFileSync(resolve(process.cwd(), 'src/viewport/sketchOverlay.tsx'), 'utf8');
  assert.match(overlaySrc, /sketch\.slot\.centerLength/);
  assert.match(overlaySrc, /sketch\.slot\.width/);
  assert.doesNotMatch(overlaySrc, /'Slot center length'/);
  assert.doesNotMatch(overlaySrc, /'Slot width'/);

  const actionsSrc = readFileSync(resolve(process.cwd(), 'src/viewport/studioSketchViewportActions.ts'), 'utf8');
  assert.match(actionsSrc, /sketch\.slot\.errLengthMin/);
  assert.match(actionsSrc, /sketch\.slot\.errWidthMin/);
  assert.doesNotMatch(actionsSrc, /'Slot length must be at least 0\.5 mm\.'/);
  assert.doesNotMatch(actionsSrc, /'Slot width must be at least 0\.5 mm\.'/);
});

function makeCylinderDoc(): { doc: StudioDoc; bodies: BodyResult[] } {
  let doc: StudioDoc = withNode(emptyDoc(), {
    kind: 'sketch',
    profile: 'circle',
    plane: xyPlane(),
    center: [0, 0],
    radius: 15,
  });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 20 });
  const ev = evaluateDoc(doc, 1);
  assert.equal(ev.ok, true);
  if (!ev.ok) throw new Error('evaluateDoc failed');
  assert.equal(ev.bodies.length, 1);
  return { doc, bodies: ev.bodies };
}

test('#350 [1]: SelectionInspector renders localized KO edge length basis, copy scope InfoTip, and body bounds titles', () => {
  const { doc, bodies } = makeCylinderDoc();

  const renderInspector = (selection: Ctx['selection']) => withMockLocale('ko', () => renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(SelectionInspector, {
        model: { doc, evaluated: doc, bodies, fresh: true, busy: false, massReady: true },
        selection,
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
        },
      }),
    ),
  ));

  // Cylinder circular edge has lengthBasis ('native' or 'display mesh') and copy-scope InfoTip
  const circularEdgeIdx = bodies[0].mesh.edges.findIndex(e => !e.straight);
  assert.ok(circularEdgeIdx >= 0, 'expected circular edge on cylinder');
  const edgeHtml = renderInspector({ faces: [], edges: [{ body: 0, edge: circularEdgeIdx }], bodies: [] });
  assert.match(edgeHtml, /정확한 네이티브 B-Rep 곡선 길이|표시 폴리라인 현 길이 합계/);
  assert.match(edgeHtml, /모서리 복사 범위/);
  assert.doesNotMatch(edgeHtml, /Display polyline chord sum|Exact native B-Rep curve length|Exact native B-rep curve length|Edge copy scope/);

  const bodyHtml = renderInspector({ faces: [], edges: [], bodies: [0] });
  assert.match(bodyHtml, /정확한 네이티브 B-Rep 외접 경계|표시 메시 바운딩 박스/);
  assert.doesNotMatch(bodyHtml, /Exact native B-Rep enclosing bounds|Exact native B-rep enclosing bounds|Display mesh bounding box/);
});

test('#350 [2]: Combine unavailable reason & classifyCommandPrereq classify KO & EN reasons cleanly', () => {
  const { doc, bodies } = makeSingleBodyDoc();
  const singleBodyCtx: Ctx = { doc, bodies, selection: { faces: [], edges: [], bodies: [] } };
  const baseUnion = commands.find(c => c.id === 'union');
  assert.ok(baseUnion, 'union command exists');
  const wrapped = wrapCombineCommand(baseUnion);

  withMockLocale('ko', () => {
    const avail = wrapped.available(singleBodyCtx);
    assert.equal(avail.ok, false);
    if (avail.ok) return;
    assert.equal(avail.reason, '결합하려면 솔리드 바디가 2개 이상 필요합니다.');
    const prereq = classifyCommandPrereq(avail.reason);
    assert.equal(prereq.kind, 'bodies');
    assert.equal(prereq.badge, '2+B');
    assert.equal(prereq.pill, '필수: 바디 2개 이상');

    const curvedRevolve = classifyCommandPrereq('평면 면을 선택하세요. 곡면은 회전 기준 평면이 없습니다.');
    assert.equal(curvedRevolve.kind, 'flat-face');
    assert.equal(curvedRevolve.badge, 'Flat');
    assert.equal(curvedRevolve.pill, '필수: 평면 면');

    const sketchOrFace = classifyCommandPrereq('먼저 평면 면 또는 완성된 스케치를 선택하세요.');
    assert.equal(sketchOrFace.kind, 'sketch-or-face');
    assert.equal(sketchOrFace.badge, 'Sk/F');
    assert.equal(sketchOrFace.pill, '필수: 스케치 또는 면');

    const surface = classifyCommandPrereq('먼저 열린 시트 또는 곡면을 선택하세요.');
    assert.equal(surface.kind, 'surface');
    assert.equal(surface.badge, 'Surf');
    assert.equal(surface.pill, '필수: 곡면');

    const edge = classifyCommandPrereq('모서리를 1개 이상 선택하세요.');
    assert.equal(edge.kind, 'edge');
    assert.equal(edge.badge, 'Edge');
    assert.equal(edge.pill, '필수: 모서리');

    const fallback = classifyCommandPrereq('알 수 없는 조건입니다.');
    assert.equal(fallback.kind, 'selection');
    assert.equal(fallback.badge, 'Sel');
    assert.equal(fallback.pill, '필수: 선택');
  });

  withMockLocale('en', () => {
    const avail = wrapped.available(singleBodyCtx);
    assert.equal(avail.ok, false);
    if (avail.ok) return;
    const prereq = classifyCommandPrereq(avail.reason);
    assert.equal(prereq.kind, 'bodies');
    assert.equal(prereq.badge, '2+B');
    assert.equal(prereq.pill, 'Requires: 2+ Bodies');
  });
});

test('#349/#350 [3]: en.json and ko.json maintain 100% key parity', () => {
  const enKeys = Object.keys(enLocale).sort();
  const koKeys = Object.keys(koLocale).sort();
  assert.deepEqual(enKeys, koKeys);
});
