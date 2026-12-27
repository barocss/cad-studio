import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import { emptyDoc, rectanglePart, withNode, type SketchNode } from '@barocss/cad-model/doc';
import { commands, DRAFT_EDIT, type Ctx } from '@barocss/cad-model/app';
import type { Active } from '../src/app/commandState';
import { prepareStudioFeatureCommand } from '../src/app/useStudioCommandEntry';
import {
  computeDisplayMeshSignedVolume,
  computeSheetSafeMaxThicknessMm,
  computeShellSafeMaxThicknessMm,
  EXTEND_SURFACE_MAX_SAFE_MM,
  KNURL_MAX_SAFE_TEETH,
  resolveDirectMoveEdgeSafeLimit,
  resolveDomeMaxSafeHeightMm,
  resolveDomeUiMaxSafeHeightMm,
  resolveDraftMaxSafeDeg,
  resolveEdgeBlendMaxSafeMm,
  resolveExtrudeMaxSafeDraftDeg,
  resolvePlasticFaceBoundViolation,
  resolveProactiveFieldMax,
  resolveRibMaxSafeHeightMm,
  resolveRibMaxSafeSpanMm,
  resolveSheetHemMaxSafeLengthMm,
  resolveSheetLoftedFlangeMaxSafeThicknessMm,
  resolveShellMaxSafeThicknessMm,
  resolveSplitBedMaxSafePinLengthMm,
  sketchProfileMinHalfSpanMm,
} from '../src/app/gizmoSafeLimits';
import { commandNumberRule, featureNumberBounds, featureNumberInvalid, featureNumberRange, historyNumberRule } from '../src/app/featureNumberInput';
import { sanitizeSurfaceErrorMessage } from '../src/surface/surfaceUiAndErrors';
import { resolveStudioCommand } from '../src/app/directFaceRevolve';
import { resolveFeatureDiagnostic } from '../src/app/featureDiagnostic';
import { shouldClearIncompatibleSelectionForPrereq } from '../src/app/studioCommandLaunch';
import { translateHudFieldLabel, translateNodeChoiceLabel } from '../src/i18n/fieldsRibbonI18n';
import { coilHistoryEditCommand, isParametricCoilNode } from '../src/app/coilHistoryEdit';
import {
  buildHistoryEditTransformGizmo,
  resolveIdleEditCommand,
  withExtendSurfaceEditHandles,
  withLipGrooveEditHandles,
  withMountingBossEditHandles,
  withOffsetPlaneEditHandles,
  withSheetCornerReliefEditCommand,
  withSheetFlangeEditHandles,
  withSheetHemEditHandles,
  withSheetJogEditHandles,
  withSheetLoftedFlangeEditHandles,
  withSnapFitEditHandles,
  withSurfaceEmbossEditHandles,
  withSurfaceExtrudeEditHandles,
  withSurfaceRevolveEditHandles,
  withSurfaceSweepEditHandles,
  withVentEditHandles,
} from '../src/viewport/gizmos/historyEditGizmo';
import {
  resolveSurfaceSweepGizmoSpecs,
  resolveSurfaceSweepGizmoSpecsFromNode,
} from '../src/viewport/gizmos/sweepLoftPatternGizmo';
import { sanitizeSelectionForBodies } from '../src/app/tabSwitchSafety';
import { isSplitSketchInfinitelyExtended, listSplitSurfaceOptions } from '../src/app/splitToolPicker';
import { extractStraightSketchEdges3D, resolveActiveProfilePick } from '../src/app/commandFirstProfile';
import { shouldRouteBrowserStepClickToSketchPick } from '../src/app/useBrowserActions';
import { classifyCommandPrereq } from '../src/app/commandPrereq';
import { evaluateHudDomainGuards } from '../src/ui/hudDomainGuards';
import { commandApplyReadiness } from '../src/state/commandApply';
import { describeHistoryAction } from '../src/state/studioHistoryControls';
import { editCommand } from '@barocss/cad-model/app';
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
  assert.equal(localizeHandleLabel('Wall', 'ko'), '벽 두께');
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

test('#1389: Coil stays parametric across commit & repeated re-edits with all 6 params, 3D gizmos, and KO i18n', () => {
  const coilCmd = commands.find(c => c.id === 'coil');
  assert.ok(coilCmd?.build && coilCmd.handles && coilCmd.fields, 'coil command must exist');
  const baseDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [],
    outputs: {},
    nextId: 0,
  } as const;
  const ctx = {
    doc: baseDoc,
    bodies: [],
    selection: { bodies: [], edges: [], faces: [] },
  } as unknown as Ctx;
  const initialValues = {
    section: 'circular',
    d: 24,
    revs: 3,
    h: 36,
    s: 4,
    taper: 0,
    hand: 'right',
    x: 0,
    y: 0,
    z: 0,
  };

  // 1. Commit via buildStudioCommandDoc stamps parametric `made.command === 'coil'`
  const built = buildStudioCommandDoc({ cmd: coilCmd, ctx, values: initialValues } as unknown as Active);
  assert.equal(built.doc.nodes.length, 2);
  const coilNode = built.doc.nodes[1];
  assert.ok(isParametricCoilNode(coilNode), 'committed coil sweep-curve must carry parametric made metadata');
  assert.equal(coilNode.made?.values?.d, 24);
  assert.equal(coilNode.made?.values?.revs, 3);
  assert.equal(coilNode.made?.values?.h, 36);
  assert.equal(coilNode.made?.values?.s, 4);
  assert.equal(coilNode.made?.values?.taper, 0);
  assert.equal(coilNode.made?.values?.hand, 'right');

  // 2. Re-edit command restores all coil fields, defaults, and 3D gizmo handles (puck + d + h)
  const editCmd = coilHistoryEditCommand(1, built.doc.nodes);
  assert.ok(editCmd?.build && editCmd.handles && editCmd.fields, 'coilHistoryEditCommand must be available');
  assert.equal(editCmd.id, 'edit');
  const editDefaults = editCmd.defaults!(ctx);
  assert.equal(editDefaults.d, 24);
  assert.equal(editDefaults.revs, 3);
  assert.equal(editDefaults.h, 36);
  assert.equal(editDefaults.taper, 0);
  assert.equal(editDefaults.hand, 'right');

  const fieldKeys = editCmd.fields(ctx, editDefaults).map(f => f.key);
  for (const key of ['section', 'd', 'revs', 'h', 's', 'taper', 'hand']) {
    assert.ok(fieldKeys.includes(key), `expected coil re-edit field '${key}'`);
  }
  const handles = editCmd.handles(ctx, editDefaults);
  assert.equal(handles.length, 3, 'coil re-edit must restore center puck + diameter arrow + height arrow');
  assert.ok(handles.some(h => h.key === 'd'), 'expected diameter gizmo handle');
  assert.ok(handles.some(h => h.key === 'h'), 'expected height gizmo handle');
  assert.ok(handles.some(h => Boolean(h.pair)), 'expected center XY puck handle');

  // 3. Apply Edit #1 -> preserves parametric coil metadata for Edit #2 & Undo/Redo labeling
  const editedValues = { ...editDefaults, d: 30, revs: 4, h: 48, taper: 5, hand: 'left' };
  const afterEdit1 = editCmd.build({ ...ctx, doc: built.doc }, editedValues);
  assert.equal(afterEdit1.nodes.length, 2);
  assert.ok(isParametricCoilNode(afterEdit1.nodes[1]), 'coil must remain parametric after Edit #1');
  assert.equal((afterEdit1.nodes[1] as { made?: { values?: Record<string, unknown> } }).made?.values?.d, 30);
  assert.equal((afterEdit1.nodes[1] as { made?: { values?: Record<string, unknown> } }).made?.values?.hand, 'left');

  const actionLabelKo = describeHistoryAction(built.doc, afterEdit1, 'ko');
  assert.match(actionLabelKo, /코일/, `expected KO undo/redo label to mention 코일, got '${actionLabelKo}'`);

  // 4. preserveBoxMade keeps coil metadata if dropStaleMade strips it
  const stripped = afterEdit1.nodes.map(n => (n.kind === 'sweep-curve' ? (({ made: _m, ...rest }) => rest)(n as never) : n));
  const preserved = preserveBoxMade(afterEdit1.nodes, stripped);
  assert.ok(isParametricCoilNode(preserved[1]), 'preserveBoxMade must preserve parametric coil metadata');

  // 5. Korean translations for Coil parameters & Smooth Screw
  assert.equal(translateHudFieldLabel('ko', 'Coil diameter'), '코일 지름');
  assert.equal(translateHudFieldLabel('ko', 'Revolutions'), '회전수');
  assert.equal(translateHudFieldLabel('ko', 'Section size'), '단면 크기');
  assert.equal(translateHudFieldLabel('ko', 'Taper angle'), '테이퍼 각도');
  assert.equal(translateHudFieldLabel('ko', 'Handedness'), '감김 방향');
  assert.equal(translateNodeChoiceLabel('ko', 'Right-hand'), '오른나사');
  assert.equal(translateNodeChoiceLabel('ko', 'Left-hand'), '왼나사');
  assert.equal(studioT('ko', 'cmd.smoothScrew'), '매끈한 나사');
});

test('#1390: Surface Emboss blocks depth=0 & excessive 1000mm depth, caps slider max, and restores re-edit 3D gizmos', () => {
  const plateDoc = rectanglePart(64, 32, 8);
  const ev = evaluateDoc(plateDoc);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const topFaceIdx = ev.bodies[0]!.mesh.faces.findIndex(f => f.normal[2] > 0.9);
  assert.ok(topFaceIdx >= 0);

  const embossCmd = commands.find(c => c.id === 'surface-emboss')!;
  const ctx: Ctx = {
    doc: plateDoc,
    bodies: ev.bodies,
    selection: { bodies: [], edges: [], faces: [{ body: 0, face: topFaceIdx }] },
  };
  const baseValues = { ...embossCmd.defaults!(ctx), mode: 'deboss', depth: 5 };
  const scope = {
    commandDoc: plateDoc,
    modelCurrent: true,
    bearingRootCurrent: true,
    canChangeDocument: () => true,
  };

  // 1. depth = 0 must be blocked with Korean/English positive depth error & blocked apply readiness
  const zeroActive = { cmd: embossCmd, ctx, values: { ...baseValues, depth: 0 }, preview: 'ok' } as unknown as Active;
  const zeroGuardKo = evaluateHudDomainGuards(zeroActive, 'ko');
  assert.equal(zeroGuardKo.domainBlocked, true);
  assert.match(zeroGuardKo.domainErrorSummary ?? '', /0보다 큰 깊이/);
  assert.equal(commandApplyReadiness(zeroActive, scope).kind, 'blocked');

  // 2. deboss depth = 1000 mm on 8 mm thick plate must be blocked and slider max capped to 7.2 mm (never 2500!)
  const deboss1000Active = { cmd: embossCmd, ctx, values: { ...baseValues, mode: 'deboss', depth: 1000 }, preview: 'ok' } as unknown as Active;
  const debossMax = resolveProactiveFieldMax(deboss1000Active, 'depth', ev.bodies);
  assert.equal(debossMax, 7.2, 'deboss slider/safe max on 8 mm plate must be 7.2 mm');
  const debossGuardKo = evaluateHudDomainGuards(deboss1000Active, 'ko');
  assert.equal(debossGuardKo.domainBlocked, true);
  assert.match(debossGuardKo.domainErrorSummary ?? '', /8 mm/);
  assert.equal(commandApplyReadiness(deboss1000Active, scope).kind, 'blocked');

  // 3. emboss depth = 1000 mm must be blocked by safe cap (<= 200 mm)
  const emboss1000Active = { cmd: embossCmd, ctx, values: { ...baseValues, mode: 'emboss', depth: 1000 }, preview: 'ok' } as unknown as Active;
  const embossMax = resolveProactiveFieldMax(emboss1000Active, 'depth', ev.bodies);
  assert.ok(embossMax !== null && embossMax <= 200, `emboss safe max must be <= 200 mm, got ${embossMax}`);
  assert.equal(evaluateHudDomainGuards(emboss1000Active, 'ko').domainBlocked, true);
  assert.equal(commandApplyReadiness(emboss1000Active, scope).kind, 'blocked');

  // 4. Valid deboss depth = 5 mm on 8 mm plate passes
  const validActive = { cmd: embossCmd, ctx, values: { ...baseValues, mode: 'deboss', depth: 5 }, preview: 'ok' } as unknown as Active;
  assert.equal(evaluateHudDomainGuards(validActive, 'ko').domainBlocked, false);
  assert.equal(commandApplyReadiness(validActive, scope).kind, 'ready');

  // 5. Timeline re-edit of surface-emboss mounts depth arrow + text origin puck handles
  const embossNode = {
    kind: 'surface-emboss' as const,
    parent: { node: 1, side: 'solid' as const },
    faces: [ev.bodies[0]!.mesh.faces[topFaceIdx]!.name],
    text: { text: 'BAROCSS', font: '', size: 6, at: [10, 10] as [number, number], tolerance: 0.05 },
    mode: 'deboss' as const,
    depth: 5,
    projection: 'along-direction' as const,
  };
  const docWithEmboss = { ...plateDoc, nodes: [...plateDoc.nodes, embossNode] };
  const rawEdit = editCommand(2, docWithEmboss.nodes, docWithEmboss);
  assert.ok(rawEdit, 'surface-emboss editCommand must exist');
  const wrappedEdit = withSurfaceEmbossEditHandles(rawEdit!, 2, docWithEmboss.nodes);
  const editHandles = wrappedEdit.handles!({ ...ctx, doc: docWithEmboss }, { mode: 'deboss', depth: 5, textX: 10, textY: 10 });
  const depthHandle = editHandles.find(h => h.key === 'depth');
  assert.ok(depthHandle, 'surface-emboss re-edit must expose depth arrow gizmo');
  assert.equal(depthHandle!.dir[2], -1, 'deboss arrow on +Z top face must point inward (-Z)');
  assert.ok(depthHandle!.flipOnZero, 'depth handle must preserve flipOnZero for emboss/deboss');
  assert.ok(editHandles.some(h => h.key === 'textX' && h.pair?.key === 'textY'), 'text-sourced emboss re-edit must expose XY puck');
});

test('#1397 & #1405: Hem safe length limit, Flange 1..179° range, Extend Surface max limit, Corner Relief shape, and re-edit 3D gizmos', () => {
  // 1. Flange angle number rules match 1..179° in both create and history re-edit
  assert.deepEqual(commandNumberRule('sheet-flange', 'angle'), { rangeMin: 1, rangeMax: 179, unit: 'deg' });
  const sheetNodes = [
    { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [80, 50], id: 'n0' },
    { kind: 'sheet-base', sketch: 0, thickness: 1.5, bendRadius: 1.5, kFactor: 0.5, id: 'n1' },
    { kind: 'sheet-flange', parent: { node: 1, side: 'solid' }, edges: ['n1.side0|n1.top'], length: 20, angle: 90, id: 'n2' },
    { kind: 'sheet-hem', parent: { node: 2, side: 'solid' }, edges: ['n2.tip|n2.outer'], hemType: 'closed', length: 8, id: 'n3' },
    { kind: 'sheet-corner-relief', parent: { node: 1, side: 'solid' }, edges: ['n1.side0|n1.side1'], shape: 'square', size: 3, id: 'n4' },
  ] as const;
  assert.deepEqual(historyNumberRule(sheetNodes as never, 2, 'angle'), { rangeMin: 1, rangeMax: 179, unit: 'deg' });

  // 2. Flange ±180° is immediately blocked by domain guard (no stuck 'evaluating')
  const flangeCmd = commands.find(c => c.id === 'sheet-flange')!;
  const flange180Active = {
    cmd: flangeCmd,
    ctx: { doc: { nodes: sheetNodes }, bodies: [], selection: { bodies: [], faces: [], edges: [] } },
    values: { length: 20, angle: 180 },
    preview: 'ok',
  } as unknown as Active;
  const flangeGuard = evaluateHudDomainGuards(flange180Active, 'ko');
  assert.equal(flangeGuard.domainBlocked, true);
  assert.match(flangeGuard.domainErrorSummary ?? '', /1°~179°/);
  assert.equal(resolveProactiveFieldMax(flange180Active, 'angle', []), 179);

  // 3. Hem 100 mm on a 20 mm flange is blocked by safe max limit (~16.2 mm)
  const dummySheetBody = {
    key: 'b2',
    ref: { node: 2, side: 'solid' },
    sheet: { thickness: 1.5, bendRadius: 1.5, kFactor: 0.5 },
    mesh: {
      bounds: { min: [0, 0, 0], max: [80, 50, 20] },
      faces: [],
      edges: [],
      positions: new Float32Array(0),
      normals: new Float32Array(0),
      indices: new Uint32Array(0),
      faceOfVertex: new Int32Array(0),
      edgeLines: new Float32Array(0),
      edgeOfSegment: new Int32Array(0),
    },
  } as unknown as BodyResult;
  const hemCmd = commands.find(c => c.id === 'sheet-hem')!;
  const hem100Active = {
    cmd: hemCmd,
    ctx: { doc: { nodes: sheetNodes }, bodies: [dummySheetBody], selection: { bodies: [], faces: [], edges: [] } },
    values: { hemType: 'closed', length: 100 },
    preview: 'ok',
  } as unknown as Active;
  const maxHem = resolveSheetHemMaxSafeLengthMm(hem100Active, [dummySheetBody]);
  assert.ok(maxHem !== null && maxHem < 20 && maxHem >= 10, `expected safe hem max < 20 mm, got ${maxHem}`);
  const hemGuard = evaluateHudDomainGuards(hem100Active, 'ko');
  assert.equal(hemGuard.domainBlocked, true);
  assert.match(hemGuard.domainErrorSummary ?? '', /자기교차|안전 한계/);

  // 4. Extend Surface 100000 mm is blocked with distinct upper-limit Korean error (not 'positive dimension')
  const extendCmd = commands.find(c => c.id === 'extend-surface')!;
  const extendHugeActive = {
    cmd: extendCmd,
    ctx: { doc: { nodes: [] }, bodies: [], selection: { bodies: [], faces: [], edges: [] } },
    values: { distance: 100000 },
    preview: 'ok',
  } as unknown as Active;
  assert.equal(resolveProactiveFieldMax(extendHugeActive, 'distance', []), EXTEND_SURFACE_MAX_SAFE_MM);
  const extendGuard = evaluateHudDomainGuards(extendHugeActive, 'ko');
  assert.equal(extendGuard.domainBlocked, true);
  assert.match(extendGuard.domainErrorSummary ?? '', /안전 상한/);
  assert.match(
    sanitizeSurfaceErrorMessage('Extend surface distance (100000 mm) exceeds the safe upper limit (5000 mm).', 'ko'),
    /안전 상한/,
  );

  // 5. Re-edit 3D gizmos & Corner Relief Shape field
  const baseEditStub = {
    id: 'edit',
    label: 'Edit',
    icon: 'edit',
    group: 'modify' as const,
    available: () => ({ ok: true as const }),
    defaults: () => ({ size: 3, length: 20, angle: 90, distance: 15 }),
    fields: () => [{ key: 'size', label: 'Size', kind: 'mm' as const }],
    build: (c: Ctx) => c.doc,
  };
  const stubCtx = { doc: { nodes: sheetNodes }, bodies: [dummySheetBody], selection: { bodies: [], faces: [], edges: [] } } as unknown as Ctx;

  const flangeEdit = withSheetFlangeEditHandles(baseEditStub, 2, sheetNodes as never);
  const flangeHandles = flangeEdit.handles!(stubCtx, { length: 20, angle: 90 });
  assert.ok(flangeHandles.some(h => h.key === 'length'), 'flange re-edit must mount length gizmo');
  assert.ok(flangeHandles.some(h => h.key === 'angle'), 'flange re-edit must mount angle gizmo');

  const hemEdit = withSheetHemEditHandles(baseEditStub, 3, sheetNodes as never);
  const hemHandles = hemEdit.handles!(stubCtx, { hemType: 'closed', length: 8 });
  assert.ok(hemHandles.some(h => h.key === 'length'), 'hem re-edit must mount length gizmo');

  const reliefEdit = withSheetCornerReliefEditCommand(baseEditStub, 4, sheetNodes as never);
  const reliefFields = reliefEdit.fields!(stubCtx, { shape: 'square', size: 3 });
  assert.ok(reliefFields.some(f => f.key === 'shape'), 'corner relief re-edit must include Shape selector');
  const reliefHandles = reliefEdit.handles!(stubCtx, { shape: 'square', size: 3 });
  assert.ok(reliefHandles.some(h => h.key === 'size'), 'corner relief re-edit must mount size gizmo');

  const extendNodes = [
    { kind: 'extend-surface', parent: { node: 0, side: 'sheet' }, edges: [], distance: 15 },
  ] as const;
  const extendEdit = withExtendSurfaceEditHandles(baseEditStub, 0, extendNodes as never);
  const extendHandles = extendEdit.handles!(stubCtx, { distance: 15 });
  assert.ok(extendHandles.some(h => h.key === 'distance'), 'extend-surface re-edit must mount distance gizmo');
});

