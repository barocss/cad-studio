import test from 'node:test';
import assert from 'node:assert/strict';
import { rectanglePart, withNode, type StudioDoc } from '@barocss/cad-model/engine/doc';
import {
  applyBranch,
  checkVersions,
  makeBranch,
  makeVersion,
  makeVersions,
  readVersion,
  type VersionLog,
} from '@barocss/cad-model/versions/log';
import {
  buildPackAndGoArchive,
  mergeVersionLogsUnion,
  readPackAndGoArchive,
  restorePackAndGoVersionHistory,
  VERSION_LOG_PATH,
  VERSION_SNAPSHOTS_PREFIX,
} from '../src/files/packAndGoArchive';
import { memoryStore } from '../src/storage/memoryStore';
import { readVersions, writeVersions } from '../src/storage/project';

function buildMultiBranchLog(): { docV1: StudioDoc; docV2: StudioDoc; docBranch: StudioDoc; log: VersionLog } {
  const docV1 = rectanglePart(40, 30, 20);
  const docV2 = rectanglePart(50, 30, 20);
  const docBranch = withNode(docV1, {
    kind: 'chamfer',
    parent: { node: 1, side: 'solid' },
    edges: ['n1.side0|n1.top'],
    distance: 2,
  });

  let log = makeVersions(docV1, { name: 'v1', note: 'initial block', at: '2026-12-17T01:00:00.000Z' });
  log = makeVersion(log, docV2, { name: 'v2', note: 'widen block', at: '2026-12-17T01:05:00.000Z' }).log;
  const v1Id = log.versions[0].id;
  log = makeBranch(log, 'chamfer-exp', v1Id);
  log = applyBranch(log, 'chamfer-exp', docV2).log;
  log = makeVersion(log, docBranch, { name: 'v-chamfer', note: 'add chamfer', at: '2026-12-17T01:10:00.000Z' }).log;
  log = applyBranch(log, 'main', docBranch).log;
  assert.deepEqual(checkVersions(log), []);
  return { docV1, docV2, docBranch, log };
}

test('#761: Pack & Go exports and restores multi-branch VersionLog and snapshots into a new project', async () => {
  const { docV2, docBranch, log } = buildMultiBranchLog();
  const pkg = await buildPackAndGoArchive({
    doc: docV2,
    name: 'housing',
    versionLog: log,
    includeVersionHistory: true,
    timestamp: '2026-12-17T02:00:00.000Z',
  });

  assert.equal(pkg.manifest.summary.versionCount, 3);
  assert.equal(pkg.manifest.summary.branchCount, 2);
  assert.equal(pkg.manifest.summary.snapshotCount, 3);
  assert.ok(pkg.files.has(VERSION_LOG_PATH));
  const snapFiles = [...pkg.files.keys()].filter(k => k.startsWith(VERSION_SNAPSHOTS_PREFIX));
  assert.equal(snapFiles.length, 3);

  const restored = await readPackAndGoArchive(pkg.zip);
  assert.equal(restored.ok, true);
  if (!restored.ok) return;
  assert.ok(restored.versionLog);
  assert.equal(restored.restoredVersionCount, 3);
  assert.equal(restored.restoredBranchCount, 2);
  assert.deepEqual(checkVersions(restored.versionLog), []);
  assert.deepEqual(
    restored.versionLog.branches.map(b => b.name).sort(),
    ['chamfer-exp', 'main'],
  );

  // Restore into a brand-new ProjectStore and verify every branch snapshot reads back intact
  const freshStore = memoryStore();
  const saved = await restorePackAndGoVersionHistory(freshStore, 'housing.bcad', restored.versionLog);
  assert.equal(saved.mergedWithExisting, false);
  assert.equal(saved.versionCount, 3);
  assert.equal(saved.branchCount, 2);

  const reloaded = await readVersions(freshStore, 'housing.bcad');
  assert.ok(reloaded && 'log' in reloaded);
  assert.equal(reloaded.log.versions.length, 3);
  assert.equal(reloaded.log.branches.length, 2);
  const chamferBranch = reloaded.log.branches.find(b => b.name === 'chamfer-exp')!;
  const chamferDoc = readVersion(reloaded.log, chamferBranch.head);
  assert.equal(chamferDoc.nodes.length, docBranch.nodes.length);
  assert.equal(chamferDoc.nodes.at(-1)?.kind, 'chamfer');
});

test('#761: includeVersionHistory=false omits version log and snapshots from Pack & Go archive', async () => {
  const { docV2, log } = buildMultiBranchLog();
  const pkg = await buildPackAndGoArchive({
    doc: docV2,
    name: 'housing-no-hist',
    versionLog: log,
    includeVersionHistory: false,
    timestamp: '2026-12-17T02:00:00.000Z',
  });

  assert.equal(pkg.manifest.summary.versionCount, undefined);
  assert.ok(!pkg.files.has(VERSION_LOG_PATH));
  const restored = await readPackAndGoArchive(pkg.zip);
  assert.equal(restored.ok, true);
  if (!restored.ok) return;
  assert.equal(restored.versionLog, null);
  assert.equal(restored.restoredVersionCount, 0);
  assert.equal(restored.restoredBranchCount, 0);
});

test('#761: restorePackAndGoVersionHistory union-merges with existing project log without losing local or imported branches', async () => {
  const { docV1, docV2, log: incomingLog } = buildMultiBranchLog();

  // Existing project started from the same v1, then made a divergent local commit on main + a local branch
  const localDoc = rectanglePart(60, 30, 20);
  let localLog = makeVersions(docV1, { name: 'v1', note: 'initial block', at: '2026-12-17T01:00:00.000Z' });
  const localV2 = makeVersion(localLog, localDoc, { name: 'local-v2', note: 'local widen 60', at: '2026-12-17T01:20:00.000Z' });
  localLog = localV2.log;
  const localMainHead = localLog.branches.find(b => b.name === 'main')!.head;

  const store = memoryStore();
  await writeVersions(store, 'housing.bcad', localLog);

  const mergedRes = await restorePackAndGoVersionHistory(store, 'housing.bcad', incomingLog);
  assert.equal(mergedRes.mergedWithExisting, true);
  assert.deepEqual(checkVersions(mergedRes.log), []);

  // Local main head stays intact; divergent incoming main tip is preserved on main-imported; chamfer-exp is added
  const branchNames = mergedRes.log.branches.map(b => b.name).sort();
  assert.ok(branchNames.includes('main'));
  assert.ok(branchNames.includes('chamfer-exp'));
  assert.ok(branchNames.includes('main-imported'));
  assert.equal(mergedRes.log.branches.find(b => b.name === 'main')!.head, localMainHead);
  assert.equal(mergedRes.log.versions.length, 4); // v1, local-v2, v2, v-chamfer

  // Fast-forward union merge: existing has only v1, incoming has v1 -> v2 + chamfer-exp
  const v1Only = makeVersions(docV1, { name: 'v1', note: 'initial block', at: '2026-12-17T01:00:00.000Z' });
  const ffMerged = mergeVersionLogsUnion(v1Only, incomingLog);
  assert.deepEqual(checkVersions(ffMerged), []);
  assert.equal(ffMerged.branches.find(b => b.name === 'main')!.head, incomingLog.branches.find(b => b.name === 'main')!.head);
  assert.deepEqual(ffMerged.branches.map(b => b.name).sort(), ['chamfer-exp', 'main']);
  assert.equal(readVersion(ffMerged, ffMerged.branches.find(b => b.name === 'main')!.head).nodes.length, docV2.nodes.length);
});
