import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import type { BodyResult } from '@barocss/cad-model/engine';
import { standardPlane, xyPlane, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { MODIFY_FLYOUT_TOOLS, SHAPE_FLYOUT_TOOLS } from '../src/sketch/sketchToolDockModel';
import { SketchToolDock } from '../src/ui/SketchToolDock';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import {
  applyAssociativeMirror2D,
  applyCircularSketchPattern2D,
  applyLinearSketchPattern2D,
  syncAssociativeMirrorsOnShapes,
} from '../src/sketch/sketchPattern2d';
import { executeProject3DToSketch, intersectBodiesWithSketchPlane } from '../src/sketch/project3dToSketch';
import { readSharedSketchClipboard, writeSharedSketchClipboard } from '../src/ui/useCanvasVnSnapAndClipboard';
import { beautifyFreehandStroke } from '../src/sketch/inkBeautifier';
import { exportCleanSketchNodeDxf, exportCleanSketchStateDxf } from '../src/sketch/cleanSketchDxf';
import { importSvgToSketchNode } from '../src/files/svgSketchImport';

describe('PR 2 — 2D Sketch Dock Flyouts, Associative Mirror, 2D Pattern, 3D Projection, Ink Beautifier & Clean DXF', () => {
  it('exposes restored Shape/Modify flyout tools and live-syncs Associative Mirror + Linear/Circular 2D Patterns', () => {
    const shapeIds = SHAPE_FLYOUT_TOOLS.map(t => t.tool);
    assert.ok(shapeIds.includes('spline') && shapeIds.includes('equation-curve') && shapeIds.includes('band'));
    const modIds = MODIFY_FLYOUT_TOOLS.map(t => t.id);
    assert.ok(modIds.includes('pattern') && modIds.includes('project-3d') && modIds.includes('export-clean-dxf'));

    const srcRect: SketchShape = { kind: 'rectangle', a: [10, 0], b: [30, 20] };
    const assoc = applyAssociativeMirror2D([srcRect], [0], { a: [0, -50], b: [0, 50] });
    assert.equal(assoc.ok, true);
    if (!assoc.ok) return;
    const synced = syncAssociativeMirrorsOnShapes([{ kind: 'rectangle', a: [25, 0], b: [45, 20] }, assoc.shapes[1]], assoc.relations);
    assert.equal(synced.shapes.length, 2);

    const lin = applyLinearSketchPattern2D([srcRect], { targetIndices: [0], countX: 3, spacingX: 30, countY: 2, spacingY: 25 });
    assert.equal(lin.ok, true);
    if (lin.ok) assert.equal(lin.shapes.length, 6);

    const circ = applyCircularSketchPattern2D([{ kind: 'circle', c: [30, 0], r: 4 }], { targetIndices: [0], center: [0, 0], count: 6, totalAngleDeg: 360 });
    assert.equal(circ.ok, true);
    if (circ.ok) assert.equal(circ.shapes.length, 6);
  });

  it('projects & intersects 3D bodies onto sketch plane, shares cross-sketch clipboard, beautifies ink, and exports 1:1 Clean DXF', () => {
    const cubeBody = {
      key: 'b0',
      mesh: {
        positions: new Float32Array([-10, -10, 0, 10, -10, 0, 10, 10, 0, -10, 10, 0, -10, -10, 20, 10, -10, 20, 10, 10, 20, -10, 10, 20]),
        normals: new Float32Array(24),
        faceOfVertex: new Uint32Array(8),
        indices: new Uint32Array([0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6, 0, 4, 5, 0, 5, 1, 2, 6, 7, 2, 7, 3, 0, 3, 7, 0, 7, 4, 1, 5, 6, 1, 6, 2]),
        faces: [],
        edgeLines: new Float32Array(0),
        edgeOfSegment: new Uint32Array(0),
        edges: [{ index: 0, faces: [0, 1], a: [-10, 0, 20], b: [10, 0, 20], straight: true }],
        bounds: { min: [-10, -10, 0], max: [10, 10, 20] },
      },
    } as unknown as BodyResult;
    assert.equal(intersectBodiesWithSketchPlane([cubeBody], standardPlane('xz')).length, 1);
    assert.equal(executeProject3DToSketch({ existingShapes: [], bodies: [cubeBody], plane: xyPlane(), mode: 'edges' }).ok, true);

    writeSharedSketchClipboard({ version: 1, shapes: [{ kind: 'circle', c: [5, 5], r: 8 }], anchor: [5, 5] });
    assert.equal(readSharedSketchClipboard()?.shapes.length, 1);
    writeSharedSketchClipboard(null);

    const circlePts: [number, number][] = Array.from({ length: 37 }, (_, i) => [20 + Math.cos((i / 36) * Math.PI * 2) * 15, -10 + Math.sin((i / 36) * Math.PI * 2) * 15]);
    const beautified = beautifyFreehandStroke(circlePts);
    assert.equal(beautified.recognized, true);

    const sk: SketchState = {
      plane: xyPlane(),
      tool: 'select',
      done: [
        { kind: 'circle', c: [0, 0], r: 12 },
        { kind: 'polygon', closed: false, construction: true, points: [[-50, 0], [50, 0]], bulges: [0, 0] },
      ],
      shape: { kind: 'polygon', closed: true, points: [[-20, -20], [20, -20], [20, 20], [-20, 20]], bulges: [0, 0.41421356, 0, 0] },
    };
    const dxfRes = exportCleanSketchStateDxf(sk);
    assert.equal(dxfRes.ok, true);
    if (dxfRes.ok) {
      assert.equal(dxfRes.entityCount, 2);
      assert.ok(dxfRes.dxf.includes('\r\nCIRCLE\r\n') && dxfRes.dxf.includes('\r\n42\r\n0.414214'));
    }
  });

  it('supports custom 2D circular pattern center (cx, cy), non-occluded hint banner, and mutually exclusive Line/Trim active state (#1369)', () => {
    // 1. Custom non-origin circular pattern center (30, 20)
    const seedRect: SketchShape = { kind: 'rectangle', a: [40, 18], b: [50, 22] };
    const circ = applyCircularSketchPattern2D([seedRect], {
      targetIndices: [0],
      center: [30, 20],
      count: 4,
      totalAngleDeg: 360,
    });
    assert.equal(circ.ok, true);
    if (!circ.ok) return;
    assert.equal(circ.shapes.length, 4);
    // Compute centroids of all 4 patterned shapes; average must equal custom pivot (30, 20), NOT (0, 0)!
    let sumX = 0;
    let sumY = 0;
    for (const sh of circ.shapes) {
      if (sh.kind === 'rectangle') {
        sumX += (sh.a[0] + sh.b[0]) / 2;
        sumY += (sh.a[1] + sh.b[1]) / 2;
      } else if (sh.kind === 'polygon') {
        const cx = sh.points.reduce((acc, p) => acc + p[0], 0) / sh.points.length;
        const cy = sh.points.reduce((acc, p) => acc + p[1], 0) / sh.points.length;
        sumX += cx;
        sumY += cy;
      }
    }
    assert.ok(Math.abs(sumX / 4 - 30) < 0.05, `circular pattern orbit center X should be 30, got ${sumX / 4}`);
    assert.ok(Math.abs(sumY / 4 - 20) < 0.05, `circular pattern orbit center Y should be 20, got ${sumY / 4}`);

    // 2. SketchToolDock circular pattern pill exposes X/Y center inputs and stacks hint banner cleanly below dock (not fixed bottom-[76px])
    const baseSketch: SketchState = { plane: xyPlane(), tool: 'select', shape: seedRect, done: [] };
    const patternHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(SketchToolDock, {
          sketch: baseSketch,
          activeCanvasMode: 'select',
          snapStep: 1,
          symmetryAxis: 'off',
          canFlatten: false,
          selectedCount: 1,
          isPathEditing: false,
          activeModifyPill: 'pattern',
          patternDraft: {
            mode: 'circular',
            count: 4,
            countY: 1,
            dxMm: 25,
            dyMm: 25,
            totalAngleDeg: 360,
            centerX: 30,
            centerY: 20,
          },
          onChangeCanvasMode: () => {},
          onSelectSketchTool: () => {},
          onToggleConstruction: () => {},
          onChangeSnapStep: () => {},
          onChangeSymmetryAxis: () => {},
          onFlatten: () => {},
          onClearProfile: () => {},
          onFinishSketch: () => {},
        }),
      ),
    );
    assert.ok(patternHtml.includes('data-sketch-pattern-center-x="true"'), 'Circular pattern pill must render center X input');
    assert.ok(patternHtml.includes('data-sketch-pattern-center-y="true"'), 'Circular pattern pill must render center Y input');
    assert.ok(patternHtml.includes('data-sketch-hint-bar="true"'), 'Sketch hint banner must be rendered');
    assert.equal(
      patternHtml.includes('fixed bottom-[76px]'),
      false,
      'Sketch hint banner must not use fixed bottom-[76px] trapped inside transformed dock wrapper',
    );

    // 3. Switching to Trim must mark ONLY Modify/Trim active, never both Line and Trim
    const trimSketch: SketchState = { plane: xyPlane(), tool: 'trim', shape: null, done: [] };
    const trimHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(SketchToolDock, {
          sketch: trimSketch,
          activeCanvasMode: null,
          snapStep: 1,
          symmetryAxis: 'off',
          canFlatten: false,
          selectedCount: 0,
          isPathEditing: false,
          activeModifyPill: null,
          onChangeCanvasMode: () => {},
          onSelectSketchTool: () => {},
          onToggleConstruction: () => {},
          onChangeSnapStep: () => {},
          onChangeSymmetryAxis: () => {},
          onFlatten: () => {},
          onClearProfile: () => {},
          onFinishSketch: () => {},
        }),
      ),
    );
    assert.ok(trimHtml.includes('data-active-slot="modify"'), 'Trim tool must set active dock slot to modify');
    const lineMatch = trimHtml.match(/<button[^>]*data-sketch-quick-tool="polygon"[^>]*>/);
    const modifyMatch = trimHtml.match(/<button[^>]*data-sketch-dock-tool="modify"[^>]*>/);
    assert.ok(lineMatch && modifyMatch, 'Line and Modify buttons must be present');
    assert.equal(lineMatch[0].includes('aria-pressed="true"'), false, 'Line button must not stay active when Trim is active');
    assert.equal(modifyMatch[0].includes('aria-pressed="true"'), true, 'Modify/Trim button must be active when Trim is active');
  });

  it('Wave 26A (#1590): 2D Chamfer is exposed in Modify flyout, chamfers rectangle corners, and 3D typed length accepts NumpadEnter', async () => {
    const { MODIFY_FLYOUT_TOOLS } = await import('../src/sketch/sketchToolDockModel');
    const { evaluateInteractiveCornerChamfer } = await import('../src/sketch/sketchCornerFillet');
    const { reduceSkeletonTypedLengthKey } = await import('../src/skeleton/skeletonDrawHud');

    assert.ok(MODIFY_FLYOUT_TOOLS.some(item => item.id === 'chamfer'), '2D Chamfer must be exposed in Modify flyout');
    const rectSketch: SketchState = {
      plane: xyPlane(),
      tool: 'select',
      shape: { kind: 'rectangle', a: [0, 0], b: [40, 30] },
      done: [],
    };
    const res = evaluateInteractiveCornerChamfer(
      rectSketch,
      { shapeIndex: 0, vertexIndex: 0, point: [0, 0], isRectangle: true },
      4,
    );
    assert.equal(res.ok, true, res.ok ? '' : res.reason);
    if (res.ok) {
      assert.equal(res.readout, 'C4 mm');
      assert.equal(res.updatedShape.points.length, 5, 'chamfering 1 corner of a 4-vertex rectangle yields 5 vertices');
    }

    const numpadCommit = reduceSkeletonTypedLengthKey('30', { key: 'Enter', code: 'NumpadEnter' });
    assert.equal(numpadCommit.handled, true);
    assert.equal(numpadCommit.commit, true);
    assert.equal(numpadCommit.next, '30');
  });

  it('#1837 & #1848: open spline reports 1 open guide, conflicting opposite rectangle dim warns, fillet preserves driving dims, and chamfer error localizes in KO', async () => {
    const { sketchProfileSummary } = await import('../src/ui/sketchSettledStatus');
    const { evaluateInteractiveCornerChamfer, evaluateInteractiveCornerFillet, localizeCornerFilletError } = await import('../src/sketch/sketchCornerFillet');
    const { applyInlineSegmentDimensionToShapes } = await import('../src/sketch/inlineSegmentDimension');
    const { unifySketchVectorNetwork } = await import('../src/sketch/canvasVectorNetwork');

    // 1. Open spline counts as 1 open guide (not 2 open endpoints)
    const closedRect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [60, 40] };
    const openSpline: SketchShape = {
      kind: 'polygon',
      closed: false,
      points: [[0, 50], [20, 65], [40, 50]],
    };
    const summaryKo = sketchProfileSummary({ shape: openSpline, done: [closedRect] }, null, {}, 'ko');
    assert.match(summaryKo.profileLabel, /열린 가이드 1개/, `Expected 1 open guide, got: ${summaryKo.profileLabel}`);
    assert.doesNotMatch(summaryKo.profileLabel, /열린 가이드 2개/);
    const summaryEn = sketchProfileSummary({ shape: openSpline, done: [closedRect] }, null, {}, 'en');
    assert.match(summaryEn.profileLabel, /1 open guide\b/, `Expected 1 open guide, got: ${summaryEn.profileLabel}`);

    // 2. Conflicting dimension on opposite edge of driven rectangle rejects with over-constrained warning
    const drivenRect: SketchShape = {
      kind: 'rectangle',
      a: [0, 0],
      b: [60, 40],
      dimHints: { width: '60', widthSide: 'bottom' },
    };
    const dimSketch: SketchState = {
      plane: xyPlane(),
      tool: 'dimension',
      shape: drivenRect,
      done: [],
    };
    const { network } = unifySketchVectorNetwork(dimSketch);
    const topSeg = network.segments.find(s => {
      const va = network.vertices.find(v => v.id === s.startVertexId);
      const vb = network.vertices.find(v => v.id === s.endVertexId);
      return va && vb && Math.abs(va.y - 40) < 1e-3 && Math.abs(vb.y - 40) < 1e-3;
    });
    assert.ok(topSeg, 'Expected top horizontal segment of rectangle');
    const conflict = applyInlineSegmentDimensionToShapes([drivenRect], network, topSeg.id, 45);
    assert.equal(conflict.handled, true);
    assert.equal(conflict.ok, false);
    if (conflict.handled && !conflict.ok) {
      assert.match(conflict.reason, /60/);
    }

    // 3. Fillet preserves rectangle driving width/height on surviving opposite edges
    const filletSketch: SketchState = {
      plane: xyPlane(),
      tool: 'select',
      shape: { kind: 'rectangle', a: [0, 0], b: [60, 40], dimHints: { width: '60', height: '40' } },
      done: [],
    };
    const target = { shapeIndex: 0, vertexIndex: 3, point: [0, 40] as [number, number], isRectangle: true };
    const filleted = evaluateInteractiveCornerFillet(filletSketch, target, 4);
    assert.equal(filleted.ok, true);
    if (filleted.ok) {
      const lengths = Object.values(filleted.updatedShape.lengths ?? {});
      assert.ok(lengths.includes(60), `Expected preserved 60 mm width in lengths, got: ${JSON.stringify(filleted.updatedShape.lengths)}`);
      assert.ok(lengths.includes(40), `Expected preserved 40 mm height in lengths, got: ${JSON.stringify(filleted.updatedShape.lengths)}`);
    }

    // 4. Oversize 2D chamfer error localizes in KO
    const chamferErr = localizeCornerFilletError('The chamfer distance must be shorter than both edges.', 'ko');
    assert.match(chamferErr, /모따기 거리/);
    const chamferFail = evaluateInteractiveCornerChamfer(filletSketch, target, 50, 'ko');
    assert.equal(chamferFail.ok, false);
    if (!chamferFail.ok) {
      assert.match(chamferFail.reason, /모따기 거리/);
    }
  });

  it('rejects non-finite DXF geometry, preserves loop NURBS curves (#1618), and keeps SVG openPaths alongside closed profiles (#1619)', () => {
    const infCircle = exportCleanSketchStateDxf({
      plane: xyPlane(),
      tool: 'select',
      shape: { kind: 'circle', c: [0, 0], r: Infinity },
      done: [],
    });
    assert.equal(infCircle.ok, false);

    const nanRect = exportCleanSketchNodeDxf({
      kind: 'sketch',
      profile: 'rectangle',
      min: [0, 0],
      max: [NaN, 10],
    });
    assert.equal(nanRect.ok, false);

    const svgMixed = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
      <rect x="0" y="0" width="20" height="20"/>
      <path d="M 40 40 C 50 10 70 10 80 40"/>
    </svg>`;
    const imp = importSvgToSketchNode(svgMixed, 'mixed');
    assert.equal(imp.profileCount, 1);
    assert.equal(imp.openPathCount, 1);
    assert.equal(imp.openPathNodes.length, 1);
    assert.equal((imp.openPathNodes[0] as { closed?: boolean }).closed, false);

    // Export open curved NURBS node to Clean DXF: must emit > 2 vertices (biarc fit, NOT flattened chord)
    const nurbsDxf = exportCleanSketchNodeDxf(imp.openPathNodes[0]);
    assert.equal(nurbsDxf.ok, true);
    if (nurbsDxf.ok) {
      assert.ok(!nurbsDxf.dxf.includes('NaN') && !nurbsDxf.dxf.includes('Infinity'));
      const vertexCount = (nurbsDxf.dxf.match(/\r?\n10\r?\n/g) ?? []).length;
      assert.ok(vertexCount >= 4, `Expected biarc-fitted NURBS vertices >= 4, got ${vertexCount}`);
    }
  });
});