test('#1393: Offset Plane, Surface Extrude, Mounting Boss, and Snap-Fit re-edit restore 3D gizmos and UV fields', async () => {
  const plateDoc = rectanglePart(40, 40, 20);
  const ev = await evaluateDoc(plateDoc);
  const topFace = ev.bodies[0]!.mesh.faces.find(f => f.kind === 'plane' && f.normal[2] > 0.9)!;
  assert.ok(topFace, 'expected top planar face on 40x40x20 box');

  // 1. Offset plane re-edit exposes normal drag handle
  const docPlane = {
    ...plateDoc,
    nodes: [
      ...plateDoc.nodes,
      { kind: 'offset-plane' as const, source: { kind: 'datum' as const, plane: 'xy' as const }, offset: 29.6 },
    ],
  };
  const rawPlaneEdit = editCommand(2, docPlane.nodes, docPlane);
  assert.ok(rawPlaneEdit, 'offset-plane editCommand must exist');
  const wrappedPlane = withOffsetPlaneEditHandles(rawPlaneEdit!, 2, docPlane.nodes);
  const planeHandles = wrappedPlane.handles!({ doc: docPlane, bodies: ev.bodies, selection: { faces: [], edges: [], bodies: [] } } as unknown as Ctx, { offset: 29.6, flip: 'forward' });
  assert.equal(planeHandles.length, 1);
  assert.equal(planeHandles[0]!.key, 'offset');
  assert.equal(planeHandles[0]!.dir[2], 1);

  // 2. Surface extrude re-edit exposes distance handle
  const openLineSketch = {
    kind: 'sketch' as const,
    profile: 'loop' as const,
    segments: [{ kind: 'line' as const, start: [10, 20] as [number, number], end: [30, 20] as [number, number] }],
  };
  const docSurf = {
    ...plateDoc,
    nodes: [
      ...plateDoc.nodes,
      openLineSketch,
      { kind: 'surface-extrude' as const, sketch: 2, distance: 30 },
    ],
  };
  const rawSurfEdit = editCommand(3, docSurf.nodes, docSurf);
  assert.ok(rawSurfEdit, 'surface-extrude editCommand must exist');
  const wrappedSurf = withSurfaceExtrudeEditHandles(rawSurfEdit!, 3, docSurf.nodes);
  const surfHandles = wrappedSurf.handles!({ doc: docSurf, bodies: ev.bodies, selection: { faces: [], edges: [], bodies: [] } } as unknown as Ctx, { distance: 30, direction: 'one', flip: 'normal' });
  assert.ok(surfHandles.some(h => h.key === 'distance'), 'surface-extrude re-edit must expose distance arrow');

  // 3. Mounting boss re-edit exposes height, outerDiameter, and UV puck handles + NodeEditor UV fields
  const bossNode = {
    kind: 'mounting-boss' as const,
    parent: { node: 1, side: 'solid' as const },
    face: topFace.name,
    center: [20, 20] as [number, number],
    outerDiameter: 10,
    height: 19.2,
    ribCount: 4,
  };
  const docBoss = { ...plateDoc, nodes: [...plateDoc.nodes, bossNode] };
  const rawBossEdit = editCommand(2, docBoss.nodes, docBoss);
  assert.ok(rawBossEdit, 'mounting-boss editCommand must exist');
  const wrappedBoss = withMountingBossEditHandles(rawBossEdit!, 2, docBoss.nodes);
  const bossHandles = wrappedBoss.handles!({ doc: docBoss, bodies: ev.bodies, selection: { faces: [], edges: [], bodies: [] } } as unknown as Ctx, { x: 20, y: 20, height: 19.2, outerDiameter: 10 });
  assert.ok(bossHandles.some(h => h.key === 'height'), 'mounting-boss re-edit must expose height arrow');
  assert.ok(bossHandles.some(h => h.key === 'outerDiameter'), 'mounting-boss re-edit must expose outerDiameter arrow');
  assert.ok(bossHandles.some(h => h.key === 'x' && h.pair?.key === 'y'), 'mounting-boss re-edit must expose UV puck');

  // 4. Snap-fit re-edit exposes beamLength + UV puck handles AND Position U/V fields in NodeEditor
  const snapNode = {
    kind: 'snap-fit' as const,
    parent: { node: 1, side: 'solid' as const },
    face: topFace.name,
    position: [15, 18] as [number, number],
    direction: 0,
    baseThickness: 1.4,
    tipThickness: 0.8,
    beamLength: 15.8,
    width: 8,
    hookUndercut: 1.2,
    entryAngle: 30,
    retentionAngle: 85,
  };
  const docSnap = { ...plateDoc, nodes: [...plateDoc.nodes, snapNode] };
  const rawSnapEdit = editCommand(2, docSnap.nodes, docSnap);
  assert.ok(rawSnapEdit, 'snap-fit editCommand must exist');
  const wrappedSnap = withSnapFitEditHandles(rawSnapEdit!, 2, docSnap.nodes);
  const snapHandles = wrappedSnap.handles!({ doc: docSnap, bodies: ev.bodies, selection: { faces: [], edges: [], bodies: [] } } as unknown as Ctx, { x: 15, y: 18, beamLength: 15.8 });
  assert.ok(snapHandles.some(h => h.key === 'beamLength'), 'snap-fit re-edit must expose beamLength arrow');
  assert.ok(snapHandles.some(h => h.key === 'x' && h.pair?.key === 'y'), 'snap-fit re-edit must expose UV puck');
  const augmentedSnapFields = augmentNodeEditorFields([], docSnap.nodes, 2, undefined);
  assert.ok(augmentedSnapFields.some(f => f.key === 'x' && f.label === 'Position U'), 'NodeEditor must expose Position U for snap-fit');
  assert.ok(augmentedSnapFields.some(f => f.key === 'y' && f.label === 'Position V'), 'NodeEditor must expose Position V for snap-fit');
});

test('#1394: Knurl 999T guard + depth range parity, Torus r==R guard, Boss oversize warning, and Frame tree sketch pick', async () => {
  // 1. Knurl count=999 blocked with valid value repair=64, integer hint, and unified depth bounds [0.15, 3]
  const countRule = commandNumberRule('face-knurl', 'count');
  assert.ok(countRule, 'face-knurl count rule must exist');
  assert.equal(featureNumberInvalid(999, countRule!), true);
  assert.equal(featureNumberInvalid(24, countRule!), false);
  assert.equal(featureNumberRange(countRule!, 'ko'), '8~64 사이의 정수');
  const depthRuleCreate = commandNumberRule('face-knurl', 'depth');
  const depthRuleHistory = historyNumberRule([{ kind: 'face-knurl' } as never], 0, 'depth');
  assert.deepEqual(featureNumberBounds(depthRuleCreate), { min: 0.15, max: 3 });
  assert.deepEqual(featureNumberBounds(depthRuleHistory), { min: 0.15, max: 3 });

  const knurlActive = {
    cmd: { id: 'face-knurl' },
    ctx: { doc: rectanglePart(20, 20, 20), bodies: [], selection: { faces: [], edges: [], bodies: [] } },
    values: { pattern: 'diamond', count: 999, depth: 0.6, helixAngle: 30 },
  } as unknown as Active;
  const knurlGuard = evaluateHudDomainGuards(knurlActive, 'ko');
  assert.equal(knurlGuard.domainBlocked, true);
  assert.equal(knurlGuard.knurlOutOfRange?.fieldKey, 'count');
  assert.equal(knurlGuard.knurlOutOfRange?.clamped, 64);

  // 2. Torus r == R (20 == 20) immediately blocked in Korean without worker delay
  const torusEqActive = {
    cmd: { id: 'torus' },
    ctx: { doc: rectanglePart(20, 20, 20), bodies: [], selection: { faces: [], edges: [], bodies: [] } },
    values: { R: 20, r: 20 },
  } as unknown as Active;
  const torusGuard = evaluateHudDomainGuards(torusEqActive, 'ko');
  assert.equal(torusGuard.domainBlocked, true);
  assert.equal(torusGuard.domainErrorSummary, '튜브 반지름은 링 반지름보다 작아야 합니다.');

  // 3. Boss outerDiameter=100 mm on 40x40x20 box triggers oversize warning
  const boxDoc = rectanglePart(40, 40, 20);
  const ev = await evaluateDoc(boxDoc);
  const topIdx = ev.bodies[0]!.mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.9);
  const bossActive = {
    cmd: { id: 'mounting-boss' },
    ctx: { doc: boxDoc, bodies: ev.bodies, selection: { faces: [{ body: 0, face: topIdx }], edges: [], bodies: [] } },
    values: { outerDiameter: 100, height: 14 },
  } as unknown as Active;
  const bossGuard = evaluateHudDomainGuards(bossActive, 'ko');
  assert.ok(bossGuard.bossOversizeWarning, 'Ø100 mm boss on 40x40 face must emit oversize warning');
  assert.equal(bossGuard.bossOversizeWarning!.faceSpanMm, 40);
  assert.ok(bossGuard.bossOversizeWarning!.suggestedMaxMm <= 40);

  // 4. Frame picked-edges mode accepts open straight-line sketch clicked from Browser Tree
  const openSketch = {
    kind: 'sketch' as const,
    profile: 'loop' as const,
    segments: [{ kind: 'line' as const, start: [12.5, 20] as [number, number], end: [27.5, 20] as [number, number] }],
  };
  const docWithSketch = { ...boxDoc, nodes: [...boxDoc.nodes, openSketch] };
  assert.equal(shouldRouteBrowserStepClickToSketchPick('frame', openSketch), true);
  const segs = extractStraightSketchEdges3D(docWithSketch, 2);
  assert.equal(segs.length, 1);
  const frameActive = {
    cmd: commands.find(c => c.id === 'frame')!,
    ctx: { doc: docWithSketch, bodies: ev.bodies, selection: { faces: [], edges: [], bodies: [] } },
    values: { skeleton: 'edges' },
  } as unknown as Active;
  const picked = resolveActiveProfilePick(frameActive, () => ({ faces: [], edges: [], bodies: [], sketches: [2] }));
  assert.equal(picked.kind, 'retarget');
  if (picked.kind === 'retarget') {
    assert.equal(picked.active.ctx.selection.edges.length, 1, 'frame sketch pick must map to 1 straight skeleton edge inside frame ctx');
    assert.equal(picked.selection.edges.length, 0, 'global studio selection must not contain synthetic carrier edge indices (#1451)');
  }
});

test('#1396 & #1395: Split surface filters closed solids, open line infinite-extension hint, and KO Undo/prereq labels', async () => {
  const boxDoc = rectanglePart(40, 40, 20);
  const ev = await evaluateDoc(boxDoc);
  const solidA = { ...ev.bodies[0]!, key: 'b1', topology: { kind: 'solid' as const } } as unknown as BodyResult;
  const solidB = { ...ev.bodies[0]!, key: 'b4', topology: { kind: 'solid' as const } } as unknown as BodyResult;
  const sheetS = { ...ev.bodies[0]!, key: 's1', topology: { kind: 'sheet' as const } } as unknown as BodyResult;

  // 1. listSplitSurfaceOptions must exclude closed solid 'b4' and only include open surface sheet 's1'
  const surfOpts = listSplitSurfaceOptions(
    { doc: boxDoc, bodies: [solidA, solidB, sheetS], selection: { faces: [], edges: [], bodies: [0] } } as unknown as Ctx,
    'ko',
  );
  assert.equal(surfOpts.length, 1);
  assert.equal(surfOpts[0]!.key, 's1');

  // 2. Short open line inside 40x40 box triggers infinite-extension hint
  const shortLine = {
    kind: 'sketch' as const,
    profile: 'loop' as const,
    segments: [{ kind: 'line' as const, start: [12.5, 20] as [number, number], end: [27.5, 20] as [number, number] }],
  };
  const docWithShort = { ...boxDoc, nodes: [...boxDoc.nodes, shortLine] };
  assert.equal(isSplitSketchInfinitelyExtended(docWithShort, 2, ev.bodies[0]!.mesh.bounds), true);

  // 3. #1395: KO prereq & Undo toast localization for Offset plane and Mounting Boss
  assert.equal(
    classifyCommandPrereq('Select one planar face to place the mounting boss on.', 'ko').reason,
    '마운팅 보스를 배치할 평면 면 1개를 선택하세요.',
  );
  const afterPlane = {
    ...boxDoc,
    nodes: [...boxDoc.nodes, { kind: 'offset-plane' as const, source: { kind: 'datum' as const, plane: 'xy' as const }, offset: 29.6 }],
  };
  const undoAction = describeHistoryAction(boxDoc, afterPlane, 'ko');
  assert.ok(undoAction.includes('오프셋 평면'), `expected Korean Offset plane undo label, got "${undoAction}"`);
});

test('#1415 & #1416: Move edge 500mm & inverted mesh guard, and Bed Split 400mm dowel pin length guard', () => {
  // 1. Move edge on 64x32x8 box: dx=500mm blocked, inward collapse dx=60mm from x=0 blocked, normal dx=5mm allowed
  let boxDoc = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [64, 32] });
  boxDoc = withNode(boxDoc, { kind: 'extrude', sketch: 0, height: 8 });
  const boxEv = evaluateDoc(boxDoc, 1);
  assert.equal(boxEv.ok, true);
  const boxBody = boxEv.bodies[0]!;
  const leftEdgeIdx = boxBody.mesh.edges.findIndex(e => Math.abs(e.a[0]) < 1e-3 && Math.abs(e.b[0]) < 1e-3);
  assert.ok(leftEdgeIdx >= 0, 'expected an edge on x=0');
  const moveEdgeCmd = commands.find(c => c.id === 'direct-move-edge')!;

  const move500Active = {
    cmd: moveEdgeCmd,
    ctx: { doc: boxDoc, bodies: [boxBody], selection: { bodies: [], faces: [], edges: [{ body: 0, edge: leftEdgeIdx }] } },
    values: { mode: 'translate', dx: 500, dy: 0, dz: 0 },
    preview: 'ok',
  } as unknown as Active;
  const move500Violation = resolveDirectMoveEdgeSafeLimit(move500Active, [boxBody]);
  assert.ok(move500Violation !== null && move500Violation.fieldKey === 'dx', '500mm edge move must be rejected');
  const move500Guard = evaluateHudDomainGuards(move500Active, 'ko');
  assert.equal(move500Guard.domainBlocked, true);
  assert.match(move500Guard.domainErrorSummary ?? '', /안전 한계/);

  const moveInward60Active = { ...move500Active, values: { mode: 'translate', dx: 60, dy: 0, dz: 0 } } as unknown as Active;
  assert.ok(resolveDirectMoveEdgeSafeLimit(moveInward60Active, [boxBody]) !== null, '60mm inward move across 64mm box must be rejected');

  const moveNormal5Active = { ...move500Active, values: { mode: 'translate', dx: 5, dy: 0, dz: 0 } } as unknown as Active;
  assert.equal(resolveDirectMoveEdgeSafeLimit(moveNormal5Active, [boxBody]), null, 'normal 5mm move must be allowed');
  assert.equal(evaluateHudDomainGuards(moveNormal5Active, 'ko').domainBlocked, false);

  // Inverted triangle winding produces negative signed volume
  const invertedMesh = {
    positions: new Float32Array([
      0, 0, 0,
      10, 0, 0,
      0, 10, 0,
      0, 0, 10,
    ]),
    indices: new Uint32Array([
      0, 1, 2,
      0, 3, 1,
      0, 2, 3,
      1, 3, 2,
    ]),
  } as unknown as BodyResult['mesh'];
  const signedVol = computeDisplayMeshSignedVolume(invertedMesh);
  assert.ok(signedVol !== null && signedVol < -100, `expected negative signed volume for inverted tetrahedron, got ${signedVol}`);

  // 2. Bed Split on 300x40x20 mm body with Generic FDM (256^3): Pin length 400 mm blocked, 20 mm allowed
  let longDoc = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [300, 40] });
  longDoc = withNode(longDoc, { kind: 'extrude', sketch: 0, height: 20 });
  const longEv = evaluateDoc(longDoc, 1);
  assert.equal(longEv.ok, true);
  const longBody = longEv.bodies[0]!;
  const splitBedCmd = commands.find(c => c.id === 'split-bed')!;
  const splitBed400Active = {
    cmd: splitBedCmd,
    ctx: { doc: longDoc, bodies: [longBody], selection: { bodies: [0], faces: [], edges: [] } },
    values: { printer: 'fdm-256', connector: 'dowel', d: 6, length: 400, count: 2, fit: 0.3, wall: 2 },
    preview: 'ok',
  } as unknown as Active;
  const maxPinLen = resolveSplitBedMaxSafePinLengthMm(splitBed400Active, [longBody]);
  assert.ok(maxPinLen !== null && maxPinLen < 300 && maxPinLen > 200, `expected safe max pin length ~295.4 mm, got ${maxPinLen}`);
  assert.equal(resolveProactiveFieldMax(splitBed400Active, 'length', [longBody]), maxPinLen);
  const splitBed400Guard = evaluateHudDomainGuards(splitBed400Active, 'ko');
  assert.equal(splitBed400Guard.domainBlocked, true);
  assert.match(splitBed400Guard.domainErrorSummary ?? '', /외벽을 관통/);

  const splitBed20Active = { ...splitBed400Active, values: { ...splitBed400Active.values, length: 20 } } as unknown as Active;
  assert.equal(evaluateHudDomainGuards(splitBed20Active, 'ko').domainBlocked, false);
});

