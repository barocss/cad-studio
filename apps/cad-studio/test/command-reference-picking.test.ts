import test from 'node:test';
import assert from 'node:assert/strict';
import { rectanglePart } from '@barocss/cad-model/doc';
import { createCommandReferencePicking } from '../src/app/commandReferencePicking';
import { createValueStore } from '../src/state/valueStore';
import type { Active } from '../src/app/commandState';
import type { StudioNotice } from '../src/app/studioNotice';

function fixture(id = 'extrude') {
  const doc = rectanglePart(30, 20, 10);
  const active = { cmd: { id, label: id }, ctx: { doc, bodies: [], selection: { faces: [], edges: [] } },
    values: { depth: 'to-face', offsetMode: 'to-plane' }, preview: 'ok' } as unknown as Active;
  const activeStore = createValueStore<Active | null>(active), notices = createValueStore<StudioNotice | null>(null);
  let current = true, retired = 0, cleared = 0;
  const controller = createCommandReferencePicking({
    model: { doc, commandDoc: doc, isCurrent: () => current, ownsEvaluatedSource: () => current },
    command: { activeStore, scope: { current: { bodies: [], hidden: new Set(), preview: false } },
      previewFor: { current: null }, retire: () => { retired++; }, clearQueuedApply: () => { cleared++; } },
    selection: { setSelection: () => assert.fail('Unexpected selection change'), setDirectSel: () => assert.fail('Unexpected direct selection change') },
    onNotice: notices.set,
  });
  return { controller, active, activeStore, notices, stale: () => { current = false; },
    counts: () => ({ retired, cleared }) };
}
test('unrelated commands leave reference picks untouched', () => {
  const f = fixture('box');
  assert.equal(f.controller.pickCommandReferenceFace({ face: null, edge: null }, false), false);
  assert.equal(f.controller.pickRevolveAxis({ edge: null }, false), false);
  assert.equal(f.controller.pickTransformFace({ face: null, edge: null }, false), false);
  assert.equal(f.controller.retargetActiveSweep({ profile: 0 }), false);
  assert.equal(f.activeStore.get(), f.active); assert.deepEqual(f.counts(), { retired: 0, cleared: 0 });
});
test('reference picks retire stale commands and queued Apply without publishing a target', () => {
  for (const id of ['extrude', 'offset-face']) {
    const f = fixture(id); f.stale();
    assert.equal(f.controller.pickCommandReferenceFace({ face: null, edge: null }, false), true);
    assert.equal(f.activeStore.get(), null); assert.equal(f.notices.get(), null);
    assert.deepEqual(f.counts(), { retired: 1, cleared: 1 });
  }
});
test('invalid offset target owns row-local refusal while extrude keeps its command', () => {
  const offset = fixture('offset-face'); offset.controller.pickCommandReferenceFace({ face: null, edge: null }, true);
  assert.equal(offset.activeStore.get()?.preview, 'input');
  assert.ok(offset.activeStore.get()?.offsetPlanePickIssue); assert.equal(offset.notices.get(), null);
  const extrude = fixture(); extrude.controller.pickCommandReferenceFace({ face: null, edge: null }, true);
  assert.equal(extrude.activeStore.get(), extrude.active);
  assert.equal(extrude.notices.get()?.title, 'End face not selected');
});

test('Tab & Slot (#1428): dual edge+face prerequisite never deadlocks pick filter on edge-only', async () => {
  const { classifyCommandPrereq } = await import('../src/app/commandPrereq');
  const { isDualFaceAndEdgePrereq, preferredPickFilterForPrereq } = await import('../src/app/studioCommandLaunch');
  const { isMultiTargetPickCommand } = await import('../src/app/commandFirstProfile');

  const raw = 'Select one straight edge on plate A and one planar mating face on plate B.';
  const prereq = classifyCommandPrereq(raw, 'ko');
  assert.equal(prereq.kind, 'multi');
  assert.equal(prereq.badge, 'F+E');
  assert.equal(isDualFaceAndEdgePrereq(raw), true);
  assert.equal(isMultiTargetPickCommand('tab-and-slot', prereq.kind), true);

  // Empty selection: allow both edge and face ('all')
  assert.equal(preferredPickFilterForPrereq(prereq, raw, { faces: [], edges: [], bodies: [] }), 'all');
  // After picking plate A edge: auto-advance filter to 'face' for plate B
  assert.equal(preferredPickFilterForPrereq(prereq, raw, { faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] }), 'face');
  // After picking plate B face first: auto-advance filter to 'edge' for plate A
  assert.equal(preferredPickFilterForPrereq(prereq, raw, { faces: [{ body: 1, face: 0 }], edges: [], bodies: [] }), 'edge');
});
