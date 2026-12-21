import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { rectanglePart, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult, type DisplayMesh } from '@barocss/cad-model/engine';
import {
  buildDragToolProposalOverlay,
  DRAG_OVERLAY_SETTLE_MS,
  extractDragToolPreviewSpec,
} from '../src/app/dragToolPreview';
import { meshSignature, sameMesh } from '../src/viewport/meshSignature';
import { proposalChips, Renderer } from '../src/viewport/renderer';

const STUDIO_SRC = path.resolve(import.meta.dirname, '../src');

function makeBoxDoc(): StudioDoc {
  return rectanglePart(40, 30, 10);
}

function makeMockMesh(seed: number): DisplayMesh {
  const positions = new Float32Array([0, 0, seed, 10, 0, seed, 0, 10, seed]);
  const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const indices = new Uint32Array([0, 1, 2]);
  const faceOfVertex = new Float32Array([0, 0, 0]);
  const edgeLines = new Float32Array([0, 0, seed, 10, 0, seed]);
  const edgeOfSegment = new Float32Array([0, 0]);
  return {
    positions,
    normals,
    indices,
    faceOfVertex,
    edgeLines,
    edgeOfSegment,
    faces: [],
    edges: [],
    bounds: { min: [0, 0, seed], max: [10, 10, seed] },
  } as unknown as DisplayMesh;
}

function makeBody(key: string, node: number, seed: number): BodyResult {
  return {
    key,
    ref: { node, side: 'solid' },
    mesh: makeMockMesh(seed),
    volume: 100,
    area: 60,
  } as unknown as BodyResult;
}

