import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCadLibrary } from '@barocss/cad';
import { emptyDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluatePart } from '@barocss/cad-model/engine';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import {
  buildSingleBodyPartInstance,
  buildSplitBodyPartInstances,
  listPartStudioBodies,
} from '../src/assembly/convertBodiesToInstances';
import {
  commitValidatedAssemblyInsert,
  groundInsertedInstanceInDoc,
  validateInsertedPartInstances,
  type InsertFlowState,
} from '../src/assembly/insertPlacementFlow';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { LibraryPanel } from '../src/ui/LibraryPanel';
import { libraries, registerLibrary, setLibraryStore, unregisterLibrary } from '@barocss/cad-model/library/libraries';
import { libraryEntry } from '@barocss/cad-model/app';
import type { PartInstance } from '@barocss/cad-model/doc';
import { insertDisplayedLibraryPart } from '../src/state/librarySelection';

const ID = 'selection-test-spacers';
const manifest = (height: number) => ({
  format: 'barocss-cad-library', version: 1, id: ID, name: 'Spacers', libraryVersion: '1.0.0', units: 'mm', license: 'MIT',
  parts: [{ id: 'spacer', name: 'Spacer', parameters: { h: { value: height, unit: 'mm', estimate: true } },
    variants: [{ id: height === 8 ? 'old-only' : 'new-only', values: { h: height + 2 } }],
    recipe: [{ id: 's', kind: 'sketch', profile: 'circle', center: [0, 0], radius: 5 }, { id: 'e', kind: 'extrude', sketch: 's', height: { expr: 'h' } }] }],
});
function fixture() {
  let bytes = '', writes = 0;
  setLibraryStore({ getItem: () => bytes || null, setItem: (_key, value) => { bytes = value; writes++; } });
  const embedded = [{ library: loadCadLibrary(manifest(8)).manifest, authoredBy: 'agent' as const, confirmed: false }];
  const doc: StudioDoc = { ...emptyDoc(), libraries: embedded, nodes: [{ id: 'n0', kind: 'sketch', plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] }, profile: 'circle', center: [2, 3], radius: 1 }],
    instances: [{ id: 'p1', name: 'Existing', doc: emptyDoc(), position: [11, 12, 13], rotation: [0, 0, 25] }] };
  registerLibrary(manifest(12), 'user');
  const entry = libraryEntry(ID)!;
  const snapshot = () => ({ bytes, writes, entries: libraries(), registry: JSON.stringify(libraries()), doc: JSON.stringify(doc) });
  return { doc, entry, snapshot, cleanup: () => { setLibraryStore(null); unregisterLibrary(ID); } };
}

test('stale displayed entry refuses both actions before any document, registry or store change, even same ID/version', () => {
  const f = fixture();
  try {
    registerLibrary(manifest(14), 'user');
    const before = f.snapshot();
    for (const place of [false, true]) assert.deepEqual(insertDisplayedLibraryPart(f.doc, f.entry, 'spacer', undefined, place), { ok: false, reason: 'changed' });
    assert.deepEqual(f.snapshot(), before);
    before.entries.forEach((entry, index) => assert.equal(libraries()[index], entry));
  } finally { f.cleanup(); }
});

test('Insert and Place use displayed B features/provenance and B-only variant while preserving embedded A metadata and existing placement', () => {
  const f = fixture();
  try {
    const before = f.snapshot();
    for (const place of [false, true]) for (const variant of [undefined, 'new-only']) {
      const result = insertDisplayedLibraryPart(f.doc, f.entry, 'spacer', variant, place);
      assert.ok(result.ok);
      const next = result.doc;
      assert.equal(next.libraries, f.doc.libraries);
      assert.equal(next.nodes[0], f.doc.nodes[0]);
      assert.equal(next.instances![0], f.doc.instances![0]);
      const node = place ? next.instances!.at(-1)!.doc.nodes[0] : next.nodes.at(-1)!;
      assert.equal(node.kind, 'library');
      if (node.kind !== 'library') throw new Error('expected library node');
      assert.equal(node.library.library, ID);
      assert.equal(node.library.variant, variant);
      assert.equal(node.library.values.h, variant ? 14 : 12);
      const extrude = node.features.find(feature => feature.kind === 'extrude');
      assert.ok(extrude && extrude.kind === 'extrude');
      assert.equal(extrude.height, variant ? 14 : 12);
      assert.equal(f.entry.license, 'MIT');
      assert.equal(f.entry.estimates, 1);
      assert.equal(f.entry.authoredBy, 'person');
      assert.equal(f.entry.confirmed, true);
    }
    assert.deepEqual(f.snapshot(), before);
  } finally { f.cleanup(); }
});

