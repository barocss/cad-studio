import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import { refOf } from '@barocss/cad-model/app';
import { openProfileOf, xyPlane } from '@barocss/cad-model/sketch';
import {
  buildOpenPathSweepDocument,
  buildSweepMadeRecord,
  findDependentOpenPathSweepsBySkeleton,
  resolveOriginatingOpenPathSweep,
  resolveSelectedOpenPathSweepTarget,
} from '../src/sketch/openPathSweepBridge';
import { extractModelSketchDimensions } from '../src/viewport/modelSketchDimensions';
import { buildMeasureOverlay } from '../src/viewport/measureOverlayModel';
import { SelectionInspector } from '../src/ui/SelectionInspector';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { STUDIO_LOCALE_STORAGE_KEY, t as studioT } from '../src/i18n/studioI18n';
import { enMessages as enLocale } from '../src/i18n/locales/index.js';
import { koMessages as koLocale } from '../src/i18n/locales/index.js';
const EMPTY_SEL = { faces: [], edges: [], bodies: [] };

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

test('#296: viewport selection overrides stale editNode and walks Translate(Sweep) ancestry', () => {
  let doc: StudioDoc = withNode(emptyDoc(), {
    kind: 'sketch',
    profile: 'rectangle',
    plane: xyPlane(),
    min: [0, 0],
    max: [20, 20],
  });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 }); // body node 1 (plain box)
  const openProf = openProfileOf([{ kind: 'bezier', poles: [[40, 0], [55, 8], [68, -6], [80, 0]] }], xyPlane(), {});
  assert.equal('error' in openProf, false);
  if ('error' in openProf) return;
  doc = withNode(doc, openProf.node); // node 2 (open path sketch)

  const built = buildOpenPathSweepDocument(doc, 2, {
    profileKind: 'circle',
    diameterMm: 8,
    wallMm: 0,
  });
  assert.equal(built.ok, true, built.ok ? '' : built.reason);
  if (!built.ok) return;

  const movedDoc = withNode(built.nextDoc, {
    kind: 'translate',
    parent: { node: built.sweepNodeIndex, side: 'solid' },
    offset: [30, 15, 0],
  });
  const bodies = evalBodies(movedDoc);
  assert.ok(bodies.length >= 2);

  const boxBodyIdx = bodies.findIndex(b => refOf(b).node === 1);
  const movedSweepBodyIdx = bodies.findIndex(b => refOf(b).node === built.sweepNodeIndex + 1);
  assert.ok(boxBodyIdx >= 0, 'box body must exist');
  assert.ok(movedSweepBodyIdx >= 0, 'moved sweep body must exist');

  // 1. Selecting the plain Box in viewport MUST beat stale editNode pointing at the Sweep!
  const boxTarget = resolveSelectedOpenPathSweepTarget({
    doc: movedDoc,
    bodies,
    editNode: built.sweepNodeIndex,
    selection: { faces: [], edges: [], bodies: [boxBodyIdx] },
  });
  assert.equal(boxTarget, null);

  // 2. Single-clicking the moved Sweep body walks Translate -> Sweep ancestry!
  assert.equal(resolveOriginatingOpenPathSweep(movedDoc, built.sweepNodeIndex + 1)?.sweepIndex, built.sweepNodeIndex);
  const movedTarget = resolveSelectedOpenPathSweepTarget({
    doc: movedDoc,
    bodies,
    editNode: null,
    selection: { faces: [], edges: [], bodies: [movedSweepBodyIdx] },
  });
  assert.equal(movedTarget?.kind, 'live-edit');
  if (movedTarget?.kind === 'live-edit') {
    assert.equal(movedTarget.sweepIndex, built.sweepNodeIndex);
  }
});

test('#296: findDependentOpenPathSweepsBySkeleton identifies sweep-owned 3D skeletons', () => {
  let doc = withNode(emptyDoc(), {
    kind: 'skeleton',
    name: '3D Path 1',
    points: [[0, 0, 0], [40, 0, 0]],
    segments: [{ kind: 'line', a: 0, b: 1 }],
  } as never);
  doc = withNode(doc, {
    kind: 'sketch',
    profile: 'circle',
    plane: xyPlane(),
    center: [0, 0],
    radius: 4,
  });
  doc = withNode(doc, {
    kind: 'sweep-curve',
    sketch: 1,
    name: 'Pipe Ø8',
    path: [{ kind: 'line', start: [0, 0, 0], end: [40, 0, 0] }],
    made: buildSweepMadeRecord({
      pathSketch: null,
      pathSkeleton: 0,
      sectionSketch: 1,
      profileKind: 'circle',
      diameterMm: 8,
      wallMm: 0,
      widthMm: 8,
      heightMm: 6,
      embeddedPath: null,
      twistDeg: 0,
      scaleFactor: 1,
      frameLawMode: 'auto',
    }),
  } as never);
  assert.deepEqual(findDependentOpenPathSweepsBySkeleton(doc, 0).map(e => e.sweepIndex), [2]);
  assert.deepEqual(findDependentOpenPathSweepsBySkeleton(doc, 99), []);
});

