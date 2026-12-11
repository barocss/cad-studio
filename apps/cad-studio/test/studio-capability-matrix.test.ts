import assert from 'node:assert/strict';
import test from 'node:test';
import { commands, type Command, type Ctx, type Selection } from '@barocss/cad-model/app';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import { outlineSegments, slotSegments } from '@barocss/cad-model/sketch';
import { contextualActionChips } from '../src/app/modelRail';
import { V02_DIRECT_MANIPULATION_DRIVER } from '../src/viewport/smartDirectManipulator';

const EMPTY_SEL: Selection = { faces: [], edges: [], bodies: [] };
const XY_PLANE = { origin: [0, 0, 0] as [number, number, number], normal: [0, 0, 1] as [number, number, number], xAxis: [1, 0, 0] as [number, number, number] };
const XZ_PLANE = { origin: [0, 0, 0] as [number, number, number], normal: [0, -1, 0] as [number, number, number], xAxis: [1, 0, 0] as [number, number, number] };
const TOP20_PLANE = { origin: [0, 0, 20] as [number, number, number], normal: [0, 0, 1] as [number, number, number], xAxis: [1, 0, 0] as [number, number, number] };

const cmdById = (id: string): Command => commands.find(c => c.id === id)!;

function runCmd(doc: StudioDoc, id: string, sel: Selection, overrides: Record<string, unknown> = {}): StudioDoc {
  const ev = evaluateDoc(doc);
  if (!ev.ok) throw new Error(`Base doc invalid before ${id}: ${ev.error?.title}`);
  const cmd = cmdById(id);
  const ctx = { doc, bodies: ev.bodies, selection: sel, direct: [] } as unknown as Ctx;
  const avail = cmd.available(ctx);
  if (!avail.ok) throw new Error(`Command ${id} unavailable: ${avail.reason}`);
  const vals = { ...(cmd.defaults ? cmd.defaults(ctx) : {}), ...overrides };
  return cmd.build(ctx, vals as Record<string, string | number>);
}

const makeBox = (doc: StudioDoc, w: number, d: number, h: number, x = 0, y = 0, z = 0) =>
  runCmd(doc, 'box', EMPTY_SEL, { w, d, h, x, y, z });
const makeCyl = (doc: StudioDoc, r: number, h: number, x = 0, y = 0, z = 0) =>
  runCmd(doc, 'cylinder', EMPTY_SEL, { r, h, x, y, z });
const lastRef = (doc: StudioDoc) => ({ node: doc.nodes.length - 1, side: 'solid' as const });

function findTopFace(body: BodyResult): number {
  let best = -1;
  let bestZ = -Infinity;
  for (let i = 0; i < body.mesh.faces.length; i++) {
    const f = body.mesh.faces[i];
    if (f.kind === 'plane' && f.normal[2] > 0.9 && f.centroid[2] > bestZ) {
      bestZ = f.centroid[2];
      best = i;
    }
  }
  return best;
}

function findSideFace(body: BodyResult): number {
  return body.mesh.faces.findIndex(f => f.kind === 'plane' && Math.abs(f.normal[2]) < 0.1);
}

function findTopEdge(body: BodyResult): number {
  let best = -1;
  let bestZ = -Infinity;
  for (let i = 0; i < body.mesh.edges.length; i++) {
    const e = body.mesh.edges[i];
    if (!e.straight) continue;
    const zMid = 0.5 * (e.a[2] + e.b[2]);
    if (Math.abs(e.a[2] - e.b[2]) < 1e-3 && zMid > bestZ) {
      bestZ = zMid;
      best = i;
    }
  }
  return best;
}

interface MatrixRow {
  readonly id: string;
  readonly doc: StudioDoc;
}

