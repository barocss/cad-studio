import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { arcOf, type P2, type SketchShape } from '@barocss/cad-model/sketch';
import {
  exportVectorNetworkToSketchShapes,
  moveVectorNetworkVertex,
  splitVectorNetworkSegmentAtT,
  unifySketchVectorNetwork,
} from '../src/sketch/canvasVectorNetwork.ts';
import { classifySketchLayerItems } from '../src/ui/SketchLayersPanel.tsx';
import { enMessages as enJson } from '../src/i18n/locales/index.js';
import { koMessages as koJson } from '../src/i18n/locales/index.js';
import { findMissingI18nKeys, t } from '../src/i18n/studioI18n.ts';

test('#126 3-Point Arc midpoint split (1x..5x) uses exact kernel arcOf and NEVER detaches into separate pieces', () => {
  const startPt: P2 = [0, 0];
  const endPt: P2 = [40, 0];
  const bulge = 0.5; // 106.26° arc
  const origArc = arcOf(startPt, endPt, bulge);
  assert.ok(origArc, 'kernel arcOf must resolve original arc');

  const openArcShape: SketchShape = {
    kind: 'polygon',
    points: [startPt, endPt],
    bulges: [bulge, 0],
    closed: false,
    pending: false,
  };

  let net = unifySketchVectorNetwork({
    plane: 'xy',
    tool: 'select',
    shape: openArcShape,
    done: [],
    picked: [],
    editDim: null,
  }).network;

  assert.equal(net.vertices.length, 2);
  assert.equal(net.segments.length, 1);
  assert.equal(net.segments[0].sourceShapeIndex, 0);

  // Split 1st time at t = 0.5
  const split1 = splitVectorNetworkSegmentAtT(net, net.segments[0].id, 0.5);
  assert.equal(split1.ok, true);
  if (!split1.ok) return;
  net = split1.next;

  const insertedV1 = net.vertices.find(v => v.id === split1.insertedVertexId);
  assert.ok(insertedV1, 'inserted vertex must exist');
  assert.equal(insertedV1.sourceShapeIndex, 0, 'sourceShapeIndex must propagate to inserted vertex');
  assert.ok(net.segments.every(s => s.sourceShapeIndex === 0), 'sourceShapeIndex must propagate to both sub-arcs');

  // Verify split midpoint lies mathematically on original circle
  const distFromCenter = Math.hypot(insertedV1.x - origArc.center[0], insertedV1.y - origArc.center[1]);
  assert.ok(Math.abs(distFromCenter - origArc.radius) < 0.05, `split point must lie on exact arc (err=${Math.abs(distFromCenter - origArc.radius)})`);

  // Export MUST stay strictly 1 continuous open polygon (3 points, 2 arc bulges)
  const exp1 = exportVectorNetworkToSketchShapes(net);
  assert.equal(exp1.length, 1, `expected 1 continuous open arc after 1st split, got ${exp1.length}`);
  assert.equal(exp1[0].kind, 'polygon');
  if (exp1[0].kind === 'polygon') {
    assert.equal(exp1[0].closed, false);
    assert.equal(exp1[0].points.length, 3);
    assert.equal((exp1[0].bulges ?? []).filter(b => Math.abs(b) > 1e-4).length, 2);
  }

  // Split 4 more times (including splitting the 2nd segment first so array order is non-sequential!)
  for (let step = 0; step < 4; step++) {
    const segIdx = step % 2 === 0 ? net.segments.length - 1 : Math.floor(net.segments.length / 2);
    const seg = net.segments[segIdx];
    const sp = splitVectorNetworkSegmentAtT(net, seg.id, 0.5);
    assert.equal(sp.ok, true, `split #${step + 2} failed`);
    if (!sp.ok) return;
    net = sp.next;

    const exp = exportVectorNetworkToSketchShapes(net);
    assert.equal(exp.length, 1, `after split #${step + 2}, open arc MUST remain 1 single continuous path (got ${exp.length})`);
    assert.equal(exp[0].kind, 'polygon');
    if (exp[0].kind === 'polygon') {
      assert.equal(exp[0].closed, false);
      assert.equal(exp[0].points.length, 3 + step + 1);
    }
  }

  // Dragging the inserted midpoint stretches BOTH adjacent sub-arcs smoothly together (still 1 continuous path!)
  const movedNet = moveVectorNetworkVertex(net, split1.insertedVertexId, [insertedV1.x, insertedV1.y + 8]);
  const expMoved = exportVectorNetworkToSketchShapes(movedNet);
  assert.equal(expMoved.length, 1, 'dragging inserted midpoint must keep 1 continuous open path');
  assert.equal(expMoved[0].kind, 'polygon');
  if (expMoved[0].kind === 'polygon') {
    assert.ok(
      expMoved[0].points.some(p => Math.abs(p[0] - insertedV1.x) < 0.1 && Math.abs(p[1] - (insertedV1.y + 8)) < 0.1),
      'moved midpoint coordinates must appear on the continuous open polygon',
    );
  }
});