test('#1451: Frame tree open-line sketch extracts 1 edge, isolates carrier index from global selection, and never crashes on Cancel -> Solid', () => {
  // Open 2-point straight-line sketch saved as polygon with closed: false
  const openPolySketch = {
    kind: 'sketch' as const,
    profile: 'polygon' as const,
    points: [[0, 0], [100, 0]] as [number, number][],
    closed: false,
  };
  const doc = withNode(emptyDoc(), openPolySketch as unknown as SketchNode);
  const segs = extractStraightSketchEdges3D(doc, 0);
  assert.equal(segs.length, 1, '2-point open polygon sketch must emit exactly 1 segment (not 2 duplicate opposite edges)');

  const frameCmd = commands.find(c => c.id === 'frame')!;
  const frameActive = {
    cmd: frameCmd,
    ctx: { doc, bodies: [], selection: { faces: [], edges: [], bodies: [] } },
    values: { ...frameCmd.defaults!({ doc, bodies: [], selection: { faces: [], edges: [], bodies: [] } } as unknown as Ctx), skeleton: 'edges' },
    preview: 'input',
  } as unknown as Active;

  const picked = resolveActiveProfilePick(frameActive, () => ({ faces: [], edges: [], bodies: [], sketches: [0] }));
  assert.equal(picked.kind, 'retarget');
  if (picked.kind === 'retarget') {
    assert.equal(picked.selection.edges.length, 0, 'global selection must not hold out-of-bounds synthetic edge refs');
    assert.equal(picked.active.ctx.selection.edges.length, 1, 'frame active ctx holds 1 synthetic carrier edge');
    // Build frame doc and verify it evaluates cleanly
    const built = frameCmd.build!(picked.active.ctx, picked.active.values);
    const ev = evaluateDoc(built, 1);
    assert.equal(ev.ok, true, 'frame on open 2-point sketch must evaluate cleanly');
    assert.ok(ev.bodies.length >= 1, 'frame must produce >= 1 structural member body');
    // Simulate Cancel + switch to Solid ribbon with empty real bodies
    const cleanedSel = sanitizeSelectionForBodies(picked.selection, []);
    assert.equal(cleanedSel.edges.length, 0);
    for (const solidId of ['fillet', 'chamfer', 'extrude', 'revolve', 'shell']) {
      const cmd = commands.find(c => c.id === solidId);
      assert.ok(cmd);
      assert.doesNotThrow(() => cmd.available({ doc, bodies: [], selection: cleanedSel } as unknown as Ctx));
    }
  }
});

test('#1452: Snap-fit re-edit gizmo anchors at exact world (U,V), unmounts cleanly when editNode=null, and KO Base radius translates', () => {
  // 40x40x20 box with snap-fit on top face at U=34, V=19.5
  let doc = rectanglePart(40, 40, 20);
  const baseEv = evaluateDoc(doc, 1);
  assert.equal(baseEv.ok, true);
  const topFaceIdx = baseEv.bodies[0]!.mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.9);
  assert.ok(topFaceIdx >= 0);
  const topFaceName = baseEv.bodies[0]!.mesh.faces[topFaceIdx]!.name.split('+')[0]!;
  doc = withNode(doc, {
    kind: 'snap-fit',
    parent: { node: 1, side: 'solid' },
    face: topFaceName,
    position: [34, 19.5],
    direction: 0,
    baseThickness: 2.2,
    tipThickness: 1.3,
    beamLength: 10,
    width: 8,
    hookUndercut: 1.4,
    entryAngle: 30,
    retentionAngle: 85,
  } as unknown as SketchNode);
  const ev = evaluateDoc(doc, 1);
  assert.equal(ev.ok, true);
  const snapIdx = doc.nodes.length - 1;
  const baseEdit = editCommand(snapIdx, doc.nodes, doc);
  assert.ok(baseEdit);
  const wrapped = withSnapFitEditHandles(baseEdit, snapIdx, doc.nodes);
  const ctx = { doc, bodies: ev.bodies, selection: { faces: [], edges: [], bodies: [0] } } as unknown as Ctx;
  const defaults = wrapped.defaults!(ctx);
  const handles = wrapped.handles!(ctx, defaults);
  const puck = handles.find(h => h.key === 'x');
  assert.ok(puck, 'snap-fit re-edit must expose UV puck handle');
  assert.ok(Math.abs(puck.at[0] - 34) < 1e-3, `expected world X=34, got ${puck.at[0]}`);
  assert.ok(Math.abs(puck.at[1] - 19.5) < 1e-3, `expected world Y=19.5, got ${puck.at[1]}`);
  assert.ok(Math.abs(puck.at[2] - 20) < 1e-3, `expected world Z=20, got ${puck.at[2]}`);

  // When editNode === snapIdx, idle edit command mounts handles; when editNode === null, it unmounts cleanly (zero ghost gizmo)
  const mounted = resolveIdleEditCommand({
    active: null, sketch: null, rendering: false, drawing: false, measure: null,
    assemblyDraft: null, instanceCount: 0, selection: { faces: [], edges: [], bodies: [0] },
    editNode: snapIdx, bodies: ev.bodies, evaluated: doc, doc, marker: null,
  });
  assert.ok(mounted !== null, 'snap-fit handles must mount while editNode === snapIdx');
  const unmounted = resolveIdleEditCommand({
    active: null, sketch: null, rendering: false, drawing: false, measure: null,
    assemblyDraft: null, instanceCount: 0, selection: { faces: [], edges: [], bodies: [0] },
    editNode: null, bodies: ev.bodies, evaluated: doc, doc, marker: null,
  });
  assert.equal(unmounted, null, 'snap-fit handles must unmount cleanly when editNode === null');

  // KO localization for Base radius
  assert.equal(translateHudFieldLabel('ko', 'Base radius'), '하단 반지름');
});

test('#1444 & #1429: Plastic face-bound Safe Limits (snap-fit, vent, panel-cutout) and non-occluding Vent re-edit gizmo', () => {
  // 80x60x24 housing box -> front wall face is 80x24 mm (normal=[0,-1,0], uAxis=[1,0,0], vAxis=[0,0,1])
  let doc = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [80, 60] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 24 });
  const ev = evaluateDoc(doc, 1);
  assert.equal(ev.ok, true);
  const body = ev.bodies[0]!;
  const frontFaceIdx = body.mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[1] < -0.9);
  assert.ok(frontFaceIdx >= 0, 'expected front planar face (normal -Y)');
  const frontFaceName = body.mesh.faces[frontFaceIdx]!.name.split('+')[0]!;
  const faceSel = { faces: [{ body: 0, face: frontFaceIdx }], edges: [], bodies: [] };

  // 1. Snap-fit beamLength 200mm on 80x60x24 box -> blocked with safe max <= 80mm; 10mm -> allowed
  const snapCmd = commands.find(c => c.id === 'snap-fit')!;
  const snap200 = resolvePlasticFaceBoundViolation({
    cmd: snapCmd, ctx: { doc, bodies: [body], selection: faceSel },
    values: { beamLength: 200, width: 8, x: 40, y: 12 }, preview: 'ok',
  } as unknown as Active, [body]);
  assert.ok(snap200 !== null && snap200.fieldKey === 'beamLength' && snap200.limit <= 80, 'snap-fit 200mm beam must be blocked');
  assert.equal(resolvePlasticFaceBoundViolation({
    cmd: snapCmd, ctx: { doc, bodies: [body], selection: faceSel },
    values: { beamLength: 10, width: 8, x: 40, y: 12 }, preview: 'ok',
  } as unknown as Active, [body]), null);

  // 2. Vent 200x100 on 80x24 wall -> blocked; 30x14 centered at (40,12) -> allowed
  const ventCmd = commands.find(c => c.id === 'vent')!;
  const vent200 = resolvePlasticFaceBoundViolation({
    cmd: ventCmd, ctx: { doc, bodies: [body], selection: faceSel },
    values: { boundary: 'rectangle', width: 200, height: 100, x: 40, y: 12 }, preview: 'ok',
  } as unknown as Active, [body]);
  assert.ok(vent200 !== null && vent200.fieldKey === 'width' && vent200.limit < 80, 'vent 200x100 must be blocked');
  assert.equal(resolvePlasticFaceBoundViolation({
    cmd: ventCmd, ctx: { doc, bodies: [body], selection: faceSel },
    values: { boundary: 'rectangle', width: 30, height: 14, x: 40, y: 12 }, preview: 'ok',
  } as unknown as Active, [body]), null);

  // 3. Panel Cutout Ø100 and U=200 on 80x24 wall -> both blocked; Ø12 centered at (40,12) -> allowed
  const cutoutCmd = commands.find(c => c.id === 'panel-cutout')!;
  const cutoutDia100 = resolvePlasticFaceBoundViolation({
    cmd: cutoutCmd, ctx: { doc, bodies: [body], selection: faceSel },
    values: { diameter: 100, x: 40, y: 12 }, preview: 'ok',
  } as unknown as Active, [body]);
  assert.ok(cutoutDia100 !== null && cutoutDia100.fieldKey === 'diameter' && cutoutDia100.limit < 24, 'cutout Ø100 must be blocked');
  const cutoutU200 = resolvePlasticFaceBoundViolation({
    cmd: cutoutCmd, ctx: { doc, bodies: [body], selection: faceSel },
    values: { diameter: 12, x: 200, y: 12 }, preview: 'ok',
  } as unknown as Active, [body]);
  assert.ok(cutoutU200 !== null && cutoutU200.fieldKey === 'x', 'cutout U=200 must be blocked');
  assert.equal(resolvePlasticFaceBoundViolation({
    cmd: cutoutCmd, ctx: { doc, bodies: [body], selection: faceSel },
    values: { diameter: 12, x: 40, y: 12 }, preview: 'ok',
  } as unknown as Active, [body]), null);

  // 4. Vent timeline re-edit mounts move-cross + width + height gizmos with non-occluding puck offset (#1444, #1429)
  const docWithVent = withNode(doc, {
    kind: 'vent',
    parent: { node: 1, side: 'solid' },
    face: frontFaceName,
    boundary: 'rectangle',
    center: [40, 12],
    width: 36,
    height: 8,
    pattern: 'linear',
    rimWidth: 2,
    sparWidth: 2,
    slotWidth: 3,
  } as unknown as SketchNode);
  const ventIdx = docWithVent.nodes.length - 1;
  const ventEditBase = editCommand(ventIdx, docWithVent.nodes, docWithVent);
  assert.ok(ventEditBase);
  const ventWrapped = withVentEditHandles(ventEditBase, ventIdx, docWithVent.nodes);
  const ventCtx = { doc: docWithVent, bodies: [body], selection: { faces: [], edges: [], bodies: [0] } } as unknown as Ctx;
  const ventHandles = ventWrapped.handles!(ventCtx, ventWrapped.defaults!(ventCtx));
  const movePuck = ventHandles.find(h => h.key === 'x' && h.pair?.key === 'y');
  const widthArrow = ventHandles.find(h => h.key === 'width');
  const heightArrow = ventHandles.find(h => h.key === 'height');
  assert.ok(movePuck && widthArrow && heightArrow, 'vent re-edit must expose move-cross + width + height handles');
  // Puck must be offset below the central spar (Z = 12 - (8/2 + 3.5) = 4.5) so the 2mm central spar at Z=12 is unobstructed
  assert.ok(Math.abs(movePuck.at[0] - 40) < 1e-3, `expected puck X=40, got ${movePuck.at[0]}`);
  assert.ok(Math.abs(movePuck.at[2] - 4.5) < 1e-3, `expected puck Z=4.5 (offset below central spar), got ${movePuck.at[2]}`);
});

test('#1480: Emboss 9999mm safe-limit preview block, idle ghost gizmo cleanup, inspector auto-open, and CpuRenderer projected curve pass', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const { resolveIdleEditCommand } = await import('../src/viewport/gizmos/historyEditGizmo');

  const plateDoc = rectanglePart(64, 32, 8);
  const ev = evaluateDoc(plateDoc);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const topFaceIdx = ev.bodies[0]!.mesh.faces.findIndex(f => f.normal[2] > 0.9);
  const embossCmd = commands.find(c => c.id === 'surface-emboss')!;
  const ctx: Ctx = {
    doc: plateDoc,
    bodies: ev.bodies,
    selection: { bodies: [], edges: [], faces: [{ body: 0, face: topFaceIdx }] },
  };

  // 1. Positive Emboss 9999 mm is blocked by Safe Limit guard & apply readiness.
  const emboss9999 = { cmd: embossCmd, ctx, values: { ...embossCmd.defaults!(ctx), mode: 'emboss', depth: 9999 }, preview: 'ok' } as unknown as Active;
  const guardKo = evaluateHudDomainGuards(emboss9999, 'ko');
  assert.equal(guardKo.domainBlocked, true);
  assert.equal(commandApplyReadiness(emboss9999, { commandDoc: plateDoc, modelCurrent: true, bearingRootCurrent: true, canChangeDocument: () => true }).kind, 'blocked');

  // 2. Preview pipeline guards SURFACE_EMBOSS_DEPTH_LIMIT before evaluating a runaway 9999 mm mesh.
  const previewSrc = readFileSync(resolve(process.cwd(), 'src/state/useCommandPreview.ts'), 'utf8');
  assert.match(previewSrc, /SURFACE_EMBOSS_DEPTH_LIMIT/);

  // 3. Committing Emboss (editNode === null) clears idle 3D depth arrow gizmo; re-editing (editNode === 2) restores it.
  const embossNode = {
    kind: 'surface-emboss' as const,
    parent: { node: 1, side: 'solid' as const },
    faces: [ev.bodies[0]!.mesh.faces[topFaceIdx]!.name],
    text: { text: 'TEST', font: '', size: 6, at: [10, 10] as [number, number], tolerance: 0.05 },
    mode: 'emboss' as const,
    depth: 2,
    projection: 'along-direction' as const,
  };
  const docWithEmboss = { ...plateDoc, nodes: [...plateDoc.nodes, embossNode] };
  const bodyAfterEmboss = { ...ev.bodies[0]!, ref: { node: 2, side: 'solid' as const } };
  const idleAfterApply = resolveIdleEditCommand({
    active: null, sketch: false, rendering: false, drawing: false, measure: false, assemblyDraft: false,
    instanceCount: 0, idleEditDisabled: false,
    selection: { bodies: [0], faces: [], edges: [] },
    editNode: null,
    bodies: [bodyAfterEmboss],
    evaluated: docWithEmboss,
    doc: docWithEmboss,
    marker: null,
  });
  assert.equal(idleAfterApply, null, 'committing surface-emboss must clear idle depth arrow gizmo');

  const idleDuringEdit = resolveIdleEditCommand({
    active: null, sketch: false, rendering: false, drawing: false, measure: false, assemblyDraft: false,
    instanceCount: 0, idleEditDisabled: false,
    selection: { bodies: [0], faces: [], edges: [] },
    editNode: 2,
    bodies: [bodyAfterEmboss],
    evaluated: docWithEmboss,
    doc: docWithEmboss,
    marker: null,
  });
  assert.ok(idleDuringEdit?.handles, 're-editing surface-emboss must still mount its depth arrow handle');

  // 4. App.tsx auto-opens inspector dock for surface-emboss and CpuRenderer renders direct/projected curves.
  const appSrc = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.match(appSrc, /embossActiveFaceCount/);
  const cpuSrc = readFileSync(resolve(process.cwd(), 'src/viewport/cpuRenderer.ts'), 'utf8');
  assert.match(cpuSrc, /this\.directCurves\.push\(/);
  assert.match(cpuSrc, /pickDirect\(/);
});

test('Wave 19B (#1501): plastic-rest enforces parent-face Safe Limit (500mm blocked) and Card Guide works on regular solid planar faces', async () => {
  const { resolvePlasticFaceBoundViolation } = await import('../src/app/gizmoSafeLimits');
  const { wrapCardGuideCommandForSolid } = await import('../src/app/solidCardGuideCommand');
  const { studioCommandAvailability } = await import('../src/app/starterCatalogs');
  const { emptyDoc, withNode } = await import('@barocss/cad-model/doc');
  const { evaluateDoc } = await import('@barocss/cad-model/engine');

  // 60x40x2 mm plate
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [-30, -20], max: [30, 20] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 2 });
  const ev = evaluateDoc(doc, 1, 4, false);
  assert.equal(ev.ok, true);
  const topFaceIdx = ev.bodies[0].mesh.faces.findIndex((f) => f.normal[2] > 0.9);
  assert.ok(topFaceIdx >= 0);

  const restActive = {
    cmd: { id: 'plastic-rest' },
    values: { shape: 'rect', width: 500, length: 14, x: 0, y: 0 },
    ctx: { selection: { faces: [{ body: 0, face: topFaceIdx }], edges: [], bodies: [] } },
  } as unknown as Active;
  const violation = resolvePlasticFaceBoundViolation(restActive, ev.bodies);
  assert.ok(violation, '500 mm Rest width on 60x40 plate must trigger Safe Limit violation');
  assert.equal(violation!.diagnosticCode, 'REST_BOUNDS_LIMIT');
  assert.equal(violation!.fieldKey, 'width');
  assert.ok(violation!.limit < 60 && violation!.limit >= 10);

  const okRestActive = {
    ...restActive,
    values: { shape: 'rect', width: 20, length: 14, x: 0, y: 0 },
  } as unknown as Active;
  assert.equal(resolvePlasticFaceBoundViolation(okRestActive, ev.bodies), null);

  // Card Guide on regular solid enclosure planar face (not sheet-metal)
  const nativeCardGuide = commands.find((c) => c.id === 'sheet-card-guide')!;
  const solidCtx = {
    doc,
    bodies: ev.bodies,
    selection: { faces: [{ body: 0, face: topFaceIdx }], edges: [], bodies: [] },
  } as unknown as Ctx;
  assert.equal(studioCommandAvailability(nativeCardGuide, solidCtx).ok, true, 'Card Guide must be available on regular solid planar faces');
  const wrapped = wrapCardGuideCommandForSolid(nativeCardGuide);
  const defaults = wrapped.defaults!(solidCtx);
  const builtDoc = wrapped.build!(solidCtx, defaults);
  const evBuilt = evaluateDoc(builtDoc, 1, 4, false);
  assert.equal(evBuilt.ok, true, 'Solid Card Guide build must evaluate cleanly');
  assert.ok((evBuilt.bodies[0].volume ?? 0) > (ev.bodies[0].volume ?? 0), 'Solid Card Guide must add twin guide rails volume');
});

