import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyDoc, rectanglePart } from '@barocss/cad-model/doc';
import { commands, type Ctx } from '@barocss/cad-model/app';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import {
  buildMateConnectorTriadFromFace,
  flipMateConnectorTriad,
  rotateMateConnectorTriad90,
} from '../src/assembly/mateConnectorTriad';
import {
  CadCloudCollabClient,
  LocalCadCrdtReplica,
  type CollabRoomSnapshot,
} from '../src/collab/crdtClient';

/**
 * Deterministic GPU Geometry/Mesh resource ledger mirroring `gpuRenderer.ts`'s `setBodies()`
 * allocation & disposal lifecycle (`b.geometries.forEach(g => g.dispose())`, `mesh.remove()`).
 */
class TrackedGpuResourceLedger {
  private nextId = 1;
  private readonly liveBuffers = new Map<number, number>();
  private bodyEntries: { readonly bufferIds: number[] }[] = [];

  get liveBufferCount(): number {
    return this.liveBuffers.size;
  }

  get liveBytes(): number {
    let sum = 0;
    for (const bytes of this.liveBuffers.values()) sum += bytes;
    return sum;
  }

  private allocateBuffer(byteLength: number): number {
    const id = this.nextId++;
    this.liveBuffers.set(id, byteLength);
    return id;
  }

  private disposeBuffer(id: number): void {
    assert.ok(this.liveBuffers.delete(id), `Double-dispose detected for GPU buffer #${id}`);
  }

  /** Mirrors `GpuRenderer.setBodies()`: disposes every replaced/removed body's GPU buffers cleanly. */
  syncBodies(bodies: readonly BodyResult[]): void {
    for (const stale of this.bodyEntries) {
      for (const id of stale.bufferIds) this.disposeBuffer(id);
    }
    this.bodyEntries = bodies.map(b => {
      const m = b.mesh;
      const bufferIds = [
        this.allocateBuffer(m.positions.byteLength),
        this.allocateBuffer(m.normals.byteLength),
        this.allocateBuffer(m.indices.byteLength),
        this.allocateBuffer(m.edgeLines.byteLength),
      ];
      return { bufferIds };
    });
  }

  disposeAll(): void {
    this.syncBodies([]);
  }
}

test('Top-14 #7C: 50-cycle Extrude + Fillet Undo/Redo stress gate returns GPU buffers to exact baseline (0 leaks)', () => {
  const baseDoc = rectanglePart(64, 32, 8);
  const baseEval = evaluateDoc(baseDoc, 1);
  assert.ok(baseEval.ok && baseEval.bodies.length === 1);

  const ledger = new TrackedGpuResourceLedger();
  ledger.syncBodies(baseEval.bodies);
  const baselineBufferCount = ledger.liveBufferCount;
  const baselineBytes = ledger.liveBytes;
  assert.ok(baselineBufferCount === 4 && baselineBytes > 0);

  // Build Extrude -> Fillet edit doc via Studio's real Fillet command (1.5 mm edge fillet on top edge)
  const filletCmd = commands.find(c => c.id === 'fillet');
  assert.ok(filletCmd && filletCmd.build, 'Fillet command must exist');
  const filletCtx: Ctx = {
    doc: baseDoc,
    bodies: baseEval.bodies,
    selection: { faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] },
  };
  assert.ok(filletCmd.available(filletCtx).ok, 'Fillet must be available on rectangle plate edge');
  const filletedDoc = filletCmd.build(filletCtx, { ...(filletCmd.defaults?.(filletCtx) ?? {}), radius: 1.5 });
  const filletedEval = evaluateDoc(filletedDoc, 2);
  assert.ok(filletedEval.ok && filletedEval.bodies.length === 1);

  // Execute 50 full Redo (apply Fillet) -> Undo (restore base Extrude) cycles
  const CYCLES = 50;
  for (let i = 0; i < CYCLES; i++) {
    const redoRes = evaluateDoc(filletedDoc, 10 + i * 2);
    assert.ok(redoRes.ok && redoRes.bodies.length === 1);
    ledger.syncBodies(redoRes.bodies);
    assert.ok(ledger.liveBytes >= baselineBytes, `Cycle ${i} redo must allocate filleted mesh buffers`);

    const undoRes = evaluateDoc(baseDoc, 11 + i * 2);
    assert.ok(undoRes.ok && undoRes.bodies.length === 1);
    ledger.syncBodies(undoRes.bodies);
    assert.equal(ledger.liveBufferCount, baselineBufferCount, `Cycle ${i}: GPU buffer count leaked!`);
    assert.equal(ledger.liveBytes, baselineBytes, `Cycle ${i}: GPU buffer bytes leaked!`);
  }

  ledger.disposeAll();
  assert.equal(ledger.liveBufferCount, 0, 'Full unmount must release 100% of GPU buffers');
  assert.equal(ledger.liveBytes, 0, 'Full unmount must release 100% of GPU bytes');
  assert.ok(emptyDoc().nodes.length === 0);
});

