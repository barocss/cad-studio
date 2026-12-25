import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { commands, type Ctx } from '@barocss/cad-model/app';
import { starterDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluatePart } from '@barocss/cad-model/engine';
import {
  buildStudioCommandDoc,
  DIRECT_INVERSE_MODE_KEY,
  resolveStudioDirectEditInverse,
} from '../src/app/directEditInverseBridge';
import {
  applyTnpCandidateRebind,
  collectNeedsReviewItems,
  MAX_TNP_REVIEW_CANDIDATES,
  resolveTnpCandidateViewportHit,
} from '../src/app/tnpReviewQueue';
import { findMissingI18nKeys, t as translate } from '../src/i18n/studioI18n';

const STUDIO_SRC = path.resolve(import.meta.dirname, '../src');

function makeBracketCtx(faceIndex: number): { ctx: Ctx; doc: StudioDoc } {
  const doc = starterDoc();
  const ev = evaluatePart(doc, 0);
  assert.equal(ev.ok, true, 'Bracket-01 must evaluate');
  if (!ev.ok) throw new Error('unexpected eval failure');
  const ctx: Ctx = {
    doc,
    bodies: ev.bodies,
    selection: {
      bodies: [],
      faces: [{ body: 0, face: faceIndex }],
      edges: [],
    },
  };
  return { ctx, doc };
}

