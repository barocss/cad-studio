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
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { LibraryPanel } from '../src/ui/LibraryPanel';
import { libraries, registerLibrary, setLibraryStore, unregisterLibrary } from '@barocss/cad-model/library/libraries';
import { libraryEntry } from '@barocss/cad-model/app';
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
