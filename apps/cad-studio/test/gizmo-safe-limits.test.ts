import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import { rectanglePart, type SketchNode } from '@barocss/cad-model/doc';
import { commands, DRAFT_EDIT, type Ctx } from '@barocss/cad-model/app';
import type { Active } from '../src/app/commandState';
import {
  computeSheetSafeMaxThicknessMm,
  computeShellSafeMaxThicknessMm,
  KNURL_MAX_SAFE_TEETH,
  resolveDomeMaxSafeHeightMm,
  resolveDraftMaxSafeDeg,
  resolveEdgeBlendMaxSafeMm,
  resolveExtrudeMaxSafeDraftDeg,
  resolveProactiveFieldMax,
  resolveRibMaxSafeHeightMm,
  resolveRibMaxSafeSpanMm,
  resolveShellMaxSafeThicknessMm,
  sketchProfileMinHalfSpanMm,
} from '../src/app/gizmoSafeLimits';
import { resolveStudioCommand } from '../src/app/directFaceRevolve';
import { resolveFeatureDiagnostic } from '../src/app/featureDiagnostic';
import { shouldClearIncompatibleSelectionForPrereq } from '../src/app/studioCommandLaunch';
import { translateNodeChoiceLabel } from '../src/i18n/fieldsRibbonI18n';
import { wrapMirrorCommand } from '../src/app/mcadAxisUnconstrainedCommands';
import { buildStudioCommandDoc } from '../src/app/directEditInverseBridge';
import { augmentNodeEditorFields } from '../src/ui/NodeEditor';
import { preserveBoxMade } from '../src/state/historyFeatureApply';
import { shouldShowSelectionGuidanceOverError } from '../src/app/useFeatureDiagnostic';
import { formatHeroParamValue } from '../src/ui/FeatureHeroCard';
import { resolveSelectedFeatureHero } from '../src/ui/featureHeroModel';
import { wrapHoleCommand } from '../src/app/mcadAxisUnconstrainedCommands';
import {
  localizeHandleLabel,
  normalizeShellEditHandleSpec,
  resolveClampedFilletHandleFrame,
  resolveCylinderFaceLengthHandleSpec,
  resolveDraftEditFallbackHandle,
  resolveDraftTiltGizmoSpec,
  resolveExtrudeDraftGizmoSpec,
  resolveRibWidthHandleSpec,
} from '../src/viewport/useCommandGizmos';
import { localizeExtraValidationHint, localizeExtraValidationTitle } from '../src/ui/FeatureFailureNotice';
import { HUD_STEP_LABEL_I18N } from '../src/ui/hudLabelMaps';
import { t as studioT } from '../src/i18n/studioI18n';

test('resolveExtrudeMaxSafeDraftDeg bounds inward draft proactively before walls cross', () => {
  // 20x20 rectangle (halfSpan = 10 mm) extruded to h = 22 mm -> atan(9.4 / 22) = 23.1 deg -> floor 23 deg
  const doc = { ...rectanglePart(20, 20, 8), nodes: [rectanglePart(20, 20, 8).nodes[0]] };
  const ev = evaluateDoc(doc, 1);
  const extrudeCmd = commands.find(c => c.id === 'extrude')!;
  const ctx: Ctx = {
    doc,
    bodies: ev.bodies,
    selection: { bodies: [], faces: [], edges: [], sketches: [0] },
    direct: [],
  };
  const active = {
    cmd: extrudeCmd,
    ctx,
    values: { direction: 'one-side', h: 22, draft: 10 },
    preview: 'ok',
  } as unknown as Active;

  const maxDeg = resolveExtrudeMaxSafeDraftDeg(active);
  assert.equal(maxDeg, 23);
  assert.equal(resolveProactiveFieldMax(active, 'draft', ev.bodies), 23);

  // Increasing height to 40 mm lowers max safe draft to floor(atan(9.4/40)) = 13 deg
  const taller = { ...active, values: { direction: 'one-side', h: 40, draft: 10 } } as unknown as Active;
  assert.equal(resolveExtrudeMaxSafeDraftDeg(taller), 13);
});

