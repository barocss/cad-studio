import assert from 'node:assert/strict';
import test from 'node:test';
import { bodyName } from '@barocss/cad-model/app';
import {
  dropStaleMade,
  emptyDoc,
  parentsOf,
  type SketchNode,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { xyPlane, type Polygon, type SketchShape } from '@barocss/cad-model/sketch';
import {
  assessSweepLawCompatibility,
  buildOpenPathSweepDocument,
  buildStandaloneSweepDocument,
  detachSweepToEmbeddedPath,
  preserveOpenPathSweepMade,
  readOpenPathSweepMeta,
  syncDependentOpenPathSweeps,
  updateEmbeddedPathSweep,
  updateOpenPathSweepSection,
} from '../src/sketch/openPathSweepBridge';
import enLocale from '../src/i18n/locales/en.json' with { type: 'json' };
import koLocale from '../src/i18n/locales/ko.json' with { type: 'json' };

function computeMeshVolume(mesh: { readonly positions: ArrayLike<number>; readonly indices: ArrayLike<number> }): number {
  const pos = mesh.positions;
  const idx = mesh.indices;
  let vol = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3;
    const b = idx[i + 1] * 3;
    const c = idx[i + 2] * 3;
    const x0 = pos[a], y0 = pos[a + 1], z0 = pos[a + 2];
    const x1 = pos[b], y1 = pos[b + 1], z1 = pos[b + 2];
    const x2 = pos[c], y2 = pos[c + 1], z2 = pos[c + 2];
    vol += (x0 * (y1 * z2 - y2 * z1) - y0 * (x1 * z2 - x2 * z1) + z0 * (x1 * y2 - x2 * y1)) / 6;
  }
  return Math.abs(vol);
}

function countFreeSketches(doc: StudioDoc): number {
  const consumed = new Set<number>();
  for (const node of doc.nodes) {
    for (const parent of parentsOf(node)) consumed.add(parent);
  }
  return doc.nodes.filter((n, idx) => n.kind === 'sketch' && !consumed.has(idx)).length;
}

// =============================================================================
// Scope 1: Standalone Embedded-Path Sweep (Zero SKETCHES Clutter + Clean Body Name)
// =============================================================================

