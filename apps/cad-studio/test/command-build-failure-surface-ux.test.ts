import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { refusal, type BodyResult } from '@barocss/cad-model/engine';
import { commandBuildFailure } from '../src/state/commandBuildFailure';
import { isTrimSurfaceGeometryUnchanged } from '../src/state/useCommandPreview';
import { createMeshImportController } from '../src/files/meshImportController';

test('Path cut pattern and Surface/Finish HUD refusals format cleanly without raw BarocssError prefixes', () => {
  const pathErr = commandBuildFailure(
    'curve-feature-pattern',
    refusal('VALUE', 'Path cut pattern: draw or select an open polyline or planar quadratic curve first.'),
  );
  assert.equal(pathErr.title, 'Select a path curve first');
  assert.doesNotMatch(pathErr.hint, /BarocssError|\[VALUE\]/);

  const embossErr = commandBuildFailure(
    'surface-emboss',
    refusal('VALUE', 'Surface emboss: emboss and deboss require a positive depth in mm.'),
  );
  assert.equal(embossErr.title, 'Invalid input');
  assert.equal(embossErr.hint, 'Surface emboss: emboss and deboss require a positive depth in mm.');
  assert.doesNotMatch(embossErr.hint, /BarocssError|\[VALUE\]/);

  const filletSheetErr = commandBuildFailure(
    'fillet',
    refusal('VALUE', 'Select edges on a solid body: open surfaces cannot be filleted (use Thicken first).'),
  );
  assert.equal(filletSheetErr.hint, 'Select edges on a solid body: open surfaces cannot be filleted (use Thicken first).');
  assert.doesNotMatch(filletSheetErr.hint, /BarocssError|\[VALUE\]/);

  // PRIMITIVE_SIZE refusals (Tube, Torus, SubD primitives) format cleanly without BarocssError prefix
  const subdTubeErr = commandBuildFailure(
    'subd-tube',
    refusal('PRIMITIVE_SIZE', 'Inner radius must be smaller than Outer radius.'),
  );
  assert.equal(subdTubeErr.title, 'Invalid dimensions');
  assert.equal(subdTubeErr.hint, 'Inner radius must be smaller than Outer radius.');
  assert.equal(subdTubeErr.code, 'PRIMITIVE_SIZE');
  assert.doesNotMatch(subdTubeErr.hint, /BarocssError|\[PRIMITIVE_SIZE\]/);

  // Split Bed and Weldment HUD refusals format cleanly without raw BarocssError prefixes
  const splitErr = commandBuildFailure(
    'split-bed',
    refusal('NOT_NEEDED', 'the part (60 × 40 × 30 mm) fits Generic FDM 256³ as it is'),
  );
  assert.equal(splitErr.title, 'Part already fits the printer bed');
  assert.equal(splitErr.hint, 'The part (60 × 40 × 30 mm) fits Generic FDM 256³ as it is');
  assert.equal(splitErr.code, 'NOT_NEEDED');
  assert.doesNotMatch(splitErr.hint, /BarocssError|\[NOT_NEEDED\]/);

  const weldErr = commandBuildFailure(
    'weld-bead',
    refusal('VALUE', 'Weld bead leg size must be a positive number.'),
  );
  assert.equal(weldErr.title, 'Invalid input');
  assert.equal(weldErr.hint, 'Weld bead leg size must be a positive number.');
  assert.doesNotMatch(weldErr.hint, /BarocssError|\[VALUE\]/);

  // Extrude region and Transform face HUD refusals format cleanly without raw BarocssError prefixes
  const extrudeRegionErr = commandBuildFailure(
    'extrude',
    refusal('BAD_REFERENCE', 'Extrude region: the selected region needs four tagged straight sides.'),
  );
  assert.equal(extrudeRegionErr.title, 'Cannot extrude this region');
  assert.equal(extrudeRegionErr.hint, 'The selected region needs four tagged straight sides.');
  assert.equal(extrudeRegionErr.code, 'BAD_REFERENCE');
  assert.doesNotMatch(extrudeRegionErr.hint, /BarocssError|\[BAD_REFERENCE\]/);

  const transformFaceErr = commandBuildFailure(
    'transform-face',
    refusal('BAD_REFERENCE', 'Select two individually named planar faces on one solid.'),
  );
  assert.equal(transformFaceErr.title, 'Invalid face selection');
  assert.equal(transformFaceErr.hint, 'Select two individually named planar faces on one solid.');
  assert.equal(transformFaceErr.code, 'BAD_REFERENCE');
  assert.doesNotMatch(transformFaceErr.hint, /BarocssError|\[BAD_REFERENCE\]/);

  // Legacy unowned commands keep existing behavior
  const legacyErr = refusal('DRAFT_PICK', 'Pick side faces.');
  assert.deepEqual(commandBuildFailure('draft', legacyErr), { title: 'Invalid input', hint: String(legacyErr), detail: '' });
});