test('missing part and variant throw without changing document, exact registry entries or store', () => {
  const f = fixture();
  try {
    const before = f.snapshot();
    for (const place of [false, true]) {
      assert.throws(() => insertDisplayedLibraryPart(f.doc, f.entry, 'missing', undefined, place));
      assert.throws(() => insertDisplayedLibraryPart(f.doc, f.entry, 'spacer', 'old-only', place));
    }
    assert.deepEqual(f.snapshot(), before);
    before.entries.forEach((entry, index) => assert.equal(libraries()[index], entry));
  } finally { f.cleanup(); }
});

test('registration policy separately preserves built-ins and rejects malformed replacements before store writes', () => {
  const f = fixture();
  try {
    const before = f.snapshot(), builtin = libraryEntry('tslot-20');
    assert.throws(() => registerLibrary({ ...manifest(12), id: 'tslot-20' }, 'user'));
    assert.throws(() => registerLibrary({ ...manifest(12), parts: null }, 'user'));
    assert.equal(libraryEntry('tslot-20'), builtin);
    assert.equal(libraryEntry(ID), f.entry);
    assert.deepEqual(f.snapshot(), before);
  } finally { f.cleanup(); }
});

test('unavailable store does not claim persistence: session registration and exact selection still work', () => {
  const f = fixture();
  try {
    const stored = f.snapshot(); let attempts = 0;
    setLibraryStore({ getItem: () => stored.bytes, setItem: () => { attempts++; throw new Error('unavailable'); } });
    registerLibrary(manifest(16), 'user');
    assert.equal(attempts, 1);
    const entry = libraryEntry(ID)!;
    assert.notEqual(entry, f.entry);
    const result = insertDisplayedLibraryPart(f.doc, entry, 'spacer', undefined, false);
    assert.ok(result.ok);
    const node = result.doc.nodes.at(-1)!;
    assert.ok(node.kind === 'library');
    assert.equal(node.library.values.h, 16);
    assert.equal(attempts, 1);
    assert.equal(f.snapshot().bytes, stored.bytes);
    assert.equal(f.snapshot().doc, stored.doc);
  } finally { f.cleanup(); }
});

test('#1624: Multi-body Part Studio exposes individual body placement and split-all separate instance insertion in LibraryPanel', async () => {
  const multiBodyPart: StudioDoc = {
    ...emptyDoc(),
    nextId: 7,
    nodes: [
      { id: 'n0', kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [80, 60] },
      { id: 'n1', kind: 'extrude', sketch: 0, height: 20, made: { command: 'box', values: { w: 80, d: 60, h: 20 } } },
      { id: 'n2', kind: 'hole', parent: { node: 1, side: 'solid' }, face: 'n1.top', center: [40, 30], radius: 8, end: { kind: 'through-all' } },
      { id: 'n3', kind: 'sketch', profile: 'circle', center: [104, 16], radius: 8 },
      { id: 'n4', kind: 'extrude', sketch: 3, height: 50, made: { command: 'cylinder', values: { r: 8, h: 50 } } },
      { id: 'n5', kind: 'sketch', profile: 'rectangle', min: [128, 0], max: [158, 30] },
      { id: 'n6', kind: 'extrude', sketch: 5, height: 20, made: { command: 'box', values: { w: 30, d: 30, h: 20 } } },
    ],
    outputs: {
      b0: { node: 2, side: 'solid' },
      b1: { node: 4, side: 'solid' },
      b2: { node: 6, side: 'solid' },
    },
  };

  const bodies = listPartStudioBodies(multiBodyPart, 'Part Studio 52');
  assert.equal(bodies.length, 3);
  assert.deepEqual(bodies.map(b => b.nodeIndex), [2, 4, 6]);

  const targetAssembly = emptyDoc();
  const singlePin = buildSingleBodyPartInstance(multiBodyPart, 'Part Studio 52', bodies[1]!, targetAssembly);
  assert.ok(singlePin);
  const pinEval = await evaluatePart(singlePin.doc, 1);
  assert.equal(pinEval.ok, true);
  if (pinEval.ok) {
    assert.equal(pinEval.bodies.length, 1, 'single-body insertion must evaluate to exactly 1 solid body');
  }

  const splitAll = buildSplitBodyPartInstances(multiBodyPart, 'Part Studio 52', bodies, targetAssembly);
  assert.equal(splitAll.length, 3);
  assert.equal(new Set(splitAll.map(i => i.id)).size, 3);
  assert.equal(new Set(splitAll.map(i => i.part?.id)).size, 3);
  for (const inst of splitAll) {
    const ev = await evaluatePart(inst.doc, 1);
    assert.equal(ev.ok, true);
    if (ev.ok) {
      assert.equal(ev.bodies.length, 1, `split instance ${inst.id} must evaluate to 1 independent solid`);
    }
  }

  const html = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      createElement(LibraryPanel, {
        doc: targetAssembly,
        documentSession: 1,
        workspace: 'Assemble',
        workspacePartTabs: [
          { tabId: 'tab-part-52', title: 'Part Studio 52', doc: multiBodyPart, isActive: false },
        ],
        onCommit: () => {},
        onFitTableCommit: () => {},
        onError: () => {},
        onClose: () => {},
      }),
    ),
  );
  assert.match(html, /data-library-insert-workspace-tab-split="tab-part-52"/);
  assert.match(html, /data-library-workspace-part-bodies="tab-part-52"/);
  assert.match(html, /data-library-insert-workspace-body="tab-part-52:b0"/);
  assert.match(html, /data-library-insert-workspace-body="tab-part-52:b1"/);
  assert.match(html, /data-library-insert-workspace-body="tab-part-52:b2"/);
  assert.match(html, /개별 배치/);
});