function buildStudioMatrixRows(): readonly MatrixRow[] {
  const rows: MatrixRow[] = [];
  const add = (id: string, fn: () => StudioDoc) => rows.push({ id, doc: fn() });

  // Group A — Primitives (10)
  add('prim:box', () => makeBox(emptyDoc(), 40, 30, 20));
  add('prim:cylinder', () => makeCyl(emptyDoc(), 12, 24));
  add('prim:sphere', () => runCmd(emptyDoc(), 'sphere', EMPTY_SEL, { r: 14 }));
  add('prim:cone', () => runCmd(emptyDoc(), 'cone', EMPTY_SEL, { r: 14, rt: 6, h: 22 }));
  add('prim:torus', () => runCmd(emptyDoc(), 'torus', EMPTY_SEL, { R: 18, r: 5 }));
  add('prim:prism6', () => runCmd(emptyDoc(), 'prism', EMPTY_SEL, { n: 6, s: 24, h: 20 }));
  add('prim:prism24', () => runCmd(emptyDoc(), 'prism', EMPTY_SEL, { n: 24, s: 24, h: 20 }));
  add('prim:tube', () => runCmd(emptyDoc(), 'tube', EMPTY_SEL, { r: 14, ri: 8, h: 24 }));
  add('prim:wedge', () => runCmd(emptyDoc(), 'wedge', EMPTY_SEL, { w: 40, d: 30, h: 20 }));
  add('prim:capsule', () => runCmd(emptyDoc(), 'capsule', EMPTY_SEL, { r: 10, h: 30 }));

  // Group B — 2D Sketches (4)
  add('sketch:rect', () => {
    const d = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [40, 30], plane: XY_PLANE });
    return withNode(d, { kind: 'extrude', sketch: 0, height: 20 });
  });
  add('sketch:circle', () => {
    const d = withNode(emptyDoc(), { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 12, plane: XY_PLANE });
    return withNode(d, { kind: 'extrude', sketch: 0, height: 20 });
  });
  add('sketch:slot', () => {
    const segs = slotSegments([0, 0], [20, 0], 8);
    const d = withNode(emptyDoc(), { kind: 'sketch', profile: 'loop', segments: segs, slot: { a: [0, 0], b: [20, 0], r: 8 }, plane: XY_PLANE });
    return withNode(d, { kind: 'extrude', sketch: 0, height: 16 });
  });
  add('sketch:line-arc', () => {
    const segs = outlineSegments([[0, 0], [24, 0], [24, 20], [0, 20]], [0, 1, 0, 0]);
    const d = withNode(emptyDoc(), { kind: 'sketch', profile: 'loop', segments: segs, plane: XY_PLANE });
    return withNode(d, { kind: 'extrude', sketch: 0, height: 16 });
  });

  // Group C — Generators (2)
  add('gen:revolve', () => {
    const d = withNode(emptyDoc(), {
      kind: 'sketch',
      profile: 'polygon',
      points: [[6, 0], [18, 0], [18, 8], [12, 8], [12, 20], [6, 20]],
      plane: XZ_PLANE,
    });
    return withNode(d, { kind: 'revolve', sketch: 0, axis: 'y', angle: 360 });
  });
  add('gen:loft-2sec', () => {
    let d = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [-14, -12], max: [14, 12], plane: XY_PLANE });
    d = withNode(d, { kind: 'sketch', profile: 'rectangle', min: [-8, -6], max: [8, 6], plane: XY_PLANE });
    return withNode(d, { kind: 'loft', sections: [{ sketch: 0, z: 0 }, { sketch: 1, z: 22 }] });
  });

  // Group D — Booleans & Extrude Cuts (7)
  add('bool:box+box-offset', () => {
    let d = makeBox(emptyDoc(), 30, 24, 18, 0, 0, 0);
    const b0 = lastRef(d);
    d = makeBox(d, 24, 18, 18, 14, 8, 6);
    return withNode(d, { kind: 'union', left: b0, right: lastRef(d) });
  });
  add('bool:box+box-flush', () => {
    let d = makeBox(emptyDoc(), 40, 24, 12, 0, 0, 0);
    const b0 = lastRef(d);
    d = makeBox(d, 16, 24, 24, 0, 0, 0);
    return withNode(d, { kind: 'union', left: b0, right: lastRef(d) });
  });
  add('bool:box-box-blind', () => {
    let d = makeBox(emptyDoc(), 40, 30, 20, 0, 0, 0);
    const b0 = lastRef(d);
    d = makeBox(d, 18, 14, 12, 11, 8, 10);
    return withNode(d, { kind: 'difference', parent: b0, tool: lastRef(d) });
  });
  add('bool:box-cyl-center', () => {
    let d = makeBox(emptyDoc(), 40, 30, 20, 0, 0, 0);
    const b0 = lastRef(d);
    d = makeCyl(d, 6, 30, 20, 15, -5);
    return withNode(d, { kind: 'difference', parent: b0, tool: lastRef(d) });
  });
  add('cut:extrude-rect-blind', () => {
    let d = makeBox(emptyDoc(), 40, 30, 20, 0, 0, 0);
    const b0 = lastRef(d);
    d = withNode(d, { kind: 'sketch', profile: 'rectangle', min: [10, 8], max: [30, 22], plane: TOP20_PLANE, on: b0 });
    return runCmd(d, 'extrude', { ...EMPTY_SEL, sketches: [d.nodes.length - 1] }, { h: 8, op: 'cut' });
  });
  add('cut:extrude-slot-blind', () => {
    let d = makeBox(emptyDoc(), 40, 30, 20, 0, 0, 0);
    const b0 = lastRef(d);
    const segs = slotSegments([12, 15], [28, 15], 4);
    d = withNode(d, { kind: 'sketch', profile: 'loop', segments: segs, slot: { a: [12, 15], b: [28, 15], r: 4 }, plane: TOP20_PLANE, on: b0 });
    return runCmd(d, 'extrude', { ...EMPTY_SEL, sketches: [d.nodes.length - 1] }, { h: 8, op: 'cut' });
  });
  add('bool:box+dome', () => {
    const d = makeBox(emptyDoc(), 40, 30, 16, 0, 0, 0);
    const ev = evaluateDoc(d);
    if (!ev.ok) throw new Error('box failed');
    return runCmd(d, 'face-dome', { faces: [{ body: 0, face: findTopFace(ev.bodies[0]) }], edges: [], bodies: [] }, { height: 6 });
  });

  // Group E — Post-Modify Chains (6)
  add('post:box+fillet', () => {
    const d = makeBox(emptyDoc(), 40, 30, 20, 0, 0, 0);
    const ev = evaluateDoc(d);
    if (!ev.ok) throw new Error('box failed');
    return runCmd(d, 'fillet', { faces: [], edges: [{ body: 0, edge: findTopEdge(ev.bodies[0]) }], bodies: [] }, { radius: 3 });
  });
  add('post:box+chamfer', () => {
    const d = makeBox(emptyDoc(), 40, 30, 20, 0, 0, 0);
    const ev = evaluateDoc(d);
    if (!ev.ok) throw new Error('box failed');
    return runCmd(d, 'chamfer', { faces: [], edges: [{ body: 0, edge: findTopEdge(ev.bodies[0]) }], bodies: [] }, { distance: 3 });
  });
  add('post:box+shell', () => {
    const d = makeBox(emptyDoc(), 40, 30, 20, 0, 0, 0);
    const ev = evaluateDoc(d);
    if (!ev.ok) throw new Error('box failed');
    return runCmd(d, 'shell', { faces: [{ body: 0, face: findTopFace(ev.bodies[0]) }], edges: [], bodies: [] }, { thickness: 2.5 });
  });
  add('post:box+draft', () => {
    const d = makeBox(emptyDoc(), 40, 30, 20, 0, 0, 0);
    const ev = evaluateDoc(d);
    if (!ev.ok) throw new Error('box failed');
    return runCmd(d, 'draft', { faces: [{ body: 0, face: findSideFace(ev.bodies[0]) }], edges: [], bodies: [] }, { angle: 5 });
  });
  add('post:box+hole', () => {
    const d = makeBox(emptyDoc(), 40, 30, 20, 0, 0, 0);
    const ev = evaluateDoc(d);
    if (!ev.ok) throw new Error('box failed');
    return runCmd(d, 'hole', { faces: [{ body: 0, face: findTopFace(ev.bodies[0]) }], edges: [], bodies: [] }, { diameter: 8, depth: 10 });
  });
  add('post:box+fillet+cut', () => {
    let d = makeBox(emptyDoc(), 40, 30, 20, 0, 0, 0);
    const ev = evaluateDoc(d);
    if (!ev.ok) throw new Error('box failed');
    d = runCmd(d, 'fillet', { faces: [], edges: [{ body: 0, edge: findTopEdge(ev.bodies[0]) }], bodies: [] }, { radius: 3 });
    const b0 = lastRef(d);
    d = withNode(d, { kind: 'sketch', profile: 'rectangle', min: [10, 8], max: [26, 22], plane: TOP20_PLANE, on: b0 });
    return runCmd(d, 'extrude', { ...EMPTY_SEL, sketches: [d.nodes.length - 1] }, { h: 8, op: 'cut' });
  });

  return rows;
}

