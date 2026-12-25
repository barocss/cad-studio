import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { encodeStudioSnapshot, readStudioSnapshot, encodeStudioFile, isContainer, decodeStudioFile } from '@barocss/cad-model/doc';
import { canonical } from '@barocss/cad-model/doc';
import { checkVersions, makeVersions, makeVersion, readVersion, snapshotKeyOf } from '@barocss/cad-model/versions';
import { meshNodeBlobs } from '@barocss/cad-model/doc';
import { emptyDirect, importSource, geometryOf } from '@barocss/cad-model/engine';
import { createRouteBundle, routeBundleDocumentIdentity } from '@barocss/cad-model/engine/routeBundle';
import { defaultDrawing } from '@barocss/cad-model/drawing';
import { memoryStore } from '../src/storage/memoryStore';
import { readVersions, writeVersions, snapshotPath, versionsPath, writePart, readPart, writeAutosave, readAutosave } from '../src/storage/project';
import {
  compareLocalSnapshot,
  deleteLocalSnapshot,
  diffLocalSnapshotDetails,
  loadLocalSnapshots,
  migrateLocalSnapshotsScope,
  saveLocalSnapshot,
  withVersionsLoadTimeout,
} from '../src/storage/localVersionSnapshots';

test('project versions preserve an admitted snapshot with omitted nextId under its original canonical key', async () => {
  const doc = emptyDoc(); delete doc.nextId;
  const original = canonical(doc), log = makeVersions(doc, { at: '2026-10-29T00:00:00.000Z', name: 'Original' });
  const version = log.versions[0], key = version.snapshot;
  const control = await readStudioSnapshot(encodeStudioSnapshot(doc, key), key);
  assert.ok('doc' in control, JSON.stringify(control));
  assert.equal(canonical(control.doc), original, 'the existing dedicated codec admits and preserves this raw document');
  const store = memoryStore('Canonical versions');
  await writeVersions(store, 'part.bcad', log);
  const restored = await readVersions(store, 'part.bcad');
  assert.ok(restored && 'log' in restored, JSON.stringify(restored));
  assert.deepEqual(checkVersions(restored.log), []);
  const saved = readVersion(restored.log, version.id);
  assert.equal(Object.hasOwn(saved, 'nextId'), false);
  assert.equal(snapshotKeyOf(saved), key);
  assert.equal(canonical(saved), original);
  assert.equal(canonical(log.snapshots[key]), original, 'saving and reading do not mutate the source snapshot');
});

// Reuses the admitted two-curve route authoring path. No geometry evaluation is needed for snapshot persistence.
function routeDocument(): StudioDoc {
  const direct = importSource(emptyDirect(), `@model bundle { version: 0; length-unit: mm;
    @curve #A { type: nurbs; degree: 3; knots: [0,0,0,0,1,1,1,1]; control-points: [[-2,0,0],[-2,0,10],[-2,0,20],[-2,0,30]]; weights: [1,1,1,1]; }
    @curve #B { type: nurbs; degree: 3; knots: [0,0,0,0,1,1,1,1]; control-points: [[2,0,0],[2,0,10],[2,0,20],[2,0,30]]; weights: [1,1,1,1]; }
  }`, 'bundle');
  let doc: StudioDoc = { ...emptyDoc(), direct };
  for (let i = 0; i < direct.objects.length; i++) {
    const object = direct.objects[i], curve = geometryOf(direct, object);
    assert.equal(curve.kind, 'curve');
    if (curve.kind !== 'curve') throw new Error('Expected route curve');
    doc = withNode(doc, { kind: 'sketch', profile: 'circle', center: [i ? 2 : -2, 0], radius: 0.5 });
    doc = withNode(doc, { kind: 'sweep-curve', sketch: 2 * i, name: object.name, path: { degree: curve.degree, knots: [...curve.knots], controlPoints: curve.controlPoints.map(copyPoint), weights: [...curve.weights] } });
  }
  return createRouteBundle(doc, { id: 'bundle', tieId: 'tie', anchorMM: [0, 0, 10], expectedDocumentIdentity: routeBundleDocumentIdentity(doc), members: [
    { id: 'A', curveObjectId: direct.objects[0].id, handleKey: '1', sweepFeatureId: 'n1', profileFeatureId: 'n0' },
    { id: 'B', curveObjectId: direct.objects[1].id, handleKey: '1', sweepFeatureId: 'n3', profileFeatureId: 'n2' },
  ] });
}
function copyPoint(point: readonly number[]): [number, number, number] { return [point[0], point[1], point[2]]; }
function optionalDocument(base: StudioDoc): StudioDoc {
  const doc: StudioDoc = {
    ...base, parameters: { Zero: 0 }, instances: [], underlays: [], configurations: {},
    drawing: { ...defaultDrawing(), frames: [{ id: 'F', view: 'top', place: [0, 0], characteristic: 'flatness', value: 0.1, datums: [], freeState: false, tangentPlane: false }] },
  };
  delete doc.nextId;
  return doc;
}