test('Wave 26B regressions (#1603, #1604, #1600, #1563): Sheet 3D unfold, Box positive height, Thicken/Boolean NodeEditor, Dome gizmo gating', async () => {
  const { buildUnfoldedSheet3DBody } = await import('../src/sheet/sheetUnfold3d');
  const { createSliceStore, fieldRef } = await import('../src/state/store/createSlice');

  // 1. #1603: buildUnfoldedSheet3DBody clears folded cylinderDetail/smoothDetail, emits edgeLines, and updates bounds & centroid.
  const foldedSheet = {
    key: 'sheet0',
    ref: { node: 2, side: 'solid' as const },
    volume: 5178,
    area: 7200,
    bounds: { min: [0, 0, 0] as [number, number, number], max: [60, 40, 20] as [number, number, number] },
    centroid: [7, 9.14, 3.97] as [number, number, number],
    flat: {
      box: { min: [0, 0] as [number, number], max: [60, 57.53] as [number, number] },
      thickness: 1.5,
      bends: [{ a: [0, 40] as [number, number], b: [60, 40] as [number, number] }],
      loops: [],
    },
    mesh: {
      positions: new Float32Array(0),
      normals: new Float32Array(0),
      indices: new Uint32Array(0),
      faceOfVertex: new Float32Array(0),
      edgeLines: new Float32Array(0),
      edgeOfSegment: new Float32Array(0),
      bounds: { min: [0, 0, 0] as [number, number, number], max: [60, 40, 20] as [number, number, number] },
      faces: [],
      edges: [],
      cylinderDetail: { baseChordErrorMM: 0.5, tiers: [{ chordErrorMM: 0.1 }] },
      smoothDetail: { positions: new Float32Array(0) },
    },
  } as unknown as BodyResult;
  const unfolded = buildUnfoldedSheet3DBody(foldedSheet);
  assert.ok(unfolded, 'buildUnfoldedSheet3DBody must return unfolded body');
  assert.equal(unfolded!.mesh.cylinderDetail, undefined, 'folded cylinderDetail must be cleared');
  assert.equal(unfolded!.mesh.smoothDetail, undefined, 'folded smoothDetail must be cleared');
  assert.ok(unfolded!.mesh.edgeLines.length > 0, 'unfolded edgeLines (12 outer + bend lines) must be populated');
  assert.ok(Math.abs((unfolded!.mesh.bounds.max[0] - unfolded!.mesh.bounds.min[0]) - 60) < 1e-4);
  assert.ok(Math.abs((unfolded!.mesh.bounds.max[1] - unfolded!.mesh.bounds.min[1]) - 57.53) < 1e-4);
  assert.ok(Math.abs((unfolded!.mesh.bounds.max[2] - unfolded!.mesh.bounds.min[2]) - 1.5) < 1e-4);

  // 2. #1604: Box primitive height Z must enforce positive (> 0), matching width and depth.
  assert.equal(commandNumberRule('box', 'w'), 'positive');
  assert.equal(commandNumberRule('box', 'd'), 'positive');
  assert.equal(commandNumberRule('box', 'h'), 'positive');
  assert.equal(commandNumberRule('extrude', 'h'), 'nonzero');

  // 3. #1604 + #1563: NodeEditor field parity (Box Height Z, Thicken Direction, Boolean no duplicate keepTool).
  const boxDoc = rectanglePart(32, 32, 20);
  const boxNodes = boxDoc.nodes.map((n, i) => (i === 1 && n.kind === 'extrude' ? { ...n, made: { command: 'box', values: { w: 32, d: 32, h: 20 } } } : n));
  const boxFields = augmentNodeEditorFields(
    [{ kind: 'number', key: 'h', label: 'Distance', unit: 'mm', get: () => 20, set: ns => [...ns] }],
    boxNodes,
    1,
    boxDoc,
  );
  assert.equal(boxFields.find(f => f.key === 'h')?.label, 'Height Z');

  const thickenNodes = [
    ...boxDoc.nodes,
    { id: 'n2', kind: 'thicken' as const, parent: { node: 1, side: 'solid' as const }, thickness: 5, side: 'normal' as const },
  ];
  const thickenFields = augmentNodeEditorFields(
    [{ kind: 'choice', key: 'side', label: 'Side', options: [{ value: 'normal', label: 'Normal' }], get: () => 'normal', set: ns => [...ns] }],
    thickenNodes,
    2,
    boxDoc,
  );
  assert.equal(thickenFields.find(f => f.key === 'side')?.label, 'Direction');

  const diffNodes = [
    ...boxDoc.nodes,
    { id: 'n2', kind: 'difference' as const, parent: { node: 1, side: 'solid' as const }, tool: { node: 1, side: 'solid' as const } },
  ];
  const diffFields = augmentNodeEditorFields(
    [{ kind: 'choice', key: 'keepTool', label: 'Keep tool body', options: [], get: () => 'no', set: ns => [...ns] }],
    diffNodes,
    2,
    boxDoc,
  );
  assert.equal(diffFields.filter(f => f.key === 'keepTool' || f.key === 'combineKeepTool').length, 1, 'keepTool row must not duplicate');

  // 4. #1604: fieldRef synchronous slice store sanity check (foundation for non-doubling undo/redo).
  const slice = createSliceStore({ undo: ['a', 'b'], redo: [] as string[] });
  const undoRef = fieldRef(slice, 'undo');
  const nextUndo = undoRef.current.slice(0, -1);
  undoRef.current = nextUndo;
  slice.patch({ undo: nextUndo });
  assert.deepEqual(slice.get().undo, ['a']);
});

test('Wave 28B (#1551 & #1550): Panel Cutout local UV origin & re-edit gizmo, Vent cutDepth min=0, no-op Undo guard, Sheet Louver/Gusset/Bead re-edit gizmos & bounds, Hem roll radius limit, Corner Relief snap', async () => {
  const { resolveStudioCommand, resolveSheetCornerReliefSnappedCtx } = await import('../src/app/directFaceRevolve');
  const { resolvePlasticFaceBoundViolation, resolveSheetHemMaxSafeRollRadiusMm } = await import('../src/app/gizmoSafeLimits');
  const { commandNumberRule, historyNumberRule, featureNumberBounds } = await import('../src/app/featureNumberInput');
  const {
    withPanelCutoutEditHandles,
    withSheetLouverEditHandles,
    withSheetGussetEditHandles,
    withSheetBeadEditHandles,
  } = await import('../src/viewport/gizmos/historyEditGizmo');
  const { commitStudioModel } = await import('../src/state/studioModelCommit');
  const { emptyDoc, withNode } = await import('@barocss/cad-model/doc');
  const { evaluateDoc } = await import('@barocss/cad-model/engine');

  // 1. #1551.1: Panel Cutout on a 50x50x25 box shifted to y=[13, 63] normalizes right outer wall UV to [0, 50] x [0, 25].
  let shiftedBox = emptyDoc();
  shiftedBox = withNode(shiftedBox, { kind: 'sketch', profile: 'rectangle', min: [0, 13], max: [50, 63] });
  shiftedBox = withNode(shiftedBox, { kind: 'extrude', sketch: 0, height: 25 });
  const evBox = evaluateDoc(shiftedBox, 1, 4, false);
  assert.equal(evBox.ok, true);
  if (!evBox.ok) return;
  const rightFaceIdx = evBox.bodies[0].mesh.faces.findIndex(f => f.normal[0] > 0.9);
  assert.ok(rightFaceIdx >= 0, 'expected +X right outer wall face');

  const nativeCutout = commands.find(c => c.id === 'panel-cutout')!;
  const wrappedCutout = resolveStudioCommand(nativeCutout);
  const cutoutCtx: Ctx = {
    doc: shiftedBox,
    bodies: evBox.bodies,
    selection: { bodies: [], edges: [], faces: [{ body: 0, face: rightFaceIdx }] },
  };
  const cutoutDefs = wrappedCutout.defaults!(cutoutCtx);
  assert.ok(Math.abs(Number(cutoutDefs.x) - 25) <= 0.5, `expected local center U ≈ 25, got ${cutoutDefs.x}`);
  assert.ok(Math.abs(Number(cutoutDefs.y) - 12.5) <= 0.5, `expected local center V ≈ 12.5, got ${cutoutDefs.y}`);

  // Entering local U=25, V=12.5 with diameter=16 must pass Safe Limit validation with ZERO violation.
  const centeredActive = {
    cmd: wrappedCutout,
    ctx: cutoutCtx,
    values: { ...cutoutDefs, diameter: 16, x: 25, y: 12.5 },
    preview: 'ok',
  } as unknown as Active;
  assert.equal(resolvePlasticFaceBoundViolation(centeredActive, evBox.bodies), null, 'U=25, V=12.5 must be valid center on 50x25 wall');

  // Building converts local (25, 12.5) back to world-projected UV (38, 12.5) for @barocss/cad-model.
  const builtCutoutDoc = wrappedCutout.build!(cutoutCtx, { ...cutoutDefs, diameter: 16, x: 25, y: 12.5 });
  const cutoutNode = builtCutoutDoc.nodes[builtCutoutDoc.nodes.length - 1];
  assert.equal(cutoutNode?.kind, 'panel-cutout');
  if (cutoutNode?.kind === 'panel-cutout') {
    assert.ok(Math.abs(Number(cutoutNode.center[0]) - 38) < 1e-3, `expected world U=38, got ${cutoutNode.center[0]}`);
    assert.ok(Math.abs(Number(cutoutNode.center[1]) - 12.5) < 1e-3, `expected world V=12.5, got ${cutoutNode.center[1]}`);
  }

  // 2. #1551.2: Panel Cutout re-edit mounts 3D move-cross + diameter + flatSpan handles.
  const stubEdit: Command = {
    id: 'edit',
    label: 'Edit',
    icon: 'cad-panel-cutout',
    group: 'modify',
    available: () => ({ ok: true }),
    defaults: () => ({ diameter: 16, flatSpan: 13.6, style: 'double-d' }),
    fields: () => [],
    build: c => c.doc,
  };
  const cutoutEdit = withPanelCutoutEditHandles(stubEdit, builtCutoutDoc.nodes.length - 1, builtCutoutDoc.nodes);
  const cutoutEditCtx: Ctx = { doc: builtCutoutDoc, bodies: evBox.bodies, selection: { bodies: [], edges: [], faces: [] } };
  const cutoutHandles = cutoutEdit.handles!(cutoutEditCtx, cutoutEdit.defaults!(cutoutEditCtx));
  assert.ok(cutoutHandles.some(h => h.key === 'x' && h.pair?.key === 'y'), 'panel-cutout re-edit must mount move-cross puck');
  assert.ok(cutoutHandles.some(h => h.key === 'diameter'), 'panel-cutout re-edit must mount diameter arrow');
  assert.ok(cutoutHandles.some(h => h.key === 'flatSpan'), 'panel-cutout re-edit must mount flatSpan arrow');

  // 3. #1551.3: commitStudioModel must not push a dummy Undo entry for a structurally identical doc.
  let undoPushed = 0;
  let docSet = 0;
  const clonedDoc = JSON.parse(JSON.stringify(shiftedBox));
  const committed = commitStudioModel({
    next: clonedDoc,
    mode: { capture: false, whole: false, authored: true },
    source: { doc: shiftedBox, marker: null, bodies: evBox.bodies, evaluated: () => shiftedBox },
    changes: {
      canChangeDocument: () => true,
      pushUndo: () => { undoPushed++; },
      setDoc: () => { docSet++; return true; },
      setMarker: () => {},
      setDirty: () => {},
      setEditNode: () => {},
      retireBodies: () => {},
      setSelection: () => {},
      setToast: () => {},
    },
  });
  assert.equal(committed, true);
  assert.equal(undoPushed, 0, 'no-op commit must not push a dummy Undo entry');
  assert.equal(docSet, 0, 'no-op commit must not re-install an identical doc');

  // 4. #1551.4: Vent cutDepth (`depth`) allows 0 (through-wall) in both create and re-edit.
  assert.equal(commandNumberRule('vent', 'depth'), 'nonnegative-mm');
  assert.equal(featureNumberBounds(commandNumberRule('vent', 'depth')).min, 0);
  const ventNodes = [...shiftedBox.nodes, { kind: 'vent' as const, parent: { node: 1, side: 'solid' as const }, face: 'n1.top', center: [25, 25] as [number, number], pattern: 'linear' as const, sparWidth: 2, slotWidth: 3 }];
  assert.equal(historyNumberRule(ventNodes, 2, 'depth'), 'nonnegative-mm');

  // 5. #1550.1: Louver angle range (-180..180) & Louver/Gusset/Bead re-edit 3D gizmos.
  assert.deepEqual(commandNumberRule('sheet-louver', 'angle'), { rangeMin: -180, rangeMax: 180, unit: 'deg' });
  const louverNodes = [...shiftedBox.nodes, { kind: 'sheet-louver' as const, parent: { node: 1, side: 'solid' as const }, face: 'n1.top', center: [0, 0] as [number, number], length: 24, width: 8, height: 4.5, count: 3, angle: 0, direction: 'up' as const }];
  assert.deepEqual(historyNumberRule(louverNodes, 2, 'angle'), { rangeMin: -180, rangeMax: 180, unit: 'deg' });
  const louverEdit = withSheetLouverEditHandles(stubEdit, 2, louverNodes);
  const louverHandles = louverEdit.handles!({ doc: { ...shiftedBox, nodes: louverNodes }, bodies: evBox.bodies, selection: { bodies: [], edges: [], faces: [] } }, louverEdit.defaults!({ doc: { ...shiftedBox, nodes: louverNodes }, bodies: evBox.bodies, selection: { bodies: [], edges: [], faces: [] } }));
  assert.ok(louverHandles.some(h => h.key === 'u' && h.pair?.key === 'v'), 'sheet-louver re-edit must mount u/v move puck');
  assert.ok(louverHandles.some(h => h.key === 'height'), 'sheet-louver re-edit must mount height arrow');
  assert.ok(louverHandles.some(h => h.key === 'length'), 'sheet-louver re-edit must mount length arrow');

  const gussetNodes = [...shiftedBox.nodes, { kind: 'sheet-gusset' as const, parent: { node: 1, side: 'solid' as const }, face: 'n1.top', width: 7, leg1: 10, offset: 0 }];
  const gussetEdit = withSheetGussetEditHandles(stubEdit, 2, gussetNodes);
  const gussetHandles = gussetEdit.handles!({ doc: { ...shiftedBox, nodes: gussetNodes }, bodies: evBox.bodies, selection: { bodies: [], edges: [], faces: [] } }, { width: 7, leg1: 10, offset: 0 });
  assert.ok(gussetHandles.some(h => h.key === 'offset') && gussetHandles.some(h => h.key === 'width') && gussetHandles.some(h => h.key === 'leg1'), 'sheet-gusset re-edit must mount offset, width, and leg1 handles');

  const beadNodes = [...shiftedBox.nodes, { kind: 'sheet-bead' as const, parent: { node: 1, side: 'solid' as const }, face: 'n1.top', width: 8, depth: 2.5, direction: 'up' as const }];
  const beadEdit = withSheetBeadEditHandles(stubEdit, 2, beadNodes);
  const beadHandles = beadEdit.handles!({ doc: { ...shiftedBox, nodes: beadNodes }, bodies: evBox.bodies, selection: { bodies: [], edges: [], faces: [] } }, { width: 8, depth: 2.5, direction: 'up' });
  assert.ok(beadHandles.some(h => h.key === 'depth' && h.min === 0.2), 'sheet-bead re-edit must mount depth arrow with min=0.2');
  assert.ok(beadHandles.some(h => h.key === 'width'), 'sheet-bead re-edit must mount width arrow');

  // 6. #1550.2: Hem Rolled radius safe max caps oversized R30 on 20mm flange / 2mm sheet.
  const hemBody = {
    ...evBox.bodies[0],
    sheet: { thickness: 2, bendRadius: 2, kFactor: 0.4 },
  };
  const hemDoc = {
    ...shiftedBox,
    nodes: [...shiftedBox.nodes, { kind: 'sheet-flange' as const, parent: { node: 1, side: 'solid' as const }, edges: ['e0'], length: 20, angle: 90 }],
  };
  const maxRollR = resolveSheetHemMaxSafeRollRadiusMm(
    { cmd: { id: 'sheet-hem' }, values: { hemType: 'rolled', radius: 30 }, ctx: { doc: hemDoc, selection: { edges: [], faces: [], bodies: [] } } } as unknown as Active,
    [hemBody],
  );
  assert.ok(maxRollR !== null && maxRollR <= 10, `expected rolled hem safe max radius <= 10 mm on 20 mm flange, got ${maxRollR}`);

  // 7. #1550.3: Corner Relief auto-snaps a 16.5 mm vertical edge to its adjacent 2 mm thickness corner edge.
  const mockSheetBody = {
    ...hemBody,
    mesh: {
      ...hemBody.mesh,
      edges: [
        { a: [0, 0, 2] as [number, number, number], b: [0, 0, 18.5] as [number, number, number], straight: true, names: ['flange.vertical'] },
        { a: [0, 0, 0] as [number, number, number], b: [0, 0, 2] as [number, number, number], straight: true, names: ['sheet.cornerThickness'] },
      ],
    },
  };
  const snappedCtx = resolveSheetCornerReliefSnappedCtx({
    doc: hemDoc,
    bodies: [mockSheetBody],
    selection: { bodies: [], faces: [], edges: [{ body: 0, edge: 0 }] },
  });
  assert.equal(snappedCtx.selection.edges[0]?.edge, 1, 'Corner Relief must auto-snap long vertical flange edge to adjacent 2 mm thickness corner edge');
});