test('resolveShellMaxSafeThicknessMm, resolveDraftMaxSafeDeg, and resolveEdgeBlendMaxSafeMm bound 3D gizmos proactively', () => {
  const doc = rectanglePart(64, 32, 8);
  const ev = evaluateDoc(doc, 1);
  assert.equal(ev.ok, true);

  // Shell on 64x32x8 box -> 45% of minDim (8) = 3.6 mm
  const shellCmd = commands.find(c => c.id === 'shell')!;
  const shellActive = {
    cmd: shellCmd,
    ctx: { doc, bodies: ev.bodies, selection: { bodies: [0], faces: [], edges: [] }, direct: [] },
    values: { t: 1.5 },
    preview: 'ok',
  } as unknown as Active;
  assert.equal(resolveShellMaxSafeThicknessMm(shellActive, ev.bodies), 3.6);

  // Draft on 64x32x8 box along Z (pullSpan=8, minCrossHalf=16) -> capped at 44 deg
  const draftCmd = commands.find(c => c.id === 'draft')!;
  const draftActive = {
    cmd: draftCmd,
    ctx: { doc, bodies: ev.bodies, selection: { bodies: [], faces: [{ body: 0, face: 0 }], edges: [] }, direct: [] },
    values: { pull: 'z', deg: 5 },
    preview: 'ok',
  } as unknown as Active;
  assert.equal(resolveDraftMaxSafeDeg(draftActive, ev.bodies), 44);

  // Draft single top face (+Z normal, full Z thickness 8 mm) along X:
  // full body X=64 -> atan(7.68 / 64) = 6.84 -> 6 deg; with neutral X=30 (pullSpan=34) -> atan(7.68 / 34) = 12.7 -> 12 deg
  const topFaceIdx = ev.bodies[0].mesh.faces.findIndex(f => f.normal[2] > 0.99);
  const draftXFull = {
    ...draftActive,
    ctx: { doc, bodies: ev.bodies, selection: { bodies: [], faces: [{ body: 0, face: topFaceIdx }], edges: [] }, direct: [] },
    values: { pull: 'x', deg: 2, sides: 'one', neutralMode: 'body-end' },
  } as unknown as Active;
  assert.equal(resolveDraftMaxSafeDeg(draftXFull, ev.bodies), 6);

  const draftXMid = {
    ...draftXFull,
    values: { pull: 'x', deg: 2, sides: 'one', neutralMode: 'fixed', neutral: 30 },
  } as unknown as Active;
  assert.equal(resolveDraftMaxSafeDeg(draftXMid, ev.bodies), 12);

  // Fillet / Chamfer on edge 0 of 64x32x8 box -> bounded below 8 mm
  const filletCmd = commands.find(c => c.id === 'fillet')!;
  const filletActive = {
    cmd: filletCmd,
    ctx: { doc, bodies: ev.bodies, selection: { bodies: [], faces: [], edges: [{ body: 0, edge: 0 }] }, direct: [] },
    values: { radius: 2 },
    preview: 'ok',
  } as unknown as Active;
  const maxR = resolveEdgeBlendMaxSafeMm(filletActive, ev.bodies);
  assert.ok(maxR !== null && maxR > 0 && maxR <= 8, `expected positive safe fillet limit <= 8, got ${maxR}`);
  // Fillet/Chamfer should not proactively clamp slider/gizmo below kernel-valid radii via 48% heuristic.
  assert.equal(resolveProactiveFieldMax(filletActive, 'radius', ev.bodies), null);
});

test('two-sided Draft with asymmetric neutral plane computes independent safe max for deg vs deg2 (#1321)', () => {
  // 16x16x100 box, +X face, pull = 'z', neutral = 5 -> posSpan = 95 mm, negSpan = 5 mm
  const doc = rectanglePart(16, 16, 100);
  const ev = evaluateDoc(doc, 1);
  assert.equal(ev.ok, true);
  const plusXFace = ev.bodies[0].mesh.faces.findIndex(f => f.normal[0] > 0.99);
  assert.ok(plusXFace >= 0);

  const draftCmd = commands.find(c => c.id === 'draft')!;
  const active = {
    cmd: draftCmd,
    ctx: { doc, bodies: ev.bodies, selection: { bodies: [], faces: [{ body: 0, face: plusXFace }], edges: [] }, direct: [] },
    values: { pull: 'z', sides: 'two', neutralMode: 'fixed', neutral: 5, deg: 3, deg2: 35 },
    preview: 'ok',
  } as unknown as Active;

  // Long side (posSpan = 95 mm) clamps at 9 deg, while short side (negSpan = 5 mm) allows up to 44 deg (not 9 deg!).
  assert.equal(resolveProactiveFieldMax(active, 'deg', ev.bodies), 9);
  assert.equal(resolveProactiveFieldMax(active, 'deg2', ev.bodies), 44);

  // Reversed pull ('-z') swaps which span belongs to deg vs deg2.
  const revPull = { ...active, values: { ...active.values, pull: '-z' } } as unknown as Active;
  assert.equal(resolveProactiveFieldMax(revPull, 'deg', ev.bodies), 44);
  assert.equal(resolveProactiveFieldMax(revPull, 'deg2', ev.bodies), 9);
});