for (const schema of [3, 4] as const) {
  test(`project versions: schema${schema} raw optional fields, original identifiers and binary mesh survive`, async t => {
    const mesh = await meshNodeBlobs({ kind: 'mesh', name: '', unit: 'mm', bought: false, representation: 'facets' } as const,
      [0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 1, 2]);
    const doc = optionalDocument(withNode(schema === 4 ? routeDocument() : emptyDoc(), mesh));
    const original = canonical(doc), log = makeVersions(doc, { at: '2026-10-29T00:00:00.000Z' });
    const store = memoryStore('Binary snapshots'), version = log.versions[0], key = version.snapshot;
    const receipt = await writeVersions(store, 'mesh.bcad', log), path = snapshotPath(key);
    const raw = await store.read(path); assert.ok(raw); assert.ok(isContainer(raw.bytes));
    const rawCopy = raw.bytes.slice(), decoded = await decodeStudioFile(raw.bytes);
    assert.equal(decoded.blobs, 2);
    const restored = await readVersions(store, 'mesh.bcad'); assert.ok(restored && 'log' in restored, JSON.stringify(restored));
    assert.deepEqual(checkVersions(restored.log), []);
    const saved = readVersion(restored.log, version.id);
    assert.equal(canonical(saved), original);
    assert.equal(snapshotKeyOf(saved), key);
    assert.deepEqual(restored.log.versions, log.versions, 'original IDs, parents, revisions and keys stay unchanged');
    assert.deepEqual(restored.log.branches, log.branches);
    assert.equal(Object.hasOwn(saved, 'nextId'), false);
    assert.equal(saved.schema, schema);
    assert.equal(saved.nodes.at(-1)!.bought, false);
    assert.equal(saved.parameters.Zero, 0);
    const savedMesh = saved.nodes.at(-1)!; assert.ok(savedMesh.kind === 'mesh');
    assert.equal(savedMesh.name, '');
    assert.deepEqual(saved.instances, []);
    assert.deepEqual(saved.drawing!.frames![0].datums, []);
    assert.equal(saved.drawing!.frames![0].freeState, false);
    assert.equal(saved.drawing!.frames![0].tangentPlane, false);
    const reencoded = encodeStudioSnapshot(saved, key);
    // Observation for this fixture only; the codec contract is canonical content, not original file bytes.
    t.diagnostic(`schema${schema} fixture re-encoded bytes equal: ${Buffer.from(reencoded).equals(Buffer.from(rawCopy))}`);
    assert.deepEqual((await store.read(path))!.bytes, rawCopy, 'reading never rewrites stored bytes');
    const nextDoc = { ...doc, parameters: { Zero: 0, Added: 1 } };
    const next = makeVersion(restored.log, nextDoc, { at: '2026-10-29T00:01:00.000Z' }).log;
    await writeVersions(store, 'mesh.bcad', next, { expect: receipt.tag });
    assert.equal((await store.read(path))!.tag, raw.tag, 'existing snapshot is never written again');
    assert.deepEqual((await store.read(path))!.bytes, rawCopy);
    const after = await readVersions(store, 'mesh.bcad'); assert.ok(after && 'log' in after, JSON.stringify(after));
    assert.equal(canonical(readVersion(after.log, version.id)), original);
    assert.equal(canonical(readVersion(after.log, next.versions[1].id)), canonical(nextDoc));
    assert.equal(canonical(doc), original, 'source snapshot remains unchanged');
  });
}

test('project versions retain missing-snapshot refusal and refuse a different document stored under an original key', async () => {
  const doc = optionalDocument(emptyDoc()), log = makeVersions(doc, { at: '2026-10-29T00:00:00.000Z' });
  const store = memoryStore('Refusals'), key = log.versions[0].snapshot;
  await writeVersions(store, 'part.bcad', log);
  const metadata = await store.read(versionsPath('part.bcad')); assert.ok(metadata);
  await store.remove(snapshotPath(key));
  const absent = await readVersions(store, 'part.bcad'); assert.ok(absent && 'error' in absent); assert.match(absent.error, /VERSION_LOG/);
  await store.write(snapshotPath(key), encodeStudioFile({ ...doc, parameters: { Wrong: 1 } }));
  const wrong = await readVersions(store, 'part.bcad'); assert.ok(wrong && 'error' in wrong); assert.match(wrong.error, /VERSION_LOG.*canonical content key/);
  assert.deepEqual(await store.read(versionsPath('part.bcad')), metadata, 'failed reads preserve version metadata');
  // New snapshots with a mismatched declared key fail before publishing a log that references them.
  const bad = { ...log, snapshots: { wrong: doc } };
  await assert.rejects(writeVersions(store, 'new.bcad', bad), /VERSION_LOG.*canonical content key/);
  assert.equal(await store.read(versionsPath('new.bcad')), null);
  assert.equal(await store.read(snapshotPath('wrong')), null);
});