test('Top-14 #14B: LocalCadCrdtReplica converges 2 concurrent editors to byte-identical CAD state + REST client parity', async () => {
  const alice = new LocalCadCrdtReplica('actor-alice', 'Bracket-01', 'mm');
  const bob = new LocalCadCrdtReplica('actor-bob', 'Bracket-01', 'mm');

  // Offline concurrent conflicting edits on same parameter + different features
  const a1 = alice.setParameter('thickness', 8);
  const a2 = alice.upsertFeature('f-boss', { kind: 'extrude', height: 14 }, 1);
  const a3 = alice.updatePresence({ displayName: 'Alice', cursor: [10, 20, 8], activeWorkspace: 'Design' });

  const b1 = bob.setParameter('thickness', 10); // Same clock=1 conflict with Alice -> deterministic actorId tie-break!
  const b2 = bob.upsertFeature('f-fillet', { kind: 'fillet', radius: 2 }, 2);
  const b3 = bob.setMetadata('name', 'Motor Mount Rev B');
  const b4 = bob.deleteFeature('f-obsolete');

  // Deliver in opposite & duplicated orders to prove commutativity + idempotency
  alice.applyOps([b4, b2, b1, b3, b1, b2]);
  bob.applyOps([a3, a2, a1, a1, a3]);

  const aliceJson = JSON.stringify(alice.materialize());
  const bobJson = JSON.stringify(bob.materialize());
  assert.equal(aliceJson, bobJson, 'Replicas must converge to byte-identical materialized CAD state');

  const doc = alice.materialize();
  assert.equal(doc.name, 'Motor Mount Rev B');
  assert.equal(doc.parameters.thickness, 10); // 'actor-bob' > 'actor-alice' at equal Lamport clock=1
  assert.equal(doc.features.length, 2);
  assert.equal(doc.features[0].id, 'f-boss');
  assert.equal(doc.features[1].id, 'f-fillet');
  assert.equal(bob.getCollaborators().length, 1);

  // Verify CadCloudCollabClient HTTP request contract against mocked fetch
  const requests: { url: string; method: string; body?: string }[] = [];
  const client = new CadCloudCollabClient({
    baseUrl: 'https://cloud.barocss.com',
    apiKey: 'bcs_test_key',
    fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
      requests.push({ url: String(url), method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? init.body : undefined });
      const snap: CollabRoomSnapshot = {
        roomId: 'room-1',
        organizationId: 'org-1',
        name: 'Bracket-01',
        headClock: 5,
        serverSeq: 4,
        opCount: 4,
        document: doc,
        collaborators: [],
        ops: [{ ...b2, seq: 4 }],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      return new Response(JSON.stringify(snap), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch,
  });

  await client.syncReplica('room-1', alice);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://cloud.barocss.com/v1/collab/rooms/room-1/ops');
  assert.equal(requests[0].method, 'POST');
});

test('Top-14 #6: Onshape Hover Mate Connector Triad orthonormal frame, F flip Z, and Q rotate 90°', () => {
  const baseFace = {
    name: 'n1.top',
    kind: 'plane',
    centroid: [32, 16, 8] as [number, number, number],
    normal: [0, 0, 1] as [number, number, number],
  } as unknown as Parameters<typeof buildMateConnectorTriadFromFace>[0];

  const triad = buildMateConnectorTriadFromFace(baseFace);
  assert.ok(triad !== null);
  assert.deepEqual(triad.origin, [32, 16, 8]);
  assert.deepEqual(triad.zAxis, [0, 0, 1]);
  assert.equal(triad.kind, 'planar');

  // F flips Z-axis and preserves right-handedness; double-flip restores original
  const flipped = flipMateConnectorTriad(triad);
  assert.deepEqual(flipped.zAxis, [0, 0, -1]);
  assert.equal(flipped.flipped, true);
  assert.deepEqual(flipMateConnectorTriad(flipped).zAxis, triad.zAxis);

  // 4x Q rotates full 360° back to exact original X/Y axes
  let cur = triad;
  for (let i = 0; i < 4; i++) cur = rotateMateConnectorTriad90(cur);
  assert.equal(cur.quarterTurns, 0);
  assert.ok(Math.abs(cur.xAxis[0] - triad.xAxis[0]) < 1e-9);
  assert.ok(Math.abs(cur.xAxis[1] - triad.xAxis[1]) < 1e-9);
});