test('#298: extractModelSketchDimensions transforms callouts through downstream Translate & Rotate', () => {
  let baseDoc = withNode(emptyDoc(), {
    kind: 'sketch',
    profile: 'rectangle',
    plane: xyPlane(),
    min: [0, 0],
    max: [8, 6],
  });
  baseDoc = withNode(baseDoc, { kind: 'extrude', sketch: 0, height: 10 });
  const baseBodies = evalBodies(baseDoc);
  const baseDims = extractModelSketchDimensions(baseDoc, baseBodies, EMPTY_SEL, 1);
  const baseW = baseDims.find(d => d.key === 'rect:width');
  const baseD = baseDims.find(d => d.key === 'rect:depth');
  assert.ok(baseW && baseD, 'base rectangle dimensions must be extracted');

  // Move body by [50, -30, 15]
  const movedDoc = withNode(baseDoc, {
    kind: 'translate',
    parent: { node: 1, side: 'solid' },
    offset: [50, -30, 15],
  });
  const movedBodies = evalBodies(movedDoc);

  // Case A: double-click face sets editNode = 1 (the Extrude)
  const movedEditDims = extractModelSketchDimensions(movedDoc, movedBodies, EMPTY_SEL, 1);
  const movedW = movedEditDims.find(d => d.key === 'rect:width');
  assert.ok(movedW);
  assert.ok(Math.abs(movedW.anchor[0] - (baseW.anchor[0] + 50)) < 1e-6);
  assert.ok(Math.abs(movedW.anchor[1] - (baseW.anchor[1] - 30)) < 1e-6);
  assert.ok(Math.abs(movedW.anchor[2] - (baseW.anchor[2] + 15)) < 1e-6);
  assert.ok(Math.abs(movedW.line[0][0] - (baseW.line[0][0] + 50)) < 1e-6);
  assert.ok(Math.abs(movedW.line[1][1] - (baseW.line[1][1] - 30)) < 1e-6);

  // Case B: single-clicking the moved body (selection.bodies = [0], editNode = null)
  const movedBodyDims = extractModelSketchDimensions(
    movedDoc,
    movedBodies,
    { faces: [], edges: [], bodies: [0] },
    null,
  );
  const bodyW = movedBodyDims.find(d => d.key === 'rect:width');
  assert.ok(bodyW);
  assert.ok(Math.abs(bodyW.anchor[0] - (baseW.anchor[0] + 50)) < 1e-6);
  assert.ok(Math.abs(bodyW.anchor[1] - (baseW.anchor[1] - 30)) < 1e-6);
  assert.ok(Math.abs(bodyW.anchor[2] - (baseW.anchor[2] + 15)) < 1e-6);

  // Case C: Rotate 90 deg around Z after Translate -> (x, y) -> (-y, x)
  const rotatedDoc = withNode(movedDoc, {
    kind: 'rotate',
    parent: { node: 2, side: 'solid' },
    axis: 'z',
    angle: 90,
    pivot: [0, 0, 0],
  });
  const rotatedBodies = evalBodies(rotatedDoc);
  const rotDims = extractModelSketchDimensions(rotatedDoc, rotatedBodies, EMPTY_SEL, 1);
  const rotW = rotDims.find(d => d.key === 'rect:width');
  assert.ok(rotW);
  const expectedX = -(baseW.anchor[1] - 30);
  const expectedY = baseW.anchor[0] + 50;
  assert.ok(Math.abs(rotW.anchor[0] - expectedX) < 1e-6);
  assert.ok(Math.abs(rotW.anchor[1] - expectedY) < 1e-6);
  assert.ok(Math.abs(rotW.anchor[2] - (baseW.anchor[2] + 15)) < 1e-6);
});

test('#305: buildMeasureOverlay pill uses perpendicular normalDistance for laterally offset parallel faces', () => {
  const mockMesh = {
    faces: [
      { kind: 'plane', normal: [0, 0, 1], centre: [0, 0, 0], area: 100 },
      { kind: 'plane', normal: [0, 0, -1], centre: [10, 0, 10], area: 100 },
    ],
  };
  const overlay = buildMeasureOverlay({
    targets: [
      { body: 0, face: 0 },
      { body: 0, face: 1 },
    ],
    items: [
      { pick: { body: 0, face: 0 }, mesh: mockMesh } as never,
      { pick: { body: 0, face: 1 }, mesh: mockMesh } as never,
    ],
    measured: {
      distance: 14.1421,
      normalDistance: 10,
      a: [0, 0, 0],
      b: [10, 0, 10],
      angle: 0,
    } as never,
    approximate: false,
    canDriveParallel: true,
  });
  assert.ok(overlay);
  assert.equal(overlay.kind, 'distance');
  if (overlay.kind === 'distance') {
    assert.ok(Math.abs(overlay.valueMm - 10) < 1e-6);
    assert.equal(overlay.label, '10 mm');
  }
  assert.ok(studioT('ko', 'measure.driveErrorPositive').includes('0 mm'));
  assert.equal(studioT('ko', 'measure.meshSuffix'), '(메시)');
});