test('ordinary part and autosave Open still normalize omitted nextId while version snapshot remains raw', async () => {
  const doc = emptyDoc(); delete doc.nextId;
  const store = memoryStore('Ordinary Open');
  await writePart(store, 'part.bcad', doc);
  const ordinary = await readPart(store, 'part.bcad'); assert.ok('doc' in ordinary);
  assert.equal(ordinary.doc.nextId, 0);
  await writeAutosave(store, 'part.bcad', { ...doc, parameters: { Changed: 1 } });
  const autosave = await readAutosave(store, 'part.bcad'); assert.ok(autosave && 'doc' in autosave);
  assert.equal(autosave.doc.nextId, 0);
  assert.equal(Object.hasOwn(doc, 'nextId'), false);
});

test('#1445 local snapshot fallback supports save/list/compare/delete and bounded load timeout', async () => {
  const backing = new Map<string, string>();
  const storage = {
    getItem: (k: string) => backing.get(k) ?? null,
    setItem: (k: string, v: string) => { backing.set(k, v); },
  };
  const scope = 'local-test-doc.bcad';
  assert.deepEqual(loadLocalSnapshots(scope, storage), []);

  const docV1 = { ...emptyDoc(), parameters: { W: 40 } };
  const afterSave = saveLocalSnapshot(scope, docV1, 'Initial Snapshot', storage);
  assert.equal(afterSave.length, 1);
  assert.equal(afterSave[0].name, 'Initial Snapshot');

  const reloaded = loadLocalSnapshots(scope, storage);
  assert.equal(reloaded.length, 1);
  assert.equal(reloaded[0].doc.parameters.W, 40);

  const docV2 = { ...emptyDoc(), parameters: { W: 65 } };
  const diff = compareLocalSnapshot(reloaded[0].doc, docV2);
  assert.equal(diff.same, false);
  assert.equal(diff.parameters.length, 1);

  const afterDelete = deleteLocalSnapshot(scope, reloaded[0].id, storage);
  assert.equal(afterDelete.length, 0);

  await assert.rejects(
    withVersionsLoadTimeout(new Promise(() => {}), 30),
    /timed out after 30ms/,
  );
  const fast = await withVersionsLoadTimeout(Promise.resolve('ok'), 200);
  assert.equal(fast, 'ok');
});

test('#1527 diffLocalSnapshotDetails extracts per-feature field before/after diffs (Hole Ø10 -> Ø16) and LocalVersionSnapshotsCard preserves version name width', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');

  const docV1 = {
    ...emptyDoc(),
    nodes: [
      { id: 'n1', kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [40, 40] },
      { id: 'n2', kind: 'extrude', sketch: 0, height: 20 },
      { id: 'n3', kind: 'fillet', parent: { node: 1, side: 'solid' }, edges: ['e0'], radius: 4 },
      { id: 'n4', kind: 'hole', parent: { node: 2, side: 'solid' }, face: 'top', at: [20, 20], diameter: 10, depth: 20 },
    ],
  } as unknown as StudioDoc;

  const docV2 = {
    ...docV1,
    nodes: [
      docV1.nodes[0]!,
      docV1.nodes[1]!,
      docV1.nodes[2]!,
      { ...docV1.nodes[3]!, diameter: 16 },
    ],
  } as unknown as StudioDoc;

  const details = diffLocalSnapshotDetails(docV1, docV2);
  assert.equal(details.fieldChangesCount, 1);
  assert.equal(details.features.length, 1);
  assert.equal(details.features[0]?.kind, 'modified');
  assert.equal(details.features[0]?.nodeIndex, 3);
  assert.deepEqual(details.features[0]?.fields, [
    { fieldKey: 'diameter', before: '10', after: '16', unit: 'mm' },
  ]);

  const cardSrc = readFileSync(resolve(import.meta.dirname, '../src/storage/LocalVersionSnapshotsCard.tsx'), 'utf8');
  assert.match(cardSrc, /min-w-\[80px\] break-words font-medium/);
  assert.match(cardSrc, /data-local-snapshot-diff-list="true"/);
});

test('#1861 migrateLocalSnapshotsScope preserves local snapshots across document rename (Untitled -> 브래킷_테스트) and isolates Korean scope keys', () => {
  const mem = new Map<string, string>();
  const storage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
  };
  const doc = emptyDoc();
  const saved = saveLocalSnapshot('Untitled', doc, 'v1', storage);
  assert.equal(saved.length, 1);
  assert.equal(loadLocalSnapshots('Untitled', storage).length, 1);

  const migrated = migrateLocalSnapshotsScope('Untitled', '브래킷_테스트', storage);
  assert.equal(migrated.length, 1);
  assert.equal(migrated[0]?.name, 'v1');
  assert.equal(loadLocalSnapshots('브래킷_테스트', storage).length, 1);
  assert.equal(loadLocalSnapshots('Untitled', storage).length, 0);

  // Distinct Korean document names must not collide in storageKey
  saveLocalSnapshot('기어_테스트', doc, 'gear-v1', storage);
  assert.equal(loadLocalSnapshots('브래킷_테스트', storage).length, 1);
  assert.equal(loadLocalSnapshots('브래킷_테스트', storage)[0]?.name, 'v1');
  assert.equal(loadLocalSnapshots('기어_테스트', storage).length, 1);
  assert.equal(loadLocalSnapshots('기어_테스트', storage)[0]?.name, 'gear-v1');
});