test('multi-region Extrude keeps 3D draft arc gizmo and tight line-arc loops bound safe draft accurately (#1321, #1308)', () => {
  const gizmoSingleRegion = resolveExtrudeDraftGizmoSpec(
    { at: [0, 0, 12], dir: [0, 0, 1] },
    { depth: 'blind', region: '0', draft: 5 },
  );
  assert.ok(gizmoSingleRegion !== null, 'single-region extrude must expose 3D draft arc gizmo');
  const gizmoMultiRegion = resolveExtrudeDraftGizmoSpec(
    { at: [0, 0, 12], dir: [0, 0, 1] },
    { depth: 'blind', region: '0,1', draft: 5 },
  );
  assert.ok(gizmoMultiRegion !== null, 'multi-region extrude must expose 3D draft arc gizmo');

  // Loop with a 1.2 mm narrow tab on a 38.1 x 20 mm profile:
  // Bbox-only estimation falsely claimed 38 deg, while the kernel collapses at >= 3 deg (height = 12 mm).
  // loopMinInwardOffsetMm computes the exact miter collapse limit (0.6 mm) -> proactiveMax = 2 deg (kernel-valid!).
  const narrowTabSketch = {
    kind: 'sketch' as const,
    plane: { origin: [0, 0, 0] as [number, number, number], normal: [0, 0, 1] as [number, number, number], xAxis: [1, 0, 0] as [number, number, number] },
    profile: 'loop' as const,
    segments: [
      { kind: 'line' as const, start: [0, 0] as [number, number], end: [38.1, 0] as [number, number] },
      { kind: 'line' as const, start: [38.1, 0] as [number, number], end: [38.1, 13.8] as [number, number] },
      { kind: 'line' as const, start: [38.1, 13.8] as [number, number], end: [20, 13.8] as [number, number] },
      { kind: 'line' as const, start: [20, 13.8] as [number, number], end: [20, 20] as [number, number] },
      { kind: 'line' as const, start: [20, 20] as [number, number], end: [18.8, 20] as [number, number] },
      { kind: 'line' as const, start: [18.8, 20] as [number, number], end: [18.8, 13.8] as [number, number] },
      { kind: 'line' as const, start: [18.8, 13.8] as [number, number], end: [0, 13.8] as [number, number] },
      { kind: 'line' as const, start: [0, 13.8] as [number, number], end: [0, 0] as [number, number] },
    ],
  };
  const halfSpan = sketchProfileMinHalfSpanMm(narrowTabSketch);
  assert.ok(halfSpan !== null && Math.abs(halfSpan - 0.6) < 1e-6, `expected exact miter limit 0.6 mm, got ${halfSpan}`);
  const extrudeCmd = commands.find(c => c.id === 'extrude')!;
  const doc = { version: 1 as const, parameters: {}, nodes: [narrowTabSketch] };
  const active = {
    cmd: extrudeCmd,
    ctx: { doc, bodies: [], selection: { bodies: [], faces: [], edges: [], sketches: [0] }, direct: [] },
    values: { direction: 'one-side', h: 12, draft: 5 },
    preview: 'error',
  } as unknown as Active;
  const maxSafe = resolveExtrudeMaxSafeDraftDeg(active);
  assert.equal(maxSafe, 2, `expected proactiveMax = 2 deg (never inflated to 28+/38 deg), got ${maxSafe}`);
  // Verify against the real kernel: maxSafe (2 deg) succeeds while 5 deg fails
  assert.equal(evaluateDoc({ version: 1, parameters: {}, nodes: [narrowTabSketch, { kind: 'extrude', sketch: 0, height: 12, draft: maxSafe! }] }).ok, true);
  assert.equal(evaluateDoc({ version: 1, parameters: {}, nodes: [narrowTabSketch, { kind: 'extrude', sketch: 0, height: 12, draft: 5 }] }).ok, false);
});

test('linear & curve pattern count proactively caps at 64 so count=500 is blocked before evaluation (#1317)', () => {
  for (const cmdId of ['linear-pattern', 'linear-feature-pattern', 'curve-body-pattern'] as const) {
    const active = {
      cmd: { id: cmdId },
      ctx: { doc: { version: 1, parameters: {}, nodes: [] }, bodies: [], selection: { bodies: [0], faces: [], edges: [], sketches: [] } },
      values: { count: 500, count2: 1 },
      preview: 'ok',
    } as unknown as Active;
    assert.equal(resolveProactiveFieldMax(active, 'count', []), 64);
    assert.equal(resolveProactiveFieldMax(active, 'count2', []), 64);
  }
});

test('DRAFT_EDIT (history re-edit) matches draft creation safe max even with empty face selection (#1330)', () => {
  const boxBody = {
    mesh: {
      bounds: { min: [0, 0, 0] as [number, number, number], max: [40, 40, 30] as [number, number, number] },
      faces: [],
      edges: [],
    },
  } as unknown as BodyResult;
  const active = {
    cmd: { id: DRAFT_EDIT },
    ctx: { selection: { bodies: [], faces: [], edges: [] } },
    values: { sides: 'two', deg: 44, deg2: 5, pull: 'z', neutralMode: 'fixed', neutral: 15 },
    preview: 'ok',
  } as unknown as Active;
  const maxDeg1 = resolveProactiveFieldMax(active, 'deg', [boxBody]);
  const maxDeg2 = resolveProactiveFieldMax(active, 'deg2', [boxBody]);
  assert.ok(maxDeg1 !== null && maxDeg1 >= 1 && maxDeg1 <= 44, `expected deg safe max in [1, 44], got ${maxDeg1}`);
  assert.ok(maxDeg2 !== null && maxDeg2 >= 1 && maxDeg2 <= 44, `expected deg2 safe max in [1, 44], got ${maxDeg2}`);
  assert.equal(resolveDraftMaxSafeDeg(active, [boxBody], 'deg'), maxDeg1);
});