/** Pick representative faces (every distinct kind/normal bucket, up to 8 per body) + edges (up to 6 per body). */
function sampleFaceIndices(body: BodyResult): number[] {
  const faces = body.mesh.faces;
  if (faces.length <= 10) return faces.map((_, i) => i);
  const seen = new Set<string>();
  const out: number[] = [];
  for (let i = 0; i < faces.length; i++) {
    const f = faces[i];
    const k = `${f.kind}:${f.exact?.kind ?? ''}:${f.name.includes('+') ? '+' : ''}:${Math.round(f.normal[0] * 2)},${Math.round(f.normal[1] * 2)},${Math.round(f.normal[2] * 2)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(i);
    if (out.length >= 10) break;
  }
  return out;
}

function sampleEdgeIndices(body: BodyResult): number[] {
  const edges = body.mesh.edges;
  if (edges.length <= 6) return edges.map((_, i) => i);
  const step = Math.max(1, Math.floor(edges.length / 6));
  const out: number[] = [];
  for (let i = 0; i < edges.length && out.length < 6; i += step) out.push(i);
  return out;
}

const CHIP_BUILD_TEST_IDS = new Set([
  'extrude',
  'offset-face',
  'hole',
  'shell',
  'fillet',
  'chamfer',
  'surface-extrude',
  'ruled-surface',
]);

test('Studio Capability Matrix Audit (29 multi-step geometries): Smart Direct Gizmos & Contextual Action Chips', () => {
  const rows = buildStudioMatrixRows();
  assert.equal(rows.length, 29);

  const chipStats: Record<string, { ok: number; fp: number; samples: string[] }> = {};
  const gizmoStats: Record<string, { ok: number; fp: number; samples: string[] }> = {};
  const bump = (map: typeof chipStats, key: string, ok: boolean, sample: string) => {
    map[key] ??= { ok: 0, fp: 0, samples: [] };
    if (ok) map[key].ok++;
    else {
      map[key].fp++;
      if (map[key].samples.length < 4) map[key].samples.push(sample);
    }
  };

  for (const row of rows) {
    const ev = evaluateDoc(row.doc);
    assert.equal(ev.ok, true, `Row ${row.id} base doc must evaluate`);
    if (!ev.ok) continue;
    const body = ev.bodies[0];

    // 1. Face selections -> test Contextual Action Chips AND Smart Direct Gizmo handles (both extrude & offset modes)
    for (const faceIdx of sampleFaceIndices(body)) {
      const sel: Selection = { faces: [{ body: 0, face: faceIdx }], edges: [], bodies: [] };
      const ctx = { doc: row.doc, bodies: ev.bodies, selection: sel, direct: [] } as unknown as Ctx;
      const faceName = body.mesh.faces[faceIdx].name;

      // 1A. Contextual Action Chips
      const chips = contextualActionChips(ctx, true);
      for (const chip of chips) {
        if (!CHIP_BUILD_TEST_IDS.has(chip.command.id)) continue;
        try {
          const vals = chip.command.defaults?.(ctx) ?? {};
          const next = chip.command.build(ctx, vals);
          const nextEv = evaluateDoc(next);
          bump(chipStats, chip.command.id, nextEv.ok, `${row.id}:${faceName} -> ${nextEv.ok ? 'ok' : nextEv.error.title}`);
        } catch (err) {
          bump(chipStats, chip.command.id, false, `${row.id}:${faceName} -> ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      // 1B. Smart Direct Gizmo handles (default extrude + offset toggle)
      for (const faceMode of ['extrude', 'offset'] as const) {
        const specs = V02_DIRECT_MANIPULATION_DRIVER.resolveHandles(ctx, 'fillet', faceMode);
        for (const spec of specs) {
          const dragVal = spec.commandId === 'offset-face'
            ? (spec.isBore ? -1 : 1.5)
            : spec.commandId === 'transform-face'
              ? spec.initialValue + 1
              : 3;
          const resolved = V02_DIRECT_MANIPULATION_DRIVER.resolveCommandPatch(spec, dragVal, { done: true });
          const cmd = cmdById(resolved.commandId);
          const tCtx = { ...ctx, selection: resolved.targetSelection };
          try {
            const vals = { ...(cmd.defaults?.(tCtx) ?? {}), ...resolved.valuesPatch };
            const next = cmd.build(tCtx, vals);
            const nextEv = evaluateDoc(next);
            bump(gizmoStats, `${spec.kind}:${resolved.commandId}`, nextEv.ok, `${row.id}:${faceName} -> ${nextEv.ok ? 'ok' : nextEv.error.title}`);
          } catch (err) {
            bump(gizmoStats, `${spec.kind}:${resolved.commandId}`, false, `${row.id}:${faceName} -> ${err instanceof Error ? err.message : String(err)}`);
          }
        }
      }
    }

    // 2. Edge selections -> test Contextual Action Chips AND Smart Direct Gizmo handles
    for (const edgeIdx of sampleEdgeIndices(body)) {
      const sel: Selection = { faces: [], edges: [{ body: 0, edge: edgeIdx }], bodies: [] };
      const ctx = { doc: row.doc, bodies: ev.bodies, selection: sel, direct: [] } as unknown as Ctx;

      const chips = contextualActionChips(ctx, true);
      for (const chip of chips) {
        if (!CHIP_BUILD_TEST_IDS.has(chip.command.id)) continue;
        try {
          const vals = chip.command.defaults?.(ctx) ?? {};
          const next = chip.command.build(ctx, vals);
          const nextEv = evaluateDoc(next);
          bump(chipStats, `edge:${chip.command.id}`, nextEv.ok, `${row.id}:e${edgeIdx} -> ${nextEv.ok ? 'ok' : nextEv.error.title}`);
        } catch (err) {
          bump(chipStats, `edge:${chip.command.id}`, false, `${row.id}:e${edgeIdx} -> ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      const specs = V02_DIRECT_MANIPULATION_DRIVER.resolveHandles(ctx, 'fillet', 'extrude');
      for (const spec of specs) {
        const dragVal = spec.commandId === 'offset-face' ? 1.5 : 1;
        const resolved = V02_DIRECT_MANIPULATION_DRIVER.resolveCommandPatch(spec, dragVal, { done: true });
        const cmd = cmdById(resolved.commandId);
        const tCtx = { ...ctx, selection: resolved.targetSelection };
        try {
          const vals = { ...(cmd.defaults?.(tCtx) ?? {}), ...resolved.valuesPatch };
          const next = cmd.build(tCtx, vals);
          const nextEv = evaluateDoc(next);
          bump(gizmoStats, `${spec.kind}:${resolved.commandId}`, nextEv.ok, `${row.id}:e${edgeIdx} -> ${nextEv.ok ? 'ok' : nextEv.error.title}`);
        } catch (err) {
          bump(gizmoStats, `${spec.kind}:${resolved.commandId}`, false, `${row.id}:e${edgeIdx} -> ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
  }

  const totalChipFp = Object.values(chipStats).reduce((s, v) => s + v.fp, 0);
  const totalChipOk = Object.values(chipStats).reduce((s, v) => s + v.ok, 0);
  const totalGizmoFp = Object.values(gizmoStats).reduce((s, v) => s + v.fp, 0);
  const totalGizmoOk = Object.values(gizmoStats).reduce((s, v) => s + v.ok, 0);
  console.log(`\n=== STUDIO MATRIX SUMMARY: Chips ${totalChipOk}/${totalChipOk + totalChipFp} (${totalChipFp} FP) · Gizmos ${totalGizmoOk}/${totalGizmoOk + totalGizmoFp} (${totalGizmoFp} FP) ===`);
  console.log('CHIP STATS:', JSON.stringify(chipStats, null, 2));
  console.log('GIZMO STATS:', JSON.stringify(gizmoStats, null, 2));

  assert.equal(totalChipFp, 0, `Expected 0 Contextual Action Chip false positives, got ${totalChipFp}`);
  assert.equal(totalGizmoFp, 0, `Expected 0 Smart Direct Gizmo false positives, got ${totalGizmoFp}`);
  assert.ok(totalChipOk >= 750, `Expected >=750 passing chip actions, got ${totalChipOk}`);
  assert.ok(totalGizmoOk >= 400, `Expected >=400 passing gizmo actions, got ${totalGizmoOk}`);
});

test('Hole chip qualifies on Tube annular top via v0.3.0-beta.1 smart wall defaults and live rim picks', () => {
  const tube = cmdById('tube');
  const emptyCtx = { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } } as unknown as Ctx;
  const doc = tube.build(emptyCtx, tube.defaults!(emptyCtx));
  const ev = evaluateDoc(doc);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const topFaceIdx = ev.bodies[0].mesh.faces.findIndex(f => f.normal[2] > 0.9);
  assert.ok(topFaceIdx >= 0);

  const sel: Selection = { faces: [{ body: 0, face: topFaceIdx }], edges: [], bodies: [] };
  const ctxDefault = { doc, bodies: ev.bodies, selection: sel, direct: [] } as unknown as Ctx;
  const defaultHole = contextualActionChips(ctxDefault, true).find(c => c.command.id === 'hole');
  assert.ok(defaultHole, 'Hole chip shown on annular top via smart solid-wall default');
  assert.equal(
    evaluateDoc(defaultHole!.command.build(ctxDefault, defaultHole!.command.defaults!(ctxDefault))).ok,
    true,
    'Default annular Hole lands inside solid wall and evaluates cleanly',
  );

  const ctxRim = {
    doc,
    bodies: ev.bodies,
    selection: sel,
    direct: [],
    pick: [8, 16, 24] as [number, number, number],
  } as unknown as Ctx;
  const rimHole = contextualActionChips(ctxRim, true).find(c => c.command.id === 'hole');
  assert.ok(rimHole, 'Hole chip shown when live pick lands on solid annular rim');
  assert.equal(
    evaluateDoc(rimHole!.command.build(ctxRim, rimHole!.command.defaults!(ctxRim))).ok,
    true,
    'Hole built at picked annular rim evaluates cleanly',
  );
});

test('Edge-first probing on a fresh Box never corrupts subsequent face Extrude/Offset Face qualification', () => {
  const box = cmdById('box');
  const emptyCtx = { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } } as unknown as Ctx;
  // Unique dimensions so this doc has never been evaluated in partSnapshotCache yet
  const doc = box.build(emptyCtx, { ...box.defaults!(emptyCtx), w: 37, d: 29, h: 19 });
  const workerEv = evaluateDoc(doc, 0, 8);
  assert.equal(workerEv.ok, true);
  if (!workerEv.ok) return;
  const workerBodies = structuredClone(workerEv.bodies);

  // Probe an edge first (triggers fillet/chamfer/ruled-surface + adjacent face slide)
  const edgeCtx = {
    doc,
    bodies: workerBodies,
    selection: { faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] },
    direct: [],
  } as unknown as Ctx;
  const edgeChips = contextualActionChips(edgeCtx, true).map(c => c.command.id);
  assert.ok(edgeChips.includes('fillet') && edgeChips.includes('chamfer'));
  const edgeSpecs = V02_DIRECT_MANIPULATION_DRIVER.resolveHandles(edgeCtx, 'fillet', 'extrude');
  assert.ok(edgeSpecs.some(s => s.kind === 'edge-slide-face'), 'Adjacent face-slide gizmo qualifies on edge-first click');

  // Now select Top face and confirm Extrude + Offset Face + Smart Face Extrude gizmo ALL stay qualified
  const topIdx = workerBodies[0].mesh.faces.findIndex(f => f.normal[2] > 0.9);
  const topCtx = {
    doc,
    bodies: workerBodies,
    selection: { faces: [{ body: 0, face: topIdx }], edges: [], bodies: [] },
    direct: [],
  } as unknown as Ctx;
  const topChips = contextualActionChips(topCtx, true).map(c => c.command.id);
  for (const id of ['extrude', 'hole', 'shell', 'offset-face']) {
    assert.ok(topChips.includes(id), `Expected ${id} chip on Box Top face after edge-first probe, got [${topChips.join(',')}]`);
  }
  const topSpecs = V02_DIRECT_MANIPULATION_DRIVER.resolveHandles(topCtx, 'fillet', 'extrude');
  assert.equal(topSpecs[0]?.kind, 'face-extrude');
});

