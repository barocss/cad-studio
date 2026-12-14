import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { commands, type Ctx, type Selection } from '@barocss/cad-model/app';
import { emptyDoc, starterDoc, withNode } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { xyPlane } from '@barocss/cad-model/sketch';
import type { Active } from '../src/app/commandState';
import {
  resolveActiveProfilePick,
  retargetActiveProfileSelection,
  shouldKeepProfilesVisibleForActiveCommand,
} from '../src/app/commandFirstProfile';
import { isCombineCommandId, swapCombineTargetAndTool } from '../src/app/combineCommand';
import { resolveStudioCommand } from '../src/app/directFaceRevolve';
import { launchStudioCommand } from '../src/app/studioCommandLaunch';
import {
  ORIGIN_DATUM_PLANES,
  prepareSketchLaunch,
  shouldOfferSketchPlanePicker,
} from '../src/sketch/sketchLaunch';
import {
  computeSegment3DReadout,
  computeTriadOverlay2D,
  describeLinkedSweepProfileBadge,
  parseTypedLength3D,
  reduceSkeletonTypedLengthKey,
  resolveTypedLengthTarget3D,
} from '../src/skeleton/skeletonDrawHud';
import { build3DSkeletonSweepDocument, findSweepsUsingSkeleton } from '../src/skeleton/skeletonCurveBridge';

const EMPTY_SEL: Selection = { bodies: [], faces: [], edges: [], sketches: [] };

function makeTwoBodyCtx(): Ctx {
  let doc = starterDoc();
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [15, 5], max: [45, 25], plane: xyPlane(0) });
  doc = withNode(doc, { kind: 'extrude', sketch: doc.nodes.length - 1, height: 25 });
  const ev = evaluateDoc(doc, 0);
  assert.ok(ev.ok && ev.bodies.length >= 2, 'two-body test doc must evaluate to >= 2 bodies');
  return { doc, bodies: ev.bodies, selection: EMPTY_SEL };
}