test('#1314 & #1330: shell re-edit handle points inward, handle labels localize in KO, and DRAFT_EDIT synthesizes 3D tilt gizmo', () => {
  const boxBody = {
    mesh: {
      bounds: { min: [0, 0, 0] as [number, number, number], max: [64, 32, 8] as [number, number, number] },
      faces: [],
      edges: [],
    },
  } as unknown as BodyResult;

  // Shell history edit handle from inner floor (+Z) flips to inward (-Z) from top face
  const normalizedShell = normalizeShellEditHandleSpec(
    { key: 't', at: [32, 16, 2.1], dir: [0, 0, 1], min: 0.1, step: 0.5 },
    boxBody,
    2.1,
  );
  assert.deepEqual(normalizedShell.dir, [0, 0, -1]);
  assert.ok(Math.abs(normalizedShell.at[2] - (8 - 2.1)) < 1e-6, `expected top inset z=${8 - 2.1}, got ${normalizedShell.at[2]}`);

  // Handle labels translate cleanly in KO
  assert.equal(localizeHandleLabel('Radius', 'ko'), '반지름');
  assert.equal(localizeHandleLabel('Distance', 'ko'), '거리');
  assert.equal(localizeHandleLabel('Wall', 'ko'), '벽');
  assert.equal(localizeHandleLabel('Radius', 'en'), 'Radius');

  // DRAFT_EDIT fallback handle restores 3D tilt gizmo spec
  const fallback = resolveDraftEditFallbackHandle(
    { cmd: { id: DRAFT_EDIT }, ctx: { selection: { bodies: [], faces: [], edges: [] } }, values: { sides: 'two', deg: 44, deg2: 5, pull: 'z', neutral: 4 } },
    [boxBody],
  );
  assert.ok(fallback, 'expected fallback face handle for DRAFT_EDIT');
  const tiltSpec = resolveDraftTiltGizmoSpec(fallback, { deg: 44, pull: 'z' });
  assert.ok(tiltSpec, 'expected valid rotational arc gizmo spec for DRAFT_EDIT');
  assert.equal(tiltSpec.min, -44);
  assert.equal(tiltSpec.max, 44);
});

test('#1355: Extrude two-sided uses total height h+h2 for max draft and preserves Two-sided mode on History re-edit', () => {
  const sketch: SketchNode = {
    kind: 'sketch',
    profile: 'rectangle',
    min: [0, 0],
    max: [60, 40],
    id: 'n0',
  };
  const doc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [sketch],
    outputs: {},
    nextId: 1,
  } as const;
  const extrudeCmd = commands.find(c => c.id === 'extrude')!;
  const ctx = {
    doc,
    bodies: [],
    selection: { bodies: [], faces: [], edges: [], sketches: [0] },
  };
  const values = { direction: 'two-sided', h: 18.8, h2: 4, from: 0, draft: 85, op: 'new' };
  const active = { cmd: extrudeCmd, ctx, values, preview: 'error' } as unknown as Active;

  // Total height is 18.8 + 4 = 22.8 mm, halfSpan = 20 mm => atan(20 * 0.94 / 22.8) = 39.5° => 39° (NOT 44°!)
  const maxDraft = resolveExtrudeMaxSafeDraftDeg(active);
  assert.ok(maxDraft !== null && maxDraft <= 40, `expected two-sided max draft <= 40°, got ${maxDraft}`);

  // Build doc via buildStudioCommandDoc and verify Two-sided metadata is stamped and preserved
  const built = buildStudioCommandDoc(
    { cmd: extrudeCmd, ctx, values: { ...values, draft: 10 } } as unknown as Active,
  );
  const extNode = built.doc.nodes[1];
  assert.ok(extNode && extNode.kind === 'extrude');
  assert.equal(extNode.made?.command, 'extrude');
  assert.equal(extNode.made?.values?.direction, 'two-sided');
  assert.equal(extNode.made?.values?.h, 18.8);
  assert.equal(extNode.made?.values?.h2, 4);

  // preserveBoxMade keeps two-sided extrude metadata when dropStaleMade strips it
  const stripped = built.doc.nodes.map(n => (n.kind === 'extrude' ? (({ made: _m, ...rest }) => rest)(n) : n));
  const preserved = preserveBoxMade(built.doc.nodes, stripped);
  assert.equal((preserved[1] as Extract<typeof extNode, { kind: 'extrude' }>).made?.values?.direction, 'two-sided');

  // augmentNodeEditorFields restores Direction + Distance 1 + Distance 2 (instead of single Distance + Start offset)
  const fields = augmentNodeEditorFields(
    [
      { kind: 'number', key: 'h', label: 'Distance', unit: 'mm', get: () => 22.8, set: ns => [...ns] },
      { kind: 'number', key: 'from', label: 'Start offset', unit: 'mm', get: () => -4, set: ns => [...ns] },
    ],
    built.doc.nodes,
    1,
    null,
  );
  assert.deepEqual(fields.map(f => f.key), ['direction', 'h1', 'h2']);
  const h1Field = fields.find(f => f.key === 'h1' && f.kind === 'number');
  const h2Field = fields.find(f => f.key === 'h2' && f.kind === 'number');
  assert.ok(h1Field && h1Field.kind === 'number' && Math.abs(h1Field.get(built.doc.nodes) - 18.8) < 1e-6);
  assert.ok(h2Field && h2Field.kind === 'number' && Math.abs(h2Field.get(built.doc.nodes) - 4) < 1e-6);
});