test('#126 SketchLayersPanel classifies closed shapes, open paths, construction guides & summaries cleanly', () => {
  const shapes: SketchShape[] = [
    { kind: 'rectangle', a: [0, 0], b: [24, 18] },
    { kind: 'circle', c: [40, 10], r: 8 },
    { kind: 'polygon', points: [[0, 30], [20, 30]], bulges: [0.5, 0], closed: false, pending: false },
    { kind: 'polygon', points: [[0, -10], [30, -10]], closed: false, pending: false, construction: true },
    { kind: 'text', at: [10, 40], text: 'BAROCSS', size: 6, font: 'sans' },
  ];

  const items = classifySketchLayerItems(shapes);
  assert.equal(items.length, 5);

  const closed = items.filter(i => i.group === 'closed');
  const open = items.filter(i => i.group === 'open');
  assert.equal(closed.length, 3, 'Rect, Circle, Text should be grouped as Closed Shapes');
  assert.equal(open.length, 2, '3-Pt Arc and Construction Line should be grouped as Open Paths & Guides');

  assert.equal(items[0].summaryText, '24×18');
  assert.equal(items[1].summaryText, 'Ø16');
  assert.equal(items[2].glyph, 'arc');
  assert.ok(items[2].summaryText.startsWith('R '), `expected arc radius summary, got "${items[2].summaryText}"`);
  assert.equal(items[3].isConstruction, true);
  assert.equal(items[3].ptsCount, 2);
  assert.equal(items[4].customName, '"BAROCSS"');
});

test('#126 / #375 JSON locale parity (en.json / ko.json), localized Path Edit hints & zero third-party trademarks', () => {
  const enToKo = findMissingI18nKeys('en', 'ko');
  const koToEn = findMissingI18nKeys('ko', 'en');
  assert.equal(enToKo.ok, true, `missing in ko: ${enToKo.missingInTarget.join(',')}`);
  assert.equal(koToEn.ok, true, `missing in en: ${koToEn.missingInTarget.join(',')}`);
  assert.equal(Object.keys(enJson).length, Object.keys(koJson).length);

  assert.equal(t('ko', 'sketch.layers.title'), '스케치 요소');
  assert.equal(t('ko', 'sketch.layers.badge', { count: 4 }), '요소 4');
  assert.equal(t('ko', 'sketch.pathEdit.hintDefault'), '점 드래그 · 선 더블클릭 점 추가 · ⌘+드래그 곡선 굽히기');

  const layersFile = fs.readFileSync(path.resolve(process.cwd(), 'src/ui/SketchLayersPanel.tsx'), 'utf8');
  assert.equal(new RegExp('fig' + 'ma', 'i').test(layersFile), false);
});

test('SketchLayersPanel distinguishes Center Arc (carc) from 3-Pt Arc in tree labels (#1312)', () => {
  const shapes: SketchShape[] = [
    { kind: 'polygon', points: [[0, 0], [10, 0]], bulges: [0.5, 0], closed: false, pending: false },
    { kind: 'polygon', points: [[0, 10], [10, 10]], bulges: [0.5, 0], closed: false, pending: false, dimHints: { arcTool: 'carc' } },
  ];
  const items = classifySketchLayerItems(shapes);
  assert.equal(items[0].labelKey, 'sketch.layers.itemArc');
  assert.equal(items[1].labelKey, 'sketch.shape.carc');
});