test('#1822: Individual & split assembly insertion of Worm ZI preserves mesh.gear dependency via exact B-Rep without duplicating wheel', async () => {
  const axialModule = 3;
  const starts = 2;
  const wormDiameter = 44;
  const leadAngleRad = Math.atan((axialModule * starts) / wormDiameter);
  const normalModule = axialModule * Math.cos(leadAngleRad);
  const wormPairDoc: StudioDoc = {
    ...emptyDoc(),
    nextId: 4,
    nodes: [
      // Include a preceding unrelated box to verify mesh.gear index remapping (2 -> 0)
      { id: 'n0', kind: 'sketch', profile: 'rectangle', min: [-120, -20], max: [-100, 0] },
      { id: 'n1', kind: 'extrude', sketch: 0, height: 10 },
      {
        id: 'n2',
        kind: 'gear',
        module: normalModule,
        helixAngle: leadAngleRad * 180 / Math.PI,
        hand: 'right',
        teeth: 30,
        faceWidth: 20,
        bore: 20,
        center: [0, 0],
        generator: 'spur-gear@0',
      },
      {
        id: 'n3',
        kind: 'worm',
        starts: 2,
        form: 'ZI',
        length: 66,
        bore: 12,
        mesh: { gear: 2 },
        generator: 'worm@0',
      },
    ],
    outputs: {
      b0: { node: 1, side: 'solid' },
      b1: { node: 2, side: 'solid' },
      b2: { node: 3, side: 'solid' },
    },
  };

  const fullEval = evaluatePart(wormPairDoc, 1);
  assert.equal(fullEval.ok, true, 'source worm pair Part Studio must evaluate');
  if (!fullEval.ok) return;
  const sourceWheelBody = fullEval.bodies.find(b => b.ref?.node === 2);
  const sourceWormBody = fullEval.bodies.find(b => b.ref?.node === 3);
  assert.ok(sourceWheelBody && sourceWheelBody.volume && sourceWheelBody.volume > 0);
  assert.ok(sourceWormBody && sourceWormBody.volume && sourceWormBody.volume > 0);

  const bodyChoices = listPartStudioBodies(wormPairDoc, 'Part Studio 56');
  const wheelChoice = bodyChoices.find(b => b.nodeIndex === 2);
  const wormChoice = bodyChoices.find(b => b.nodeIndex === 3);
  assert.ok(wheelChoice, 'Helical gear body must be listed');
  assert.ok(wormChoice, 'Worm ZI body must be listed');

  // Step 1: Insert Helical gear (inst1) and ground it.
  let assemblyDoc = emptyDoc();
  const inst1 = buildSingleBodyPartInstance(wormPairDoc, 'Part Studio 56', wheelChoice, assemblyDoc);
  assert.ok(inst1);
  const committed1 = commitValidatedAssemblyInsert({
    doc: assemblyDoc,
    instances: [inst1],
    onCommit: next => { assemblyDoc = next; },
    onError: (title, msg) => assert.fail(`Unexpected error inserting wheel: ${title}: ${msg}`),
  });
  assert.equal(committed1, true);
  assemblyDoc = groundInsertedInstanceInDoc(assemblyDoc, inst1.id);
  assert.equal(assemblyDoc.instances?.length, 1);

  // Step 2: Insert Worm ZI (inst2) individually — must succeed with ZERO "no earlier feature" error!
  const inst2 = buildSingleBodyPartInstance(wormPairDoc, 'Part Studio 56', wormChoice, assemblyDoc);
  assert.ok(inst2);
  const flows: InsertFlowState[] = [];
  const committed2 = commitValidatedAssemblyInsert({
    doc: assemblyDoc,
    instances: [inst2],
    onCommit: next => { assemblyDoc = next; },
    onError: (title, msg) => assert.fail(`Unexpected error inserting Worm ZI: ${title}: ${msg}`),
    onSuccess: flow => flows.push(flow),
  });
  assert.equal(committed2, true);
  assert.equal(assemblyDoc.instances?.length, 2);
  assert.equal(flows.length, 1);
  assert.equal(flows[0]!.step, 'mate-prompt');

  // Verify Worm ZI instance evaluates to EXACTLY 1 solid matching the original Worm ZI volume
  // AND survives JSON serialization roundtrip (WebWorker / .bcad save-load).
  const roundtrippedDoc = JSON.parse(JSON.stringify(inst2.doc)) as StudioDoc;
  const wormEval = evaluatePart(roundtrippedDoc, 1);
  assert.equal(wormEval.ok, true, 'Worm ZI instance must evaluate cleanly with zero mesh.gear error');
  if (wormEval.ok) {
    assert.equal(wormEval.bodies.length, 1, 'Worm ZI instance must contain ONLY 1 solid (no duplicated wheel)');
    assert.ok(wormEval.bodies[0]!.volume !== null && wormEval.bodies[0]!.volume > 0);
    assert.ok(
      Math.abs(wormEval.bodies[0]!.volume! - sourceWormBody.volume!) < 1e-1,
      `Worm ZI volume (${wormEval.bodies[0]!.volume}) must match source (${sourceWormBody.volume})`,
    );
  }

  // Also verify split-all insertion of [wheel, worm] yields 2 independent single-body instances.
  const splitAll = buildSplitBodyPartInstances(wormPairDoc, 'Part Studio 56', [wheelChoice, wormChoice], emptyDoc());
  assert.equal(splitAll.length, 2);
  assert.equal(validateInsertedPartInstances(splitAll).ok, true);
  for (const inst of splitAll) {
    const ev = evaluatePart(inst.doc, 1);
    assert.equal(ev.ok, true, `split instance ${inst.id} must evaluate cleanly`);
    if (ev.ok) assert.equal(ev.bodies.length, 1);
  }
});