test('#1355: Shell safe max accounts for open top face (18.0 mm on 60x40x25 box) while keeping closed-box 45% bound', () => {
  const bounds = { min: [0, 0, 0] as [number, number, number], max: [60, 40, 25] as [number, number, number] };
  assert.equal(computeShellSafeMaxThicknessMm(bounds), 11.2);
  assert.equal(computeShellSafeMaxThicknessMm(bounds, [[0, 0, 1]]), 18);
  assert.equal(computeShellSafeMaxThicknessMm(bounds, [[0, 0, 1], [0, 0, -1]]), 18);
});

test('#1355: Counterbore Hole refuses depth exceeding body thickness, Revolve 400° suppresses selectionGuidance, Scale 0.001 keeps precision', () => {
  const boxDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [60, 40], id: 'n0' },
      { kind: 'extrude', sketch: 0, height: 25, id: 'n1' },
    ],
    outputs: { b1: { node: 1, side: 'solid' } },
    nextId: 2,
  } as const;
  const ev = evaluateDoc(boxDoc);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const topFaceIdx = ev.bodies[0]!.mesh.faces.findIndex(f => f.normal[2] > 0.9);
  assert.ok(topFaceIdx >= 0);
  const baseHole = commands.find(c => c.id === 'hole')!;
  const wrappedHole = wrapHoleCommand(baseHole);
  const holeCtx = {
    doc: boxDoc,
    bodies: ev.bodies,
    selection: { bodies: [], faces: [{ body: 0, face: topFaceIdx }], edges: [] },
  };
  assert.throws(
    () => wrappedHole.build!(holeCtx, { type: 'counterbore', tend: 'through', d: 8, cd: 14, ch: 30, a: 30, b: 20, pat: 'one' }),
    /exceeds the body thickness/i,
  );

  assert.equal(
    shouldShowSelectionGuidanceOverError({
      selectionGuidance: { badge: 'pick profile', hint: 'Select profile' },
      commandId: 'revolve',
      values: { deg: 400 },
    }),
    false,
  );

  assert.equal(formatHeroParamValue(0.001), '0.001');
  assert.equal(formatHeroParamValue(0.0005), '0.0005');
  const scaleDoc = {
    ...boxDoc,
    nodes: [
      ...boxDoc.nodes,
      { kind: 'scale', parent: { node: 1, side: 'solid' }, factor: 0.001, id: 'n2' },
    ],
    outputs: { b2: { node: 2, side: 'solid' } },
    nextId: 3,
  };
  const evScale = evaluateDoc(scaleDoc as never);
  assert.equal(evScale.ok, true);
  if (!evScale.ok) return;
  const hero = resolveSelectedFeatureHero({
    doc: scaleDoc as never,
    bodies: evScale.bodies,
    selection: { bodies: [0], faces: [], edges: [] },
    editNode: null,
  });
  assert.ok(hero);
  assert.equal(hero!.params[0]?.value, 0.001);
  assert.equal(formatHeroParamValue(hero!.params[0]!.value), '0.001');
});