test('#1439: isTrimSurfaceGeometryUnchanged detects unchanged sheet area/bbox/topology and allows real trims', () => {
  const mkSheet = (node: number, maxX: number): BodyResult => ({
    key: `b${node}`,
    family: 'surface',
    ref: { node, side: 'sheet' },
    mesh: {
      positions: new Float32Array([0, 0, 0, maxX, 0, 0, maxX, 32, 0, 0, 32, 0]),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
      bounds: { min: [0, 0, 0], max: [maxX, 32, 0] },
    },
  } as unknown as BodyResult);

  const before = [mkSheet(2, 64)];
  const unchangedAfter = [mkSheet(3, 64)];
  const trimmedAfter = [mkSheet(3, 32)];

  assert.equal(isTrimSurfaceGeometryUnchanged(before, unchangedAfter, 2, 3), true, 'unchanged sheet must be blocked');
  assert.equal(isTrimSurfaceGeometryUnchanged(before, trimmedAfter, 2, 3), false, 'actually trimmed sheet must pass');
});

test('#1439: Mesh Repair modal diagnoses latest evaluated post-simplify mesh (36 tris) instead of stale pre-simplify blob (144 tris)', async () => {
  let diagnosedIndicesLen = -1;
  const rawPositions = new Float32Array(72 * 3);
  const rawIndices = new Uint32Array(144 * 3);
  const simplifiedPositions = new Float32Array(18 * 3);
  const simplifiedIndices = new Uint32Array(36 * 3);

  const doc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    outputs: {},
    nodes: [
      { kind: 'mesh', name: 'Extrude 8 Mesh', unit: 'mm', representation: 'facets', positions: rawPositions, indices: rawIndices },
      { kind: 'decimate', parent: { node: 0, side: 'solid' }, ratio: 0.25 },
    ],
  } as unknown as Parameters<typeof createMeshImportController>[0] extends () => infer O ? O extends { doc: infer D } ? D : never : never;

  const ctrl = createMeshImportController(() => ({
    doc,
    captureOwner: () => ({ isCurrent: () => true }),
    onStop: () => {},
    engine: {
      diagnose: async (_pos: ArrayLike<number>, idx: ArrayLike<number>) => {
        diagnosedIndicesLen = idx.length;
        return { closed: true, triangles: idx.length / 3, vertices: 18, pieces: 1, degenerate: 0, duplicates: 0, floaters: 0, selfIntersections: 0, selfIntersectionAt: [], welded: 0 };
      },
    } as never,
    nextRevision: () => 1,
    onNotice: () => {},
    onOpened: () => true,
    onCommit: () => true,
  }));

  await ctrl.editRepair(0, { positions: simplifiedPositions, indices: simplifiedIndices, sourceNodeIndex: 1 });
  assert.equal(diagnosedIndicesLen, 36 * 3, 'editRepair must diagnose the 36-triangle evaluated mesh');
  assert.equal(ctrl.repairAsk?.diagnosis.triangles, 36);
  assert.equal(ctrl.repairAsk?.sourceNodeIndex, 1);
});

