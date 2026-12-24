import test from 'node:test';
import assert from 'node:assert/strict';
import { snapshotOf } from '@barocss/cad-model/engine';
import {
  FRAME_CONNECTION_DEFAULTS,
  FRAME_CONNECTION_PRESETS,
  buildFrameConnectionStudioDoc,
  evaluateFrameConnection,
} from '@barocss/studio-plugin-labs-cae-showcase/ui/frameConnectionsPanelModel';

test('Structural Frame Connections 3D Builder (#3191): builds watertight Base Plate, Splice, Clevis Lug & Tube Clamp', () => {
  for (const preset of FRAME_CONNECTION_PRESETS) {
    const res = evaluateFrameConnection({
      ...FRAME_CONNECTION_DEFAULTS,
      kind: preset.id,
      widthMM: preset.defaultWidthMM,
      lengthMM: preset.defaultLengthMM,
      thicknessMM: preset.defaultThickMM,
      holeDiaMM: preset.defaultHoleDiaMM,
    });
    assert.equal(res.valid, true, `${preset.id} failed: ${res.error}`);
    assert.ok(res.solidCount >= 1);
    assert.ok(res.totalFaces >= 6);
    assert.ok(res.steelMassG > 5);

    const doc = buildFrameConnectionStudioDoc(res);
    const snap = snapshotOf(doc);
    assert.equal(
      Object.keys(snap.outputs).length,
      res.solidCount,
      `${preset.id} should evaluate all solids`,
    );
  }
});

test('Frame Labs (#1438): sketch path frame, standalone member pair gusset, and Corner Trim / Miter', async () => {
  const { commands } = await import('@barocss/cad-model/app');
  const { emptyDoc } = await import('@barocss/cad-model/doc');
  const { evaluateDoc } = await import('@barocss/cad-model/engine');
  const { resolveStudioCommand } = await import('../src/app/directFaceRevolve');
  const { FRAME_MITER_COMMAND, extractSketchPathSkeleton } = await import('../src/app/frameStudioCommands');

  // 1. Sketch path based Frame generation from an L-shaped open 2D sketch
  const sketchDoc = {
    ...emptyDoc(),
    nodes: [
      {
        kind: 'sketch' as const,
        profile: 'polygon' as const,
        points: [[0, 0], [300, 0], [300, 300]] as [number, number][],
        closed: false,
      },
    ],
  };
  const sk = extractSketchPathSkeleton(sketchDoc, 0);
  assert.ok(sk, 'L-shaped open sketch should extract a 2-segment 3D skeleton');
  assert.equal(sk.segments.length, 2);

  const frameCmd = resolveStudioCommand(commands.find(c => c.id === 'frame')!);
  const frameCtx = { doc: sketchDoc, bodies: [], selection: { faces: [], edges: [], bodies: [], sketches: ['0'] } };
  const frameDefs = frameCmd.defaults!(frameCtx);
  assert.equal(frameDefs.skeleton, 'sketch');
  const builtFrameDoc = frameCmd.build!(frameCtx, frameDefs);
  const frameEval = evaluateDoc(builtFrameDoc, 1);
  assert.equal(frameEval.ok, true, 'Sketch-path Frame should evaluate cleanly');
  assert.equal(frameEval.bodies.length, 2, 'L-shaped 2-segment frame should produce 2 mitered member bodies');

  // 2. Two independent standalone frame-member bodies meeting at (104, 0, 0)
  const memberCmd = resolveStudioCommand(commands.find(c => c.id === 'frame-member')!);
  let twoMembersDoc = emptyDoc();
  const baseDefs = memberCmd.defaults!({ doc: twoMembersDoc, bodies: [], selection: { faces: [], edges: [], bodies: [] } });
  twoMembersDoc = memberCmd.build!(
    { doc: twoMembersDoc, bodies: [], selection: { faces: [], edges: [], bodies: [] } },
    { ...baseDefs, path: 'straight', x0: 104, y0: 0, z0: 0, x1: 104, y1: 300, z1: 0 },
  );
  const evOne = evaluateDoc(twoMembersDoc, 2);
  assert.equal(evOne.ok, true);
  twoMembersDoc = memberCmd.build!(
    { doc: twoMembersDoc, bodies: evOne.bodies, selection: { faces: [], edges: [], bodies: [] } },
    { ...baseDefs, path: 'straight', x0: 104, y0: 0, z0: 0, x1: 404, y1: 0, z1: 0 },
  );
  const evTwo = evaluateDoc(twoMembersDoc, 3);
  assert.equal(evTwo.ok, true);
  assert.equal(evTwo.bodies.length, 2);

  const pairCtx = { doc: twoMembersDoc, bodies: evTwo.bodies, selection: { faces: [], edges: [], bodies: [0, 1] } };

  // Gusset must be available and build cleanly on 2 independent meeting frame members
  const gussetCmd = resolveStudioCommand(commands.find(c => c.id === 'gusset')!);
  assert.equal(gussetCmd.available(pairCtx).ok, true, 'Gusset must accept 2 meeting standalone frame-member bodies');
  const gussetDoc = gussetCmd.build!(pairCtx, gussetCmd.defaults!(pairCtx));
  const gussetEval = evaluateDoc(gussetDoc, 4);
  assert.equal(gussetEval.ok, true, 'Gusset on standalone frame members must evaluate cleanly');
  assert.equal(gussetEval.bodies.length, 3, 'Unified 2-member frame + gusset plate should produce 3 bodies');

  // Corner Trim / Miter must be available and build a 45° mitered corner on 2 standalone members
  assert.equal(FRAME_MITER_COMMAND.available(pairCtx).ok, true);
  const miterDoc = FRAME_MITER_COMMAND.build!(pairCtx, { jointStyle: 'mitre', gap: 0 });
  const miterEval = evaluateDoc(miterDoc, 5);
  assert.equal(miterEval.ok, true, 'Corner Trim / Miter must evaluate cleanly');
  assert.equal(miterEval.bodies.length, 2, 'Mitered pair should produce 2 clean mitered member bodies without duplicates');
});
