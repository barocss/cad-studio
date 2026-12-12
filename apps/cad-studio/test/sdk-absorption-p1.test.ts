import assert from 'node:assert/strict';
import test from 'node:test';
import { commands, type Ctx, type Selection } from '@barocss/cad-model/app';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import {
  createFluentSelectorPaletteCommands,
  FLUENT_SELECTOR_SPECS,
  isFluentSelectorCommandId,
  resolveFluentTopologySelection,
} from '../src/app/fluentTopologySelectors';
import {
  isFacetedMeshDiagnostic,
  isThreadClearanceField,
  THREAD_CLEARANCE_PRESETS,
} from '../src/ui/threadClearancePresets';

const EMPTY_SEL: Selection = { faces: [], edges: [], bodies: [] };

function runCmd(doc: StudioDoc, id: string, sel: Selection, overrides: Record<string, unknown> = {}): StudioDoc {
  const ev = evaluateDoc(doc);
  if (!ev.ok) throw new Error(`Base doc invalid before ${id}`);
  const cmd = commands.find(c => c.id === id)!;
  const ctx = { doc, bodies: ev.bodies, selection: sel, direct: [] } as unknown as Ctx;
  const vals = { ...(cmd.defaults ? cmd.defaults(ctx) : {}), ...overrides };
  return cmd.build(ctx, vals as Record<string, string | number>);
}

test('Fluent Topology Selectors: Convex, Concave, Cylindrical Bores, Tangent Chain & Coplanar Faces work on live B-Rep solid', () => {
  // Build L-stepped solid (Box 40x30x12 union Boss 18x30x22) + through Hole (bore)
  let doc = runCmd(emptyDoc(), 'box', EMPTY_SEL, { w: 40, d: 30, h: 12, x: 0, y: 0, z: 0 });
  const b0 = { node: doc.nodes.length - 1, side: 'solid' as const };
  doc = runCmd(doc, 'box', EMPTY_SEL, { w: 18, d: 30, h: 22, x: 0, y: 0, z: 0 });
  doc = withNode(doc, { kind: 'union', left: b0, right: { node: doc.nodes.length - 1, side: 'solid' as const } });
  const ev0 = evaluateDoc(doc);
  assert.equal(ev0.ok, true);
  if (!ev0.ok) return;
  const lowTopFace = ev0.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.9 && Math.abs(f.centroid[2] - 12) < 0.5);
  assert.ok(lowTopFace >= 0);
  doc = runCmd(doc, 'hole', { faces: [{ body: 0, face: lowTopFace }], edges: [], bodies: [] }, { d: 8, depth: 0, x: 30, y: 15 });

  const ev = evaluateDoc(doc);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  assert.equal(FLUENT_SELECTOR_SPECS.length, 5);
  const paletteCmds = createFluentSelectorPaletteCommands();
  assert.equal(paletteCmds.length, 5);
  for (const cmd of paletteCmds) {
    assert.equal(isFluentSelectorCommandId(cmd.id), true);
  }

  // 1. Convex edges
  const convex = resolveFluentTopologySelection('select-convex-edges', doc, ev.bodies, EMPTY_SEL);
  assert.ok(convex.count >= 12, `Expected >= 12 convex edges, got ${convex.count}`);
  assert.equal(convex.selection.edges.length, convex.count);

  // 2. Concave edges (internal L-step re-entrant edge!)
  const concave = resolveFluentTopologySelection('select-concave-edges', doc, ev.bodies, EMPTY_SEL);
  assert.ok(concave.count >= 1, `Expected >= 1 concave edge on L-step solid, got ${concave.count}`);

  // 3. Cylindrical bores (the Ø8 hole!)
  const bores = resolveFluentTopologySelection('select-cylindrical-bores', doc, ev.bodies, EMPTY_SEL);
  assert.ok(bores.count >= 1, `Expected >= 1 cylindrical bore face, got ${bores.count}`);
  assert.equal(bores.selection.faces.length, bores.count);

  // 4. Coplanar faces (step deck at z = 12)
  const stepDeck = ev.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.9 && Math.abs(f.centroid[2] - 12) < 0.5);
  assert.ok(stepDeck >= 0);
  const coplanar = resolveFluentTopologySelection('select-coplanar-faces', doc, ev.bodies, { faces: [{ body: 0, face: stepDeck }], edges: [], bodies: [] });
  assert.ok(coplanar.count >= 1, `Expected >= 1 coplanar face, got ${coplanar.count}`);

  // 5. Tangent chain on filleted box edge
  const filletedBox = runCmd(
    runCmd(emptyDoc(), 'box', EMPTY_SEL, { w: 30, d: 30, h: 16 }),
    'fillet',
    { faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] },
    { radius: 3 },
  );
  const filletEv = evaluateDoc(filletedBox);
  assert.equal(filletEv.ok, true);
  if (!filletEv.ok) return;
  const chain = resolveFluentTopologySelection('select-tangent-chain', filletedBox, filletEv.bodies, { faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] });
  assert.ok(chain.count >= 1, `Expected tangent chain >= 1 edge, got ${chain.count}`);
});

test('3D-Printable Thread Radial Clearance Presets & FACETED_MESH_FACE Convert-to-CAD CTA detector', () => {
  assert.deepEqual(
    THREAD_CLEARANCE_PRESETS.map(p => [p.id, p.mm]),
    [['exact', 0], ['tight', 0.1], ['standard', 0.15], ['loose', 0.25]],
  );
  assert.equal(isThreadClearanceField('face-thread', 'clear'), true);
  assert.equal(isThreadClearanceField('thread', 'clearance'), true);
  assert.equal(isThreadClearanceField('fillet', 'radius'), false);

  // Verify live internal face-thread evaluates cleanly at Standard 0.15 mm 3D-print clearance
  let doc = runCmd(emptyDoc(), 'box', EMPTY_SEL, { w: 30, d: 30, h: 16 });
  const ev0 = evaluateDoc(doc);
  assert.equal(ev0.ok, true);
  if (!ev0.ok) return;
  const topFace = ev0.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.9);
  doc = runCmd(doc, 'hole', { faces: [{ body: 0, face: topFace }], edges: [], bodies: [] }, { d: 8.5, depth: 0, x: 15, y: 15 });
  const ev1 = evaluateDoc(doc);
  assert.equal(ev1.ok, true);
  if (!ev1.ok) return;
  const bores = resolveFluentTopologySelection('select-cylindrical-bores', doc, ev1.bodies, EMPTY_SEL);
  assert.ok(bores.count >= 1);
  const threaded = runCmd(doc, 'face-thread', bores.selection, { pitch: 1.5, d: 10, clear: 0.15 });
  assert.equal(evaluateDoc(threaded).ok, true, 'Internal M10 face-thread with 0.15 mm 3D-print clearance evaluates cleanly');

  // FACETED_MESH_FACE detector
  assert.equal(isFacetedMeshDiagnostic({ title: 'Fillet refused', hint: 'Try again', detail: '[FACETED_MESH_FACE] cannot fillet STL facet' }), true);
  assert.equal(isFacetedMeshDiagnostic({ title: 'Mesh body', hint: 'Run convert-mesh-to-cad first', detail: '' }), true);
  assert.equal(isFacetedMeshDiagnostic({ title: 'Fillet refused', hint: 'Radius too large for edge', detail: '' }), false);
  assert.equal(isFacetedMeshDiagnostic(null), false);
});
