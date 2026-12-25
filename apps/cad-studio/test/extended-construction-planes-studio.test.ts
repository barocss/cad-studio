import assert from 'node:assert/strict';
import test from 'node:test';
import { commands, type Ctx } from '@barocss/cad-model/app';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { CONSTRUCTION_PLANE_COMMANDS, DESIGN_QUICK_COMMANDS, contextualActionChips } from '../src/app/modelRail';
import { buildConstructionPlaneVisuals } from '../src/viewport/constructionPlanes';
import { prepareSketchLaunch, resolveActiveConstructionPlaneRef } from '../src/sketch/sketchLaunch';
import { withOffsetPlaneEditHandles } from '../src/viewport/gizmos/historyEditGizmo';
import {
  formatTreeFeatureLabel,
  translateNodeChoiceLabel,
  translateNodeFieldLabel,
  translateNoticeText,
} from '../src/i18n/fieldsRibbonI18n';
import { localizePrereqReason } from '../src/app/commandPrereq';
import { resolveCurvePatternGuideSpec } from '../src/viewport/curvePatternGuide';

test('Studio rail exposes construction plane commands including offset-plane and contextual chips without disturbing Design quick rail', () => {
  assert.equal(DESIGN_QUICK_COMMANDS.length, 6);
  assert.deepEqual(CONSTRUCTION_PLANE_COMMANDS.map(c => c.id), [
    'offset-plane',
    'plane-along-path',
    'tangent-plane',
    'plane-at-angle',
    'three-point-plane',
    'midplane',
    'construct-point',
    'construct-axis',
  ]);

  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 15 });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 30 });
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [30, 0], max: [60, 20] });
  doc = withNode(doc, { kind: 'extrude', sketch: 2, height: 20 });
  const ev = evaluateDoc(doc, 1);
  assert.ok(ev.ok);

  const curvedIdx = ev.bodies[0].mesh.faces.findIndex(f => f.kind === 'curved');
  assert.ok(curvedIdx >= 0);
  const curvedChips = contextualActionChips({
    doc,
    bodies: ev.bodies,
    selection: { bodies: [], faces: [{ body: 0, face: curvedIdx }], edges: [], sketches: [] },
  }, true).map(c => c.command.id);
  assert.ok(curvedChips.includes('tangent-plane'));

  const boxFaces = ev.bodies[1].mesh.faces.filter(f => f.kind === 'plane');
  assert.ok(boxFaces.length >= 2);
  const singlePlanarChips = contextualActionChips({
    doc,
    bodies: ev.bodies,
    selection: { bodies: [], faces: [{ body: 1, face: boxFaces[0].index }], edges: [], sketches: [] },
  }, true).map(c => c.command.id);
  assert.ok(singlePlanarChips.includes('offset-plane'));
  const sameBodyTwoFaceChips = contextualActionChips({
    doc,
    bodies: ev.bodies,
    selection: { bodies: [], faces: [{ body: 1, face: boxFaces[0].index }, { body: 1, face: boxFaces[1].index }], edges: [], sketches: [] },
  }, true).map(c => c.command.id);
  assert.ok(sameBodyTwoFaceChips.includes('midplane'));

  const crossBodyChips = contextualActionChips({
    doc,
    bodies: ev.bodies,
    selection: { bodies: [], faces: [{ body: 0, face: 0 }, { body: 1, face: 0 }], edges: [], sketches: [] },
  }, true).map(c => c.command.id);
  assert.deepEqual(crossBodyChips, ['align']);
});