test('#1541: Lofted Flange thickness Safe Limit blocks t >= minRadius (30 mm on Ø30 top) and restores 3 re-edit arrow gizmos', () => {
  // 1. Safe Limit calculation for 60x40 -> Ø30 H30 transition: minRadius = 15 mm, maxMm = 14.9 mm
  const limit = resolveSheetLoftedFlangeMaxSafeThicknessMm({ baseW: 60, baseD: 40, topD: 30, height: 30, t: 30 });
  assert.ok(limit, 'expected lofted flange safe limit');
  assert.equal(limit!.minRadiusMm, 15);
  assert.equal(limit!.maxMm, 14.9);

  // 2. HUD domain guard blocks t=30 mm with localized Korean guidance and allows t=2 mm
  const rawLoftCmd = commands.find(c => c.id === 'sheet-lofted-flange')!;
  const wrappedLoftCmd = resolveStudioCommand(rawLoftCmd);
  const empty = { version: 1 as const, units: 'mm' as const, parameters: {}, nodes: [] };
  const ctx = { doc: empty, bodies: [], selection: { bodies: [], faces: [], edges: [], sketches: [], vertices: [] } };
  const badActive = {
    cmd: wrappedLoftCmd,
    ctx,
    values: { shape: 'square-to-round', baseW: 60, baseD: 40, topD: 30, height: 30, t: 30, r: 2, k: 0.44 },
    preview: 'ok',
  } as unknown as Active;
  const badGuard = evaluateHudDomainGuards(badActive, 'ko');
  assert.equal(badGuard.domainBlocked, true);
  assert.match(badGuard.domainErrorSummary ?? '', /15 mm|14\.9 mm/);
  assert.throws(() => wrappedLoftCmd.build!(ctx, badActive.values), /SHEET_VALUE/);

  const goodActive = { ...badActive, values: { ...badActive.values, t: 2 } } as unknown as Active;
  assert.equal(evaluateHudDomainGuards(goodActive, 'ko').domainBlocked, false);

  // 3. Re-edit gizmo wrapper restores all 3 arrow handles (height, baseW, topD)
  const docBuilt = wrappedLoftCmd.build!(ctx, goodActive.values);
  const loftIdx = docBuilt.nodes.findIndex(n => n.kind === 'sheet-lofted-flange');
  assert.ok(loftIdx >= 0);
  const baseEdit = editCommand(loftIdx, docBuilt.nodes, docBuilt);
  assert.ok(baseEdit, 'sheet-lofted-flange must have an editCommand');
  const wrappedEdit = withSheetLoftedFlangeEditHandles(baseEdit!, loftIdx, docBuilt.nodes);
  const editHandles = wrappedEdit.handles!({ ...ctx, doc: docBuilt }, { height: 30, baseW: 60, topD: 30 });
  assert.deepEqual(editHandles.map(h => h.key), ['height', 'baseW', 'topD']);
});

test('#1540: Surface Revolve, Surface Sweep, Sheet Jog, and Lip & Groove re-edit 3D gizmos, angle/scale bounds, and KO/EN ratio copy', () => {
  const emptySel = { bodies: [], faces: [], edges: [], sketches: [], vertices: [] };

  // 1. Surface Revolve: angle rule (1..360°), Hero angle param, and 3D rotational arc gizmos on re-edit
  const revSk: SketchNode = {
    kind: 'sketch',
    profile: 'polygon',
    points: [[15, 0], [15, 25]],
    closed: false,
    plane: { origin: [0, 0, 0], normal: [0, -1, 0], xAxis: [1, 0, 0] },
  };
  let revDoc = withNode(emptyDoc(), revSk);
  revDoc = withNode(revDoc, {
    kind: 'surface-revolve',
    version: 1,
    sketch: 0,
    axis: { origin: [0, 0], direction: 'y' },
    angle: 360,
  } as never);
  const revEv = evaluateDoc(revDoc, 1);
  assert.ok(revEv.ok && revEv.bodies.length === 1, 'surface-revolve doc should evaluate');
  const revRule = historyNumberRule(revDoc.nodes, 1, 'angle');
  assert.deepEqual(revRule, { rangeMin: 1, rangeMax: 360, unit: 'deg' });
  assert.equal(featureNumberInvalid(0, revRule!), true);
  assert.equal(featureNumberInvalid(400, revRule!), true);
  assert.equal(featureNumberInvalid(225, revRule!), false);
  assert.equal(featureNumberInvalid(360, revRule!), false);

  const idleOf = (doc: typeof revDoc, bodies: readonly BodyResult[], editNode: number) =>
    resolveIdleEditCommand({
      active: null,
      sketch: null,
      rendering: false,
      drawing: false,
      measure: null,
      assemblyDraft: null,
      instanceCount: 0,
      selection: { ...emptySel, bodies: [0] },
      editNode,
      bodies,
      evaluated: doc,
      doc,
      marker: null,
    });
  const revIdle = idleOf(revDoc, revEv.bodies, 1);
  assert.ok(revIdle, 'surface-revolve must produce an idle re-edit command');
  const revHandles = revIdle!.handles!({ doc: revDoc, bodies: revEv.bodies, selection: emptySel }, { angle: 360, direction: 'one' });
  assert.equal(revHandles.length, 1);
  assert.equal(revHandles[0]?.key, 'angle');
  assert.equal(revHandles[0]?.min, 1);
  assert.equal(revHandles[0]?.max, 360);
  assert.ok(revHandles[0]?.arc, 'surface-revolve re-edit must attach a 3D rotational arc gizmo');
  const revTwoHandles = revIdle!.handles!({ doc: revDoc, bodies: revEv.bodies, selection: emptySel }, { angle: 180, angle2: 90, direction: 'two' });
  assert.deepEqual(revTwoHandles.map(h => h.key), ['angle', 'angle2']);
  const revHero = resolveSelectedFeatureHero({
    doc: revDoc,
    bodies: revEv.bodies,
    selection: { ...emptySel, bodies: [0] },
    editNode: null,
  });
  assert.equal(revHero?.nodeIndex, 1);
  assert.equal(revHero?.params[0]?.key, 'angle');
  assert.equal(revHero?.params[0]?.min, 1);
  assert.equal(revHero?.params[0]?.max, 360);

  // 2. Surface Sweep: create & re-edit 3D Twist ring + End scale arrow, continuous [0.05, 20] ratio copy (never integer)
  const swProf: SketchNode = {
    kind: 'sketch',
    profile: 'polygon',
    points: [[-6, 0], [6, 0]],
    closed: false,
    plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] },
  };
  const swPath: SketchNode = {
    kind: 'sketch',
    profile: 'polygon',
    points: [[0, 0], [0, 35]],
    closed: false,
    plane: { origin: [0, 0, 0], normal: [0, -1, 0], xAxis: [1, 0, 0] },
  };
  let swDoc = withNode(emptyDoc(), swProf);
  swDoc = withNode(swDoc, swPath);
  const swCreateSpecs = resolveSurfaceSweepGizmoSpecs(
    {
      cmd: { id: 'surface-sweep' },
      ctx: { doc: swDoc, bodies: [], selection: { ...emptySel, sketches: [0, 1] } },
      values: { order: 'ab', twistAngle: 45, endScale: 1.5 },
    },
    [],
  );
  assert.ok(swCreateSpecs, 'surface-sweep creation must synthesize 3D twist ring & endScale arrow');
  assert.equal(swCreateSpecs!.scaleHandle.key, 'endScale');
  assert.equal(swCreateSpecs!.scaleHandle.min, 0.05);
  assert.equal(swCreateSpecs!.scaleHandle.max, 20);
  assert.equal(swCreateSpecs!.scaleHandle.step, 0.05);
  assert.equal(swCreateSpecs!.twistRing.value, 45);

  swDoc = withNode(swDoc, {
    kind: 'surface-sweep',
    version: 1,
    profile: 0,
    path: 1,
    twistAngle: 45,
    endScale: 1.5,
  } as never);
  const swEv = evaluateDoc(swDoc, 1);
  assert.ok(swEv.ok && swEv.bodies.length === 1, 'surface-sweep doc should evaluate');
  const swRule = historyNumberRule(swDoc.nodes, 2, 'endScale');
  assert.deepEqual(swRule, { rangeMin: 0.05, rangeMax: 20, unit: 'ratio' });
  assert.equal(featureNumberInvalid(1.5, swRule!), false);
  assert.equal(featureNumberInvalid(0, swRule!), true);
  assert.equal(featureNumberInvalid(-1, swRule!), true);
  assert.equal(featureNumberRange(swRule!, 'ko'), '0.05~20 사이의 배율(실수)');
  assert.equal(featureNumberRange(swRule!, 'en'), 'Scale factor from 0.05 to 20 (decimal)');

  const swIdle = idleOf(swDoc, swEv.bodies, 2);
  assert.ok(swIdle, 'surface-sweep must produce an idle re-edit command');
  const swEditFields = swIdle!.fields!({ doc: swDoc, bodies: swEv.bodies, selection: emptySel }, { twistAngle: 45, endScale: 1.5 });
  const endScaleField = swEditFields.find(f => f.key === 'endScale');
  assert.equal(endScaleField?.kind, 'ratio');
  assert.equal(endScaleField?.min, 0.05);
  assert.equal(endScaleField?.max, 20);
  assert.equal(endScaleField?.step, 0.05);
  const swEditHandles = swIdle!.handles!({ doc: swDoc, bodies: swEv.bodies, selection: emptySel }, { twistAngle: 45, endScale: 1.5 });
  assert.ok(swEditHandles.some(h => h.key === 'endScale'), 'surface-sweep re-edit must attach endScale arrow handle');
  const swNodeSpecs = resolveSurfaceSweepGizmoSpecsFromNode(swDoc.nodes[2], swDoc, swEv.bodies, { twistAngle: 45, endScale: 1.5 });
  assert.ok(swNodeSpecs, 'surface-sweep re-edit specs must resolve');
  let patchedTwist: Record<string, unknown> | null = null;
  const swGizmo = buildHistoryEditTransformGizmo({
    targetNode: swDoc.nodes[2]!,
    editBody: swEv.bodies[0]!,
    idleDefaults: { twistAngle: 45, endScale: 1.5 },
    dragFrom: { current: null },
    startHistoryEdit: patch => { patchedTwist = patch; },
    doc: swDoc,
    bodies: swEv.bodies,
    locale: 'ko',
  });
  assert.ok(swGizmo?.turnRings?.some(r => r.id === 'sweep-twist'), 'surface-sweep idle re-edit must mount 3D twist turnRing');
  swGizmo!.onTurnRing!(0, 15, true);
  assert.equal((patchedTwist as Record<string, unknown> | null)?.twistAngle, 60);
  const swHero = resolveSelectedFeatureHero({
    doc: swDoc,
    bodies: swEv.bodies,
    selection: { ...emptySel, bodies: [0] },
    editNode: null,
  });
  assert.equal(swHero?.nodeIndex, 2, 'Inspector Feature Hero must resolve surface-sweep node index for Edit Feature');

  // 3. Sheet Jog: re-edit 3D offset & length arrow handles + angle/offset rules + Feature Hero node resolution
  const plateSk: SketchNode = {
    kind: 'sketch',
    profile: 'rectangle',
    min: [-40, -25],
    max: [40, 25],
    plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] },
  };
  let jogDoc = withNode(emptyDoc(), plateSk);
  jogDoc = withNode(jogDoc, {
    kind: 'sheet-base',
    sketch: 0,
    thickness: 2,
    bendRadius: 2,
    kFactor: 0.44,
  } as never);
  const plateEv = evaluateDoc(jogDoc, 1);
  assert.ok(plateEv.ok && plateEv.bodies.length === 1);
  const jogEdge = plateEv.bodies[0]!.mesh.edges.find(e => e.straight && Math.abs(e.a[2] - e.b[2]) < 1e-4 && e.a[2] > 1.5);
  assert.ok(jogEdge, 'plate must have a top straight edge for sheet-jog');
  jogDoc = withNode(jogDoc, {
    kind: 'sheet-jog',
    parent: { node: jogDoc.nodes.length - 1, side: 'solid' },
    edges: [jogEdge!.names[0]!],
    offset: 12,
    length: 15,
    angle: 90,
  } as never);
  const jogIdx = jogDoc.nodes.length - 1;
  const jogEv = evaluateDoc(jogDoc, 1);
  assert.ok(jogEv.ok && jogEv.bodies.length === 1, 'sheet-jog doc should evaluate');
  assert.equal(historyNumberRule(jogDoc.nodes, jogIdx, 'offset'), 'positive');
  assert.equal(historyNumberRule(jogDoc.nodes, jogIdx, 'length'), 'positive');
  assert.deepEqual(historyNumberRule(jogDoc.nodes, jogIdx, 'angle'), { rangeMin: 15, rangeMax: 90, unit: 'deg' });
  const jogIdle = idleOf(jogDoc, jogEv.bodies, jogIdx);
  assert.ok(jogIdle, 'sheet-jog must produce an idle re-edit command');
  const jogHandles = jogIdle!.handles!({ doc: jogDoc, bodies: jogEv.bodies, selection: emptySel }, { offset: 12, length: 15, angle: 90, direction: 'up' });
  assert.deepEqual(jogHandles.map(h => h.key), ['offset', 'length']);
  const jogHero = resolveSelectedFeatureHero({
    doc: jogDoc,
    bodies: jogEv.bodies,
    selection: { ...emptySel, bodies: [0] },
    editNode: null,
  });
  assert.equal(jogHero?.nodeIndex, jogIdx, 'Inspector Feature Hero must resolve sheet-jog node index for Edit Feature');

  // 4. Plastic Lip & Groove: re-edit 3D lipHeight & lipThickness arrow handles
  let lipDoc = rectanglePart(40, 40, 20);
  const boxEv = evaluateDoc(lipDoc, 1);
  const topFace = boxEv.bodies[0]!.mesh.faces.find(f => f.normal[2] > 0.9)!;
  lipDoc = withNode(lipDoc, { kind: 'shell', parent: { node: 1, side: 'solid' }, open: [topFace.name], thickness: 2 } as never);
  const shellEv = evaluateDoc(lipDoc, 1);
  assert.ok(shellEv.ok && shellEv.bodies.length === 1);
  const rimFace = shellEv.bodies[0]!.mesh.faces.find(f => f.normal[2] > 0.9 && f.centroid[2] > 19)!;
  lipDoc = withNode(lipDoc, {
    kind: 'lip-groove',
    parent: { node: 2, side: 'solid' },
    face: rimFace.name,
    lipHeight: 8,
    lipThickness: 1.5,
    clearance: 0.2,
    side: 'inner',
    mode: 'lip',
  } as never);
  const lipIdx = lipDoc.nodes.length - 1;
  const lipEv = evaluateDoc(lipDoc, 1);
  assert.ok(lipEv.ok && lipEv.bodies.length === 1, 'lip-groove doc should evaluate');
  const lipIdle = idleOf(lipDoc, lipEv.bodies, lipIdx);
  assert.ok(lipIdle, 'lip-groove must produce an idle re-edit command');
  const lipHandles = lipIdle!.handles!({ doc: lipDoc, bodies: lipEv.bodies, selection: emptySel }, { lipHeight: 8, lipThickness: 1.5, mode: 'lip' });
  assert.deepEqual(lipHandles.map(h => h.key), ['lipHeight', 'lipThickness']);
  const grooveHandles = lipIdle!.handles!({ doc: lipDoc, bodies: lipEv.bodies, selection: emptySel }, { lipHeight: 8, lipThickness: 1.5, mode: 'groove' });
  assert.deepEqual(grooveHandles.map(h => h.key), ['lipHeight', 'lipThickness']);
  assert.ok(lipHandles[0]!.dir[2] * grooveHandles[0]!.dir[2] < 0, 'groove mode must invert lipHeight handle direction relative to lip mode');

  // Verify direct wrapper exports are callable
  assert.equal(typeof withSurfaceRevolveEditHandles, 'function');
  assert.equal(typeof withSurfaceSweepEditHandles, 'function');
  assert.equal(typeof withSheetJogEditHandles, 'function');
  assert.equal(typeof withLipGrooveEditHandles, 'function');
});