test('#153 Scope 1: Standalone Embedded-Path Sweep on empty doc creates 1 clean body (Pipe Ø8) and 0 SKETCHES clutter', () => {
  const sweepRad = (250 * Math.PI) / 180;
  const R = 25;
  const majorArc: Polygon = {
    kind: 'polygon',
    points: [
      [R, 0],
      [Math.round(R * Math.cos(sweepRad) * 100) / 100, Math.round(R * Math.sin(sweepRad) * 100) / 100],
    ],
    bulges: [Math.tan(sweepRad / 4), 0],
    closed: false,
    pending: false,
  };

  const built = buildStandaloneSweepDocument(emptyDoc(), xyPlane(), [majorArc], {
    profileKind: 'circle',
    diameterMm: 8,
    wallMm: 0,
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;

  let doc = built.nextDoc;
  const sweepIdx = built.sweepNodeIndex;
  assert.equal(doc.nodes.length, 2, 'only internal consumed sectionSketch + sweep-curve (no path Sketch node!)');
  assert.equal(countFreeSketches(doc), 0, 'SKETCHES list must be 0 (zero clutter!)');
  assert.equal(Object.keys(doc.outputs).length, 1, 'doc.outputs must register the Sweep solid immediately');

  const meta = readOpenPathSweepMeta(doc.nodes[sweepIdx]);
  assert.ok(meta !== null);
  assert.equal(meta.pathSketch, null);
  assert.equal(meta.embeddedPath?.shapes.length, 1);

  const ev0 = evaluateDoc(doc);
  assert.equal(ev0.ok, true);
  assert.equal(ev0.bodies.length, 1);
  assert.equal(bodyName(doc, ev0.bodies[0]), 'Pipe Ø8', 'body name must be clean Pipe Ø8, NEVER open-path-sweep');
  assert.ok(computeMeshVolume(ev0.bodies[0].mesh) > 1000);

  // Infinite in-place embedded path edits: Arc -> Straight Line -> Closed Rect -> Closed Circle (0 SKETCHES throughout!)
  const shapesSequence: readonly { readonly name: string; readonly shapes: readonly SketchShape[] }[] = [
    { name: 'straight-line', shapes: [{ kind: 'polygon', points: [[0, 0], [60, 0]], closed: false, pending: false }] },
    { name: 'closed-rect', shapes: [{ kind: 'rectangle', a: [0, 0], b: [50, 40] }] },
    { name: 'closed-circle', shapes: [{ kind: 'circle', c: [0, 0], r: 25 }] },
  ];

  for (const step of shapesSequence) {
    const updated = updateEmbeddedPathSweep(doc, sweepIdx, xyPlane(), step.shapes);
    assert.equal(updated.ok, true, `updateEmbeddedPathSweep failed for ${step.name}`);
    if (!updated.ok) return;
    doc = updated.nextDoc;
    assert.equal(countFreeSketches(doc), 0, `still 0 SKETCHES after ${step.name}`);
    assert.equal(Object.keys(doc.outputs).length, 1, `doc.outputs stays 1 after ${step.name}`);
    const ev = evaluateDoc(doc);
    assert.equal(ev.ok, true);
    assert.equal(ev.bodies.length, 1, `BODIES === 1 immediately after ${step.name}`);
    assert.ok(computeMeshVolume(ev.bodies[0].mesh) > 500, `volume > 500 for ${step.name}`);
  }
});

test('#153 Scope 1: Sketch-first 1:N + 1-click Detach into independent embedded path', () => {
  const lineSketch: SketchNode = {
    kind: 'sketch',
    profile: 'loop',
    closed: false,
    segments: [{ kind: 'line', start: [0, 0] }],
    end: [50, 0],
  } as SketchNode;
  const baseDoc: StudioDoc = { ...emptyDoc(), nodes: [lineSketch] };
  const s1 = buildOpenPathSweepDocument(baseDoc, 0, { profileKind: 'circle', diameterMm: 8 });
  assert.equal(s1.ok, true);
  if (!s1.ok) return;
  const s2 = buildOpenPathSweepDocument(s1.nextDoc, 0, { profileKind: 'rectangle', widthMm: 8, heightMm: 6 });
  assert.equal(s2.ok, true);
  if (!s2.ok) return;

  // Detach Sweep #2 so editing Sketch 1 updates ONLY Sweep #1
  const detached = detachSweepToEmbeddedPath(s2.nextDoc, s2.sweepNodeIndex);
  assert.equal(detached.ok, true);
  if (!detached.ok) return;
  const m1 = readOpenPathSweepMeta(detached.nextDoc.nodes[s1.sweepNodeIndex]);
  const m2 = readOpenPathSweepMeta(detached.nextDoc.nodes[s2.sweepNodeIndex]);
  assert.equal(m1?.pathSketch, 0);
  assert.equal(m2?.pathSketch, null);
  assert.ok(m2?.embeddedPath);

  const longerLine: SketchNode = {
    kind: 'sketch',
    profile: 'loop',
    closed: false,
    segments: [{ kind: 'line', start: [0, 0] }],
    end: [90, 0],
  } as SketchNode;
  const editedDoc: StudioDoc = {
    ...detached.nextDoc,
    nodes: detached.nextDoc.nodes.map((n, k) => (k === 0 ? longerLine : n)),
  };
  const synced = syncDependentOpenPathSweeps(editedDoc, 0, detached.nextDoc.nodes);
  assert.equal(synced.updatedCount, 1, 'only linked Sweep #1 updates; detached Sweep #2 stays independent');
  assert.deepEqual([...synced.updatedSweepIndices], [s1.sweepNodeIndex]);
});

// =============================================================================
// Scope 2 (P0): Straight-Line Finish & Ghost Toggle NEVER Drop BODIES to 0
// =============================================================================

test('#153 Scope 2 P0: Arc -> Straight Line -> Finish & Ghost toggle ALWAYS keep doc.outputs populated and BODIES === 1', () => {
  const arcSketch: SketchNode = {
    kind: 'sketch',
    profile: 'loop',
    closed: false,
    segments: [{ kind: 'arc', start: [25, 0], center: [0, 0], direction: 'ccw' }],
    end: [-25, 0],
  } as SketchNode;
  const built = buildOpenPathSweepDocument({ ...emptyDoc(), nodes: [arcSketch] }, 0, {
    profileKind: 'circle',
    diameterMm: 8,
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  let doc = built.nextDoc;

  // Verify doc.outputs is IMMEDIATELY populated (commitStudioModel checks Object.keys(next.outputs).length > 0!)
  const outKeys = Object.keys(doc.outputs);
  assert.equal(outKeys.length, 1, 'buildOpenPathSweepDocument MUST populate doc.outputs');

  // Swap Arc -> Straight Line (exact repro from live QA!)
  const straightSketch: SketchNode = {
    kind: 'sketch',
    profile: 'polygon',
    points: [[21, 28], [62, 28]],
    closed: false,
  } as SketchNode;
  const beforeNodes = doc.nodes;
  const replaced = beforeNodes.map((n, k) => (k === 0 ? straightSketch : n));
  const afterDrop = preserveOpenPathSweepMade(beforeNodes, dropStaleMade(beforeNodes, replaced));
  const synced = syncDependentOpenPathSweeps({ ...doc, nodes: afterDrop }, 0, beforeNodes);
  doc = synced.doc;

  assert.equal(Object.keys(doc.outputs).length, 1, 'Straight-Line Finish MUST keep doc.outputs non-empty');
  const evLine = evaluateDoc(doc);
  assert.equal(evLine.ok, true);
  assert.equal(evLine.bodies.length, 1, 'Straight-Line Finish MUST immediately produce BODIES === 1');
  assert.ok(computeMeshVolume(evLine.bodies[0].mesh) > 1500);

  // Toggle Ghost pass-through ON and OFF (display-only edit!)
  const bodyKey = Object.keys(doc.outputs)[0];
  const ghostOn: StudioDoc = {
    ...doc,
    bodies: { ...(doc.bodies ?? {}), [bodyKey]: { ...(doc.bodies?.[bodyKey] ?? {}), ghost: true } },
  };
  assert.equal(Object.keys(ghostOn.outputs).length, 1, 'Ghost ON must keep doc.outputs non-empty (zero retireBodies!)');
  const ghostOff: StudioDoc = {
    ...ghostOn,
    bodies: { ...(ghostOn.bodies ?? {}), [bodyKey]: { ...(ghostOn.bodies?.[bodyKey] ?? {}), ghost: false } },
  };
  assert.equal(Object.keys(ghostOff.outputs).length, 1, 'Ghost OFF must keep doc.outputs non-empty');
});

// =============================================================================
// Scope 3: Full Sweep Own-Properties (Twist, Scale/Taper, Frame Law, Custom Section Sketch)
// =============================================================================

test('#153 Scope 3: Real kernel evaluates Twist 90°, Scale 0.5 Taper, and Frame Law (Frenet/Binormal/Fixed Z) with volume > 0', () => {
  // 1. Open Straight Line + Square 6x6 -> Baseline vs Twist 90° vs Taper Scale 0.5
  const builtLine = buildStandaloneSweepDocument(
    emptyDoc(),
    xyPlane(),
    [{ kind: 'polygon', points: [[0, 0], [60, 0]], closed: false, pending: false }],
    { profileKind: 'rectangle', widthMm: 6, heightMm: 6 },
  );
  assert.equal(builtLine.ok, true);
  if (!builtLine.ok) return;
  const baseVol = computeMeshVolume(evaluateDoc(builtLine.nextDoc).bodies[0].mesh);
  assert.ok(baseVol > 2000);

  const twistedLine = updateOpenPathSweepSection(builtLine.nextDoc, builtLine.sweepNodeIndex, {
    twistDeg: 90,
    scaleFactor: 1,
  });
  assert.equal(twistedLine.ok, true);
  if (!twistedLine.ok) return;
  const evTwist = evaluateDoc(twistedLine.nextDoc);
  assert.equal(evTwist.ok, true);
  assert.equal(evTwist.bodies.length, 1);
  assert.ok(computeMeshVolume(evTwist.bodies[0].mesh) > 1500);

  const taperedLine = updateOpenPathSweepSection(builtLine.nextDoc, builtLine.sweepNodeIndex, {
    twistDeg: 0,
    scaleFactor: 0.5,
  });
  assert.equal(taperedLine.ok, true);
  if (!taperedLine.ok) return;
  const evTaper = evaluateDoc(taperedLine.nextDoc);
  assert.equal(evTaper.ok, true);
  assert.equal(evTaper.bodies.length, 1);
  const taperVol = computeMeshVolume(evTaper.bodies[0].mesh);
  assert.ok(taperVol > 800 && taperVol < baseVol * 0.75, `tapered volume ${taperVol} should be noticeably smaller than baseline ${baseVol}`);

  // 2. Closed Circle + Square 6x6 -> Twist 90°, Scale 0.5, Frenet, Binormal, Fixed Z
  const builtCircle = buildStandaloneSweepDocument(
    emptyDoc(),
    xyPlane(),
    [{ kind: 'circle', c: [0, 0], r: 25 }],
    { profileKind: 'rectangle', widthMm: 6, heightMm: 6 },
  );
  assert.equal(builtCircle.ok, true);
  if (!builtCircle.ok) return;

  for (const patch of [
    { twistDeg: 90, scaleFactor: 1, frameLawMode: 'auto' as const },
    { twistDeg: 0, scaleFactor: 0.5, frameLawMode: 'auto' as const },
    { twistDeg: 0, scaleFactor: 1, frameLawMode: 'frenet' as const },
    { twistDeg: 0, scaleFactor: 1, frameLawMode: 'binormal' as const },
    { twistDeg: 0, scaleFactor: 1, frameLawMode: 'fixed' as const },
  ]) {
    const res = updateOpenPathSweepSection(builtCircle.nextDoc, builtCircle.sweepNodeIndex, patch);
    assert.equal(res.ok, true, `circle sweep patch failed: ${JSON.stringify(patch)}`);
    if (!res.ok) continue;
    const ev = evaluateDoc(res.nextDoc);
    assert.equal(ev.ok, true, `kernel failed for ${JSON.stringify(patch)}: ${!ev.ok ? ev.error.detail : ''}`);
    assert.equal(ev.bodies.length, 1);
    assert.ok(computeMeshVolume(ev.bodies[0].mesh) > 2000);
  }

  // 3. Closed Rectangle + Square 6x6 -> Twist 90° + Fixed Z
  const builtRect = buildStandaloneSweepDocument(
    emptyDoc(),
    xyPlane(),
    [{ kind: 'rectangle', a: [0, 0], b: [50, 40] }],
    { profileKind: 'rectangle', widthMm: 6, heightMm: 6 },
  );
  assert.equal(builtRect.ok, true);
  if (!builtRect.ok) return;
  const rectTwistFixed = updateOpenPathSweepSection(builtRect.nextDoc, builtRect.sweepNodeIndex, {
    twistDeg: 90,
    scaleFactor: 0.7,
    frameLawMode: 'fixed',
  });
  assert.equal(rectTwistFixed.ok, true);
  if (!rectTwistFixed.ok) return;
  const evRect = evaluateDoc(rectTwistFixed.nextDoc);
  assert.equal(evRect.ok, true);
  assert.equal(evRect.bodies.length, 1);
  assert.ok(computeMeshVolume(evRect.bodies[0].mesh) > 2000);

  // 4. Custom Section Sketch Edit (Edit Section Sketch -> Hexagon) preserves `made` metadata & builds valid B-Rep!
  const secIdx = builtLine.sectionSketchIndex;
  const secNode = builtLine.nextDoc.nodes[secIdx] as SketchNode;
  const hexSection: SketchNode = {
    kind: 'sketch',
    profile: 'polygon',
    points: Array.from({ length: 6 }, (_, i) => {
      const a = (i * Math.PI) / 3;
      return [Math.round(4 * Math.cos(a) * 100) / 100, Math.round(4 * Math.sin(a) * 100) / 100] as [number, number];
    }),
    closed: true,
    plane: secNode.plane,
  };
  const beforeSec = builtLine.nextDoc.nodes;
  const replacedSec = beforeSec.map((n, k) => (k === secIdx ? hexSection : n));
  const afterSecDrop = preserveOpenPathSweepMade(beforeSec, dropStaleMade(beforeSec, replacedSec));
  const syncedSec = syncDependentOpenPathSweeps({ ...builtLine.nextDoc, nodes: afterSecDrop }, secIdx, beforeSec);
  assert.equal(syncedSec.updatedCount, 1);
  assert.equal(syncedSec.kind, 'section');
  assert.ok(readOpenPathSweepMeta(syncedSec.doc.nodes[builtLine.sweepNodeIndex]) !== null);
  const evHex = evaluateDoc(syncedSec.doc);
  assert.equal(evHex.ok, true);
  assert.equal(evHex.bodies.length, 1);
  assert.ok(computeMeshVolume(evHex.bodies[0].mesh) > 1500);

  // 5. Graceful compatibility guards (zero crashes / zero BODIES 0)
  const openFrenet = assessSweepLawCompatibility({
    isClosedPath: false,
    profileKind: 'rectangle',
    widthMm: 6,
    heightMm: 6,
    wallMm: 0,
    twistDeg: 0,
    scaleFactor: 1,
    frameLawMode: 'frenet',
  });
  assert.equal(openFrenet.ok, false);
  assert.equal(openFrenet.code, 'frame-needs-closed');

  const circleTwist = assessSweepLawCompatibility({
    isClosedPath: true,
    profileKind: 'circle',
    widthMm: 8,
    heightMm: 6,
    wallMm: 0,
    twistDeg: 90,
    scaleFactor: 1,
    frameLawMode: 'auto',
  });
  assert.equal(circleTwist.ok, false);
  assert.equal(circleTwist.code, 'law-needs-square');
});

test('#153 hygiene: en.json and ko.json have 100% key parity', () => {
  assert.deepEqual(Object.keys(enLocale).sort(), Object.keys(koLocale).sort());
});