test('#183 Direct <-> Parametric Inverse: Bracket-01 top cap face solves Extrude.height (+0 nodes) and toggles cleanly to Direct Offset (+1)', () => {
  const doc = starterDoc();
  const ev = evaluatePart(doc, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const topFaceIdx = ev.bodies[0].mesh.faces.findIndex(f =>
    f.kind === 'plane' && f.normal[2] > 0.99 && f.centroid[2] > 7,
  );
  assert.ok(topFaceIdx >= 0, 'expected top planar face on Bracket-01');

  const { ctx } = makeBracketCtx(topFaceIdx);

  // Zero-delta probe immediately reveals target label in HUD before typing/dragging
  const probe = resolveStudioDirectEditInverse('offset-face', ctx, { d: 0 }, { allowZeroProbe: true });
  assert.ok(probe, 'expected zero-delta HUD probe to resolve');
  assert.equal(probe.isProbeOnly, true);
  assert.equal(probe.activeMode, 'parametric');
  assert.equal(probe.targetLabel, 'Extrude.height');
  assert.equal(probe.canToggle, true);

  // Actual +5 mm drag solves Class 1 parametric inverse (+0 nodes)
  const resolved = resolveStudioDirectEditInverse('offset-face', ctx, { d: 5 });
  assert.ok(resolved, 'expected +5 mm offset to resolve parametric inverse');
  assert.equal(resolved.activeMode, 'parametric');
  assert.equal(resolved.activeCandidate.nodeCountDelta, 0);
  assert.equal(resolved.doc.nodes.length, doc.nodes.length, '+0 history bloat');
  const extrudeNode = resolved.doc.nodes[resolved.activeCandidate.targetNodeIndex];
  assert.equal(extrudeNode?.kind, 'extrude');
  assert.equal(Number(extrudeNode.height), 13, 'Extrude.height updated from 8 -> 13');
  const evParam = evaluatePart(resolved.doc, 0);
  assert.equal(evParam.ok, true, 'parametric inverse doc must evaluate cleanly');

  // Toggle chip to Direct Offset (+1 node)
  const offsetCmd = commands.find(c => c.id === 'offset-face')!;
  const builtDirect = buildStudioCommandDoc({
    cmd: offsetCmd,
    ctx,
    values: { d: 5, [DIRECT_INVERSE_MODE_KEY]: 'direct-offset' },
  });
  assert.ok(builtDirect.inverse);
  assert.equal(builtDirect.inverse.activeMode, 'direct-offset');
  assert.equal(builtDirect.doc.nodes.length, doc.nodes.length + 1, 'direct-offset adds +1 node');
  const evDirect = evaluatePart(builtDirect.doc, 0);
  assert.equal(evDirect.ok, true, 'direct-offset alternate doc must evaluate cleanly');
});

test('#183 Direct <-> Parametric Inverse: Bracket-01 outer side wall edits Sketch rectangle edge (+0) and hole cylinder edits Hole.radius (+0)', () => {
  const doc = starterDoc();
  const ev = evaluatePart(doc, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  const sideFaceIdx = ev.bodies[0].mesh.faces.findIndex(f =>
    f.kind === 'plane' && f.normal[0] > 0.99,
  );
  assert.ok(sideFaceIdx >= 0, 'expected +X outer side wall on Bracket-01');
  const sideCtx = makeBracketCtx(sideFaceIdx).ctx;
  const sideRes = resolveStudioDirectEditInverse('offset-face', sideCtx, { d: 4 });
  assert.ok(sideRes, 'expected side wall to resolve Sketch edge inverse');
  assert.equal(sideRes.activeMode, 'parametric');
  assert.equal(sideRes.doc.nodes.length, doc.nodes.length, '+0 nodes for Sketch wall resize');
  assert.equal(evaluatePart(sideRes.doc, 0).ok, true, 'resized side wall evaluates cleanly');

  const holeFaceIdx = ev.bodies[0].mesh.faces.findIndex(f => f.exact?.kind === 'cylinder');
  assert.ok(holeFaceIdx >= 0, 'expected cylindrical hole face on Bracket-01');
  const holeCtx = makeBracketCtx(holeFaceIdx).ctx;
  const holeRes = resolveStudioDirectEditInverse('offset-face', holeCtx, { d: -1 });
  assert.ok(holeRes, 'expected hole face to resolve parametric inverse');
  assert.equal(holeRes.activeMode, 'parametric');
  assert.equal(holeRes.doc.nodes.length, doc.nodes.length, '+0 nodes for Hole radius edit');
  assert.equal(evaluatePart(holeRes.doc, 0).ok, true, 'resized hole evaluates cleanly');
});

test('#183 TopoKey v2 TNP Review Queue filters needs-review items, caps top-3 candidates, resolves viewport hits, and rebinds immutably', () => {
  const doc = starterDoc();
  const ev = evaluatePart(doc, 0);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const faces = ev.bodies[0].mesh.faces;
  assert.ok(faces.length >= 4);

  const rawQueue = [
    {
      node: 1,
      kind: 'face' as const,
      originalRef: faces[0].name,
      status: 'auto-healed' as const,
      resolvedRef: faces[0].name,
      layer: 'L2-semantic-tnp' as const,
      confidence: 0.95,
      margin: 0.25,
      candidates: [faces[0].name],
      reason: 'auto healed',
    },
    {
      node: 2,
      kind: 'face' as const,
      originalRef: 'f_old_missing',
      status: 'needs-review' as const,
      resolvedRef: null,
      layer: 'L3-topokey-v2' as const,
      confidence: 0.64,
      margin: 0.02,
      candidates: [faces[0].name, faces[1].name, faces[2].name, faces[3].name],
      reason: 'Ambiguous symmetric candidates',
    },
  ];

  const items = collectNeedsReviewItems(rawQueue);
  assert.equal(items.length, 1, 'auto-healed items are excluded from review queue');
  assert.equal(items[0].candidates.length, MAX_TNP_REVIEW_CANDIDATES, 'capped to top-3 candidates');

  const hit = resolveTnpCandidateViewportHit(ev.bodies, 'face', faces[1].name);
  assert.deepEqual(hit, { kind: 'face', body: 0, face: 1, name: faces[1].name });

  const docWithOffset: StudioDoc = {
    ...doc,
    nodes: [
      ...doc.nodes,
      { kind: 'offset-face', id: 'n99', parent: { node: 2, side: 'solid' }, face: 'f_old_missing', distance: 2, held: true, suppressed: true } as unknown as StudioDoc['nodes'][number],
    ],
  };
  const targetIdx = docWithOffset.nodes.length - 1;
  const rebound = applyTnpCandidateRebind(docWithOffset, { node: targetIdx, originalRef: 'f_old_missing' }, faces[1].name);
  assert.notEqual(rebound, docWithOffset, 'returns new immutable doc for 1-step Undo');
  const updated = rebound.nodes[targetIdx] as unknown as Record<string, unknown>;
  assert.equal(updated.face, faces[1].name);
  assert.equal(updated.rematched, undefined, 'explicit manual rebind clears pending rematched receipt (#279)');
  assert.equal(updated.held, undefined, 'clears held flag after explicit user rebind');
  assert.equal(updated.suppressed, undefined, 'clears suppressed flag after explicit user rebind');

  // Explicit { clearPendingReceipt: false } still preserves audit receipt when requested
  const reboundWithReceipt = applyTnpCandidateRebind(
    docWithOffset,
    { node: targetIdx, originalRef: 'f_old_missing' },
    faces[1].name,
    { clearPendingReceipt: false },
  );
  assert.deepEqual(
    (reboundWithReceipt.nodes[targetIdx] as unknown as Record<string, unknown>).rematched,
    { [faces[1].name]: 'f_old_missing' },
  );
});

test('#183 DirectInverseHudChip and TnpReviewPopover follow dark-mode token safety, shadcn Button, and 100% EN/KO parity', () => {
  for (const rel of ['ui/DirectInverseHudChip.tsx', 'ui/TnpReviewPopover.tsx']) {
    const src = readFileSync(path.join(STUDIO_SRC, rel), 'utf8');
    assert.doesNotMatch(src, /<button\b/, `${rel} must use shadcn <Button>`);
    assert.doesNotMatch(src, /text-accent\b|border-accent\b|text-\[var\(--accent\)\]/, `${rel} must use dark-mode safe tokens`);
    assert.match(src, /--studio-accent-text/, `${rel} should use --studio-accent-text`);
    assert.match(src, /useStudioT\(\)/, `${rel} must use i18n hook`);
  }

  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `EN/KO parity failed: ${JSON.stringify(parity)}`);
  assert.equal(
    translate('ko', 'directEdit.inverse.badgeParametric', { target: 'Extrude.height' }),
    '원본 치수 수정: Extrude.height',
  );
  assert.equal(
    translate('en', 'directEdit.inverse.badgeParametric', { target: 'Extrude.height' }),
    'Edited source: Extrude.height',
  );
  assert.equal(translate('ko', 'tnpReview.title'), 'TopoKey v2 참조 재연결');
});

test('#1896 Offset Face direct-parameter edit after Boolean Cut pushes an independent Undo step (Ctrl+Z undoes only Offset Face)', async () => {
  const { evaluateDoc } = await import('@barocss/cad-model/engine');
  const { commitStudioModel } = await import('../src/state/studioModelCommit');
  const { adoptStudioDocument } = await import('../src/state/studioDocumentAdoption');
  const { createWorkOwnership } = await import('../src/state/workOwnership');
  const { describeHistoryAction } = await import('../src/state/studioHistoryControls');

  // 1. Build Box + overlapping Cylinder -> Boolean Cut (`difference`)
  const boxDoc: StudioDoc = {
    schema: 3,
    parameters: {},
    nodes: [
      { id: 's1', kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [40, 40] },
      { id: 'e1', kind: 'extrude', sketch: 0, height: 20, made: { command: 'box', values: { w: 40, d: 40, h: 20, x: 0, y: 0, z: 0 } } },
      { id: 's2', kind: 'sketch', profile: 'circle', center: [20, 20], radius: 6 },
      { id: 'e2', kind: 'extrude', sketch: 2, height: 30 },
    ],
    outputs: { b1: { node: 1, side: 'solid' }, b3: { node: 3, side: 'solid' } },
  };
  const cutDoc: StudioDoc = {
    ...boxDoc,
    nodes: [
      ...boxDoc.nodes,
      { id: 'd1', kind: 'difference', parent: { node: 1, side: 'solid' }, tool: { node: 3, side: 'solid' } },
    ],
    outputs: { b4: { node: 4, side: 'solid' } },
  };
  const evCut = evaluateDoc(cutDoc, 0);
  assert.equal(evCut.ok, true);
  if (!evCut.ok) return;

  // 2. Apply Offset Face (+5 mm) in parametric inverse (`원본 치수 수정`) mode on the top face
  const topFaceIdx = evCut.bodies[0]!.mesh.faces.findIndex(f => f.normal[2] > 0.9);
  assert.ok(topFaceIdx >= 0);
  const offsetCmd = commands.find(c => c.id === 'offset-face')!;
  const ctx: Ctx = {
    doc: cutDoc,
    bodies: evCut.bodies,
    selection: { faces: [{ body: 0, face: topFaceIdx }], edges: [], bodies: [] },
  };
  const built = buildStudioCommandDoc({ cmd: offsetCmd, ctx, values: { d: 5 } });
  assert.ok(built.inverse && built.inverse.activeMode === 'parametric', 'Expected parametric inverse mode on Box top face');
  assert.equal((built.doc.nodes[1] as Extract<StudioDoc['nodes'][number], { kind: 'extrude' }>).height, 25);

  // 3. Commit via commitStudioModel + adoptStudioDocument with an existing Undo stack containing pre-Cut doc
  let currentDoc = cutDoc;
  const docNow = { current: cutDoc };
  const undoFor: { current: import('../src/state/studioDocumentAdoption').StudioDocumentUndo | null } = { current: null };
  const replacement = { current: null };
  const workOwnership = { current: createWorkOwnership<StudioDoc, StudioDoc>() };
  const workCompletion = { current: null };
  const acceptanceScope = workOwnership.current.scope;
  let undoStack: import('../src/state/workOwnership').WorkHistory<StudioDoc>[] = [{ doc: boxDoc, marker: null }];
  let redoStack: import('../src/state/workOwnership').WorkHistory<StudioDoc>[] = [];

  const owner = {
    doc: currentDoc,
    docNow,
    acceptanceScope,
    replacement,
    workOwnership,
    workCompletion,
    undoFor,
    setToast: () => {},
  };
  const ok = commitStudioModel({
    next: built.doc,
    mode: { capture: true, whole: false, authored: false },
    source: { doc: currentDoc, marker: null, bodies: evCut.bodies, evaluated: () => cutDoc },
    changes: {
      canChangeDocument: () => true,
      pushUndo: () => {
        undoFor.current = { entry: { doc: docNow.current, marker: null }, scope: acceptanceScope, base: currentDoc, beforeInput: cutDoc };
      },
      setDoc: (next, whole) => adoptStudioDocument(owner, {
        edit: { shownVariant: { current: null }, discardRoute: { current: () => {} }, routeAcceptedHandoff: { current: null } },
        history: {
          clipboard: { current: null },
          clearBodyClipboard: () => {},
          setUndo: updater => { undoStack = typeof updater === 'function' ? updater(undoStack) : updater; },
          setRedo: updater => { redoStack = typeof updater === 'function' ? updater(redoStack) : updater; },
        },
        install: {
          referenceProblems: { current: new WeakMap() },
          setDocState: nextDoc => { currentDoc = nextDoc; },
        },
      }, next, whole),
      setMarker: () => {},
      setDirty: () => {},
      setEditNode: () => {},
      retireBodies: () => {},
      setSelection: () => {},
      setToast: () => {},
    },
  });

  assert.equal(ok, true, 'commitStudioModel must accept Offset Face parametric inverse edit');
  assert.equal(undoStack.length, 2, 'Offset Face direct-parameter edit must push an independent Undo snapshot');
  assert.equal(redoStack.length, 0);
  // Popping 1st Undo restores cutDoc (height=20, difference node STILL present — NOT rolling back Boolean Cut!)
  const restoredAfter1stUndo = undoStack.pop()!.doc;
  assert.equal(restoredAfter1stUndo.nodes.length, 5, '1st Undo must keep the Boolean Cut node');
  assert.equal(restoredAfter1stUndo.nodes[4]?.kind, 'difference');
  assert.equal((restoredAfter1stUndo.nodes[1] as Extract<StudioDoc['nodes'][number], { kind: 'extrude' }>).height, 20);
  // History action label describes the edited feature, not Boolean Cut
  assert.match(describeHistoryAction(cutDoc, currentDoc, 'ko'), /박스|돌출/);
});