test('#1912 & #1890: Invalid Hole diameter (0/-5) and oversized Boss (Ø999) immediately refuse instead of hanging on Computing', async () => {
  const { commandNumberRule, featureNumberInvalid } = await import('../src/app/featureNumberInput');
  const { resolvePlasticFaceBoundViolation } = await import('../src/app/gizmoSafeLimits');
  const { resolveHudStatusBadgeState } = await import('../src/ui/Hud');

  // 1. Hole positive-only validation catches d=0 and d=-5 synchronously before worker preview
  const holeDiaRule = commandNumberRule('hole', 'd');
  assert.equal(holeDiaRule, 'positive');
  assert.equal(featureNumberInvalid(0, holeDiaRule!), true);
  assert.equal(featureNumberInvalid(-5, holeDiaRule!), true);
  assert.equal(featureNumberInvalid(6, holeDiaRule!), false);
  assert.equal(commandNumberRule('hole', 'depth'), 'positive');
  assert.equal(commandNumberRule('hole', 'csd'), 'positive');
  assert.equal(commandNumberRule('hole', 'cd'), 'positive');
  assert.equal(commandNumberRule('hole', 'ch'), 'positive');

  // 2. Boss outerDiameter=999 on 40x40x20 box is caught synchronously by resolvePlasticFaceBoundViolation
  const boxDoc = rectanglePart(40, 40, 20);
  const ev = evaluateDoc(boxDoc, 1);
  assert.equal(ev.ok, true);
  const topIdx = ev.bodies[0]!.mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.9);
  const bossOversizeActive = {
    cmd: { id: 'mounting-boss' },
    ctx: { doc: boxDoc, bodies: ev.bodies, selection: { faces: [{ body: 0, face: topIdx }], edges: [], bodies: [] } },
    values: { outerDiameter: 999, height: 14 },
  } as unknown as Active;
  const violation = resolvePlasticFaceBoundViolation(bossOversizeActive, ev.bodies);
  assert.ok(violation, 'Boss Ø999 on 40x40 face must emit a synchronous BOSS_BOUNDS_LIMIT violation');
  assert.equal(violation!.diagnosticCode, 'BOSS_BOUNDS_LIMIT');
  assert.equal(violation!.fieldKey, 'outerDiameter');
  assert.equal(violation!.faceSpanMm, 40);
  assert.ok(violation!.limit <= 40);

  // 3. HUD status badge clears 'busy' ('계산 중…') to 'refused' ('거부됨') when domainRefused is true
  const badgeWhenBusyAndRefused = resolveHudStatusBadgeState({
    hasVisibleExprError: false,
    revolveAngleInvalid: false,
    draftAngleInvalid: false,
    domainRefused: true,
    hasExprDraft: false,
    hasSelectionGuidance: false,
    preview: 'busy',
  });
  assert.equal(badgeWhenBusyAndRefused.statusClass, 'error');
  assert.equal(badgeWhenBusyAndRefused.statusContract, 'invalid');
  assert.equal(badgeWhenBusyAndRefused.labelKind, 'refused');

  const badgeWhenError = resolveHudStatusBadgeState({
    hasVisibleExprError: false,
    revolveAngleInvalid: false,
    draftAngleInvalid: false,
    domainRefused: false,
    hasExprDraft: false,
    hasSelectionGuidance: false,
    preview: 'error',
  });
  assert.equal(badgeWhenError.statusClass, 'error');
  assert.equal(badgeWhenError.labelKind, 'refused');
});

test('#1857 & #1856: SubD box negative/excessive inputs fail fast and Sheet Corner Relief caps oversized 20 mm notches', async () => {
  const {
    computeSheetCornerReliefMaxSafeSizeMmFromCtx,
    SUBD_BOX_MAX_QUADS_PER_SIDE,
    validateSubdBoxValues,
  } = await import('../src/app/gizmoSafeLimits');

  // SubD box validation (#1857)
  assert.equal(validateSubdBoxValues({ w: 30, d: 20, h: 16, n: 3 }), null);
  const negW = validateSubdBoxValues({ w: -10, d: 20, h: 16, n: 3 });
  assert.equal(negW?.kind, 'dimensions');
  assert.equal(negW?.fieldKey, 'w');
  const hugeN = validateSubdBoxValues({ w: 30, d: 20, h: 16, n: 100 });
  assert.equal(hugeN?.kind, 'quads');
  assert.equal(hugeN?.fieldKey, 'n');
  assert.equal(hugeN?.max, SUBD_BOX_MAX_QUADS_PER_SIDE);
  assert.equal(validateSubdBoxValues({ w: 30, d: 20, h: 16, n: 0 })?.kind, 'quads');

  // Sheet corner relief safe upper bound (#1856): 80x60x2 mm plate, R=1.5 mm, 25 mm flange
  const mockSheetBody = {
    sheet: { thickness: 2, bendRadius: 1.5 },
    mesh: { bounds: { min: [0, 0, 0], max: [80, 60, 25] } },
  } as unknown as Parameters<typeof computeSheetCornerReliefMaxSafeSizeMmFromCtx>[1][number];
  const maxSafe = computeSheetCornerReliefMaxSafeSizeMmFromCtx({ bodies: [0] }, [mockSheetBody]);
  assert.ok(maxSafe !== null, 'expected finite safe limit for sheet-metal corner relief');
  assert.ok(maxSafe >= 3.5, `default R+T (3.5 mm) must be allowed, got maxSafe=${maxSafe}`);
  assert.ok(maxSafe < 20, `excessive 20 mm relief must exceed safe limit, got maxSafe=${maxSafe}`);
});

test('#2036 & #2019: hem ignores L-shaped thickness rim faces, flange re-edit gizmo tracks real flange tip on all 4 sides, K-factor KO unified, and offset-plane edit deduplicates preview', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const { evaluateDoc } = await import('@barocss/cad-model/engine');
  const { editCommand } = await import('@barocss/cad-model/app');
  const { buildConstructionPlaneVisuals } = await import('../src/viewport/constructionPlanes');
  const { formatTreeFeatureLabel } = await import('../src/i18n/fieldsRibbonI18n');
  const { withOffsetPlaneEditHandles, withSheetFlangeEditHandles } = await import('../src/viewport/gizmos/historyEditGizmo');
  const { resolveSheetHemMaxSafeLengthMm } = await import('../src/app/gizmoSafeLimits');

  // 1. Hem safe limit on 80x50x1.5 plate with 25 mm 90° and 45° flanges (#2036)
  for (const angle of [90, 45]) {
    const doc = {
      format: 'barocss-cad-model',
      schema: 3,
      units: 'mm',
      parameters: {},
      nodes: [
        { kind: 'sketch', id: 'n0', profile: 'rectangle', min: [0, 0], max: [80, 50] },
        { kind: 'sheet-base', id: 'n1', sketch: 0, thickness: 1.5, bendRadius: 1.5, kFactor: 0.5 },
        { kind: 'sheet-flange', id: 'n2', parent: { node: 1, side: 'solid' }, edges: ['n1.side0|n1.top'], length: 25, angle },
      ],
      outputs: { b1: { node: 2, side: 'solid' } },
      nextId: 3,
    } as const;
    const ev = evaluateDoc(doc as never, 0);
    assert.ok(ev.ok && ev.bodies.length === 1);
    const body = ev.bodies[0]!;
    const side3TopIdx = body.mesh.edges.findIndex(e => e.names.includes('n1.side3|n1.top'));
    assert.ok(side3TopIdx >= 0, `expected n1.side3|n1.top edge at angle ${angle}`);
    const hemOnBase = {
      cmd: commands.find(c => c.id === 'sheet-hem')!,
      ctx: { doc, bodies: [body], selection: { bodies: [], faces: [], edges: [{ body: 0, edge: side3TopIdx }] } },
      values: { hemType: 'open', length: 8 },
      preview: 'ok',
    } as unknown as Active;
    const safeLen = resolveSheetHemMaxSafeLengthMm(hemOnBase, [body]);
    assert.ok(safeLen !== null && safeLen > 50, `expected base-plate hem safe limit > 50 mm at ${angle}°, got ${safeLen}`);

    // Flange tip edge stays bounded by the 25 mm flange leg (not base plate).
    const tipEdgeIdx = body.mesh.edges.findIndex(e => e.names.includes('n2.leg.outer|n2.tip'));
    assert.ok(tipEdgeIdx >= 0, `expected n2.leg.outer|n2.tip edge at angle ${angle}`);
    const hemOnFlange = {
      ...hemOnBase,
      ctx: { doc, bodies: [body], selection: { bodies: [], faces: [], edges: [{ body: 0, edge: tipEdgeIdx }] } },
    } as unknown as Active;
    const flangeSafe = resolveSheetHemMaxSafeLengthMm(hemOnFlange, [body]);
    assert.ok(flangeSafe !== null && flangeSafe >= 15 && flangeSafe <= 25, `expected flange hem safe limit ~18–21 mm at ${angle}°, got ${flangeSafe}`);
  }

  // 2. Flange re-edit gizmo anchors on the actual built flange tip for all 4 base edges (#2036)
  for (const edgeName of ['n1.side0|n1.top', 'n1.side1|n1.top', 'n1.side2|n1.top', 'n1.side3|n1.top']) {
    const doc = {
      format: 'barocss-cad-model',
      schema: 3,
      units: 'mm',
      parameters: {},
      nodes: [
        { kind: 'sketch', id: 'n0', profile: 'rectangle', min: [0, 0], max: [80, 50] },
        { kind: 'sheet-base', id: 'n1', sketch: 0, thickness: 1.5, bendRadius: 1.5, kFactor: 0.5 },
        { kind: 'sheet-flange', id: 'n2', parent: { node: 1, side: 'solid' }, edges: [edgeName], length: 25, angle: 90 },
      ],
      outputs: { b1: { node: 2, side: 'solid' } },
      nextId: 3,
    } as const;
    const ev = evaluateDoc(doc as never, 0);
    assert.ok(ev.ok && ev.bodies.length === 1);
    const body = ev.bodies[0]!;
    const tipFace = body.mesh.faces.find(f => f.name === 'n2.tip')!;
    assert.ok(tipFace, `expected n2.tip face for ${edgeName}`);
    const rawEdit = editCommand(2, doc.nodes as never, doc as never)!;
    const wrapped = withSheetFlangeEditHandles(rawEdit, 2, doc.nodes as never);
    const handles = wrapped.handles!(
      { doc: doc as never, bodies: [body], selection: { bodies: [0], faces: [], edges: [] } },
      { length: 25, angle: 90 },
    );
    const lenHandle = handles.find(h => h.key === 'length');
    assert.ok(lenHandle, `expected length handle for ${edgeName}`);
    const distToTip = Math.hypot(
      lenHandle.at[0] - tipFace.centroid[0],
      lenHandle.at[1] - tipFace.centroid[1],
      lenHandle.at[2] - tipFace.centroid[2],
    );
    assert.ok(distToTip < 1.5, `flange re-edit length handle deviated ${distToTip.toFixed(2)} mm from n2.tip on ${edgeName}`);
  }

  // 3. KO K-팩터 terminology parity & tree label localization (#2036, #2019)
  const labsKo = JSON.parse(readFileSync(resolve(import.meta.dirname, '../src/i18n/locales/ko/labs.json'), 'utf8'));
  const modelingKo = JSON.parse(readFileSync(resolve(import.meta.dirname, '../src/i18n/locales/ko/modeling.json'), 'utf8'));
  const mfgKo = JSON.parse(readFileSync(resolve(import.meta.dirname, '../src/i18n/locales/ko/manufacture-cam.json'), 'utf8'));
  const formingKo = JSON.parse(readFileSync(resolve(import.meta.dirname, '../src/i18n/locales/ko/simulate-forming.json'), 'utf8'));
  assert.equal(labsKo['v0523.sheet.kFactor'], 'K-팩터');
  assert.ok(!String(labsKo['v0523.sheet.outOfRange']).includes('K-계수'));
  assert.ok(!String(modelingKo['flatPattern.ruleSourceK']).includes('K-계수'));
  assert.ok(!String(mfgKo['sheetLab.enclosure.alloyKFactor']).includes('K-계수'));
  assert.ok(!String(formingKo['sheetLab.brake.kFactor']).includes('K-계수'));
  assert.equal(formatTreeFeatureLabel('Copy surface (1 face)', 'ko'), '곡면 복사 (면 1개)');
  assert.equal(formatTreeFeatureLabel('COPY SURFACE (1 FACE)', 'ko'), '곡면 복사 (면 1개)');
  assert.match(formatTreeFeatureLabel('Sheet Base 1 · Side 3', 'ko'), /판금 베이스 1.*측면 3/);

  // 4. Editing an offset-plane replaces its committed visual instead of rendering overlapping duplicate (#2019)
  const planeDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      {
        kind: 'offset-plane',
        id: 'p0',
        source: { kind: 'plane', plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] } },
        offset: 30,
      },
    ],
    outputs: {},
    nextId: 1,
  } as const;
  const rawPlaneEdit = editCommand(0, planeDoc.nodes as never, planeDoc as never)!;
  const wrappedPlaneEdit = withOffsetPlaneEditHandles(rawPlaneEdit, 0, planeDoc.nodes as never);
  const planeActive = {
    cmd: wrappedPlaneEdit,
    ctx: { doc: planeDoc, bodies: [], selection: { bodies: [], faces: [], edges: [] } },
    values: { ...(wrappedPlaneEdit.defaults?.({ doc: planeDoc, bodies: [], selection: { bodies: [], faces: [], edges: [] } } as never) ?? {}), offset: 30 },
    preview: 'ok',
  } as unknown as Active;
  const visuals = buildConstructionPlaneVisuals(planeDoc as never, planeActive, null);
  assert.equal(visuals.length, 1, `expected single deduplicated preview visual for offset-plane edit, got ${visuals.length}`);
  assert.equal(visuals[0]?.preview, true);
});

test('#2012 & #2010: rib hides idle gizmo and humanizes n2.floor, vent clamps default UV inside wall bounds, spring caps wire Ø < coil Ø, and gear validates teeth synchronously', async () => {
  const { evaluateDoc } = await import('@barocss/cad-model/engine');
  const {
    clampVentDefaultsToFaceBounds,
    resolveProactiveFieldMax,
    validateSpringValues,
  } = await import('../src/app/gizmoSafeLimits');
  const { evaluateHudDomainGuards } = await import('../src/ui/hudDomainGuards');
  const { formatTreeFeatureLabel } = await import('../src/i18n/fieldsRibbonI18n');
  const { resolveIdleEditCommand } = await import('../src/viewport/gizmos/historyEditGizmo');

  // 1. Rib face label humanization (#2012)
  assert.match(formatTreeFeatureLabel('Rib · Top n2.floor · 20 × 2 × 5 mm', 'ko'), /바닥면/);
  assert.ok(!formatTreeFeatureLabel('Rib · Top n2.floor · 20 × 2 × 5 mm', 'ko').includes('n2.floor'));

  // 2. Rib edit gizmo MUST be hidden when NOT actively editing that rib (#2012)
  const ribDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      { kind: 'sketch', id: 'n0', profile: 'rectangle', min: [0, 0], max: [80, 50] },
      { kind: 'extrude', id: 'n1', sketch: 0, height: 20 },
      { kind: 'rib', id: 'n2', parent: { node: 1, side: 'solid' }, min: [30, 24, 2], max: [50, 26, 7], sigs: { 'n1.top': { p: [40, 25, 2], d: [0, 0, 1] } } },
    ],
    outputs: { b1: { node: 2, side: 'solid' } },
    nextId: 3,
  } as const;
  const idleRibBase = {
    active: null,
    sketch: null,
    rendering: false,
    drawing: false,
    measure: false,
    assemblyDraft: null,
    instanceCount: 0,
    idleEditDisabled: false,
    selection: { bodies: [0], faces: [], edges: [] },
    bodies: [{ key: 'b1', ref: { node: 2, side: 'solid' } }],
    evaluated: { nodes: ribDoc.nodes },
    doc: ribDoc,
    marker: null,
  };
  assert.equal(resolveIdleEditCommand({ ...idleRibBase, editNode: null } as never), null, 'rib gizmo must NOT linger when editNode !== 2');
  const activeRibEdit = resolveIdleEditCommand({ ...idleRibBase, editNode: 2 } as never);
  assert.ok(activeRibEdit?.handles, 'rib gizmo must still mount while actively editing node 2');

  // 3. Vent default center UV clamped inside shelled enclosure inner back wall (#2012)
  const shellDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      { kind: 'sketch', id: 'n0', profile: 'rectangle', min: [0, 0], max: [80, 50] },
      { kind: 'extrude', id: 'n1', sketch: 0, height: 20 },
      { kind: 'shell', id: 'n2', parent: { node: 1, side: 'solid' }, thickness: 2.5, open: ['n1.top'] },
    ],
    outputs: { b1: { node: 2, side: 'solid' } },
    nextId: 3,
  } as const;
  const shellEv = evaluateDoc(shellDoc as never, 0);
  assert.ok(shellEv.ok && shellEv.bodies.length === 1);
  const shellBody = shellEv.bodies[0]!;
  const innerBackIdx = shellBody.mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[1] < -0.9 && f.centroid[1] > 40);
  assert.ok(innerBackIdx >= 0, 'expected inner back wall face on shelled enclosure');
  const clampedVent = clampVentDefaultsToFaceBounds(
    { bodies: [shellBody], selection: { bodies: [], faces: [{ body: 0, face: innerBackIdx }], edges: [] } },
    { pattern: 'linear', boundary: 'rectangle', width: 40, height: 10, x: 40, y: 19.5 },
  );
  assert.ok(Number(clampedVent.y) <= 15, `expected clamped vent center V <= 15 mm, got ${clampedVent.y}`);
  const ventCmd = commands.find(c => c.id === 'vent')!;
  const ventGuard = evaluateHudDomainGuards(
    {
      cmd: ventCmd,
      ctx: { doc: shellDoc, bodies: [shellBody], selection: { bodies: [], faces: [{ body: 0, face: innerBackIdx }], edges: [] } },
      values: clampedVent,
      preview: 'ok',
    } as unknown as Active,
    'ko',
  );
  assert.equal(ventGuard.domainBlocked, false, `clamped vent defaults must open valid, got: ${ventGuard.domainErrorSummary}`);

  // 4. Spring physical validation & slider cap (#2010): 0 < wire Ø < mean coil Ø
  assert.equal(validateSpringValues({ d: 2, D: 20 }), null);
  assert.equal(validateSpringValues({ d: 0, D: 20 })?.diagnosticCode, 'SPRING_WIRE_POSITIVE');
  assert.equal(validateSpringValues({ d: -2, D: 20 })?.diagnosticCode, 'SPRING_WIRE_POSITIVE');
  assert.equal(validateSpringValues({ d: 100, D: 20 })?.diagnosticCode, 'SPRING_WIRE_EXCEEDS_COIL');
  const springCmd = commands.find(c => c.id === 'spring')!;
  const spring100 = {
    cmd: springCmd,
    ctx: { doc: { nodes: [] }, bodies: [], selection: { bodies: [], faces: [], edges: [] } },
    values: { type: 'compression', d: 100, D: 20, n: 6, p: 5 },
    preview: 'ok',
  } as unknown as Active;
  const springCap = resolveProactiveFieldMax(spring100, 'd', []);
  assert.ok(springCap !== null && springCap < 20, `spring wire Ø slider must stay < coil Ø (20 mm), got ${springCap}`);
  const springGuard = evaluateHudDomainGuards(spring100, 'ko');
  assert.equal(springGuard.domainBlocked, true);
  assert.match(springGuard.domainErrorSummary ?? '', /평균 코일 지름/);

  // 5. Gear tooth count validation (#2010): 0, -5, 500 blocked with localized range hint
  const gearCmd = commands.find(c => c.id === 'gear')!;
  for (const badTeeth of [0, -5, 500]) {
    const gearGuard = evaluateHudDomainGuards(
      {
        cmd: gearCmd,
        ctx: { doc: { nodes: [] }, bodies: [], selection: { bodies: [], faces: [], edges: [] } },
        values: { m: 2, teeth: badTeeth, b: 10 },
        preview: 'busy',
      } as unknown as Active,
      'ko',
    );
    assert.equal(gearGuard.domainBlocked, true, `gear teeth=${badTeeth} must be blocked`);
    assert.match(gearGuard.domainErrorSummary ?? '', /6~200/);
  }
});

