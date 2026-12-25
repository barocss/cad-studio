import test from 'node:test';
import assert from 'node:assert/strict';
import {
  commandNumberRule,
  historyNumberRule,
  featureNumberInvalid,
  featureNumberBounds,
  featureNumberRange,
} from '../src/app/featureNumberInput';
import { applyDiagnosticSafeRepairToNode } from '../src/app/featureDiagnostic';
import type { ModelNode, StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { rebindFaceHostedSketches } from '../src/state/faceHostedSketchRebind';

function planeOfChamferFace(face: { centroid: [number, number, number]; normal: [number, number, number]; exact?: { kind: 'plane'; o: [number, number, number]; n: [number, number, number] } | { kind: string } }) {
  const origin: [number, number, number] = face.exact?.kind === 'plane' ? [...face.exact.o] : [...face.centroid];
  const rawN: [number, number, number] = face.exact?.kind === 'plane' ? [...face.exact.n] : [...face.normal];
  const nLen = Math.hypot(rawN[0], rawN[1], rawN[2]) || 1;
  const normal: [number, number, number] = [rawN[0] / nLen, rawN[1] / nLen, rawN[2] / nLen];
  return { origin, normal, xAxis: [1, 0, 0] as [number, number, number] };
}

test('Chamfer creation and History inputs validate distance, distance2, and bevel angle strictly', () => {
  assert.equal(commandNumberRule('chamfer', 'distance'), 'positive');
  assert.equal(commandNumberRule('chamfer', 'distance2'), 'positive');
  assert.equal(commandNumberRule('chamfer', 'angle'), 'chamfer-angle');

  const chamferNode: ModelNode = {
    id: 'n2', kind: 'chamfer', parent: { node: 1, side: 'solid' },
    edges: ['n1.side0|n1.top'], distance: 2, distance2: 5,
  };
  assert.equal(historyNumberRule([chamferNode], 0, 'd'), 'positive');
  assert.equal(historyNumberRule([chamferNode], 0, 'd2'), 'positive');
  assert.equal(historyNumberRule([chamferNode], 0, 'angle'), 'chamfer-angle');

  // Distance 2 rejects <= 0 and non-finite values
  for (const bad of [0, -0.5, '', NaN, Infinity]) assert.equal(featureNumberInvalid(bad, 'positive'), true);
  for (const good of [0.05, 1, 5]) assert.equal(featureNumberInvalid(good, 'positive'), false);

  // Chamfer angle strictly inside (0°, 90°)
  for (const bad of [0, -10, 90, 90.1, 180, '', NaN, Infinity]) assert.equal(featureNumberInvalid(bad, 'chamfer-angle'), true);
  for (const good of [0.5, 15, 30, 45, 60, 89.5]) assert.equal(featureNumberInvalid(good, 'chamfer-angle'), false);
  assert.deepEqual(featureNumberBounds('chamfer-angle'), { min: 0, max: 90 });
  assert.equal(featureNumberRange('chamfer-angle'), 'Greater than 0° and less than 90°');
});

test('Diagnostic safe-limit repair updates either distance or distance2 on chamfer nodes', () => {
  const node: ModelNode = {
    id: 'n2', kind: 'chamfer', parent: { node: 1, side: 'solid' },
    edges: ['n1.side0|n1.top'], distance: 2, distance2: 35,
  };
  const repaired1 = applyDiagnosticSafeRepairToNode(node, { fieldKey: 'd', value: 1.5, limit: 20, unit: 'mm', source: 'kernel-diagnostic', label: 'Set d to 1.5 mm' });
  assert.ok(repaired1 && repaired1.kind === 'chamfer' && repaired1.distance === 1.5 && repaired1.distance2 === 35);

  const repaired2 = applyDiagnosticSafeRepairToNode(node, { fieldKey: 'd2', value: 29, limit: 30, unit: 'mm', source: 'kernel-diagnostic', label: 'Set d2 to 29 mm' });
  assert.ok(repaired2 && repaired2.kind === 'chamfer' && repaired2.distance === 2 && repaired2.distance2 === 29);
});

test('Parent 45° chamfer edit (4 -> 6 mm) re-binds child face-hosted sketch plane onto updated chamfer face (#1561)', () => {
  const baseNodes: ModelNode[] = [
    { id: 'n0', kind: 'sketch', profile: 'rectangle', min: [-16, -16], max: [16, 16] },
    { id: 'n1', kind: 'extrude', sketch: 0, height: 16 },
  ];
  const baseDoc: StudioDoc = { format: 'barocss-cad-model', schema: 3, units: 'mm', parameters: {}, nodes: baseNodes };
  const baseEval = evaluateDoc(baseDoc, 0);
  assert.ok(baseEval.ok && baseEval.bodies.length === 1);
  // Find top Y=-16 edge along X
  const topYEdge = baseEval.bodies[0].mesh.edges.find(
    e => Math.abs(e.a[2] - 16) < 1e-3 && Math.abs(e.b[2] - 16) < 1e-3
      && Math.abs(e.a[1] + 16) < 1e-3 && Math.abs(e.b[1] + 16) < 1e-3,
  );
  assert.ok(topYEdge && topYEdge.names.length > 0, 'expected top Y=-16 edge');

  const chamfer4Doc: StudioDoc = {
    ...baseDoc,
    nodes: [
      ...baseNodes,
      { id: 'n2', kind: 'chamfer', parent: { node: 1, side: 'solid' }, edges: [topYEdge.names[0]], distance: 4 },
    ],
  };
  const ch4Eval = evaluateDoc(chamfer4Doc, 0);
  assert.ok(ch4Eval.ok && ch4Eval.bodies.length === 1);
  const chamferFace4 = ch4Eval.bodies[0].mesh.faces.find(f => {
    const n = f.exact?.kind === 'plane' ? f.exact.n : f.normal;
    return Math.abs(n[0]) < 1e-3 && n[1] < -0.5 && n[2] > 0.5;
  });
  assert.ok(chamferFace4, 'expected 45-deg chamfer face');
  const ch4Plane = planeOfChamferFace(chamferFace4);
  assert.ok(ch4Plane, 'expected valid plane on chamfer face');

  // Attach child sketch on the 45° chamfer face + extrude 5 mm joined to chamfer body
  const beforeDoc: StudioDoc = {
    ...chamfer4Doc,
    nodes: [
      ...chamfer4Doc.nodes,
      {
        id: 'n3',
        kind: 'sketch',
        profile: 'rectangle',
        min: [-3, -1],
        max: [3, 1],
        on: { node: 2, side: 'solid' },
        plane: { origin: [...ch4Plane.origin], normal: [...ch4Plane.normal], xAxis: [...ch4Plane.xAxis] },
      },
      { id: 'n4', kind: 'extrude', sketch: 3, height: 5 },
      { id: 'n5', kind: 'union', left: { node: 2, side: 'solid' }, right: { node: 4, side: 'solid' } },
    ],
  };

  // Edit parent chamfer distance 4 -> 6 mm
  const rawCandidate: StudioDoc = {
    ...beforeDoc,
    nodes: beforeDoc.nodes.map((n, idx) => (idx === 2 && n.kind === 'chamfer' ? { ...n, distance: 6 } : n)),
  };
  const reboundDoc = rebindFaceHostedSketches(beforeDoc, rawCandidate, 2);

  // Verify child sketch plane moved inward along the 45° normal by ~sqrt(2) mm onto the 6 mm chamfer face
  const ch6Eval = evaluateDoc({ ...chamfer4Doc, nodes: reboundDoc.nodes.slice(0, 3) }, 0);
  assert.ok(ch6Eval.ok && ch6Eval.bodies.length === 1);
  const chamferFace6 = ch6Eval.bodies[0].mesh.faces.find(f => {
    const n = f.exact?.kind === 'plane' ? f.exact.n : f.normal;
    return Math.abs(n[0]) < 1e-3 && n[1] < -0.5 && n[2] > 0.5;
  });
  assert.ok(chamferFace6);
  const ch6Plane = planeOfChamferFace(chamferFace6);
  const reboundSketch = reboundDoc.nodes[3];
  assert.ok(reboundSketch?.kind === 'sketch' && reboundSketch.plane);
  const distToNewFace = Math.abs(
    (reboundSketch.plane.origin[0] - ch6Plane.origin[0]) * ch6Plane.normal[0]
    + (reboundSketch.plane.origin[1] - ch6Plane.origin[1]) * ch6Plane.normal[1]
    + (reboundSketch.plane.origin[2] - ch6Plane.origin[2]) * ch6Plane.normal[2],
  );
  assert.ok(distToNewFace < 1e-3, `rebound sketch plane must sit flush on updated 6 mm chamfer face (dist=${distToNewFace})`);

  // Full document evaluates cleanly with 1 unified solid body
  const fullEval = evaluateDoc(reboundDoc, 0);
  assert.ok(fullEval.ok, `expected rebound chamfer+sketch+extrude+union to evaluate cleanly: ${fullEval.ok ? '' : fullEval.error.detail}`);
  assert.equal(fullEval.bodies.length, 1);
  assert.ok((fullEval.bodies[0].volume ?? 0) > 15800, 'rebound union volume must stay positive and solid');
});