test('buildConstructionPlaneVisuals renders all 4 new plane kinds, live previews, and consumed parent fallbacks', () => {
  let doc: StudioDoc = emptyDoc();
  // 0..1: cylinder
  doc = withNode(doc, { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 16 });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 36 });
  // 2: tangent-plane on cylinder side
  doc = withNode(doc, {
    kind: 'tangent-plane',
    name: 'CylTan',
    source: { parent: { node: 1, side: 'solid' }, faces: ['n1.side0'] },
    angleDeg: 0,
  });
  // 3..4: extrude boss on tangent-plane + hole consuming cylinder (proves consumed parent fallback works!)
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', planeRef: 2, min: [-5, -5], max: [5, 5] });
  doc = withNode(doc, { kind: 'extrude', sketch: 3, height: 10 });
  doc = withNode(doc, { kind: 'hole', parent: { node: 1, side: 'solid' }, planeRef: 2, center: [0, 0], radius: 2, depth: 20 });

  // 6..7: box
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [40, -10], max: [70, 10] });
  doc = withNode(doc, { kind: 'extrude', sketch: 6, height: 24 });
  // 8: plane-at-angle
  doc = withNode(doc, {
    kind: 'plane-at-angle',
    name: 'Tilt45',
    axis: { kind: 'datum', axis: 'y' },
    angleDeg: 45,
  });
  // 9: three-point-plane
  doc = withNode(doc, {
    kind: 'three-point-plane',
    name: 'Tri3',
    points: [
      { kind: 'point', point: [40, -10, 24] },
      { kind: 'point', point: [70, -10, 24] },
      { kind: 'point', point: [40, 10, 4] },
    ],
  });
  // 10: midplane
  doc = withNode(doc, {
    kind: 'midplane',
    name: 'MidX',
    a: { kind: 'face', parent: { node: 7, side: 'solid' }, faces: ['n7.side3'] },
    b: { kind: 'face', parent: { node: 7, side: 'solid' }, faces: ['n7.side1'] },
  });

  const ev = evaluateDoc(doc, 1);
  assert.ok(ev.ok);

  const angleCmd = commands.find(c => c.id === 'plane-at-angle')!;
  const ctx: Ctx = { doc, bodies: ev.bodies, selection: { bodies: [], faces: [], edges: [], sketches: [] } };
  const visuals = buildConstructionPlaneVisuals(doc, {
    cmd: angleCmd,
    ctx,
    values: { axis: 'datum:x', angleDeg: 30, referencePlane: 'auto', flip: 'forward', name: '' },
    preview: 'ok',
  }, 2);

  // 4 saved planes + 1 live preview
  assert.equal(visuals.length, 5);
  const tanVis = visuals.find(v => v.kind === 'tangent-plane');
  assert.ok(tanVis?.contactPoint && tanVis.selected === true);
  const angVis = visuals.find(v => v.kind === 'plane-at-angle' && !v.preview);
  assert.ok(angVis?.axisLine);
  const triVis = visuals.find(v => v.kind === 'three-point-plane');
  assert.equal(triVis?.referencePoints?.length, 3);
  const midVis = visuals.find(v => v.kind === 'midplane');
  assert.ok(Math.abs(midVis!.origin[0] - 55) <= 1e-6);
  const previewVis = visuals.find(v => v.preview);
  assert.ok(previewVis);
});