test('#1975, #1966 & #1972: mold split validation, panel-cutout +Z UV frame & real cut, thread Ø8 auto-match & mismatch guard, and KO parity', async () => {
  const { commands } = await import('@barocss/cad-model/app');
  const { evaluateDoc } = await import('@barocss/cad-model/engine');
  const { withStudioCommands } = await import('../src/app/directFaceRevolve');
  const { isMoldToolingBodyName, validateMoldSplitDraftInputs } = await import('../src/ui/designPluginsModel');
  const { hasThreadHoleDiameterMismatch, recommendIsoThreadPreset } = await import('../src/ui/sheetAndThreadControls');
  const { THREAD_CLEARANCE_PRESETS } = await import('../src/ui/threadClearancePresets');
  const { formatTreeFeatureLabel, translateHudStepText } = await import('../src/i18n/fieldsRibbonI18n');
  const { t: studioT } = await import('../src/i18n/studioI18n');

  // 1. Mold split validation (#1975, #1966): rejects padding=999/0 and partingOffset=±999 or outside part [0, 20]
  assert.equal(
    validateMoldSplitDraftInputs({ minDraft: '1.5', padding: '10', partingOffset: '0' }, { basePartingZ: 10, pullRangeMM: [0, 20] }).hasError,
    false,
  );
  assert.equal(
    validateMoldSplitDraftInputs({ minDraft: '1.5', padding: '999', partingOffset: '0' }).issues.padding,
    'range',
  );
  assert.equal(
    validateMoldSplitDraftInputs({ minDraft: '1.5', padding: '0', partingOffset: '0' }).issues.padding,
    'range',
  );
  assert.equal(
    validateMoldSplitDraftInputs({ minDraft: '1.5', padding: '10', partingOffset: '999' }, { basePartingZ: 10, pullRangeMM: [0, 20] }).issues.partingOffset,
    'range',
  );
  assert.equal(
    validateMoldSplitDraftInputs({ minDraft: '1.5', padding: '10', partingOffset: '-999' }, { basePartingZ: 10, pullRangeMM: [0, 20] }).issues.partingOffset,
    'range',
  );
  assert.equal(
    validateMoldSplitDraftInputs({ minDraft: '1.5', padding: '10', partingOffset: '15' }, { basePartingZ: 10, pullRangeMM: [0, 20] }).issues.partingOffset,
    'outsidePart',
  );
  assert.equal(isMoldToolingBodyName('Mesh 돌출 8 · 캐비티'), true);
  assert.equal(isMoldToolingBodyName('Mesh Box · Core'), true);
  assert.equal(isMoldToolingBodyName('박스 1'), false);

  // 2. Panel cutout on +Z top face of 64x32x8 solid (#1966): aligned UV defaults, handles on face, real material cut
  const { emptyDoc, withNode } = await import('@barocss/cad-model/doc');
  let plateDoc = emptyDoc();
  plateDoc = withNode(plateDoc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [64, 32] });
  plateDoc = withNode(plateDoc, { kind: 'extrude', sketch: 0, height: 8, op: 'new' });
  const evPlate = evaluateDoc(plateDoc, 1, 4, false);
  assert.equal(evPlate.ok, true);
  if (!evPlate.ok) return;
  const plateBody = evPlate.bodies[0]!;
  const volBefore = plateBody.volume ?? 0;
  const topFaceIdx = plateBody.mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.99);
  assert.ok(topFaceIdx >= 0, 'plate must have +Z top face');

  const wrappedCutout = withStudioCommands(commands).find(c => c.id === 'panel-cutout')!;
  const cutoutCtx = {
    doc: plateDoc,
    bodies: evPlate.bodies,
    selection: { bodies: [], edges: [], faces: [{ body: 0, face: topFaceIdx }] },
    pick: [56, 16, 8] as [number, number, number],
  };
  const cutoutDefs = wrappedCutout.defaults!(cutoutCtx);
  assert.ok(
    Number(cutoutDefs.x) >= 0 && Number(cutoutDefs.x) <= 64 && Number(cutoutDefs.y) >= 0 && Number(cutoutDefs.y) <= 32,
    `panel-cutout +Z defaults must lie inside 64x32, got (${cutoutDefs.x}, ${cutoutDefs.y})`,
  );
  const cutoutHandles = wrappedCutout.handles!(cutoutCtx, { ...cutoutDefs, x: 44, y: 16, diameter: 12, flatSpan: 10, depth: 4, mountHoleDiameter: 0 });
  const diaHandle = cutoutHandles.find(h => h.key === 'diameter');
  assert.ok(diaHandle && diaHandle.at[0] > 40 && diaHandle.at[0] < 60 && diaHandle.at[1] > 8 && diaHandle.at[1] < 24, `diameter handle must sit on face near (50,16,8), got ${JSON.stringify(diaHandle?.at)}`);
  const cutDoc = wrappedCutout.build!(cutoutCtx, { ...cutoutDefs, x: 44, y: 16, diameter: 12, flatSpan: 10, depth: 4, mountHoleDiameter: 0 });
  const evCut = evaluateDoc(cutDoc, 1, 4, false);
  assert.equal(evCut.ok, true);
  if (!evCut.ok) return;
  const volAfter = evCut.bodies[0]?.volume ?? volBefore;
  assert.ok(volAfter < volBefore - 200, `panel-cutout must remove material on +Z face (before=${volBefore}, after=${volAfter})`);

  // 3. Thread tap-drill match & bore mismatch warning (#1442 + #1972): Ø8 bore gets M10x1.5 warning (needs Ø8.5 mm tap drill)
  const rec8 = recommendIsoThreadPreset(8, false);
  assert.equal(rec8?.designation, 'M10x1.5', `internal thread on Ø8 bore keeps major Ø > 8 (#1442), got ${rec8?.designation}`);
  const recTap = recommendIsoThreadPreset(6.8, false);
  assert.equal(recTap?.designation, 'M8x1.25', `Ø6.8 tap drill must auto-match M8x1.25, got ${recTap?.designation}`);
  assert.equal(hasThreadHoleDiameterMismatch(8, 10, 1.5, false), true, 'M10x1.5 (Ø8.5 tap drill) on Ø8.0 hole must warn as mismatched');
  assert.equal(hasThreadHoleDiameterMismatch(8.5, 10, 1.5, false), false, 'M10x1.5 on Ø8.5 tap drill must match cleanly');
  assert.equal(hasThreadHoleDiameterMismatch(6.8, 8, 1.25, false), false, 'M8x1.25 on Ø6.8 tap drill must match cleanly');
  assert.equal(hasThreadHoleDiameterMismatch(12, 6, 1.0, false), true, 'M6 inside Ø12 hole must warn as mismatched');

  // 4. KO localization & terminology parity (#1975, #1966, #1972)
  assert.deepEqual(THREAD_CLEARANCE_PRESETS.map(p => studioT('ko', p.labelKey)), ['정밀 0', '밀착 0.10', '표준 0.15', '여유 0.25']);
  assert.equal(studioT('ko', 'hud.choice.intersect'), '교집합');
  assert.equal(studioT('ko', 'plastic.floating.boreDiameter'), '내경 Ø');
  assert.equal(formatTreeFeatureLabel('Mesh Extrude 8 · 캐비티', 'ko'), '메시 돌출 8 · 캐비티');
  assert.equal(formatTreeFeatureLabel('Box', 'ko'), '박스');
  assert.equal(formatTreeFeatureLabel('Cylinder 24', 'ko'), '원기둥 24');
  assert.equal(formatTreeFeatureLabel('Intersect 1', 'ko'), '교집합 1');
  assert.equal(translateHudStepText('ko', 'Top · +Z · Box 1 · 윗면'), '윗면 · +Z · 박스 1 · 윗면');
  assert.equal(translateHudStepText('ko', 'Select one horizontal planar face (top, bottom, or shell floor) on a solid body.'), studioT('ko', 'hud.rib.selectFaceGuide'));
  assert.equal(translateHudStepText('ko', 'Counterbore diameter must be greater than the hole diameter.'), studioT('ko', 'hud.hole.validation.counterboreWider'));
  assert.equal(translateHudStepText('ko', 'Text relief: size and depth must resolve to positive native lengths.'), studioT('ko', 'plastic.textRelief.refusal.invalidInput'));
  assert.equal(translateHudStepText('ko', 'No glyph for Unicode scalar U+D55C.'), studioT('ko', 'plastic.textRelief.refusal.missingGlyph'));
  assert.equal(translateHudStepText('ko', 'a hole Ø8'), '구멍 Ø8');
});

test('#1764 / #1762 / #1763: Dome UI safe cap blocks 50 mm on 40x40 box, Text relief re-edit & Tangent plane mount gizmos, and 3-point plane launches with distinct points', () => {
  // 1. Dome UI safe cap blocks 50 mm on 40x40x20 box (cap = 25 mm) while preserving 6 mm & broad #1371 cap
  const docHeader = { format: 'barocss-cad-model', schema: 3, units: 'mm', parameters: {} } as const;
  const boxDoc = {
    ...docHeader,
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [-20, -20], max: [20, 20], id: 'n0' },
      { kind: 'extrude', sketch: 0, height: 20, id: 'n1' },
    ],
    outputs: { b1: { node: 1, side: 'solid' } },
    nextId: 2,
  } as const;
  const ev = evaluateDoc(boxDoc as never);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  const topFaceIdx = ev.bodies[0]!.mesh.faces.findIndex(f => f.normal[2] > 0.9);
  const domeCmd = commands.find(c => c.id === 'face-dome')!;
  const domeActive = {
    cmd: domeCmd,
    ctx: { doc: boxDoc, bodies: ev.bodies, selection: { bodies: [], faces: [{ body: 0, face: topFaceIdx }], edges: [] } },
    values: { height: 50, shape: 'elliptical', direction: 'convex', inset: 0, style: 'continuous' },
    preview: 'ok',
  } as unknown as Active;
  const uiMax = resolveDomeUiMaxSafeHeightMm(domeActive, ev.bodies);
  assert.equal(uiMax, 25, `40x40 box dome UI cap must be 25 mm to block 50 mm, got ${uiMax}`);
  assert.ok(50 > (uiMax ?? Infinity) && 6 <= (uiMax ?? 0));

  // 2. Text relief off-origin face defaults lie inside face bounds (not world 5,5)
  const offsetDoc = {
    ...docHeader,
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [-28, 17], max: [12, 42], id: 'n0' },
      { kind: 'extrude', sketch: 0, height: 8, id: 'n1' },
    ],
    outputs: { b1: { node: 1, side: 'solid' } },
    nextId: 2,
  } as const;
  const evOff = evaluateDoc(offsetDoc as never);
  assert.equal(evOff.ok, true);
  if (!evOff.ok) return;
  const offTop = evOff.bodies[0]!.mesh.faces.findIndex(f => f.normal[2] > 0.9);
  const trCmd = commands.find(c => c.id === 'text-relief')!;
  const trActive = prepareStudioFeatureCommand({
    launch: {
      command: trCmd,
      ctx: { doc: offsetDoc as never, bodies: evOff.bodies, selection: { bodies: [], faces: [{ body: 0, face: offTop }], edges: [] } },
      doc: offsetDoc as never,
      selection: { bodies: [], faces: [{ body: 0, face: offTop }], edges: [] },
    } as never,
    evaluated: offsetDoc as never,
    viewport: { current: null },
    rememberOpener: () => {},
    family: null,
    prepareFillet: () => {},
    join: { available: false, captureOwner: () => false, readScope: () => null },
  });
  assert.ok(Number(trActive.values.x) < -5 && Number(trActive.values.y) > 20, `text-relief defaults must sit on off-origin face (-28..12, 17..42), got (${trActive.values.x}, ${trActive.values.y})`);

  // 3. Three-point plane launches with 3 distinct points & clears stale face selection tag
  const tppCmd = commands.find(c => c.id === 'three-point-plane')!;
  const tppActive = prepareStudioFeatureCommand({
    launch: {
      command: tppCmd,
      ctx: { doc: boxDoc as never, bodies: ev.bodies, selection: { bodies: [], faces: [{ body: 0, face: topFaceIdx }], edges: [] } },
      doc: boxDoc as never,
      selection: { bodies: [], faces: [{ body: 0, face: topFaceIdx }], edges: [] },
    } as never,
    evaluated: boxDoc as never,
    viewport: { current: null },
    rememberOpener: () => {},
    family: null,
    prepareFillet: () => {},
    join: { available: false, captureOwner: () => false, readScope: () => null },
  });
  assert.equal(tppActive.ctx.selection.faces.length, 0, '3-point plane must clear stale unrelated face selection');
  assert.notEqual(tppActive.values.p1Source, tppActive.values.p2Source, 'Point 1 and Point 2 must be distinct on launch');
  assert.notEqual(tppActive.values.p2Source, tppActive.values.p3Source, 'Point 2 and Point 3 must be distinct on launch');
  assert.notEqual(tppActive.values.p1Source, tppActive.values.p3Source, 'Point 1 and Point 3 must be distinct on launch');

  // 4. Cylindrical wrap dynamic +Z axis & emboss/deboss toggle
  const cylDoc = {
    ...docHeader,
    nodes: [{ kind: 'sketch', profile: 'circle', center: [0, 0], radius: 15, id: 'n0' }, { kind: 'extrude', sketch: 0, height: 40, id: 'n1' }],
    outputs: { b1: { node: 1, side: 'solid' } },
    nextId: 2,
  } as const;
  const evCyl = evaluateDoc(cylDoc as never);
  assert.equal(evCyl.ok, true);
  if (!evCyl.ok) return;
  const sideIdx = evCyl.bodies[0]!.mesh.faces.findIndex(f => f.kind === 'curved');
  const wrapCmd = commands.find(c => c.id === 'cylindrical-wrap')!;
  const wrapActive = prepareStudioFeatureCommand({
    launch: {
      command: wrapCmd,
      ctx: { doc: cylDoc as never, bodies: evCyl.bodies, selection: { bodies: [], faces: [{ body: 0, face: sideIdx }], edges: [] } },
      doc: cylDoc as never,
      selection: { bodies: [], faces: [{ body: 0, face: sideIdx }], edges: [] },
    } as never,
    evaluated: cylDoc as never,
    viewport: { current: null },
    rememberOpener: () => {},
    family: null,
    prepareFillet: () => {},
    join: { available: false, captureOwner: () => false, readScope: () => null },
  });
  const wrapSteps = wrapActive.cmd.steps?.(wrapActive.ctx, wrapActive.values) ?? [];
  const regionStep = wrapSteps.find(s => s.label === 'Region');
  assert.ok(regionStep && regionStep.text.includes('+Z'), `cylindrical-wrap Region step must report actual +Z axis, got ${regionStep?.text}`);
  assert.throws(() => wrapActive.cmd.build!(wrapActive.ctx, { ...wrapActive.values, wrapMode: 'deboss' }));
});

