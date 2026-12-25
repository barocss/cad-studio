import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Matrix4 } from '@barocss/cad/assembly';
import { BASE } from '@barocss/cad-model/assembly';
import { rectanglePart, type StudioDoc } from '@barocss/cad-model/doc';
import {
  buildStudioInstanceWorldMatrices,
  evaluateStudioSdkAssembly,
  evaluateStudioSdkAssemblyFast,
} from '../src/assembly/sdkAssemblyBridge';
import { computeSdkClashForDoc } from '../src/assembly/sdkClash.worker';

function makeLockMatedSeparatedAssembly(): StudioDoc {
  const blockDoc = rectanglePart(20, 20, 12);
  return {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [-15, -15], max: [15, 15] },
      { kind: 'extrude', sketch: 0, height: 10 },
    ],
    outputs: { base: { node: 1, side: 'solid' } },
    instances: [
      {
        id: 'tower-east',
        name: 'Tower East',
        doc: blockDoc,
        position: [120, 0, 0],
        rotation: [0, 0, 90],
      },
      {
        id: 'tower-west',
        name: 'Tower West',
        doc: blockDoc,
        position: [-120, 0, 25],
        rotation: [90, 0, 45],
      },
    ],
    mates: [
      {
        id: 'm-tower-east',
        kind: 'lock',
        a: { part: BASE, face: '' },
        b: { part: 'tower-east', face: '' },
        rel: { position: [120, 0, 0], rotation: [0, 0, 90] },
      },
      {
        id: 'm-tower-west',
        kind: 'lock',
        a: { part: BASE, face: '' },
        b: { part: 'tower-west', face: '' },
        rel: { position: [-120, 0, 25], rotation: [90, 0, 45] },
      },
    ],
  };
}

test('#1107 lock mates with mate.rel keep instances at world transforms (0 false origin collisions, 0 DOF)', () => {
  const doc = makeLockMatedSeparatedAssembly();
  const fast = evaluateStudioSdkAssemblyFast(doc, [], {
    assemblyName: 'SeparatedLockCitadel',
    bomMode: 'flat',
  });
  assert.ok(fast, 'Expected fast SDK assembly evaluation to succeed');
  assert.equal(fast.solved.degreesOfFreedom, 0, 'Lock mates with mate.rel must constrain assembly to 0 DOF');

  const eastMat = fast.solved.transforms['tower-east'];
  const westMat = fast.solved.transforms['tower-west'];
  assert.ok(eastMat && westMat, 'Expected world transforms for both locked instances');
  assert.ok(Math.abs(eastMat[3] - 120) < 1e-4 && Math.abs(eastMat[7]) < 1e-4 && Math.abs(eastMat[11]) < 1e-4);
  assert.ok(Math.abs(westMat[3] + 120) < 1e-4 && Math.abs(westMat[7]) < 1e-4 && Math.abs(westMat[11] - 25) < 1e-4);

  const worldMatrices = buildStudioInstanceWorldMatrices(doc);
  for (let k = 0; k < 16; k++) {
    assert.ok(
      Math.abs(worldMatrices['tower-east'][k] - eastMat[k]) < 1e-6,
      `Expected tower-east matrix[${k}] parity (${worldMatrices['tower-east'][k]} vs ${eastMat[k]})`,
    );
    assert.ok(
      Math.abs(worldMatrices['tower-west'][k] - westMat[k]) < 1e-6,
      `Expected tower-west matrix[${k}] parity (${worldMatrices['tower-west'][k]} vs ${westMat[k]})`,
    );
  }

  const clashFromPayload = computeSdkClashForDoc({
    id: 1,
    doc,
    assemblyName: 'SeparatedLockCitadel',
    instanceWorldMatrices: worldMatrices,
  });
  assert.equal(clashFromPayload.interference.collisionPairCount, 0, 'Separated locked towers must have 0 collisions');
  assert.equal(clashFromPayload.interference.interferingPairCount, 0);
  assert.ok(clashFromPayload.clearance.minClearanceMm > 80, `Expected min clearance > 80 mm, got ${clashFromPayload.clearance.minClearanceMm}`);

  const fullEval = evaluateStudioSdkAssembly(doc, [], { assemblyName: 'SeparatedLockCitadel' });
  assert.ok(fullEval);
  assert.equal(fullEval.interference.collisionPairCount, 0);
  assert.ok(Math.abs(fullEval.clearance.minClearanceMm - clashFromPayload.clearance.minClearanceMm) < 1e-3);
});

test('#1107 sdkClash worker payload honors live instanceWorldMatrices (e.g. FK pose overrides)', () => {
  const doc = makeLockMatedSeparatedAssembly();
  const baseMatrices = buildStudioInstanceWorldMatrices(doc);

  // Override tower-east world matrix to overlap the root base solid at (0, 0, 2)
  const collidingEast: Matrix4 = [
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 2,
    0, 0, 0, 1,
  ];
  const posedClash = computeSdkClashForDoc({
    id: 2,
    doc,
    assemblyName: 'PosedCollisionCheck',
    instanceWorldMatrices: {
      ...baseMatrices,
      'tower-east': collidingEast,
    },
  });
  assert.equal(posedClash.interference.hasCollision, true, 'Overridden world matrix overlapping root base must detect collision');
  assert.equal(posedClash.interference.collisionPairCount, 1);
  assert.equal(posedClash.clearance.minClearanceMm, 0);
});