test('#1439: CPU/WebGL/WebGPU renderers apply sheet depth bias / tint to eliminate 0mm Copy Surface Z-fighting', () => {
  const studioRoot = resolve(process.cwd(), 'src');
  const cpuSrc = readFileSync(resolve(studioRoot, 'viewport/cpu/cpuRasterizer.ts'), 'utf8');
  const glSrc = readFileSync(resolve(studioRoot, 'viewport/renderer.ts'), 'utf8');
  assert.match(cpuSrc, /0\.9985/, 'CPU renderer should bias open sheet depth slightly closer');
  assert.match(glSrc, /polygonOffset\(isSheet \? -1\.5 : 1/, 'WebGL renderer should apply negative polygonOffset for open sheets');
});

test('#1578 deleting 1 sheet from Unstitch removes ONLY that sheet and keeps the other 5 open sheets', async () => {
  const { evaluatePart } = await import('@barocss/cad-model/engine');
  const { buildUnstitchSubsetDeleteDoc } = await import('../src/state/useFeatureHistory');
  const doc: StudioDoc = {
    parameters: {},
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 20] },
      { kind: 'extrude', sketch: 0, height: 20 },
      { kind: 'unstitch-surface', parent: { node: 1, side: 'solid' } },
    ],
  };
  const r0 = evaluatePart(doc);
  assert.ok(r0.ok, 'initial unstitch must evaluate');
  assert.equal(r0.bodies.length, 6, 'box unstitch produces 6 open sheets');

  const nextDoc = buildUnstitchSubsetDeleteDoc(doc, r0.bodies, [5], 'ko');
  assert.ok(nextDoc, 'must produce a subset delete doc for 1 of 6 unstitch sheets');
  const r1 = evaluatePart(nextDoc);
  assert.ok(r1.ok, 'remaining 5 sheets must evaluate cleanly');
  assert.equal(r1.bodies.length, 5, 'must leave exactly 5 surviving sheets (NOT revert to solid)');
  for (const b of r1.bodies) {
    assert.equal(b.topology?.kind, 'sheet', 'each surviving body must remain an open sheet');
    assert.ok(Math.abs((b.area ?? 0) - 400) < 1e-3, `each sheet area should remain 400 mm², got ${b.area}`);
  }
});

test('#1578 trim-surface re-edit preserves 3D offset gizmo and plane normal dropdown, and Boundary side + surface errors localize to Korean', async () => {
  const { editCommand } = await import('@barocss/cad-model/app');
  const { withTrimSurfaceEditCommand } = await import('../src/viewport/gizmos/historyEditGizmo');
  const { HUD_FIELD_LABEL_I18N } = await import('../src/ui/hudLabelMaps');
  const { translateNodeFieldLabel } = await import('../src/i18n/fieldsRibbonI18n');
  const { saveStudioLocale } = await import('../src/i18n/studioI18n');

  const doc: StudioDoc = {
    parameters: {},
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 20] },
      { kind: 'extrude', sketch: 0, height: 20 },
      { kind: 'unstitch-surface', parent: { node: 1, side: 'solid' } },
      {
        kind: 'trim-surface',
        parent: { node: 2, side: 'part0' },
        tool: { kind: 'plane', origin: [0, 0, 10], normal: [0, 0, 1] },
        keep: 'both',
      },
    ],
  };
  const baseEdit = editCommand(3, doc.nodes, doc);
  assert.ok(baseEdit, 'base editCommand for trim-surface must exist');
  const wrapped = withTrimSurfaceEditCommand(baseEdit, 3, doc.nodes);
  const mockCtx = {
    doc,
    bodies: [{ key: 'b3', ref: { node: 3, side: 'solid' }, mesh: { bounds: { min: [0, 0, 0], max: [20, 20, 20] }, faces: [], edges: [] } }],
    selection: { faces: [], edges: [], bodies: [0] },
  } as unknown as Ctx;
  const defaults = wrapped.defaults!(mockCtx);
  assert.equal(defaults.axis, 'z');
  assert.equal(defaults.offset, 10);
  const fields = wrapped.fields!(mockCtx, defaults);
  assert.ok(fields.some(f => f.key === 'axis'), 're-edit must include Plane normal (axis) dropdown');
  assert.ok(fields.some(f => f.key === 'offset'), 're-edit must include Plane offset field');
  const handles = wrapped.handles!(mockCtx, defaults);
  assert.equal(handles.length, 1, 're-edit must mount 3D plane offset handle');
  assert.equal(handles[0]!.key, 'offset');

  assert.equal(HUD_FIELD_LABEL_I18N['Boundary side'], 'hud.field.boundarySide');
  assert.equal(translateNodeFieldLabel('ko', 'Boundary side'), '경계 방향');

  saveStudioLocale('ko');
  try {
    const foldErr = commandBuildFailure('thicken', refusal('VALUE', 'The wall thickness folds across a tight curve — A curved face bends tighter than this wall thickness.'));
    assert.match(foldErr.title, /곡면이 접힙니다/);
    const sewErr = commandBuildFailure('sew', refusal('VALUE', '6 edges could not be matched on these copied surfaces.'));
    assert.match(sewErr.title, /봉합되지 않은/);
    assert.match(sewErr.hint, /6개/);
    const filletErr = commandBuildFailure('fillet', refusal('VALUE', 'Select edges on a solid body: open surfaces cannot be filleted (use Thicken first).'));
    assert.match(filletErr.title, /열린 곡면/);
  } finally {
    saveStudioLocale('en');
  }
});