test('#1687: plane-along-path pre-selection binds sketch plane, KO localization parity & curve-pattern out-of-range guide suppression', () => {
  let doc: StudioDoc = { version: 1, nodes: [] };
  doc = withNode(doc, {
    kind: 'skeleton',
    id: 'n0',
    points: [[0, 0, 0], [20, 0, 10], [40, 20, 20]],
    segments: [[0, 1], [1, 2]],
  });
  doc = withNode(doc, {
    kind: 'plane-along-path',
    id: 'n1',
    source: { kind: 'skeleton', skeleton: 0 },
    t: 0,
  });
  doc = withNode(doc, {
    kind: 'offset-plane',
    id: 'n2',
    plane: 'xy',
    offset: 15,
  });

  // 1. Pre-selected plane-along-path via editNode binds directly to sketch launch (not XY fallback)
  assert.equal(resolveActiveConstructionPlaneRef(doc, 1, null), 1);
  const ctx: Ctx = { doc, bodies: [], selection: { bodies: [], faces: [], edges: [], sketches: [] } };
  const launch = prepareSketchLaunch({
    command: 'sketch',
    doc,
    ctx,
    hasPlacedSelection: false,
    constructionPlaneRef: 1,
  });
  assert.equal(launch.ok, true);
  if (launch.ok) {
    assert.equal(launch.sketch.anchor?.kind, 'construction');
    assert.equal(launch.sketch.anchor?.planeRef, 1);
    assert.ok(Math.abs(launch.sketch.plane.normal[0]) > 0.5, 'normal must follow 3D path tangent, not XY (0,0,1)');
  }

  // 2. Active edit command for offset-plane also resolves as pre-selected construction plane
  const dummyEditCmd = { id: 'edit', label: 'Edit', icon: 'cad-sketch', group: 'create', available: () => ({ ok: true }) } as never;
  const wrappedOffsetEdit = withOffsetPlaneEditHandles(dummyEditCmd, 2, doc.nodes);
  assert.equal(resolveActiveConstructionPlaneRef(doc, null, wrappedOffsetEdit), 2);

  // 3. KO localization for plane-along-path panel, dropdown, curve pattern prereq, and unstitch/sew
  assert.equal(formatTreeFeatureLabel('Plane along path · t=0', 'ko'), '경로 수직 평면 · t=0');
  assert.equal(translateNodeFieldLabel('ko', 'Position by'), '위치 기준');
  assert.equal(translateNodeFieldLabel('ko', 'Measure from'), '측정 시작점');
  assert.equal(translateNodeChoiceLabel('ko', 'Ratio (0-1)'), '비율 (0-1)');
  assert.equal(translateNodeChoiceLabel('ko', 'Ratio (0–1)'), '비율 (0–1)');
  assert.equal(translateNodeChoiceLabel('ko', 'Start'), '시작');
  assert.equal(translateNodeChoiceLabel('ko', 'Along tangent (+T)'), '접선 방향 (+T)');
  assert.equal(localizePrereqReason('Select one body to pattern along a curve.', 'ko'), '곡선을 따라 패턴 배치할 바디 1개를 선택하세요.');
  assert.equal(formatTreeFeatureLabel('Unstitch surface', 'ko'), '곡면 분리');
  assert.equal(formatTreeFeatureLabel('Sew 6 surfaces', 'ko'), '곡면 6개 봉합');
  assert.equal(
    translateNoticeText('ko', 'the surfaces are not all joined into one shell (Unstitch Surface 1 #1, Unstitch Surface 1 #2)'),
    '모든 곡면이 하나의 셸로 결합되지 않았습니다 (곡면 분리 1 #1, 곡면 분리 1 #2).',
  );

  // 4. Curve pattern guide suppresses clamped 64x preview when count exceeds 64 (e.g. 200)
  assert.equal(
    resolveCurvePatternGuideSpec(doc, [], { guide: 'skeleton:0', spacingMode: 'count', count: 200 }),
    null,
    'out-of-range count=200 must suppress curve pattern guide preview instead of clamping to 64x',
  );
  const validGuide = resolveCurvePatternGuideSpec(doc, [], { guide: 'skeleton:0', spacingMode: 'count', count: 6 });
  assert.ok(validGuide && validGuide.count === 6, 'valid count=6 must still render 6x guide stations');
});

test('buildConstructionPlaneVisuals hides committed planes in hiddenIndices while keeping unhidden planes visible', () => {
  let doc: StudioDoc = { version: 1, nodes: [] };
  doc = withNode(doc, { kind: 'offset-plane', id: 'p0', plane: 'xy', offset: 10 });
  doc = withNode(doc, { kind: 'offset-plane', id: 'p1', plane: 'xy', offset: 25 });
  const allVis = buildConstructionPlaneVisuals(doc, null, null);
  assert.equal(allVis.length, 2);
  const hiddenVis = buildConstructionPlaneVisuals(doc, null, null, new Set([1]));
  assert.equal(hiddenVis.length, 1);
  assert.equal(hiddenVis[0]?.index, 0);
});