test('#1370: Rib exposes timeline re-edit fields + safe bounds, and Mirror Separate bodies emits a parametric mirror node with KO label', () => {
  const ribDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [64, 44], id: 'n0' },
      { kind: 'extrude', sketch: 0, height: 8, id: 'n1' },
      { kind: 'rib', parent: { node: 1, side: 'solid' }, min: [22, 20, 7], max: [42, 24, 13], id: 'n2' },
    ],
    outputs: { b1: { node: 2, side: 'solid' } },
    nextId: 3,
  } as const;
  const ev = evaluateDoc(ribDoc as never);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;

  // Rib re-edit exposes length, width, height, x, y, flip
  const ribFields = augmentNodeEditorFields([], ribDoc.nodes as never, 2, null);
  assert.deepEqual(ribFields.map(f => f.key), ['length', 'width', 'height', 'x', 'y', 'flip']);
  const widthField = ribFields.find(f => f.key === 'width' && f.kind === 'number');
  assert.ok(widthField && widthField.kind === 'number');
  assert.equal(widthField.get(ribDoc.nodes as never), 4);
  const updatedNodes = widthField.set(ribDoc.nodes as never, 6);
  const updatedRib = updatedNodes[2];
  assert.ok(updatedRib && updatedRib.kind === 'rib');
  assert.equal(Number(updatedRib.max[1]) - Number(updatedRib.min[1]), 6);

  // Rib safe width/length bounds reject 100 mm on a 64x44 mm body
  const ribCmd = resolveStudioCommand(commands.find(c => c.id === 'rib')!);
  const ribActive = {
    cmd: ribCmd,
    ctx: { doc: ribDoc, bodies: ev.bodies, selection: { bodies: [0], faces: [], edges: [] } },
    values: { length: 20, width: 100, height: 5, x: 32, y: 22 },
    preview: 'ok',
  } as unknown as Active;
  const maxWidth = resolveRibMaxSafeSpanMm(ribActive, ev.bodies, 'y');
  const maxLen = resolveRibMaxSafeSpanMm(ribActive, ev.bodies, 'x');
  assert.equal(maxWidth, 44);
  assert.equal(maxLen, 64);

  // Mirror Separate bodies creates a terminal parametric mirror node (not translate) with made.command === 'mirror'
  const mirrorCmd = wrapMirrorCommand(commands.find(c => c.id === 'mirror')!);
  const mirrored = mirrorCmd.build!(
    { doc: ribDoc as never, bodies: ev.bodies, selection: { bodies: [0], faces: [], edges: [] } },
    { plane: 'yz', at: 64, result: 'separate' },
  );
  const lastNode = mirrored.nodes[mirrored.nodes.length - 1];
  assert.ok(lastNode && lastNode.kind === 'mirror', `expected terminal mirror node, got ${lastNode?.kind}`);
  assert.equal((lastNode as { made?: { command?: string } }).made?.command, 'mirror');
  assert.equal((lastNode as { made?: { values?: { result?: string } } }).made?.values?.result, 'separate');
  const mirrorFields = augmentNodeEditorFields([], mirrored.nodes, mirrored.nodes.length - 1, null);
  assert.deepEqual(mirrorFields.map(f => f.key), ['plane', 'at']);

  // KO translation for Reflected body only
  assert.equal(translateNodeChoiceLabel('ko', 'Reflected body only'), '대칭 바디만 유지');
});

test('#1371: Dome clears stale body selection on face prereq, bounds extreme height (500mm), and Knurl enforces safe teeth cap', () => {
  // Stale selected body is cleared when a face-pick command (like Dome) awaits face selection
  assert.equal(
    shouldClearIncompatibleSelectionForPrereq({ bodies: [0], faces: [], edges: [] }, 'face'),
    true,
  );
  assert.equal(
    shouldClearIncompatibleSelectionForPrereq({ bodies: [0], faces: [], edges: [] }, 'edge'),
    true,
  );

  // Ø16 x 24 mm cylinder top face -> Dome safe max height is 5 * 16 = 80 mm (blocks 500 mm distortion)
  const cylDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 8, id: 'n0' },
      { kind: 'extrude', sketch: 0, height: 24, id: 'n1' },
    ],
    outputs: { b1: { node: 1, side: 'solid' } },
    nextId: 2,
  } as const;
  const ev = evaluateDoc(cylDoc as never);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const topFaceIdx = ev.bodies[0]!.mesh.faces.findIndex(f => f.normal[2] > 0.9);
  assert.ok(topFaceIdx >= 0);
  const domeCmd = commands.find(c => c.id === 'face-dome')!;
  const domeActive = {
    cmd: domeCmd,
    ctx: { doc: cylDoc, bodies: ev.bodies, selection: { bodies: [], faces: [{ body: 0, face: topFaceIdx }], edges: [] } },
    values: { height: 500, shape: 'elliptical', direction: 'convex', inset: 0, style: 'continuous' },
    preview: 'ok',
  } as unknown as Active;
  const maxDomeH = resolveDomeMaxSafeHeightMm(domeActive, ev.bodies);
  assert.ok(maxDomeH !== null && maxDomeH <= 80.5 && maxDomeH >= 79, `expected ~80 mm dome height cap, got ${maxDomeH}`);

  // Knurl proactive max teeth cap
  const knurlCmd = commands.find(c => c.id === 'face-knurl')!;
  const knurlActive = {
    cmd: knurlCmd,
    ctx: { doc: cylDoc, bodies: ev.bodies, selection: { bodies: [], faces: [], edges: [] } },
    values: { count: 500 },
    preview: 'ok',
  } as unknown as Active;
  assert.equal(resolveProactiveFieldMax(knurlActive, 'count', ev.bodies), KNURL_MAX_SAFE_TEETH);
});