test('Overhaul #5: profile-based commands keep 2D sketch profiles visible & live-retarget on click', () => {
  for (const id of [
    'extrude',
    'thin-extrude',
    'surface-extrude',
    'revolve',
    'surface-revolve',
    'loft',
    'surface-loft',
    'sweep',
    'sweep-curve',
    'surface-sweep',
    'pipe',
  ]) {
    assert.equal(shouldKeepProfilesVisibleForActiveCommand(id), true, `${id} must keep profiles visible`);
  }
  for (const id of ['fillet', 'chamfer', 'shell', 'difference', 'union', null, undefined]) {
    assert.equal(shouldKeepProfilesVisibleForActiveCommand(id), false, `${String(id)} should not keep profiles visible`);
  }

  // Verify App.tsx wires shouldKeepProfilesVisibleForActiveCommand and useViewportPicking guards rejected picks (#335)
  const appSrc = readFileSync(resolve(import.meta.dirname, '../src/App.tsx'), 'utf8');
  assert.match(appSrc, /shouldKeepProfilesVisibleForActiveCommand\(active\.cmd\.id\)/);
  const pickingSrc = readFileSync(resolve(import.meta.dirname, '../src/viewport/useViewportPicking.ts'), 'utf8');
  assert.match(pickingSrc, /resolveActiveProfilePick\(activeNow, computeNext\)/);
  assert.match(pickingSrc, /if \(resolution\.kind === 'reject'\) return;/);

  // Build doc with 2 finished sketches and retarget an active Extrude HUD from sketch 0 to sketch 1
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 20], plane: xyPlane(0) });
  doc = withNode(doc, { kind: 'sketch', profile: 'circle', center: [50, 0], radius: 10, plane: xyPlane(0) });
  const ev = evaluateDoc(doc, 0);
  assert.ok(ev.ok);

  const extrudeCmd = commands.find(c => c.id === 'extrude')!;
  const initialCtx: Ctx = { doc, bodies: ev.bodies, selection: { ...EMPTY_SEL, sketches: [0] } };
  const active: Active = {
    cmd: extrudeCmd,
    ctx: initialCtx,
    values: { ...(extrudeCmd.defaults?.(initialCtx) ?? {}), h: 42 },
    preview: 'ok',
  };

  const retargeted = retargetActiveProfileSelection(active, { ...EMPTY_SEL, sketches: [1] });
  assert.ok(retargeted, 'clicking sketch #1 while Extrude HUD is active must retarget cleanly');
  assert.deepEqual(retargeted.ctx.selection.sketches, [1]);
  assert.equal(retargeted.values.h, 42, 'user-edited extrusion height must be preserved across profile swap');
  assert.equal(retargeted.preview, 'busy');

  // #335 Fix 1: sweep-curve keeps profiles visible and retargets cleanly when a valid path+profile exist
  const baseSweepCmd = commands.find(c => c.id === 'sweep-curve')!;
  assert.ok(baseSweepCmd, 'sweep-curve command must exist');
  const sweepCmd = {
    ...baseSweepCmd,
    available: (c: Ctx) => (c.selection.sketches?.length === 1 && (c.direct?.length ?? 0) === 1
      ? { ok: true as const }
      : { ok: false as const, reason: 'Pick one closed profile and one path.' }),
    defaults: () => ({}),
  };
  const sweepBaseDoc = withNode(
    withNode(emptyDoc(), { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 5, plane: xyPlane(0) }),
    { kind: 'sketch', profile: 'circle', center: [30, 0], radius: 6, plane: xyPlane(0) },
  );
  const sweepEv = evaluateDoc(sweepBaseDoc, 0);
  assert.ok(sweepEv.ok);
  const sweepCtx: Ctx = { doc: sweepBaseDoc, bodies: sweepEv.bodies, selection: { ...EMPTY_SEL, sketches: [0] }, direct: ['path-1'] };
  const sweepActive: Active = {
    cmd: sweepCmd,
    ctx: sweepCtx,
    values: {},
    preview: 'ok',
  };
  const sweepRetarget = resolveActiveProfilePick(sweepActive, () => ({ ...EMPTY_SEL, sketches: [1] }));
  assert.equal(sweepRetarget.kind, 'retarget', 'sweep-curve must retarget to another closed profile + path');
  if (sweepRetarget.kind === 'retarget') {
    assert.deepEqual(sweepRetarget.selection.sketches, [1]);
    assert.deepEqual(sweepRetarget.active.ctx.selection.sketches, [1]);
  }
  const sweepReject = resolveActiveProfilePick(sweepActive, () => ({ ...EMPTY_SEL, sketches: [0, 1] }));
  assert.equal(sweepReject.kind, 'reject', 'sweep-curve must reject multi-profile pick without diverging selection');

  // #335 Fix 2: incompatible pick while a profile-visible command (e.g. Loft) is active MUST return 'reject'
  // instead of falling through to mutate viewport selection out of sync with active.ctx.selection
  const loftDoc = withNode(
    withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 20], plane: xyPlane(0) }),
    { kind: 'sketch', profile: 'circle', center: [10, 10], radius: 8, plane: xyPlane(25) },
  );
  const loftEv = evaluateDoc(loftDoc, 0);
  assert.ok(loftEv.ok);
  const loftCmd = commands.find(c => c.id === 'loft')!;
  const loftCtx: Ctx = { doc: loftDoc, bodies: loftEv.bodies, selection: { ...EMPTY_SEL, sketches: [0, 1] } };
  assert.equal(loftCmd.available(loftCtx).ok, true);
  const loftActive: Active = {
    cmd: loftCmd,
    ctx: loftCtx,
    values: { ...(loftCmd.defaults?.(loftCtx) ?? {}) },
    preview: 'ok',
  };
  // Clicking a single profile (non-additive) leaves only 1 sketch -> loft.available fails -> must reject cleanly
  const loftReject = resolveActiveProfilePick(loftActive, () => ({ ...EMPTY_SEL, sketches: [0] }));
  assert.equal(loftReject.kind, 'reject', 'incompatible single-profile pick while Loft is active must reject instead of diverging selection');
  assert.deepEqual(loftActive.ctx.selection.sketches, [0, 1], 'active Loft selection must remain untouched');

  // With no active command, profile click resolves to normal selection
  const normalPick = resolveActiveProfilePick(null, () => ({ ...EMPTY_SEL, sketches: [1] }));
  assert.equal(normalPick.kind, 'select');
});