test('#1822: Failed assembly part insertion commits ZERO ghost instance and emits ZERO success insert flow', () => {
  const existingInst: PartInstance = {
    id: 'inst1',
    name: 'Existing Block',
    doc: {
      ...emptyDoc(),
      nextId: 2,
      nodes: [
        { id: 'n0', kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 20] },
        { id: 'n1', kind: 'extrude', sketch: 0, height: 10 },
      ],
      outputs: { b0: { node: 1, side: 'solid' } },
    },
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    grounded: true,
  };
  const assemblyDoc: StudioDoc = { ...emptyDoc(), instances: [existingInst] };

  // Deliberately broken standalone worm instance (simulating missing mesh.gear dependency)
  const brokenWormInst: PartInstance = {
    id: 'inst2',
    name: 'Broken Worm',
    doc: {
      ...emptyDoc(),
      nextId: 1,
      nodes: [
        {
          id: 'n0',
          kind: 'worm',
          starts: 2,
          form: 'ZI',
          length: 66,
          bore: 12,
          mesh: { gear: 0 },
          generator: 'worm@0',
        },
      ],
      outputs: { b0: { node: 0, side: 'solid' } },
    },
    position: [40, 0, 0],
    rotation: [0, 0, 0],
  };

  let commitCalls = 0;
  let successCalls = 0;
  const errors: Array<{ title: string; message: string }> = [];

  const ok = commitValidatedAssemblyInsert({
    doc: assemblyDoc,
    instances: [brokenWormInst],
    onCommit: () => { commitCalls += 1; },
    onSuccess: () => { successCalls += 1; },
    onError: (title, message) => { errors.push({ title, message }); },
    errorTitle: 'Could not insert part',
  });

  assert.equal(ok, false, 'failed insertion must return false');
  assert.equal(commitCalls, 0, 'failed insertion must NOT commit a ghost instance into doc.instances');
  assert.equal(successCalls, 0, 'failed insertion must NOT emit insert-flow success toast/banner');
  assert.equal(assemblyDoc.instances?.length, 1, 'assembly document must retain only existing valid instances');
  assert.equal(errors.length, 1, 'failed insertion must emit a single error notice');
  assert.equal(errors[0]!.title, 'Could not insert part');
  assert.match(errors[0]!.message, /no earlier feature/i);
});
