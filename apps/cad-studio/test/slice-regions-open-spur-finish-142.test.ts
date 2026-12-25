import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  detectSketchRegions,
  xyPlane,
  type Polygon,
  type SketchShape,
  type SketchState,
} from '@barocss/cad-model/sketch';
import {
  applySliceToSketchState,
  canSliceSketchShapes,
  sliceSketchShapes,
} from '../src/sketch/vectorNetworkSketch';
import { resolveSmartAutoRegionProfile } from '../src/sketch/sketchUxV2';
import { shouldRefuseOpenChainOnFinish } from '../src/sketch/useSketchActions';
import { sketchProfileSummary } from '../src/ui/sketchSettledStatus';
import { getSketchShapes } from '../src/sketch/sketch2dTransform';
import { enMessages as enLocale } from '../src/i18n/locales/index.js';
import { koMessages as koLocale } from '../src/i18n/locales/index.js';
function makeSketchState(shapes: readonly SketchShape[], extra: Partial<SketchState> = {}): SketchState {
  return {
    plane: xyPlane(),
    tool: 'select',
    shape: shapes[shapes.length - 1] ?? null,
    done: shapes.slice(0, -1),
    activeOutlineIndex: shapes.length > 0 ? shapes.length - 1 : undefined,
    ...extra,
  };
}

function exactAreaOfShape(shape: SketchShape): number {
  const regs = detectSketchRegions([shape]);
  return regs.reduce((sum, r) => sum + r.area, 0);
}

test('#142: sliceSketchShapes splits rounded pill (Slot) + crossing open arc into 2 exact arc-preserving Polygons', () => {
  const pill: SketchShape = { kind: 'slot', a: [-10, 0], b: [10, 0], r: 8 };
  // Open circular arc with dangling outer tails extending well past x = ±18
  const crossingArc: Polygon = {
    kind: 'polygon',
    points: [[-24, -4], [24, -4]],
    bulges: [-0.35],
    closed: false,
    pending: false,
  };
  const guide: SketchShape = {
    kind: 'polygon',
    points: [[0, -20], [0, 20]],
    closed: false,
    pending: false,
    construction: true,
  };
  const untouchedSibling: SketchShape = { kind: 'rectangle', a: [40, 0], b: [55, 15] };

  const shapes: SketchShape[] = [guide, pill, crossingArc, untouchedSibling];
  assert.equal(canSliceSketchShapes(shapes, [1, 2]), true);

  const res = sliceSketchShapes(shapes, [1, 2]);
  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(res.pieces.length, 2, 'pill + crossing open arc must produce exactly 2 closed pieces');
  for (const piece of res.pieces) {
    assert.equal(piece.kind, 'polygon');
    assert.equal(piece.closed, true);
    assert.ok(piece.bulges && piece.bulges.some(b => Math.abs(b) > 0.05), 'exact circular arc bulges must be preserved');
    assert.ok(piece.points.length <= 6, `expected exact arc polygon without polyline faceting, got ${piece.points.length} vertices`);
  }

  const pillArea = exactAreaOfShape(pill);
  const splitAreaSum = res.pieces.reduce((sum, p) => sum + exactAreaOfShape(p), 0);
  assert.ok(
    Math.abs(splitAreaSum - pillArea) < 0.1,
    `area(top) + area(bottom) (${splitAreaSum.toFixed(4)}) must match area(pill) (${pillArea.toFixed(4)}) within 0.1 mm²`,
  );

  // Construction guide and untouched sibling remain intact; dangling open arc removed
  assert.equal(res.shapes.length, 4);
  assert.deepEqual(res.shapes[0], guide);
  assert.deepEqual(res.shapes[3], untouchedSibling);
  assert.deepEqual(res.newIndices, [1, 2]);
});

test('#142: sliceSketchShapes splits 2 overlapping rectangles into 3 independent closed Polygons', () => {
  const r1: SketchShape = { kind: 'rectangle', a: [0, 0], b: [20, 20] };
  const r2: SketchShape = { kind: 'rectangle', a: [10, 5], b: [30, 25] };
  assert.equal(canSliceSketchShapes([r1, r2]), true);

  const res = sliceSketchShapes([r1, r2]);
  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(res.pieces.length, 3, '2 overlapping rects must split into 3 independent pieces');
  const areas = res.pieces.map(p => Math.round(exactAreaOfShape(p))).sort((a, b) => a - b);
  assert.deepEqual(areas, [150, 250, 250]);
  assert.deepEqual(res.newIndices, [0, 1, 2]);
});

test('#142: sliceSketchShapes splits closed rect + crossing open Cubic Bézier using smooth G1 biarcs', () => {
  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [20, 20] };
  const bez: SketchShape = {
    kind: 'bezier',
    poles: [[-5, 8], [8, 16], [14, 4], [25, 12]],
  };
  assert.equal(canSliceSketchShapes([rect, bez]), true);

  const res = sliceSketchShapes([rect, bez]);
  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(res.pieces.length, 2);
  for (const piece of res.pieces) {
    assert.ok(piece.bulges && piece.bulges.some(b => Math.abs(b) > 1e-3), 'Bézier boundary must be fitted with smooth circular biarcs');
  }
  const sum = res.pieces.reduce((acc, p) => acc + exactAreaOfShape(p), 0);
  assert.ok(Math.abs(sum - 400) < 0.25, `expected split area sum ~400 mm², got ${sum.toFixed(3)}`);
});

