import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { xyPlane, sketchShapesToTexts, type Polygon, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import { registerDefaultCadExtensions } from '@barocss/cad-worker';
import { createSyncEnginePort } from '@barocss/cad-worker/port';
import { FontUpload, type FontFile } from '../src/app/fontUpload';
import { DEFAULT_SKETCH_FONT_NAME } from '../src/app/defaultSketchFont';
import {
  exportVectorNetworkToSketchShapes,
  importSketchToVectorNetwork,
  parseInlineDimensionFormula,
} from '../src/sketch/canvasVectorNetwork';
import { createDraftHistory, draftHistoryState, restoreDraftHistory } from '../src/sketch/draftHistory';
import { applyVertexCornerRadius } from '../src/sketch/vectorNetworkSketch';
import { evaluateAdaptiveConstraintsForSelection } from '../src/sketch/constraintContextBar';
import { resolveSmartAutoRegionProfile } from '../src/sketch/sketchUxV2';
import { commitDimensionFlipSafe, computeLargePolygonDecomposedDof } from '../src/sketch/flipSafeDimension';
import { computeSketchDofReport } from '../src/sketch/sketchDofReport';

describe('PR 1 — Core Sketch Engine, vcarve-text, Analytic Bézier/Fillet & Solver Upgrades', () => {
  it('registers vcarve-text extension idempotently and tracks Paint Bucket selectedRegionIds in DraftHistory', () => {
    registerDefaultCadExtensions();
    registerDefaultCadExtensions();
    const history = createDraftHistory();
    const doc = emptyDoc();
    const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [40, 20] };
    const before: SketchState = { plane: xyPlane(), tool: 'select', shape: rect, done: [], selectedRegionIds: ['reg-0'] };
    const after: SketchState = { ...before, selectedRegionIds: ['reg-0', 'reg-1'] };
    const beforeStep = draftHistoryState(doc, before);
    const afterStep = draftHistoryState(doc, after);
    history.push(beforeStep, afterStep);
    assert.equal(history.available(afterStep).undo, true);
    const undoneStep = history.undo(afterStep);
    assert.ok(undoneStep);
    const undone = restoreDraftHistory(after, undoneStep);
    assert.deepEqual(undone.selectedRegionIds, ['reg-0']);
  });

  it('preserves exact analytic Polygon.beziers (zero polyline explosion), fillets obtuse corners inward, and enables Circle/Line constraints', () => {
    const curvedLoop: Polygon = {
      kind: 'polygon',
      closed: true,
      points: [[0, 0], [60, 0], [60, 40], [0, 40]],
      bulges: [0, 0, 0, 0],
      beziers: [null, null, { cp1: [45, 65], cp2: [15, 65] }, null],
    };
    const net = importSketchToVectorNetwork({ plane: xyPlane(), tool: 'select', shape: curvedLoop, done: [] });
    const exported = exportVectorNetworkToSketchShapes(net);
    assert.equal(exported.length, 1);
    assert.equal(exported[0].kind, 'polygon');
    if (exported[0].kind === 'polygon') {
      assert.equal(exported[0].points.length, 4);
      assert.ok(exported[0].beziers?.[2]);
    }

    const obtuse: Polygon = { kind: 'polygon', closed: false, points: [[-30, 0], [0, 0], [20, 20]], bulges: [0, 0, 0] };
    const filleted = applyVertexCornerRadius(obtuse, [1], 5);
    assert.equal(filleted.ok, true);

    const sk: SketchState = {
      plane: xyPlane(),
      tool: 'select',
      shape: { kind: 'circle', c: [0, 20], r: 10 },
      done: [{ kind: 'polygon', closed: false, points: [[-30, 0], [30, 0]], bulges: [0, 0] }],
    };
    const adaptive = evaluateAdaptiveConstraintsForSelection(sk, { selectedShapeIndices: [0, 1] });
    assert.ok(adaptive.enabledItems.some(i => i.id === 'tangent'));
  });

  it('supports inline w=40 & (40) formula parsing, depth>1 nested islands, flip-safe homotopy, and >64-point decomposed DOF', () => {
    const decl = parseInlineDimensionFormula('tower_w = 24 * 2', {});
    assert.equal(decl.ok, true);
    if (decl.ok) assert.equal(decl.declaredParam?.name, 'tower_w');

    const drv = parseInlineDimensionFormula('(65)', {});
    assert.equal(drv.ok, true);
    if (drv.ok) assert.equal(drv.driven, true);

    const nested = resolveSmartAutoRegionProfile([
      { kind: 'circle', c: [0, 0], r: 50 },
      { kind: 'circle', c: [0, 0], r: 30 },
      { kind: 'circle', c: [0, 0], r: 10 },
    ], {});
    assert.equal(nested.ok, true);

    const pts80: [number, number][] = Array.from({ length: 80 }, (_, i) => {
      const ang = (i / 80) * Math.PI * 2;
      const r = i % 2 === 0 ? 50 : 42;
      return [Math.cos(ang) * r, Math.sin(ang) * r];
    });
    const poly80: Polygon = { kind: 'polygon', closed: true, points: pts80, bulges: pts80.map(() => 0) };
    const report80 = computeSketchDofReport({ plane: xyPlane(), tool: 'select', shape: poly80, done: [] });
    assert.equal(report80?.status, 'under-constrained');
    assert.equal(computeLargePolygonDecomposedDof(poly80).dof, 160);

    const boxPoly: Polygon = {
      kind: 'polygon',
      closed: true,
      points: [[0, 0], [10, 0], [10, 10], [0, 10]],
      bulges: [0, 0, 0, 0],
      hv: { h: [0, 2], v: [1, 3] },
      rules: [{ kind: 'fix', point: 0, at: [0, 0] }],
      lengths: { 0: 10, 1: 10 },
    };
    const jumped = commitDimensionFlipSafe(boxPoly, 'len0', 200, { autoScale: false });
    assert.equal(jumped.ok, true);
  });

  it('extrudes unexploded sketch text ("CAD" -> "BARO") via worker/port evaluation without plugin:vcarve-text missing error (#1469)', async () => {
    // Guard against Rolldown/Vite tree-shaking `import './extensions'` in production worker builds.
    const workerSrc = readFileSync(resolve(process.cwd(), '../../packages/barocss-cad-worker/src/engine.worker.ts'), 'utf8');
    const workerPkg = JSON.parse(readFileSync(resolve(process.cwd(), '../../packages/barocss-cad-worker/package.json'), 'utf8')) as { sideEffects?: boolean | string[] };
    assert.match(workerSrc, /registerDefaultCadExtensions\(\)/, 'engine.worker.ts must explicitly invoke registerDefaultCadExtensions()');
    assert.notEqual(workerPkg.sideEffects, false, 'barocss-cad-worker must not declare sideEffects: false');

    const bytes = readFileSync(resolve(process.cwd(), 'public/fonts', DEFAULT_SKETCH_FONT_NAME));
    const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const fontFile: FontFile = {
      name: DEFAULT_SKETCH_FONT_NAME,
      size: arrayBuffer.byteLength,
      arrayBuffer: async () => arrayBuffer.slice(0),
    };
    const uploader = new FontUpload();
    const fontSource = await uploader.load(1, fontFile);
    assert.ok(fontSource, 'Expected bundled default font to load');

    const port = createSyncEnginePort();
    try {
      const makeTextExtrudeDoc = (text: string): StudioDoc => {
        const textShape: SketchShape = { kind: 'text', text, font: fontSource, at: [0, 0], size: 12 } as SketchShape;
        const texts = sketchShapesToTexts([textShape]);
        const d1 = withNode(emptyDoc(), {
          kind: 'sketch',
          profile: 'text',
          texts,
        } as StudioDoc['nodes'][number]);
        return withNode(d1, {
          kind: 'extrude',
          sketch: 0,
          height: 8,
        });
      };

      const resCad = await port.evaluate(makeTextExtrudeDoc('CAD'), 1);
      assert.ok(resCad && resCad.ok, `Unexploded text "CAD" extrude failed: ${resCad && !resCad.ok ? resCad.error.detail : 'null'}`);
      assert.ok(resCad.bodies.length >= 1, 'Expected at least 1 extruded 3D body for "CAD"');
      const cadVol = resCad.bodies.reduce((sum, b) => sum + (b.volume ?? 0), 0);
      const cadTris = resCad.bodies.reduce((sum, b) => sum + (b.mesh.indices.length / 3), 0);
      assert.ok(cadVol > 0, `Expected positive 3D volume for unexploded "CAD" text extrude, got ${cadVol}`);
      assert.ok(cadTris > 0, `Expected non-empty mesh for unexploded "CAD" text extrude, got ${cadTris} tris`);

      const resBaro = await port.evaluate(makeTextExtrudeDoc('BARO'), 2);
      assert.ok(resBaro && resBaro.ok, `Edited text "BARO" extrude failed: ${resBaro && !resBaro.ok ? resBaro.error.detail : 'null'}`);
      const baroVol = resBaro.bodies.reduce((sum, b) => sum + (b.volume ?? 0), 0);
      const baroTris = resBaro.bodies.reduce((sum, b) => sum + (b.mesh.indices.length / 3), 0);
      assert.ok(baroVol > 0, `Expected positive 3D volume for edited "BARO" text extrude, got ${baroVol}`);
      assert.ok(baroTris > 0, `Expected non-empty mesh for edited "BARO" text extrude, got ${baroTris} tris`);
      assert.notEqual(Math.round(cadVol * 10), Math.round(baroVol * 10), 'Editing text "CAD" -> "BARO" should regenerate 3D volume');

      // #1508: Unexploded text sketch must be classified as a closed profile (not open path),
      // allow 3D Extrude/Revolve directly (no "run Explode text first" block), support in-sketch
      // finish+extrude with positive solid volume, and localize fallback prereq text in KO.
      const { isClosedProfileSketchNode, isUnexplodedTextSketchNode } = await import('../src/sketch/openPathSweepBridge');
      const { studioCommandAvailability } = await import('../src/app/starterCatalogs');
      const { resolveStudioCommand } = await import('../src/app/directFaceRevolve');
      const { localizePrereqReason } = await import('../src/app/commandPrereq');
      const { buildInSketchExtrudeDoc } = await import('../src/sketch/sketchRegionShade');
      const { commands } = await import('@barocss/cad-model/app');

      const textShapeCad: SketchShape = { kind: 'text', text: 'CAD', font: fontSource, at: [0, 0], size: 12 } as SketchShape;
      const finishedTextDoc = withNode(emptyDoc(), {
        kind: 'sketch',
        profile: 'text',
        texts: sketchShapesToTexts([textShapeCad]),
      } as StudioDoc['nodes'][number]);
      assert.equal(isUnexplodedTextSketchNode(finishedTextDoc.nodes[0]), true);
      assert.equal(isClosedProfileSketchNode(finishedTextDoc.nodes[0]), true, '#1508: unexploded text sketch must be closed profile, not open path');

      const textCtx = {
        doc: finishedTextDoc,
        bodies: [],
        selection: { bodies: [], faces: [], edges: [], sketches: [0] },
      };
      const rawExtrude = commands.find(c => c.id === 'extrude')!;
      const rawRevolve = commands.find(c => c.id === 'revolve')!;
      assert.equal(studioCommandAvailability(rawExtrude, textCtx).ok, true, '#1508: 3D Extrude (E) must be enabled on unexploded text sketch');
      assert.equal(resolveStudioCommand(rawExtrude).available(textCtx).ok, true, '#1508: wrapped Extrude must be available on unexploded text sketch');
      assert.equal(studioCommandAvailability(rawRevolve, textCtx).ok, true, '#1508: 3D Revolve must be enabled on unexploded text sketch');
      assert.equal(resolveStudioCommand(rawRevolve).available(textCtx).ok, true, '#1508: wrapped Revolve must be available on unexploded text sketch');

      const inSketchBuilt = buildInSketchExtrudeDoc(
        emptyDoc(),
        [],
        {
          plane: xyPlane(),
          tool: 'text',
          shape: textShapeCad,
          done: [],
          base: null,
        } as Parameters<typeof buildInSketchExtrudeDoc>[2],
        { depthMm: 8, op: 'new', symmetric: false },
      );
      assert.equal(inSketchBuilt.ok, true, `#1508: in-sketch Extrude on unexploded text must succeed: ${inSketchBuilt.ok ? '' : inSketchBuilt.error}`);
      if (inSketchBuilt.ok) {
        const inSketchEval = await port.evaluate(inSketchBuilt.doc, 3);
        assert.ok(inSketchEval && inSketchEval.ok, '#1508: in-sketch text Extrude must evaluate cleanly');
        assert.ok(inSketchEval.bodies.length >= 1, '#1508: in-sketch text Extrude must produce >= 1 solid body');
        const vol = inSketchEval.bodies.reduce((sum, b) => sum + (b.volume ?? 0), 0);
        assert.ok(vol > 0, `#1508: in-sketch text Extrude volume must be positive, got ${vol}`);
      }

      const koBlocked = localizePrereqReason(
        'This sketch contains unexploded text: run Explode text first to turn it into profile curves.',
        'ko',
      );
      assert.match(koBlocked, /미분해 텍스트/, '#1508: fallback unexploded text reason must be localized to Korean');
      assert.doesNotMatch(koBlocked, /Explode text first/i);
    } finally {
      port.dispose();
    }
  });
});