test('#1749, #1744, #1738: plastic-rest decimal draft rule, coil pitch/localized title, band chain persistence, boundary-fill/plastic/reverse gizmos, mirror sheet default, transform-face rotate arc & draft undo isolation', async () => {
  const { commandNumberRule, featureNumberInvalid, featureNumberRange } = await import('../src/app/featureNumberInput');
  const { resolveCoilHeight, coilHistoryEditCommand, wrapCoilCommand } = await import('../src/app/coilHistoryEdit');
  const { withBandSurfaceEditCommand, withBoundaryFillEditHandles, withLivingHingeEditHandles, withPlasticRestEditHandles, withReverseSurfaceEditHandles, resolveIdleEditCommand } = await import('../src/viewport/gizmos/historyEditGizmo');
  const { createStudioHistoryControls } = await import('../src/state/studioHistoryControls');
  const { commands } = await import('@barocss/cad-model/app');

  // #1749: plastic-rest draft angle accepts 1.5° decimal and reports degree range, never integer.
  const draftRule = commandNumberRule('plastic-rest', 'draft');
  assert.deepEqual(draftRule, { rangeMin: 0, rangeMax: 25, unit: 'deg' });
  assert.equal(featureNumberInvalid(1.5, draftRule!), false);
  assert.equal(featureNumberInvalid(30, draftRule!), true);
  assert.ok(!featureNumberRange(draftRule!, 'ko').includes('정수'));

  // #1749: coil pitch mode computes height = pitch * revolutions and exposes op/inputMode.
  assert.equal(resolveCoilHeight({ inputMode: 'pitch', pitch: 3.5, revs: 4, h: 20 }), 14);
  const rawCoil = commands.find(c => c.id === 'coil')!;
  const wrappedCoil = wrapCoilCommand(rawCoil);
  const coilFields = typeof wrappedCoil.fields === 'function'
    ? wrappedCoil.fields({ doc: { nodes: [], outputs: {}, version: 1 } as never, bodies: [], selection: { faces: [], edges: [], bodies: [] } } as never, { inputMode: 'pitch' })
    : [];
  assert.ok(coilFields.some(f => f.key === 'pitch'));
  assert.ok(coilFields.some(f => f.key === 'op'));
  const coilEditCmd = coilHistoryEditCommand(1, [
    { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 1, plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] } } as never,
    { kind: 'sweep-curve', sketch: 0, made: { command: 'coil', values: { h: 20, revs: 4 } } } as never,
  ]);
  assert.ok(coilEditCmd && coilEditCmd.label !== '');

  // #1749: mirror defaults to 'separate' for open surface sheets.
  const mirrorCmd = commands.find(c => c.id === 'mirror')!;
  const sheetBody = {
    key: 'b0',
    sheet: true,
    topology: { kind: 'sheet' },
    mesh: { bounds: { min: [0, 0, 0], max: [10, 10, 20] }, faces: [], edges: [], positions: [], indices: [], faceOfVertex: [] },
    ref: { node: 0, side: 'sheet' },
  };
  const mirrorActive = prepareStudioFeatureCommand({
    launch: {
      command: mirrorCmd,
      ctx: { doc: { nodes: [], outputs: {}, version: 1 } as never, bodies: [sheetBody as never], selection: { bodies: [0], faces: [], edges: [] } } as never,
      doc: { nodes: [], outputs: {}, version: 1 } as never,
      selection: { bodies: [0], faces: [], edges: [] },
    },
    evaluated: { nodes: [], outputs: {}, version: 1 } as never,
    viewport: { current: null },
    rememberOpener: () => {},
    family: null,
    prepareFillet: () => {},
    join: { available: false, captureOwner: () => false, readScope: () => null },
  });
  assert.equal(mirrorActive.values.result, 'separate');

  // #1744: band-surface chain persistence + boundary-fill/plastic/reverse gizmo wrappers.
  const bandCmd = withBandSurfaceEditCommand(
    { ...commands.find(c => c.id === 'band-surface')!, id: 'edit', defaults: () => ({ flip: 'no', chain: 'tangent' }), build: c => c.doc } as Command,
    1,
    [
      { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 5, plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] } } as never,
      { kind: 'band-surface', version: 1, a: { node: 0, side: 'sheet', edge: 'e0' }, b: { node: 0, side: 'sheet', edge: 'e1' }, made: { command: 'band-surface', values: { chain: 'single' } } } as never,
    ],
  );
  assert.equal(bandCmd.defaults!({ doc: { nodes: [], outputs: {}, version: 1 } as never, bodies: [], selection: { faces: [], edges: [], bodies: [] } } as never).chain, 'single');

  const bfWrapped = withBoundaryFillEditHandles(
    { id: 'edit', label: 'Boundary fill', group: 'modify', available: () => ({ ok: true }), fields: () => [], build: c => c.doc } as unknown as Command,
    0,
    [{ kind: 'boundary-fill', version: 1, tools: [{ kind: 'plane', origin: [0, 0, 15], normal: [0, 0, 1] }] } as never],
  );
  const bfHandles = bfWrapped.handles?.({ doc: { nodes: [], outputs: {}, version: 1 } as never, bodies: [], selection: { faces: [], edges: [], bodies: [] } } as never, { planeOffset: 15 }) ?? [];
  assert.equal(bfHandles.length, 1);
  assert.equal(bfHandles[0]!.key, 'planeOffset');

  const revWrapped = withReverseSurfaceEditHandles(
    { id: 'edit', label: 'Reverse normal', group: 'modify', available: () => ({ ok: true }), fields: () => [], build: c => c.doc } as unknown as Command,
    0,
    [{ kind: 'reverse-surface', version: 1, parent: { node: 0, side: 'sheet' } } as never],
  );
  assert.equal(typeof revWrapped.handles, 'function');
  const prWrapped = withPlasticRestEditHandles(
    { id: 'edit', label: 'Rest', group: 'modify', available: () => ({ ok: true }), fields: () => [], build: c => c.doc } as unknown as Command,
    0,
    [{ kind: 'plastic-rest', parent: { node: 0, side: 'solid' }, face: 'top', center: [0, 0], width: 20, length: 14, height: 3 } as never],
  );
  assert.equal(typeof prWrapped.handles, 'function');
  const lhWrapped = withLivingHingeEditHandles(
    { id: 'edit', label: 'Living Hinge', group: 'modify', available: () => ({ ok: true }), fields: () => [], build: c => c.doc } as unknown as Command,
    0,
    [{ kind: 'living-hinge', parent: { node: 0, side: 'solid' }, face: 'top', center: [0, 0], hingeLength: 20, hingeWidth: 12, slitWidth: 1, slitPitch: 2, bridgeWidth: 1.5 } as never],
  );
  assert.equal(typeof lhWrapped.handles, 'function');

  // #1749: featureDraft.isolated blocks popping root document commit when NodeEditor is open at clean baseline.
  let docReplayed = 0;
  let isolatedCalled = 0;
  const hc = createStudioHistoryControls({
    document: {
      current: { nodes: [], outputs: {}, version: 1 } as never,
      undo: [{ doc: { nodes: [], outputs: {}, version: 1 } as never }],
      redo: [],
      replay: () => { docReplayed += 1; },
    },
    sketch: { editing: false, availability: null, replay: () => {} },
    cage: null,
    skeleton: null,
    featureDraft: {
      dirty: false,
      isolated: true,
      undo: () => {},
      onIsolatedBoundary: () => { isolatedCalled += 1; },
    },
  });
  hc.replay(false);
  assert.equal(docReplayed, 0);
  assert.equal(isolatedCalled, 1);

  // #1738: transform-face rotate re-edit emits true rotational arc gizmo.
  const tfDoc = {
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [40, 30], plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] } },
      { kind: 'extrude', sketch: 0, height: 20 },
      { kind: 'transform-face', parent: { node: 1, side: 'solid' }, faces: ['f0'], mode: 'rotate', pivot: [0, 0, 10], axis: [0, 0, 1], angle: 10 },
    ],
    outputs: {},
    version: 1,
  };
  const tfBody = {
    key: 'b1',
    ref: { node: 1, side: 'solid' },
    mesh: {
      bounds: { min: [0, 0, 0], max: [40, 30, 20] },
      faces: [{ name: 'f0', centroid: [40, 15, 10], normal: [1, 0, 0], kind: 'plane' }],
      edges: [],
      positions: [],
      indices: [],
      faceOfVertex: [],
    },
  };
  const tfCmd = resolveIdleEditCommand({
    active: false,
    sketch: false,
    rendering: false,
    drawing: false,
    measure: false,
    assemblyDraft: false,
    instanceCount: 0,
    idleEditDisabled: false,
    selection: { faces: [], edges: [], bodies: [] },
    editNode: 2,
    bodies: [tfBody as never],
    evaluated: tfDoc as never,
    doc: tfDoc as never,
    marker: null,
  });
  const tfHandles = tfCmd?.handles?.({ doc: tfDoc as never, bodies: [tfBody as never], selection: { faces: [], edges: [], bodies: [] } } as never, { angle: 10 }) ?? [];
  assert.equal(tfHandles.length, 1);
  assert.ok(tfHandles[0]!.arc, 'transform-face rotate re-edit must attach an arc handle');
  assert.deepEqual(tfHandles[0]!.arc!.axis, [0, 0, 1]);
});

test('subd-box quads bound is 1..10, draft hero slider is -44..44, and closed-solid CPU picking culls backfaces (#1713, #1698)', async () => {
  const { SUBD_BOX_MAX_QUADS_PER_SIDE, validateSubdBoxValues } = await import('../src/app/gizmoSafeLimits');
  const { resolveSelectedFeatureHero } = await import('../src/ui/featureHeroModel');
  const { describeHistoryAction } = await import('../src/state/studioHistoryControls');
  const { rayHitBodies } = await import('../src/viewport/cpu/cpuPicking');
  const { OrbitCamera } = await import('../src/viewport/camera');

  // 1. SubD Box bounds: w/d/h > 0 and integer n in [1, 10]
  assert.equal(SUBD_BOX_MAX_QUADS_PER_SIDE, 10);
  assert.equal(validateSubdBoxValues({ w: 0, d: 20, h: 10, n: 3 })?.kind, 'dimensions');
  assert.equal(validateSubdBoxValues({ w: 30, d: 20, h: 10, n: 10 }), null);
  assert.equal(validateSubdBoxValues({ w: 30, d: 20, h: 10, n: 11 })?.kind, 'quads');
  assert.equal(validateSubdBoxValues({ w: 30, d: 20, h: 10, n: 100 })?.kind, 'quads');

  // 2. Draft FeatureHero slider stays within -44..44 deg
  const draftDoc = {
    format: 'barocss-cad-model',
    schema: 4,
    units: 'mm',
    parameters: {},
    outputs: {},
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [-10, -10], max: [10, 10] },
      { kind: 'extrude', sketch: 0, height: 10 },
      { kind: 'draft', parent: { node: 1, side: 'solid' }, faces: ['n1.side0'], pull: [0, 0, 1], neutral: 0, angle: 10 },
    ],
  } as never;
  const hero = resolveSelectedFeatureHero({
    doc: draftDoc,
    bodies: [{ key: 'b1', ref: { node: 2, side: 'solid' }, mesh: { bounds: { min: [-10, -10, 0], max: [10, 10, 10] }, faces: [], edges: [], positions: [], indices: [], faceOfVertex: [] } }] as never,
    selection: { bodies: [0], faces: [], edges: [] },
    editNode: null,
  });
  assert.equal(hero?.params[0]?.min, -44);
  assert.equal(hero?.params[0]?.max, 44);

  // 3. Split-bed macro undo toast uses `베드 크기로 분할` instead of trailing pin cylinder
  const baseDoc = { format: 'barocss-cad-model', schema: 4, units: 'mm', parameters: {}, outputs: {}, nodes: [{ kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [300, 60] }, { kind: 'extrude', sketch: 0, height: 20 }] };
  const afterSplitBed = {
    ...baseDoc,
    nodes: [
      ...baseDoc.nodes,
      { kind: 'split', parent: { node: 1, side: 'solid' }, axis: 'x', at: 150 },
      { kind: 'hole', parent: { node: 2, side: 'negative' }, center: [0, 0], radius: 3.3, axis: 'x', side: 'max', depth: 10 },
      { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 3 },
      { kind: 'extrude', sketch: 4, height: 20 },
    ],
  };
  assert.equal(describeHistoryAction(baseDoc as never, afterSplitBed as never, 'ko'), '베드 크기로 분할');
  assert.equal(describeHistoryAction(baseDoc as never, afterSplitBed as never, 'en'), 'Split to fit the bed');

  // 4. Closed-solid CPU ray picking culls back-facing interior opposite wall (face 0) and hits camera-facing front wall (face 1)
  const backFacingTriMesh = {
    bounds: { min: [-10, -10, -10], max: [10, 10, 10] },
    positions: new Float32Array([
      // Face 0 (closer to +Z camera at z=5, BUT wound clockwise / back-facing toward +Z so det < 0)
      -5, -5, 5,   -5, 5, 5,   5, -5, 5,
      // Face 1 (farther at z=0, wound CCW outward facing +Z so det > 0)
      -5, -5, 0,   5, -5, 0,   -5, 5, 0,
    ]),
    indices: new Uint32Array([0, 1, 2, 3, 4, 5]),
    faceOfVertex: new Float32Array([0, 0, 0, 1, 1, 1]),
    faces: [],
    edges: [],
  };
  const cam = new OrbitCamera();
  cam.target = [0, 0, 0];
  cam.yaw = 0;
  cam.pitch = Math.PI / 2;
  cam.distance = 40;
  const view = {
    hidden: new Set(),
    ghostBodies: new Set(),
    offsets: new Map(),
    exploded: false,
    isolatedBodies: new Set(),
    bodyFilters: undefined,
  } as never;
  const solidHit = rayHitBodies(
    [{ index: 0, body: { key: 'b0', topology: { kind: 'solid', openShells: 0 }, mesh: backFacingTriMesh } }] as never,
    { byId: new Map() } as never,
    null,
    200,
    200,
    400,
    400,
    cam,
    view,
    false,
  );
  assert.equal(solidHit?.face, 1, 'Closed solid must cull closer back-facing interior triangle');
  const sheetHit = rayHitBodies(
    [{ index: 0, body: { key: 'b0', topology: { kind: 'sheet', openShells: 1 }, mesh: backFacingTriMesh } }] as never,
    { byId: new Map() } as never,
    null,
    200,
    200,
    400,
    400,
    cam,
    view,
    false,
  );
  assert.equal(sheetHit?.face, 0, 'Open sheet must preserve two-sided ray picking');
});

test('Ctrl+Y redo parity, cap-surface inspector edit cleanup, chamfer HandleValueBox onConfirm, and mounting-boss/vent drag handles (#1711, #1703, #1698)', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { resolveUndoRedoDirection, isUndoRedoKeyEvent } = await import('../src/app/commands/inputArbitrator');
  const { withMountingBossEditHandles, withVentEditHandles } = await import('../src/viewport/gizmos/historyEditGizmo');

  // 1. Ctrl+Y / Cmd+Y / Shift+Mod+Z all resolve to 'redo' identically (IME-safe via event.code)
  for (const ev of [
    { key: 'y', code: 'KeyY', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false },
    { key: 'Y', code: 'KeyY', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false },
    { key: 'ㅛ', code: 'KeyY', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false },
    { key: 'y', code: 'KeyY', ctrlKey: false, shiftKey: false, altKey: false, metaKey: true },
    { key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey: true, altKey: false, metaKey: false },
  ]) {
    assert.equal(resolveUndoRedoDirection(ev), 'redo', `Expected redo for ${JSON.stringify(ev)}`);
    assert.equal(isUndoRedoKeyEvent(ev), true);
  }
  assert.equal(resolveUndoRedoDirection({ key: 'z', code: 'KeyZ', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false }), 'undo');

  // 2. App clears designPluginTab/TPMS/carve overlays on editNode transition; commit clears parallel 'edit' active gizmo
  const appSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../src/App.tsx'), 'utf8');
  assert.match(appSrc, /if \(editNode === null\) return;\s*setDesignPluginTab\(null\);\s*setTpmsLatticePanelOpen\(false\);\s*setCarvePanelOpen\(false\);\s*setDockTab\('inspect'\);/);
  const evalCommitSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../src/app/controllers/session/useStudioEvaluationAndCommits.ts'), 'utf8');
  assert.match(evalCommitSrc, /if \(ok && editNode !== null && activeStore\.get\(\)\?\.cmd\.id === 'edit'\)/);
  const overlaysSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../src/viewport/view/useViewportOverlays.tsx'), 'utf8');
  assert.match(overlaysSrc, /onConfirm=\{\(\) => \{ valueBox\.current = null; \}\}/);

  // 3. MeshToBrepConversionCard reads live wireStats.triangleCount before cached assessment
  const meshCardSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../src/ui/MeshToBrepConversionCard.tsx'), 'utf8');
  assert.match(meshCardSrc, /const displayTriangles = wireStats\.triangleCount \|\| assessment\.triangleCount;/);

  // 4. mounting-boss outerDiameter and vent width handles expose scale: 2 drag geometry
  const dummyBody = {
    key: 'b1',
    ref: { node: 0, side: 'solid' },
    mesh: {
      bounds: { min: [-40, -30, 0], max: [40, 30, 20] },
      faces: [{ name: 'n0.top', centroid: [0, 0, 20], normal: [0, 0, 1], kind: 'plane' }],
      edges: [],
      positions: [],
      indices: [],
      faceOfVertex: [],
    },
  };
  const bossNodes = [
    { kind: 'box', width: 80, depth: 60, height: 20 },
    { kind: 'mounting-boss', parent: { node: 0, side: 'solid' }, face: 'n0.top', center: [0, 0], outerDiameter: 10, height: 14, holeDiameter: 4, holeDepth: 10, draft: 2 },
  ] as never;
  const bossCmd = withMountingBossEditHandles({ id: 'edit', label: 'Edit boss', icon: 'cad-boss', group: 'modify', available: () => ({ ok: true }) } as never, 1, bossNodes);
  const bossHandles = bossCmd.handles?.({ doc: { nodes: bossNodes }, bodies: [dummyBody], selection: { bodies: [], faces: [], edges: [] } } as never, { x: 0, y: 0, height: 14, outerDiameter: 10 }) ?? [];
  const bossDia = bossHandles.find(h => h.key === 'outerDiameter');
  assert.equal(bossDia?.scale, 2);

  const ventNodes = [
    { kind: 'box', width: 80, depth: 60, height: 20 },
    { kind: 'vent', parent: { node: 0, side: 'solid' }, face: 'n0.top', boundary: 'rectangle', center: [0, 0], width: 40, height: 24 },
  ] as never;
  const ventCmd = withVentEditHandles({ id: 'edit', label: 'Edit vent', icon: 'cad-vent', group: 'modify', available: () => ({ ok: true }) } as never, 1, ventNodes);
  const ventHandles = ventCmd.handles?.({ doc: { nodes: ventNodes }, bodies: [dummyBody], selection: { bodies: [], faces: [], edges: [] } } as never, { x: 0, y: 0, width: 40, height: 24 }) ?? [];
  const ventW = ventHandles.find(h => h.key === 'width');
  assert.equal(ventW?.scale, 2);
});

test('#1992/#1993/#2000: bound snap-fit, frame-base-plate, and frame-member dimensions against absurd upper values', async () => {
  const { commandNumberRule, featureNumberInvalid } = await import('../src/app/featureNumberInput');

  const snapWidth = commandNumberRule('snap-fit', 'width');
  assert.deepEqual(snapWidth, { rangeMin: 0.5, rangeMax: 100, unit: 'mm' });
  assert.equal(featureNumberInvalid(99999, snapWidth), true);
  assert.equal(featureNumberInvalid(8, snapWidth), false);

  const plateWidth = commandNumberRule('frame-base-plate', 'width');
  assert.deepEqual(plateWidth, { rangeMin: 5, rangeMax: 1000, unit: 'mm' });
  assert.equal(featureNumberInvalid(9999, plateWidth), true);
  assert.equal(featureNumberInvalid(120, plateWidth), false);

  const memberWall = commandNumberRule('frame-member', 't');
  assert.deepEqual(memberWall, { rangeMin: 0.2, rangeMax: 200, unit: 'mm' });
  assert.equal(featureNumberInvalid(99999, memberWall), true);
  assert.equal(featureNumberInvalid(3, memberWall), false);

  const memberWidth = commandNumberRule('frame-member', 'w');
  assert.deepEqual(memberWidth, { rangeMin: 1, rangeMax: 1000, unit: 'mm' });
  assert.equal(featureNumberInvalid(99999, memberWidth), true);
  assert.equal(featureNumberInvalid(40, memberWidth), false);
});