test('#1372: Thicken computes curvature-safe max thickness, provides safeRepair, clamps gizmo handle, and hides internal bN IDs', () => {
  const sheetBody = {
    key: 'b13',
    ref: { node: 1, side: 'sheet' },
    topology: { kind: 'sheet', bodyCount: 1, openShells: 1, boundaryEdges: 2 },
    mesh: {
      bounds: { min: [-4, -4, 0], max: [4, 4, 20] },
      faces: [
        { index: 0, name: 'n1.side', kind: 'curved', radius: 4, area: 502.65, centroid: [4, 0, 10], normal: [1, 0, 0] },
      ],
      edges: [],
      positions: new Float32Array(0),
      normals: new Float32Array(0),
      indices: new Uint32Array(0),
      faceOfVertex: new Int32Array(0),
      edgeLines: new Float32Array(0),
      edgeOfSegment: new Int32Array(0),
    },
  } as unknown as BodyResult;

  // R = 4 mm cylinder sheet -> safe max = floor(4 * 0.92 * 10) / 10 = 3.6 mm
  assert.equal(computeSheetSafeMaxThicknessMm(sheetBody, 'normal'), 3.6);

  // Diagnostic resolves family 'thicken' with 1-click safeRepair (3.6 mm)
  const diag = resolveFeatureDiagnostic({
    error: {
      title: 'The wall thickness folds across a tight curve',
      hint: '',
      detail: 'b13 thickness 50 mm folds across a tight curve',
      code: 'SELF_INTERSECTION',
    },
    bodies: [sheetBody],
    commandId: 'thicken',
    values: { t: 50, side: 'normal' },
  });
  assert.equal(diag.family, 'thicken');
  assert.ok(diag.safeRepair, 'expected 1-click safeRepair for thicken refusal');
  assert.equal(diag.safeRepair!.fieldKey, 't');
  assert.equal(diag.safeRepair!.value, 3.6);

  // Wrapped Thicken command clamps visual gizmo handle offset to 3.6 mm when t = 50 mm
  const thickenCmd = resolveStudioCommand(commands.find(c => c.id === 'thicken')!);
  const sheetDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 4, id: 'n0' },
      { kind: 'surface-extrude', sketch: 0, distance: 20, id: 'n1' },
    ],
    outputs: { b13: { node: 1, side: 'sheet' } },
    nextId: 2,
  } as const;
  const thickenCtx = {
    doc: sheetDoc as never,
    bodies: [sheetBody],
    selection: { bodies: [0], faces: [], edges: [] },
  } as unknown as Ctx;
  const handles = thickenCmd.handles!(thickenCtx, { t: 50, side: 'normal' });
  assert.equal(handles.length, 1);
  // Centroid is [4, 0, 10], normal is [1, 0, 0], clamped offset is 3.6 -> x = 7.6 (NOT 54!)
  assert.ok(Math.abs(handles[0]!.at[0] - 7.6) < 1e-6, `expected clamped handle x=7.6, got ${handles[0]!.at[0]}`);
  const steps = thickenCmd.steps!(thickenCtx, { t: 2, side: 'normal' });
  assert.ok(!/\bb13\b/.test(steps[0]?.text ?? ''), `expected user-facing sheet name instead of b13, got ${steps[0]?.text}`);
});

test('Thread and Knurl length gizmo anchors on selected cylinder rim/generatrix instead of base block corner (#1378)', () => {
  // Combined body: 64x32x8 base block at Z=[0,8] + Ø16 shaft centered at (12, 6), Z=[8, 28]
  const radius = 8;
  const cx = 12;
  const cy = 6;
  const z0 = 8;
  const z1 = 28;
  const segs = 12;
  const positions: number[] = [];
  const normals: number[] = [];
  const faceOfVertex: number[] = [];
  // Face 0: dummy base block corner vertices at (-32, -16, 0)
  for (let k = 0; k < 4; k++) {
    positions.push(-32, -16, 0);
    normals.push(0, 0, -1);
    faceOfVertex.push(0);
  }
  // Face 1: Ø16 cylinder shaft at (cx, cy), Z in [8, 28]
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const nx = Math.cos(a);
    const ny = Math.sin(a);
    positions.push(cx + nx * radius, cy + ny * radius, z0);
    normals.push(nx, ny, 0);
    faceOfVertex.push(1);
    positions.push(cx + nx * radius, cy + ny * radius, z1);
    normals.push(nx, ny, 0);
    faceOfVertex.push(1);
  }
  const body = {
    key: 'b0',
    ref: { node: 0, side: 'solid' },
    topology: { kind: 'solid', bodyCount: 1, openShells: 0 },
    mesh: {
      bounds: { min: [-32, -16, 0], max: [32, 16, 28] },
      faces: [
        { index: 0, name: 'n0.bottom', kind: 'plane', area: 2048, centroid: [0, 0, 0], normal: [0, 0, -1] },
        { index: 1, name: 'n1.side', kind: 'curved', radius, area: 2 * Math.PI * radius * (z1 - z0), centroid: [cx, cy, 18], normal: [1, 0, 0] },
      ],
      edges: [],
      positions: new Float32Array(positions),
      normals: new Float32Array(normals),
      indices: new Uint32Array(0),
      faceOfVertex: new Int32Array(faceOfVertex),
      edgeLines: new Float32Array(0),
      edgeOfSegment: new Int32Array(0),
    },
  } as unknown as BodyResult;

  for (const cmdId of ['face-thread', 'face-knurl'] as const) {
    const spec = resolveCylinderFaceLengthHandleSpec(
      {
        cmd: { id: cmdId },
        ctx: { selection: { bodies: [], edges: [], faces: [{ body: 0, face: 1 }] } },
        values: { len: 0, end: '+', startOffset: cmdId === 'face-knurl' ? 1 : 0 },
      },
      [body],
    );
    assert.ok(spec, `expected cylinder length handle for ${cmdId}`);
    // Radial distance from cylinder axis (cx, cy) must match radius = 8 mm (NOT base block corner -32, -16)
    const radialDist = Math.hypot(spec!.at[0] - cx, spec!.at[1] - cy);
    assert.ok(Math.abs(radialDist - radius) < 0.2, `expected radial distance ~8 mm for ${cmdId}, got ${radialDist}`);
    // Z must sit at the + start rim (28 for thread, 27 for knurl with 1 mm startOffset), pointing -Z along shaft
    const expectedZ = cmdId === 'face-knurl' ? 27 : 28;
    assert.ok(Math.abs(spec!.at[2] - expectedZ) < 0.2, `expected start rim Z=${expectedZ} for ${cmdId}, got ${spec!.at[2]}`);
    assert.ok(spec!.dir[2] < -0.99, `expected -Z inward drag dir for ${cmdId}, got ${spec!.dir}`);
  }
});