test('v0.3.0-beta.1 unlocked Studio capabilities: Overflow auto, thin-wall Fillet clamp, 64-side Prism, Ellipse & Pipe-Tee Shell, blind-pocket 4-edge Fillet', () => {
  const emptyCtx = { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } } as unknown as Ctx;

  // 1. Prism supports up to 64 sides cleanly
  const prismCmd = cmdById('prism');
  const prismFields = typeof prismCmd.fields === 'function' ? prismCmd.fields(emptyCtx, prismCmd.defaults!(emptyCtx)) : prismCmd.fields;
  const sidesField = prismFields.find(f => f.key === 'n' || f.key === 'sides');
  assert.ok(sidesField && (sidesField.max ?? 0) >= 64, `Expected Prism max sides >= 64, got ${sidesField?.max}`);
  const prism64 = prismCmd.build(emptyCtx, { ...prismCmd.defaults!(emptyCtx), [sidesField!.key]: 64 });
  assert.equal(evaluateDoc(prism64).ok, true, '64-sided Prism evaluates cleanly');

  // 2. Thin-wall shelled Box (t=2mm) auto-clamps Fillet & Chamfer defaults below t/2
  const boxDoc = cmdById('box').build(emptyCtx, cmdById('box').defaults!(emptyCtx));
  const boxEv = evaluateDoc(boxDoc);
  assert.equal(boxEv.ok, true);
  if (!boxEv.ok) return;
  const topIdx = boxEv.bodies[0].mesh.faces.findIndex(f => f.normal[2] > 0.9);
  const shellCtx = { doc: boxDoc, bodies: boxEv.bodies, selection: { faces: [{ body: 0, face: topIdx }], edges: [], bodies: [] } } as unknown as Ctx;
  const shellDoc = cmdById('shell').build(shellCtx, { ...cmdById('shell').defaults!(shellCtx), t: 2 });
  const shellEv = evaluateDoc(shellDoc);
  assert.equal(shellEv.ok, true);
  if (!shellEv.ok) return;
  const shellEdgeCtx = { doc: shellDoc, bodies: shellEv.bodies, selection: { faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] } } as unknown as Ctx;
  const filletCmd = cmdById('fillet');
  const chamferCmd = cmdById('chamfer');
  const shellFilletDefaults = filletCmd.defaults!(shellEdgeCtx);
  assert.ok(Number(shellFilletDefaults.radius) > 0 && Number(shellFilletDefaults.radius) < 1, `Expected thin-wall fillet radius < 1 mm, got ${shellFilletDefaults.radius}`);
  assert.equal(evaluateDoc(filletCmd.build(shellEdgeCtx, shellFilletDefaults)).ok, true, 'Thin-wall shelled Box Fillet evaluates cleanly on default radius');
  const shellChamferDefaults = chamferCmd.defaults!(shellEdgeCtx);
  assert.ok(Number(shellChamferDefaults.distance) > 0 && Number(shellChamferDefaults.distance) < 1, `Expected thin-wall chamfer distance < 1 mm, got ${shellChamferDefaults.distance}`);

  // 3. Wave 9 Face Overflow ('none' | 'auto') field exposed on Fillet & Chamfer HUD
  const boxEdgeCtx = { doc: boxDoc, bodies: boxEv.bodies, selection: { faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] } } as unknown as Ctx;
  const fFields = typeof filletCmd.fields === 'function' ? filletCmd.fields(boxEdgeCtx, filletCmd.defaults!(boxEdgeCtx)) : filletCmd.fields;
  const cFields = typeof chamferCmd.fields === 'function' ? chamferCmd.fields(boxEdgeCtx, chamferCmd.defaults!(boxEdgeCtx)) : chamferCmd.fields;
  assert.ok(fFields.some(f => f.key === 'overflow'), 'Fillet exposes overflow choice field');
  assert.ok(cFields.some(f => f.key === 'overflow'), 'Chamfer exposes overflow choice field');
  const overflowDoc = filletCmd.build(boxEdgeCtx, { ...filletCmd.defaults!(boxEdgeCtx), overflow: 'auto', radius: 3 });
  assert.equal(evaluateDoc(overflowDoc).ok, true, 'Fillet with overflow: auto evaluates cleanly');

  // 4. Dense 96-segment Ellipse (<3000 ms) Shell on v0.3.0-beta.1
  const ellCount = 96;
  const ellPts: [number, number][] = [];
  const ellBulges: number[] = [];
  for (let i = 0; i < ellCount; i++) {
    const a = (2 * Math.PI * i) / ellCount;
    ellPts.push([24 * Math.cos(a), 14 * Math.sin(a)]);
    ellBulges.push(0);
  }
  const ellSegs = outlineSegments(ellPts, ellBulges);
  let ellipseDoc = emptyDoc();
  ellipseDoc = withNode(ellipseDoc, { kind: 'sketch', profile: 'loop', segments: ellSegs, plane: XY_PLANE });
  ellipseDoc = withNode(ellipseDoc, { kind: 'extrude', sketch: 0, height: 18 });
  const ellipseEv = evaluateDoc(ellipseDoc);
  assert.equal(ellipseEv.ok, true, 'Dense Ellipse extrude evaluates cleanly');
  if (!ellipseEv.ok) return;
  const ellTopIdx = ellipseEv.bodies[0].mesh.faces.findIndex(f => f.normal[2] > 0.9);
  const ellShellCtx = { doc: ellipseDoc, bodies: ellipseEv.bodies, selection: { faces: [{ body: 0, face: ellTopIdx }], edges: [], bodies: [] } } as unknown as Ctx;
  const t0 = performance.now();
  const ellShelled = cmdById('shell').build(ellShellCtx, { ...cmdById('shell').defaults!(ellShellCtx), t: 2 });
  const ellRes = evaluateDoc(ellShelled);
  const ellMs = performance.now() - t0;
  assert.equal(ellRes.ok, true, 'Dense Ellipse Shell succeeds on v0.3.0-beta.1');
  assert.ok(ellMs < 3000, `Expected non-hanging dense Ellipse Shell (<3000ms full evaluateDoc), took ${ellMs.toFixed(1)}ms`);

  // 5. Intersecting Cylinder+Cylinder Pipe Tee hollow Shell
  let teeDoc = emptyDoc();
  teeDoc = withNode(teeDoc, { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 10, plane: XY_PLANE });
  teeDoc = withNode(teeDoc, { kind: 'extrude', sketch: 0, height: 40 });
  teeDoc = withNode(teeDoc, { kind: 'sketch', plane: XZ_PLANE, profile: 'circle', center: [0, 20], radius: 7 });
  teeDoc = withNode(teeDoc, { kind: 'extrude', sketch: 2, height: 26 });
  teeDoc = runCmd(teeDoc, 'union', { faces: [], edges: [], bodies: [0, 1] });
  const teeEv = evaluateDoc(teeDoc);
  assert.equal(teeEv.ok, true);
  if (!teeEv.ok) return;
  const teeCapIdx = teeEv.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.9);
  assert.ok(teeCapIdx >= 0);
  const teeShellCtx = { doc: teeDoc, bodies: teeEv.bodies, selection: { faces: [{ body: 0, face: teeCapIdx }], edges: [], bodies: [] } } as unknown as Ctx;
  const teeShelled = cmdById('shell').build(teeShellCtx, { ...cmdById('shell').defaults!(teeShellCtx), t: 1.5 });
  assert.equal(evaluateDoc(teeShelled).ok, true, 'Cyl+Cyl Pipe Tee hollow Shell succeeds cleanly');

  // 6. Blind-pocket wall 4-edge face-loop Fillet
  const top16Plane = { origin: [0, 0, 16] as [number, number, number], normal: [0, 0, 1] as [number, number, number], xAxis: [1, 0, 0] as [number, number, number] };
  let pocketDoc = withNode(boxDoc, { kind: 'sketch', profile: 'rectangle', min: [8, 8], max: [24, 24], plane: top16Plane, on: { node: 1, side: 'solid' } });
  pocketDoc = runCmd(pocketDoc, 'extrude', { ...EMPTY_SEL, sketches: [2] }, { h: 8, op: 'cut' });
  const pocketEv = evaluateDoc(pocketDoc);
  assert.equal(pocketEv.ok, true);
  if (!pocketEv.ok) return;
  const pocketWallFace = pocketEv.bodies[0].mesh.faces.findIndex(f => f.name.includes('side') && !f.name.startsWith('n1.'));
  assert.ok(pocketWallFace >= 0, `Expected pocket wall face, got [${pocketEv.bodies[0].mesh.faces.map(f => f.name).join(',')}]`);
  const loopEdges = pocketEv.bodies[0].mesh.edges
    .map((e, i) => ({ e, i }))
    .filter(({ e }) => e.faces.includes(pocketWallFace))
    .map(({ i }) => ({ body: 0, edge: i }));
  assert.equal(loopEdges.length, 4, 'Blind pocket wall has 4 boundary edges');
  const pocketFilletCtx = { doc: pocketDoc, bodies: pocketEv.bodies, selection: { faces: [], edges: loopEdges, bodies: [] } } as unknown as Ctx;
  const pocketFilletDoc = filletCmd.build(pocketFilletCtx, { ...filletCmd.defaults!(pocketFilletCtx), radius: 1.5 });
  assert.equal(evaluateDoc(pocketFilletDoc).ok, true, 'Blind-pocket wall 4-edge face-loop Fillet succeeds cleanly');
});