test('Overhaul #5: Combine HUD supports Command-First launch, operation switching, viewport pick & Target/Tool swap', () => {
  const ctx = makeTwoBodyCtx();
  for (const id of ['union', 'difference', 'intersect'] as const) {
    assert.equal(isCombineCommandId(id), true);
    const base = commands.find(c => c.id === id)!;
    const wrapped = resolveStudioCommand(base);

    // Command-first (0 bodies pre-selected) still opens HUD cleanly when 2+ bodies exist
    assert.equal(wrapped.available(ctx).ok, true, `${id} should open command-first when 2+ bodies exist`);
    const defaults = wrapped.defaults!(ctx);
    assert.equal(defaults.op, id);
    assert.equal(defaults.target, '0');
    assert.equal(defaults.tool, '1');

    // Swap Target <-> Tool atomically
    const swapped = swapCombineTargetAndTool(defaults);
    assert.equal(swapped.target, '1');
    assert.equal(swapped.tool, '0');

    // Viewport click on current target swaps Target/Tool cleanly
    const pickedSwap = wrapped.onPick!(ctx, defaults, { face: { body: 0, face: 0 }, edge: null, vertex: null, additive: false });
    assert.ok(pickedSwap && !('error' in pickedSwap));
    assert.equal(pickedSwap.target, '1');
    assert.equal(pickedSwap.tool, '0');

    // Build produces exact swapped difference node (parent = body 1, tool = body 0)
    const builtDoc = wrapped.build!(ctx, { ...swapped, op: 'difference' });
    const lastNode = builtDoc.nodes.at(-1);
    assert.equal(lastNode?.kind, 'difference');
    if (lastNode?.kind === 'difference') {
      assert.equal(lastNode.parent.node, ctx.bodies[1].ref!.node);
      assert.equal(lastNode.tool.node, ctx.bodies[0].ref!.node);
    }

    // Same target & tool is refused cleanly
    assert.throws(() => wrapped.build!(ctx, { op: id, target: '0', tool: '0' }), /two different bodies/i);
  }
});

test('Overhaul #6: New Sketch offers XY/XZ/YZ datum plane picker when nothing is pre-selected & skips picker when a face/plane is selected', () => {
  assert.deepEqual(
    ORIGIN_DATUM_PLANES.map(p => [p.id, p.shortcut]),
    [['xy', '1'], ['xz', '2'], ['yz', '3']],
  );

  const doc = starterDoc();
  const ev = evaluateDoc(doc, 0);
  assert.ok(ev.ok);
  const emptyCtx: Ctx = { doc, bodies: ev.bodies, selection: EMPTY_SEL };

  // Nothing selected -> offer picker
  assert.equal(shouldOfferSketchPlanePicker({ command: 'sketch', ctx: emptyCtx, hasPlacedSelection: false }), true);

  // Pre-selected planar face -> skip picker (0 extra clicks)
  const faceCtx: Ctx = { doc, bodies: ev.bodies, selection: { ...EMPTY_SEL, faces: [{ body: 0, face: 0 }] } };
  assert.equal(shouldOfferSketchPlanePicker({ command: 'sketch', ctx: faceCtx, hasPlacedSelection: false }), false);

  // Active construction plane -> skip picker
  assert.equal(
    shouldOfferSketchPlanePicker({ command: 'sketch', ctx: emptyCtx, hasPlacedSelection: false, constructionPlaneRef: 2 }),
    false,
  );

  // launchStudioCommand routes to entry.pickSketchPlane when provided and nothing is selected
  let pickerOpened = 0;
  let launchedDirectly = 0;
  const sketchCmd = commands.find(c => c.id === 'sketch')!;
  const ok = launchStudioCommand(sketchCmd, undefined, {
    model: {
      doc,
      evaluated: doc,
      ctx: emptyCtx,
      selection: EMPTY_SEL,
      bodies: ev.bodies,
      unavailable: false,
      fresh: true,
      busy: false,
      nativeVertexReady: true,
      hasPlacedSelection: false,
    },
    owner: {
      begin: () => 1,
      canChangeDocument: () => true,
      canUseEarlierCut: () => true,
      cutIntent: () => null,
      canStartLinkedInset: () => true,
    },
    view: {
      closePalette: () => {},
      closeWorkspaceDrafts: () => {},
      notice: () => {},
      clearInputNotice: () => {},
    },
    entry: {
      derived: () => { throw new Error('unused'); },
      switchHeldCage: () => false,
      sketch: () => { launchedDirectly++; },
      pickSketchPlane: () => { pickerOpened++; },
      sketch3D: () => {},
      steps: () => {},
      cut: () => {},
      interference: () => {},
      cage: () => {},
      measureReady: () => false,
      measure: () => {},
      immediate: () => {},
      feature: () => { throw new Error('unused'); },
      select: () => {},
      activate: () => {},
    },
  });
  assert.equal(ok, true);
  assert.equal(pickerOpened, 1);
  assert.equal(launchedDirectly, 0);

  // Choosing XY / XZ / YZ via prepareSketchLaunch sets exact orthogonal plane & anchor kind
  const xy = prepareSketchLaunch({ command: 'sketch', doc, ctx: emptyCtx, hasPlacedSelection: false, datumPlane: 'xy' });
  const xz = prepareSketchLaunch({ command: 'sketch', doc, ctx: emptyCtx, hasPlacedSelection: false, datumPlane: 'xz' });
  const yz = prepareSketchLaunch({ command: 'sketch', doc, ctx: emptyCtx, hasPlacedSelection: false, datumPlane: 'yz' });
  assert.ok(xy.ok && xz.ok && yz.ok);
  assert.equal(xy.sketch.anchor?.kind, 'xy');
  assert.deepEqual(xy.sketch.plane.normal, [0, 0, 1]);
  assert.equal(xz.sketch.anchor?.kind, 'xz');
  assert.deepEqual(xz.sketch.plane.normal, [0, -1, 0]);
  assert.equal(yz.sketch.anchor?.kind, 'yz');
  assert.deepEqual(yz.sketch.plane.normal, [1, 0, 0]);
});