test('Rib height Safe Limit blocks 200 mm on 64x32x8 mm block and clamps visual gizmo handles (#1378)', () => {
  const doc = rectanglePart(64, 32, 8);
  const ev = evaluateDoc(doc, 0);
  assert.ok(ev.ok && ev.bodies.length === 1);
  const ribCmd = resolveStudioCommand(commands.find(c => c.id === 'rib')!);
  const topFaceIdx = ev.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.99);
  assert.ok(topFaceIdx >= 0);
  const ctx: Ctx = {
    doc,
    bodies: ev.bodies,
    selection: { bodies: [], edges: [], faces: [{ body: 0, face: topFaceIdx }] },
  };
  const active = {
    cmd: ribCmd,
    ctx,
    values: { length: 20, width: 2, height: 200, x: 0, y: 0, flip: 'no' },
    preview: 'ok',
  } as unknown as Active;

  const maxH = resolveRibMaxSafeHeightMm(active, ev.bodies);
  assert.equal(maxH, 64, '64x32x8 block should bound rib height to 64 mm');
  assert.equal(resolveProactiveFieldMax(active, 'height', ev.bodies), 64);

  // Visual handles must clamp height to <= 64 mm so gizmo never flies behind ViewCube
  const handles = ribCmd.handles!(ctx, active.values);
  const heightHandle = handles.find(h => h.key === 'height');
  assert.ok(heightHandle, 'expected height handle');
  assert.ok(heightHandle!.at[2] <= 8 + 64 + 1e-6, `height handle Z must be clamped <= 72, got ${heightHandle!.at[2]}`);

  const widthHandle = resolveRibWidthHandleSpec(active, ev.bodies, handles);
  assert.ok(widthHandle, 'expected width handle');
  assert.ok(widthHandle!.at[2] <= 8 + 32 + 1e-6, `width handle Z must be clamped <= 40, got ${widthHandle!.at[2]}`);
});

test('Fillet clamped gizmo handle frame and Korean diagnostics/STEP labels (#1380)', () => {
  // Fillet 50 mm rejected with clamped preview 8 mm -> shifts back along -dir by 42 mm
  const shifted = resolveClampedFilletHandleFrame(
    { at: [50, 0, 10], dir: [1, 0, 0] },
    50,
    8,
  );
  assert.ok(Math.abs(shifted.at[0] - 8) < 1e-6, `expected clamped fillet handle X=8, got ${shifted.at[0]}`);
  assert.equal(shifted.at[1], 0);
  assert.equal(shifted.at[2], 10);

  // Korean localization for Dome, Thicken, Rib Attachment, and STEP profile keys
  assert.equal(HUD_STEP_LABEL_I18N.Attachment, 'hud.field.attachment');
  assert.equal(translateNodeChoiceLabel('ko', 'Concave'), '오목');
  assert.equal(
    localizeExtraValidationTitle('Dome height must be a positive length.', 'ko'),
    '돔 높이는 0보다 큰 양수 길이여야 합니다.',
  );
  assert.equal(
    localizeExtraValidationTitle('Every width, depth, height and radius needs a positive value.', 'ko'),
    '모든 폭, 깊이, 높이 및 반지름은 0보다 큰 양수여야 합니다.',
  );
  assert.equal(
    localizeExtraValidationHint('The wall thickness folds across a tight curve', 'ko'),
    '벽 두께가 곡면 곡률 반경을 초과해 자체 교차합니다',
  );
  assert.ok(studioT('ko', 'export.desc.step').includes('AP214/AP242'));
  assert.ok(studioT('ko', 'stepExport.profile.ap242Mixed').includes('STEP AP242'));
});