test('v0.3.0-beta.2 unlocked kernel capabilities: Cone base chamfer, drafted Ellipse Shell, macro 5000mm Shell, revolved sheet thicken', () => {
  // 1a. Sharp Cone (rt = 0) bottom-rim chamfer + 1b. Conical Frustum small-cap rim chamfer
  const sharpConeDoc = runCmd(emptyDoc(), 'cone', EMPTY_SEL, { r: 14, rt: 0, h: 22 });
  const sharpConeEv = evaluateDoc(sharpConeDoc);
  assert.equal(sharpConeEv.ok, true);
  if (!sharpConeEv.ok) return;
  const sharpBaseRim = sharpConeEv.bodies[0].mesh.edges.findIndex(e => Math.abs(e.a[2]) < 1e-3 && Math.abs(e.b[2]) < 1e-3);
  assert.ok(sharpBaseRim >= 0, 'Sharp Cone has circular base-rim edge');
  const sharpConeChamferDoc = runCmd(sharpConeDoc, 'chamfer', { faces: [], edges: [{ body: 0, edge: sharpBaseRim }], bodies: [] }, { distance: 1 });
  assert.equal(evaluateDoc(sharpConeChamferDoc).ok, true, 'Sharp Cone base-rim chamfer succeeds cleanly on v0.3.0-beta.2');

  const frustumDoc = runCmd(emptyDoc(), 'cone', EMPTY_SEL, { r: 14, rt: 6, h: 22 });
  const frustumEv = evaluateDoc(frustumDoc);
  assert.equal(frustumEv.ok, true);
  if (!frustumEv.ok) return;
  const frustumTopRim = frustumEv.bodies[0].mesh.edges.findIndex(e => Math.abs(e.a[2] - 22) < 1e-3 && Math.abs(e.b[2] - 22) < 1e-3);
  assert.ok(frustumTopRim >= 0, 'Conical Frustum has small-cap rim edge');
  const frustumChamferDoc = runCmd(frustumDoc, 'chamfer', { faces: [], edges: [{ body: 0, edge: frustumTopRim }], bodies: [] }, { distance: 1 });
  assert.equal(evaluateDoc(frustumChamferDoc).ok, true, 'Conical Frustum small-cap rim chamfer succeeds cleanly on v0.3.0-beta.2');

  // 2. Drafted Ellipse Shell (extrude with draft angle -> open top Shell)
  const ellPts: [number, number][] = [];
  const ellBulges: number[] = [];
  for (let i = 0; i < 48; i++) {
    const a = (2 * Math.PI * i) / 48;
    ellPts.push([24 * Math.cos(a), 14 * Math.sin(a)]);
    ellBulges.push(0);
  }
  let draftedEll = withNode(emptyDoc(), { kind: 'sketch', profile: 'loop', segments: outlineSegments(ellPts, ellBulges), plane: XY_PLANE });
  draftedEll = withNode(draftedEll, { kind: 'extrude', sketch: 0, height: 18, draft: 5 });
  const draftedEv = evaluateDoc(draftedEll);
  assert.equal(draftedEv.ok, true, 'Drafted Ellipse extrude evaluates cleanly');
  if (!draftedEv.ok) return;
  const draftedTop = findTopFace(draftedEv.bodies[0]);
  const draftedShelled = runCmd(draftedEll, 'shell', { faces: [{ body: 0, face: draftedTop }], edges: [], bodies: [] }, { t: 2 });
  assert.equal(evaluateDoc(draftedShelled).ok, true, 'Drafted Ellipse Shell succeeds cleanly on v0.3.0-beta.2');

  // 3. Macro 5,000 mm Box Shell
  const macroBox = makeBox(emptyDoc(), 5000, 3000, 2000);
  const macroEv = evaluateDoc(macroBox);
  assert.equal(macroEv.ok, true);
  if (!macroEv.ok) return;
  const macroTop = findTopFace(macroEv.bodies[0]);
  const macroShelled = runCmd(macroBox, 'shell', { faces: [{ body: 0, face: macroTop }], edges: [], bodies: [] }, { t: 100 });
  assert.equal(evaluateDoc(macroShelled).ok, true, 'Macro 5000mm Box Shell succeeds cleanly on v0.3.0-beta.2');

  // 4. Revolved open sheet -> Thicken
  let revSheet = withNode(emptyDoc(), {
    kind: 'sketch',
    profile: 'loop',
    closed: false,
    segments: [
      { kind: 'line', start: [12, 0], end: [18, 12] },
      { kind: 'line', start: [18, 12], end: [14, 24] },
    ],
    plane: XZ_PLANE,
  });
  revSheet = runCmd(revSheet, 'surface-revolve', { ...EMPTY_SEL, sketches: [0] }, { axis: 'y', angle: 360 });
  const revEv = evaluateDoc(revSheet);
  assert.equal(revEv.ok, true, 'Open revolved surface evaluates cleanly');
  if (!revEv.ok) return;
  const thickened = runCmd(revSheet, 'thicken', { faces: [], edges: [], bodies: [0] }, { t: 2 });
  assert.equal(evaluateDoc(thickened).ok, true, 'Revolved sheet Thicken succeeds cleanly on v0.3.0-beta.2');
});