test('#142: sliceSketchShapes refuses single closed shape or non-intersecting curve cleanly', () => {
  const pill: SketchShape = { kind: 'slot', a: [-10, 0], b: [10, 0], r: 8 };
  const distantArc: Polygon = {
    kind: 'polygon',
    points: [[-20, 30], [20, 30]],
    bulges: [0.2],
    closed: false,
    pending: false,
  };

  assert.equal(canSliceSketchShapes([pill]), false);
  const needRes = sliceSketchShapes([pill]);
  assert.equal(needRes.ok, false);
  if (!needRes.ok) assert.equal(needRes.reasonCode, 'need-shapes');

  const noSplitRes = sliceSketchShapes([pill, distantArc]);
  assert.equal(noSplitRes.ok, false);
  if (!noSplitRes.ok) assert.equal(noSplitRes.reasonCode, 'no-split');
});

test('#142: applySliceToSketchState honors activeOutlineIndex=0 and clears selectedRegionIds', () => {
  const pill: SketchShape = { kind: 'slot', a: [-10, 0], b: [10, 0], r: 8 };
  const crossingArc: Polygon = {
    kind: 'polygon',
    points: [[-22, -4], [22, -4]],
    bulges: [-0.35],
    closed: false,
    pending: false,
  };
  const sketch: SketchState = {
    plane: xyPlane(),
    tool: 'select',
    shape: pill,
    done: [crossingArc],
    activeOutlineIndex: 0,
    selectedRegionIds: ['reg[e1]'],
  };

  const res = applySliceToSketchState(sketch, [0, 1]);
  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(res.pieces.length, 2);
  assert.equal(res.next.selectedRegionIds, undefined);
  assert.equal(getSketchShapes(res.next).length, 2);
});

test('#142/#392: Paint Bucket selectedRegionIds + open crossing arc unblocks finishSketch and readyToExtrude', () => {
  const pill: SketchShape = { kind: 'slot', a: [-10, 0], b: [10, 0], r: 8 };
  const crossingArc: Polygon = {
    kind: 'polygon',
    points: [[-24, -4], [24, -4]],
    bulges: [-0.35],
    closed: false,
    pending: false,
  };
  const joined: SketchShape[] = [pill, crossingArc];
  const detected = detectSketchRegions(joined);
  assert.equal(detected.length, 2);
  const topRegion = detected[0];

  // 1. With Paint Bucket selectedRegionIds -> readyToExtrude === true & zero open-chain refusal
  const sketchSelected = makeSketchState(joined, { selectedRegionIds: [topRegion.id] });
  const summarySelected = sketchProfileSummary(sketchSelected, null, {});
  assert.equal(summarySelected.readyToExtrude, true);
  assert.equal(summarySelected.profileTone, 'ok');
  assert.equal(
    shouldRefuseOpenChainOnFinish(joined, {}, { selectedRegionIds: [topRegion.id] }),
    undefined,
    'finishSketch must not refuse with Open A/Open B when selectedRegionIds picks a valid closed region',
  );
  const resolved = resolveSmartAutoRegionProfile(joined, {}, { selectedRegionIds: [topRegion.id] });
  assert.equal(resolved.ok, true);
  if (resolved.ok) {
    assert.equal(resolved.node.profile, 'loop');
  }

  // 2. Even without explicit selectedRegionIds, pill + crossing arc has enclosed regions -> no Open A/Open B refusal
  const sketchAuto = makeSketchState(joined);
  assert.equal(sketchProfileSummary(sketchAuto, null, {}).readyToExtrude, true);
  assert.equal(shouldRefuseOpenChainOnFinish(joined, {}), undefined);

  // 3. Pure open arc alone (0 enclosed regions) allows 1-click open-path finish by default,
  //    and still refuses when allowOpen=false (e.g. solid-only Extrude/Revolve operations).
  const sketchOpenOnly = makeSketchState([crossingArc]);
  assert.equal(sketchProfileSummary(sketchOpenOnly, null, {}).readyToExtrude, false);
  assert.equal(shouldRefuseOpenChainOnFinish([crossingArc], {}), undefined);
  assert.equal(shouldRefuseOpenChainOnFinish([crossingArc], {}, { allowOpen: true }), undefined);
  assert.notEqual(shouldRefuseOpenChainOnFinish([crossingArc], {}, { allowOpen: false }), undefined);
});

test('#142: en.json and ko.json have 100% key parity including new Slice keys', () => {
  const enKeys = Object.keys(enLocale).sort();
  const koKeys = Object.keys(koLocale).sort();
  assert.deepEqual(enKeys, koKeys);
  assert.equal((enLocale as Record<string, string>)['sketch.booleans.slice'], 'Slice');
  assert.equal((koLocale as Record<string, string>)['sketch.booleans.slice'], '면 분할');
});

test('#145: rich tooltip diagrams and accent badges never use dark surface token stroke-accent/fill-accent/text-accent', () => {
  const uiDir = path.resolve(import.meta.dirname, '../src/ui');
  const files = [
    'toolDiagramCards.tsx',
    'CollabRoomBar.tsx',
    'DocumentTabStrip.tsx',
    'GuidedTutorialOverlay.tsx',
  ];
  for (const file of files) {
    const src = fs.readFileSync(path.join(uiDir, file), 'utf8');
    assert.equal(
      /\b(?:stroke|fill|text|border)-accent(?![-a-z])/i.test(src),
      false,
      `${file} must use --studio-accent-text / primary instead of dark hover surface token -accent`,
    );
  }
});