test('#296/#294: SelectionInspector renders paired Mass+Volume in Part Overview, Empty Doc CTA, and localized KO labels', () => {
  let doc = withNode(emptyDoc(), {
    kind: 'sketch',
    profile: 'rectangle',
    plane: xyPlane(),
    min: [0, 0],
    max: [20, 20],
  });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });
  const bodies = evalBodies(doc);

  const noop = () => false;
  const baseProps = {
    materialSettings: { material: 'steel', setMaterial: () => undefined },
    display: {
      showBox: false,
      setShowBox: () => undefined,
      inertiaAt: 'centre' as const,
      setInertiaAt: () => undefined,
    },
    changes: {
      commit: noop,
      setSelection: () => undefined,
      edgesToCurves: () => undefined,
      loadBendTable: async () => undefined,
      setFlatView: () => undefined,
      setCutListView: () => undefined,
      separate: () => undefined,
      onStartSketch: () => undefined,
      vertexStart3DSketch: () => undefined,
      vertexHole: () => undefined,
      vertex3DLine: () => undefined,
      vertex3DPipe: () => undefined,
      vertexThreePointPlaneSketch: () => undefined,
    },
  };

  // 1. Part Overview in KO: paired Mass + Volume, localized header
  const partHtml = withMockLocale('ko', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(
          SelectionInspector,
          {
            ...baseProps,
            model: { doc, evaluated: doc, bodies, fresh: true, busy: false, massReady: true },
            selection: EMPTY_SEL,
          },
          null,
        ),
      ),
    ),
  );
  assert.ok(partHtml.includes('data-part-overview="true"'));
  assert.ok(partHtml.includes('data-part-overview-volume="true"'));
  assert.ok(partHtml.includes('파트 개요'));
  assert.ok(partHtml.includes('질량'));
  assert.ok(partHtml.includes('부피'));
  assert.ok(partHtml.includes('mm³'));

  // 2. Active child suppresses redundant EmptyState description
  const withChildHtml = withMockLocale('en', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(
          SelectionInspector,
          {
            ...baseProps,
            model: { doc, evaluated: doc, bodies, fresh: true, busy: false, massReady: true },
            selection: EMPTY_SEL,
          },
          createElement('div', { 'data-mock-child': 'true' }, 'Child Card'),
        ),
      ),
    ),
  );
  assert.ok(withChildHtml.includes('data-mock-child="true"'));
  assert.ok(!withChildHtml.includes('Select a body, face, or edge'));

  // 3. Empty Part Studio shows Empty Doc card + Start Sketch CTA
  const emptyHtml = withMockLocale('ko', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(
          SelectionInspector,
          {
            ...baseProps,
            model: { doc: emptyDoc(), evaluated: emptyDoc(), bodies: [], fresh: true, busy: false, massReady: true },
            selection: EMPTY_SEL,
          },
          null,
        ),
      ),
    ),
  );
  assert.ok(emptyHtml.includes('data-empty-doc-inspector="true"'));
  assert.ok(emptyHtml.includes('data-empty-doc-start-sketch="true"'));
  assert.ok(emptyHtml.includes('새 스케치 시작'));

  // 4. Vertex selection buttons localized in KO (#294)
  const vertexHtml = withMockLocale('ko', () =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(
          SelectionInspector,
          {
            ...baseProps,
            model: { doc, evaluated: doc, bodies, fresh: true, busy: false, massReady: true },
            selection: {
              faces: [],
              edges: [],
              bodies: [],
              vertices: [
                { body: 0, vertex: 0, at: [0, 0, 0] },
                { body: 0, vertex: 1, at: [10, 0, 0] },
              ],
            },
          },
          null,
        ),
      ),
    ),
  );
  assert.ok(vertexHtml.includes('3D 선'));
  assert.ok(vertexHtml.includes('3D 파이프 Ø8'));
});

test('#290/#295: light/dark contrast classes on StudioTopBar & SketchToolDock + 100% EN/KO i18n parity', () => {
  const topBarSrc = readFileSync(resolve(process.cwd(), 'src/ui/StudioTopBar.tsx'), 'utf8');
  const dockSrc = [
    'src/ui/SketchToolDock.tsx',
    'src/ui/sketchDock/SketchDockDrawTools.tsx',
    'src/ui/sketchDock/SketchDockModifyAndConstraintsMenu.tsx',
    'src/ui/sketchDock/SketchDockContextBars.tsx',
    'src/ui/sketchDock/SketchDockCornerAndTransformPills.tsx',
    'src/ui/sketchDock/SketchDockPatternAndAdvancePills.tsx',
  ]
    .map(rel => readFileSync(resolve(process.cwd(), rel), 'utf8'))
    .join('\n');

  assert.doesNotMatch(topBarSrc, /(?<!dark:)text-(amber|emerald|red)-(200|300)\b/);
  assert.doesNotMatch(dockSrc, /(?<!dark:)text-(amber|red)-(200|300)\b/);

  const enKeys = Object.keys(enLocale).sort();
  const koKeys = Object.keys(koLocale).sort();
  assert.deepEqual(koKeys, enKeys);
});