test('Overhaul #7: 3D Path live L/ΔXYZ readout, IME-safe inline length typing, RGB triad & linked-Pipe CTA', () => {
  // 1. Live L + ΔX/ΔY/ΔZ readout formatting
  const readout = computeSegment3DReadout({
    from: [10, 0, 0],
    to: [40, 40, 0],
    plane: 'xy',
    axis: null,
  });
  assert.ok(Math.abs(readout.lengthMm - 50) < 1e-9);
  assert.equal(readout.dx, 30);
  assert.equal(readout.dy, 40);
  assert.equal(readout.dz, 0);
  assert.match(readout.label, /L 50\.0 mm/);
  assert.match(readout.label, /Δ\(30\.0, 40\.0, 0\.0\)/);
  assert.match(readout.label, /XY/);

  // 2. IME-safe inline numeric length typing ('1', '2', '0', '.', '5', Enter)
  assert.equal(reduceSkeletonTypedLengthKey('', { key: '1', isComposing: true }).handled, false);
  let draft = '';
  for (const key of ['1', '2', '0', '.', '5']) {
    const r = reduceSkeletonTypedLengthKey(draft, { key });
    assert.equal(r.handled, true);
    draft = r.next;
  }
  assert.equal(draft, '120.5');
  assert.equal(parseTypedLength3D(draft), 120.5);
  const enterRes = reduceSkeletonTypedLengthKey(draft, { key: 'Enter' });
  assert.equal(enterRes.handled, true);
  assert.equal(enterRes.commit, true);
  const escRes = reduceSkeletonTypedLengthKey(draft, { key: 'Escape' });
  assert.equal(escRes.handled, true);
  assert.equal(escRes.next, '');

  // 3. Exact 3D endpoint along cursor direction and along locked axis
  const targetFree = resolveTypedLengthTarget3D({
    from: [0, 0, 0],
    cursor: [3, 4, 0],
    lengthMm: 100,
    plane: 'xy',
    axis: null,
  });
  assert.deepEqual(targetFree, [60, 80, 0]);

  const targetAxisZ = resolveTypedLengthTarget3D({
    from: [10, 20, 5],
    cursor: [10, 20, -50],
    lengthMm: 25,
    plane: 'xz',
    axis: 'z',
  });
  assert.deepEqual(targetAxisZ, [10, 20, -20]);

  // 4. RGB Axis Triad + 3 clickable plane flaps projection
  const isoProject = (p: readonly [number, number, number]) => [
    400 + p[0] * 10 - p[1] * 7,
    300 - p[2] * 10 + p[1] * 4,
  ];
  const triad = computeTriadOverlay2D([0, 0, 0], isoProject, 'xz');
  assert.ok(triad);
  assert.equal(triad.arms.length, 3);
  assert.deepEqual(triad.arms.map(a => a.axis), ['x', 'y', 'z']);
  assert.equal(triad.flaps.length, 3);
  assert.equal(triad.flaps.find(f => f.plane === 'xz')?.active, true);
  assert.equal(triad.flaps.find(f => f.plane === 'xy')?.active, false);

  // 5. Linked Pipe/Sweep detection + context-aware badge for Update Pipe CTA
  const baseDoc = withNode(emptyDoc(), {
    kind: 'skeleton',
    points: [[0, 0, 0], [40, 0, 0], [40, 40, 0]],
    segments: [[0, 1], [1, 2]],
  });
  const built = build3DSkeletonSweepDocument(baseDoc, 0, {
    profileKind: 'circle',
    diameterMm: 12,
    wallMm: 0,
  });
  assert.equal(built.ok, true);
  if (built.ok) {
    const linked = findSweepsUsingSkeleton(built.nextDoc, 0);
    assert.equal(linked.length, 1);
    assert.equal(describeLinkedSweepProfileBadge(linked), 'Ø12');
  }
});