test('#1107 AssemblySdkInspectorSection & StudioInspectorColumn wire jointFk and instanceWorldMatrices to sdkClash', () => {
  const inspectorSectionSrc = readFileSync(
    resolve(import.meta.dirname, '../src/ui/AssemblySdkInspectorSection.tsx'),
    'utf8',
  );
  assert.match(inspectorSectionSrc, /buildStudioInstanceWorldMatrices/);
  assert.match(inspectorSectionSrc, /instanceWorldMatrices:\s*workerWorldMatrices/);

  const colSrc = readFileSync(
    resolve(import.meta.dirname, '../src/app/controllers/StudioInspectorColumn.tsx'),
    'utf8',
  );
  const fkMatches = colSrc.match(/jointFk=\{robotMotion\.jointFk\}/g) ?? [];
  assert.equal(fkMatches.length, 2, 'Both AssemblySdkInspectorSection mounts must forward robotMotion.jointFk');
  const highlightMatches = colSrc.match(/onHighlightInterference=\{onHighlightInterference\}/g) ?? [];
  assert.ok(highlightMatches.length >= 2, 'Both AssemblySdkInspectorSection mounts must forward onHighlightInterference');
});

test('#1695/#1705 Gear-coupled gripper reports 1 DOF (under-constrained), consistent solved clash, blob sync, and CPU clearance rendering', async () => {
  const { evaluateDoc } = await import('@barocss/cad-model/engine');
  const gripperDoc = JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../src/samples/robots/gripper.bcad'), 'utf8'),
  ) as StudioDoc;
  const baseEv = evaluateDoc(gripperDoc);
  assert.equal(baseEv.ok, true);
  const fast = evaluateStudioSdkAssemblyFast(gripperDoc, baseEv.ok ? baseEv.bodies : [], {
    assemblyName: 'Gear-coupled gripper',
    bomMode: 'flat',
  });
  assert.ok(fast, 'Expected fast SDK assembly evaluation for Gear-coupled gripper');
  assert.equal(
    fast.solved.degreesOfFreedom,
    1,
    `Expected Gear-coupled gripper to have 1 independent DOF (2 revolutes - 1 gear coupler), got ${fast.solved.degreesOfFreedom}`,
  );
  assert.equal(
    fast.solved.status,
    'under-constrained',
    `Expected status "under-constrained" when DOF=1, got ${fast.solved.status}`,
  );

  // Solved world matrices must place meshing fingers at solved positions (matching JOINTS panel).
  const solvedMatrices = buildStudioInstanceWorldMatrices(gripperDoc, null, fast.solved.transforms);
  const clash = computeSdkClashForDoc({
    id: 3,
    doc: gripperDoc,
    assemblyName: 'Gear-coupled gripper',
    instanceWorldMatrices: solvedMatrices,
  });
  assert.ok(
    clash.interference.collisionPairCount >= 1,
    `Expected solved Gear-coupled gripper clash count >= 1, got ${clash.interference.collisionPairCount}`,
  );

  // Verify 30x35x30 mm overlapping solids shifted by 1 mm (29 mm overlap = 30,450 mm³) are detected accurately.
  const solidDoc = rectanglePart(30, 35, 30);
  const overlapDoc: StudioDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [],
    outputs: {},
    instances: [
      { id: 'p1', name: 'Block 1', doc: solidDoc, position: [-30, 0, 0], rotation: [0, 0, 0], grounded: true },
      { id: 'p2', name: 'Block 2', doc: solidDoc, position: [-29, 0, 0], rotation: [0, 0, 0] },
    ],
    mates: [],
  };
  const overlapClash = computeSdkClashForDoc({
    id: 4,
    doc: overlapDoc,
    assemblyName: 'Overlap30450',
    instanceWorldMatrices: buildStudioInstanceWorldMatrices(overlapDoc),
  });
  assert.equal(overlapClash.interference.collisionPairCount, 1);
  assert.ok(
    Math.abs(overlapClash.interference.totalCollisionVolumeMm3 - 30450) < 50,
    `Expected ~30,450 mm³ overlap, got ${overlapClash.interference.totalCollisionVolumeMm3}`,
  );

  // Verify sdkClash.worker syncs blobs and cpuRenderer draws ClearanceDisplay overlays (not unsupported no-op).
  const workerSrc = readFileSync(resolve(import.meta.dirname, '../src/assembly/sdkClash.worker.ts'), 'utf8');
  assert.match(workerSrc, /putKnownBlob/);
  const cpuSrc = readFileSync(resolve(import.meta.dirname, '../src/viewport/cpuRenderer.ts'), 'utf8');
  const cpuOverlaySrc = readFileSync(resolve(import.meta.dirname, '../src/viewport/cpu/cpuOverlayDraw.ts'), 'utf8');
  assert.doesNotMatch(cpuSrc, /this\.unsupported\('clearance display'/);
  assert.match(cpuOverlaySrc, /clearanceDisplay\?\.overlays\.length/);
});