// ---------------------------------------------------------------------------
// 1. extractDragToolPreviewSpec — extrude / revolve / sweep / pipe / non-boolean
// ---------------------------------------------------------------------------
test('Wave 30B #1: extractDragToolPreviewSpec handles extrude join/cut/new, revolve, sweep, pipe, and non-boolean commands', () => {
  const baseDoc = withNode(makeBoxDoc(), {
    kind: 'sketch',
    profile: 'rectangle',
    min: [5, 5],
    max: [15, 15],
  });
  const baseLen = baseDoc.nodes.length;
  const sketchIdx = baseLen - 1;
  const baseBodyRef = { node: 1, side: 'solid' as const };

  // Extrude join -> kind: 'added', toolDoc strips trailing union
  const extrudeWithTool = withNode(baseDoc, {
    kind: 'extrude',
    sketch: sketchIdx,
    height: 12,
  });
  const extrudeJoinDoc = withNode(extrudeWithTool, {
    kind: 'union',
    left: baseBodyRef,
    right: { node: baseLen, side: 'solid' },
  });
  const joinSpec = extractDragToolPreviewSpec('extrude', { op: 'join', h: 12 }, baseDoc, extrudeJoinDoc);
  assert.ok(joinSpec, 'extrude join must produce a drag tool spec');
  assert.equal(joinSpec.kind, 'added');
  assert.equal(joinSpec.toolNodeIndex, baseLen);
  assert.equal(joinSpec.baseNodeCount, baseLen);
  assert.equal(joinSpec.toolDoc.nodes.length, extrudeJoinDoc.nodes.length - 1);
  assert.equal(joinSpec.toolDoc.nodes.at(-1)?.kind, 'extrude');

  // Extrude cut -> kind: 'removed', toolDoc strips trailing difference
  const extrudeCutDoc = withNode(extrudeWithTool, {
    kind: 'difference',
    parent: baseBodyRef,
    tool: { node: baseLen, side: 'solid' },
  });
  const cutSpec = extractDragToolPreviewSpec('extrude', { op: 'cut', h: 12 }, baseDoc, extrudeCutDoc);
  assert.ok(cutSpec, 'extrude cut must produce a drag tool spec');
  assert.equal(cutSpec.kind, 'removed');
  assert.equal(cutSpec.toolNodeIndex, baseLen);
  assert.equal(cutSpec.toolDoc.nodes.length, extrudeCutDoc.nodes.length - 1);
  assert.equal(cutSpec.toolDoc.nodes.at(-1)?.kind, 'extrude');

  // Extrude new -> null (no trailing boolean)
  assert.equal(
    extractDragToolPreviewSpec('extrude', { op: 'new', h: 12 }, baseDoc, extrudeWithTool),
    null,
  );
  assert.equal(
    extractDragToolPreviewSpec('extrude', { op: 'new', h: 12 }, baseDoc, extrudeJoinDoc),
    null,
  );

  // Revolve join & cut
  const revolveWithTool = withNode(baseDoc, {
    kind: 'revolve',
    sketch: sketchIdx,
    angle: 180,
    axis: 'x',
  } as unknown as StudioDoc['nodes'][number]);
  const revolveJoinDoc = withNode(revolveWithTool, {
    kind: 'union',
    left: baseBodyRef,
    right: { node: baseLen, side: 'solid' },
  });
  const revolveCutDoc = withNode(revolveWithTool, {
    kind: 'difference',
    parent: baseBodyRef,
    tool: { node: baseLen, side: 'solid' },
  });
  assert.equal(extractDragToolPreviewSpec('revolve', { op: 'join', angle: 180 }, baseDoc, revolveJoinDoc)?.kind, 'added');
  assert.equal(extractDragToolPreviewSpec('revolve', { op: 'cut', angle: 180 }, baseDoc, revolveCutDoc)?.kind, 'removed');

  // Sweep / pipe / sweep-curve join & cut
  const sweepWithTool = withNode(baseDoc, {
    kind: 'sweep',
    sketch: sketchIdx,
    path: sketchIdx,
  } as unknown as StudioDoc['nodes'][number]);
  const sweepJoinDoc = withNode(sweepWithTool, {
    kind: 'union',
    left: baseBodyRef,
    right: { node: baseLen, side: 'solid' },
  });
  const sweepCutDoc = withNode(sweepWithTool, {
    kind: 'difference',
    parent: baseBodyRef,
    tool: { node: baseLen, side: 'solid' },
  });
  for (const cmdId of ['sweep', 'pipe', 'sweep-curve'] as const) {
    assert.equal(extractDragToolPreviewSpec(cmdId, { op: 'join' }, baseDoc, sweepJoinDoc)?.kind, 'added');
    assert.equal(extractDragToolPreviewSpec(cmdId, { op: 'cut' }, baseDoc, sweepCutDoc)?.kind, 'removed');
  }

  // Non-boolean commands -> null
  assert.equal(extractDragToolPreviewSpec('fillet', { r: 2 }, baseDoc, extrudeJoinDoc), null);
  assert.equal(extractDragToolPreviewSpec('shell', { t: 2 }, baseDoc, extrudeCutDoc), null);
  assert.equal(extractDragToolPreviewSpec('chamfer', { d: 2 }, baseDoc, extrudeCutDoc), null);

  // Guard: evaluating the stripped toolDoc succeeds cleanly in the kernel
  const evalTool = evaluateDoc(joinSpec.toolDoc, 0, 8, false);
  assert.equal(evalTool.ok, true);
  if (evalTool.ok) {
    const overlay = buildDragToolProposalOverlay(joinSpec, evalTool.bodies);
    assert.ok(overlay, 'buildDragToolProposalOverlay must produce a boolean ProposalOverlay');
    assert.equal(overlay.method, 'boolean');
    assert.ok(overlay.added && overlay.added.mesh.indices.length > 0);
    assert.equal(overlay.removed, null);
    assert.equal(proposalChips(overlay).length, 0, 'drag-phase overlay should not emit +0 mm³ chips');
  }

  assert.equal(DRAG_OVERLAY_SETTLE_MS, 180);
});

// ---------------------------------------------------------------------------
// 2. useModelAppearance.ts never calls active.cmd.build() during render
// ---------------------------------------------------------------------------
test('Wave 30B #2: useModelAppearance.ts eliminates synchronous cmd.build() in React render', () => {
  const appearanceSource = readFileSync(path.join(STUDIO_SRC, 'viewport/useModelAppearance.ts'), 'utf8');
  assert.equal(
    appearanceSource.includes('active.cmd.build(') || appearanceSource.includes('cmd.build('),
    false,
    'useModelAppearance.ts must NOT call cmd.build() during React render',
  );
  assert.ok(
    appearanceSource.includes('previewNodes?: readonly ModelNode[] | null'),
    'useModelAppearance.ts must accept pre-built previewNodes from useCommandPreview',
  );
});

// ---------------------------------------------------------------------------
// 3. AbortController preemption, preview: true, and dragOverlay wiring
// ---------------------------------------------------------------------------
test('Wave 30B #3: useCommandPreview, useNodeEditorHistoryPreview, and App wire AbortController, preview: true, and dragOverlay', () => {
  const commandPreviewSrc = readFileSync(path.join(STUDIO_SRC, 'state/useCommandPreview.ts'), 'utf8');
  assert.ok(commandPreviewSrc.includes('preview: true'), 'useCommandPreview must pass preview: true to cmd.build');
  assert.ok(commandPreviewSrc.includes('new AbortController()'), 'useCommandPreview must create AbortController for preview preemption');
  assert.ok(commandPreviewSrc.includes('signal: controller.signal'), 'useCommandPreview must pass signal to engine.preview');
  assert.ok(commandPreviewSrc.includes('extractDragToolPreviewSpec'), 'useCommandPreview must use extractDragToolPreviewSpec during drags');
  assert.ok(commandPreviewSrc.includes('buildDragToolProposalOverlay'), 'useCommandPreview must convert drag tool bodies to ProposalOverlay');
  assert.ok(commandPreviewSrc.includes('setDragOverlay'), 'useCommandPreview must surface dragOverlay state');

  const nodeEditorPreviewSrc = readFileSync(path.join(STUDIO_SRC, 'app/useNodeEditorHistoryPreview.ts'), 'utf8');
  assert.ok(nodeEditorPreviewSrc.includes('new AbortController()'), 'useNodeEditorHistoryPreview must create AbortController');
  assert.ok(nodeEditorPreviewSrc.includes('signal: controller.signal'), 'useNodeEditorHistoryPreview must pass signal to evaluate');
  assert.ok(nodeEditorPreviewSrc.includes('CadOperationAbortError'), 'useNodeEditorHistoryPreview must ignore CadOperationAbortError cleanly');

  const appSrc = readFileSync(path.join(STUDIO_SRC, 'App.tsx'), 'utf8');
  assert.ok(
    appSrc.includes('dragOverlay') && appSrc.includes('proposal={ghost ? proposalOverlay : (compareOverlay ?? dragOverlay ?? editChangeDiff.overlay)}'),
    'App.tsx must wire dragOverlay into <Viewport proposal={...} />',
  );
});

// ---------------------------------------------------------------------------
// 4. WebGL2 Renderer.setBodies reuses unchanged meshes via sameMesh pool diff
// ---------------------------------------------------------------------------
test('Wave 30B #4: WebGL2 Renderer.setBodies diffs by sameMesh and reuses unchanged GL buffers', () => {
  const bodyA = makeBody('body-a', 1, 0);
  const bodyB = makeBody('body-b', 2, 10);
  const bodyACopy = makeBody('body-a', 1, 0);
  const bodyBChanged = makeBody('body-b', 2, 25);

  const sigA = meshSignature(bodyA);
  assert.equal(sameMesh(sigA, bodyACopy), true);
  assert.equal(sameMesh(sigA, bodyB), false);
  assert.equal(sameMesh(meshSignature(bodyB), bodyBChanged), false);

  let uploads = 0;
  let frees = 0;
  const fakeRenderer = {
    retainedBodies: [] as BodyResult[],
    bodies: [] as Array<{ id: number; result: BodyResult; sig: ReturnType<typeof meshSignature> }>,
    serial: 0,
    isLost: () => false,
    uploadBody(result: BodyResult, _geometry?: unknown, sig = meshSignature(result)) {
      uploads++;
      return { id: uploads, result, sig };
    },
    freeBody() {
      frees++;
    },
  };

  // Initial upload of 2 bodies -> 2 uploads, 0 frees
  Renderer.prototype.setBodies.call(fakeRenderer as unknown as Renderer, [bodyA, bodyB]);
  assert.equal(uploads, 2);
  assert.equal(frees, 0);
  const firstGpuA = fakeRenderer.bodies[0];
  const firstGpuB = fakeRenderer.bodies[1];

  // Identical bodies (new objects with same mesh content) -> 0 uploads, 0 frees, same GpuBody refs
  Renderer.prototype.setBodies.call(fakeRenderer as unknown as Renderer, [bodyACopy, makeBody('body-b', 2, 10)]);
  assert.equal(uploads, 2, 'unchanged bodies must not re-upload GL buffers');
  assert.equal(frees, 0, 'unchanged bodies must not free GL buffers');
  assert.strictEqual(fakeRenderer.bodies[0], firstGpuA);
  assert.strictEqual(fakeRenderer.bodies[1], firstGpuB);

  // Only body-b changes -> 1 upload, 1 free, body-a keeps exact GpuBody instance
  Renderer.prototype.setBodies.call(fakeRenderer as unknown as Renderer, [bodyACopy, bodyBChanged]);
  assert.equal(uploads, 3, 'only the changed body should upload');
  assert.equal(frees, 1, 'only the replaced body should free');
  assert.strictEqual(fakeRenderer.bodies[0], firstGpuA, 'unchanged body-a must keep its GL buffers');
  assert.notStrictEqual(fakeRenderer.bodies[1], firstGpuB, 'changed body-b must get a fresh GL buffer');
});
