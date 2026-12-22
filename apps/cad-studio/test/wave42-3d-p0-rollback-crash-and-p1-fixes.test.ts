import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { bodyKeyFor, emptyDoc, withNode, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult, DisplayMesh, Vec3 } from '@barocss/cad-model/engine';
import {
  BOTTOM_ROW_STACK_HYSTERESIS_PX,
  computeBottomRowLayout,
} from '../src/ui/useBottomRow';
import { holdHudPreview } from '../src/app/hudPreviewHold';
import { isSharpFilletableEdge, collectSharpBodyEdges } from '../src/app/bodySharpEdges';
import {
  diagnoseFilletBottleneck,
  shouldDiagnoseFilletBottleneck,
} from '../src/app/filletTangentAndBottleneck';
import { computeHoleToolRegions } from '../src/viewport/useViewportHoleRegions';
import {
  advanceMeasureTargetsBodyKey,
  readMeasureTarget,
  resolveMeasureTargetBodyIndex,
  type MeasureTarget,
} from '../src/app/measureTargets';
import {
  dragAbout,
  dragAlong,
  dragTurn,
  hitTest,
  layout,
  type FeatureHandle,
  type Projector,
  type TransformGizmo,
} from '../src/viewport/gizmo';
import {
  resolveChamferAngleGizmoSpec,
  resolveDraftTiltGizmoSpec,
  resolveShellThicknessHandleSpec,
} from '../src/viewport/useCommandGizmos';

const SRC_ROOT = resolve(import.meta.dirname, '../src');

// ---------------------------------------------------------------------------
// Bug 1: History rollback layout hysteresis + .hs-more exclusion + flushSync guard
// ---------------------------------------------------------------------------
test('Wave 42B #1: computeBottomRowLayout hysteresis prevents stacked↔unstacked oscillation with rollback banner', () => {
  // Borderline stage width where available = 1200 - 0 - 270 - 400 - 36 = 494 px
  // When unstacked and natural = 500 px -> stacks (494 < 500)
  const first = computeBottomRowLayout(false, 1200, 0, 270, 400, 500);
  assert.equal(first.stacked, true);

  // If natural drops slightly (e.g. 488 px, within hysteresis band 488 + 24 = 512 > 494), stays stacked!
  const held = computeBottomRowLayout(true, 1200, 0, 270, 400, 488);
  assert.equal(held.stacked, true, 'must stay stacked inside hysteresis band to prevent infinite oscillation');

  // Only unstacks once there is genuine room (494 >= 460 + 24 = 484)
  const unstacked = computeBottomRowLayout(true, 1200, 0, 270, 400, 460);
  assert.equal(unstacked.stacked, false);
  assert.ok(BOTTOM_ROW_STACK_HYSTERESIS_PX >= 16);

  // Verify useFitChips hides .hs-more during natural measurement & guards zero width
  const fitChipsSrc = readFileSync(resolve(SRC_ROOT, 'ui/useFitChips.ts'), 'utf8');
  assert.match(fitChipsSrc, /el\.clientWidth\s*<=\s*0/);
  assert.match(fitChipsSrc, /:scope > \.hs-more/);

  // Verify Tooltip guards flushSync inside lifecycle
  const tooltipSrc = readFileSync(resolve(SRC_ROOT, 'ui/Tooltip.tsx'), 'utf8');
  assert.match(tooltipSrc, /try\s*\{\s*flushSync\(hide\)/);
});

// ---------------------------------------------------------------------------
// Bug 2: PmiSheetBridge memoizes defaultDrawing() and deduplicates onSnapshot
// ---------------------------------------------------------------------------
test('Wave 42B #2: PmiSheetBridge memoizes fallback drawing settings and guards identical snapshots', () => {
  const src = readFileSync(resolve(SRC_ROOT, 'viewport/PmiSheetBridge.tsx'), 'utf8');
  assert.match(src, /useMemo\(\(\)\s*=>\s*defaultDrawing\(\),\s*\[\]\)/);
  assert.match(src, /lastEmittedRef/);
  assert.doesNotMatch(src, /settings:\s*doc\.drawing\s*\?\?\s*defaultDrawing\(\)/);
});

// ---------------------------------------------------------------------------
// Bug 3: Extrude Distance 0 -> '' -> 16 clears stale 'error' immediately on 'busy'
// ---------------------------------------------------------------------------
test('Wave 42B #3: holdHudPreview never holds stale error when valid input transitions to busy', () => {
  const cmd = { id: 'extrude' };
  const ctx = {};
  const emptyErrorActive = {
    cmd,
    ctx,
    values: { h: '' },
    preview: 'error' as const,
    error: { title: 'Enter a value', hint: 'Distance is empty.', detail: '' },
  };
  // Step 1: error state recorded
  const errHold = holdHudPreview(null, cmd, ctx, 'error', true, 100, 250, emptyErrorActive as never);
  assert.equal(errHold.shown, 'error');

  // Step 2: user types '16' -> preview transitions to 'busy' while still inside 250ms in-HUD hold window
  const busyHold = holdHudPreview(errHold, cmd, ctx, 'busy', true, 120, 250, undefined);
  assert.equal(busyHold.shown, 'busy', 'stale error must clear immediately instead of staying stuck in refused');
  assert.equal(busyHold.answer, undefined);

  // Regression check: 'ok' IS still held during brief busy window so sliders/gizmos never flicker
  const okActive = { cmd, ctx, values: { h: 16 }, preview: 'ok' as const };
  const okHold = holdHudPreview(busyHold, cmd, ctx, 'ok', true, 160, 250, okActive as never);
  assert.equal(okHold.shown, 'ok');
  const draggingHold = holdHudPreview(okHold, cmd, ctx, 'busy', true, 180, 250, undefined);
  assert.equal(draggingHold.shown, 'ok');
});

// ---------------------------------------------------------------------------
// Bug 4: Sharp-edge filter excludes smooth fillet tangent seams & bottleneck guard
// ---------------------------------------------------------------------------
test('Wave 42B #4: isSharpFilletableEdge excludes smooth cylinder-plane fillet seams and bottleneck ignores empty drafts', () => {
  // Synthetic body with 1 planar top face (z=16, normal [0,0,1]), 1 planar side face (x=32, normal [1,0,0]),
  // and 1 R4 cylinder fillet face centered at (28, y, 12) radius 4 tangent to both planes:
  // - seam edge at (28, 0..32, 16) between cylinder and top plane -> both normals [0,0,1] -> SMOOTH (excluded!)
  // - sharp edge at (0, 0..32, 16) between left plane ([-1,0,0]) and top plane ([0,0,1]) -> 90° -> SHARP (included!)
  const body: BodyResult = {
    key: 'b1',
    mesh: {
      positions: new Float32Array(0),
      normals: new Float32Array(0),
      faceOfVertex: new Float32Array(0),
      indices: new Uint32Array(0),
      edgeLines: new Float32Array(0),
      edgeOfSegment: new Float32Array(0),
      bounds: { min: [0, 0, 0], max: [32, 32, 16] },
      faces: [
        { index: 0, id: 'f0', name: 'top', kind: 'plane', normal: [0, 0, 1], centroid: [14, 16, 16], area: 896, exact: { kind: 'plane', o: [0, 0, 16], n: [0, 0, 1] } },
        { index: 1, id: 'f1', name: 'fillet', kind: 'curved', normal: [0.707, 0, 0.707], centroid: [30.8, 16, 14.8], area: 201, exact: { kind: 'cylinder', c: [28, 16, 12], a: [0, 1, 0], r: 4, out: 1 } },
        { index: 2, id: 'f2', name: 'left', kind: 'plane', normal: [-1, 0, 0], centroid: [0, 16, 8], area: 512, exact: { kind: 'plane', o: [0, 0, 0], n: [-1, 0, 0] } },
      ],
      edges: [
        { index: 0, faces: [0, 1], a: [28, 0, 16], b: [28, 32, 16], straight: true, axis: 'y', names: ['e_seam_top_fillet'] },
        { index: 1, faces: [0, 2], a: [0, 0, 16], b: [0, 32, 16], straight: true, axis: 'y', names: ['e_sharp_top_left'] },
      ],
    },
  } as unknown as BodyResult;

  assert.equal(isSharpFilletableEdge(body, 0), false, 'smooth cylinder-to-plane fillet seam must be excluded');
  assert.equal(isSharpFilletableEdge(body, 1), true, 'sharp 90° edge must remain included');
  const sharp = collectSharpBodyEdges(body, 0);
  assert.deepEqual(sharp, [{ body: 0, edge: 1 }]);

  // Variable fillet typing empty End radius must NOT trigger bottleneck callout
  assert.equal(
    shouldDiagnoseFilletBottleneck({ title: 'Enter a value', hint: 'End radius is empty.' }, false),
    false,
  );
  assert.equal(
    shouldDiagnoseFilletBottleneck({ title: 'Fillet failed', hint: 'Radius too large' }, true),
    false,
  );
  assert.equal(
    shouldDiagnoseFilletBottleneck({ title: 'Fillet failed', hint: '이미 매끄럽게 이어진 접선 모서리입니다' }, false),
    false,
  );
  assert.equal(
    shouldDiagnoseFilletBottleneck({ title: 'Fillet failed', hint: 'Radius exceeds adjacent face width' }, false),
    true,
  );

  // Conservative 0.9 factor on bottleneck safe-radius suggestion
  const diag = diagnoseFilletBottleneck([body], [{ body: 0, edge: 1 }], 10);
  assert.ok(diag);
  assert.ok(diag.maxSafeRadiusMm <= 10 * 0.9 + 1e-6);
});

// ---------------------------------------------------------------------------
// Bug 5: Curved cylinder hole preview ghost uses resolved tangent plane world coords
// ---------------------------------------------------------------------------
test('Wave 42B #5: computeHoleToolRegions places curved-face hole ghost on Cylinder side face, not near origin', () => {
  const angleRad = Math.PI / 4; // 45°
  const cylCenter: Vec3 = [56, 16, 8];
  const cylRadius = 10;
  const normal: Vec3 = [Math.cos(angleRad), Math.sin(angleRad), 0];
  const xAxis: Vec3 = [-Math.sin(angleRad), Math.cos(angleRad), 0]; // tangent
  const origin: Vec3 = [
    cylCenter[0] + normal[0] * cylRadius,
    cylCenter[1] + normal[1] * cylRadius,
    cylCenter[2],
  ];
  const holeNode = {
    kind: 'hole',
    id: 'n3',
    parent: { node: 2, side: 'solid' },
    radius: 3,
    depth: 10,
    center: [2, 4] as [number, number],
    plane: { origin, normal, xAxis },
  } as unknown as ModelNode;

  const cylBounds = { min: [46, 6, 0] as Vec3, max: [66, 26, 16] as Vec3 };
  const regions = computeHoleToolRegions([holeNode], [0], cylBounds);
  assert.equal(regions.length, 1);
  const reg = regions[0];

  // Expected start = origin + xAxis * 2 + yAxis * 4 (where yAxis = cross(normal, xAxis) = [0, 0, 1])
  const expectedStart: Vec3 = [
    origin[0] + xAxis[0] * 2,
    origin[1] + xAxis[1] * 2,
    origin[2] + 4,
  ];
  assert.ok(Math.abs(reg.start[0] - expectedStart[0]) < 1e-6, `start.x=${reg.start[0]} expected ${expectedStart[0]}`);
  assert.ok(Math.abs(reg.start[1] - expectedStart[1]) < 1e-6, `start.y=${reg.start[1]} expected ${expectedStart[1]}`);
  assert.ok(Math.abs(reg.start[2] - expectedStart[2]) < 1e-6, `start.z=${reg.start[2]} expected ${expectedStart[2]}`);
  // Direction points inward (-normal)
  assert.ok(Math.abs(reg.dir[0] + normal[0]) < 1e-6);
  assert.ok(Math.abs(reg.dir[1] + normal[1]) < 1e-6);
  assert.ok(Math.abs(reg.dir[2]) < 1e-6);
  // Must be on the cylinder near x > 50, NOT floating near (0,0,0)
  assert.ok(reg.start[0] > 55);
});

// ---------------------------------------------------------------------------
// Bug 6: Measure 1-click =h parameter chip preserves end target via lineage resolution
// ---------------------------------------------------------------------------
test('Wave 42B #6: readMeasureTarget resolves moved Cylinder body via lineage and advances target key', () => {
  let doc: StudioDoc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', id: 'n0', plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] }, profile: 'circle', center: [56, 16], radius: 10 });
  doc = withNode(doc, { kind: 'extrude', id: 'n1', sketch: 0, height: 16 });
  // Simulate parametric Move (translate) node appended at index 2 referencing parent node 1
  doc = withNode(doc, { kind: 'translate', id: 'n2', parent: { node: 1, side: 'solid' }, offset: [0, 0, 4] } as unknown as ModelNode);

  const movedMesh = {
    faces: [{ index: 0, id: 'f0', name: 'n1.top', nativePlaneName: 'n1.top', kind: 'plane', normal: [0, 0, 1], centroid: [56, 16, 20], area: 314 }],
    edges: [],
  } as unknown as DisplayMesh;

  const oldKey = bodyKeyFor(doc.nodes, 1, 'solid');
  const newKey = bodyKeyFor(doc.nodes, 2, 'solid');

  const postMoveBodies: BodyResult[] = [
    {
      key: newKey,
      ref: { node: 2, side: 'solid' },
      mesh: movedMesh,
    } as unknown as BodyResult,
  ];

  // Old target still holds pre-Move key
  const staleTarget: MeasureTarget = {
    pick: { body: 0, face: 0 },
    body: oldKey,
    label: 'Cylinder',
    mesh: {} as DisplayMesh,
    face: 'n1.top',
  };

  assert.equal(resolveMeasureTargetBodyIndex(staleTarget, doc, postMoveBodies), 0);
  const resolvedPick = readMeasureTarget(staleTarget, doc, postMoveBodies);
  assert.deepEqual(resolvedPick, { body: 0, face: 0 });

  const advanced = advanceMeasureTargetsBodyKey([staleTarget], oldKey, newKey);
  assert.equal(advanced[0].body, newKey);
});

// ---------------------------------------------------------------------------
// Bug 7: 3D Gizmo drag bindings (Rotate arc, Chamfer angle arc, Shell arrow, Draft arc)
// ---------------------------------------------------------------------------
test('Wave 42B #7: Rotate, Chamfer angle, Draft tilt, and Shell thickness gizmos hit-test and produce drag deltas', () => {
  // Isometric-like orthographic projector
  const P: Projector = {
    forward: [-0.577, -0.577, -0.577],
    size: 40,
    project: ([x, y, z]: Vec3) => [400 + (x - y) * 2, 300 - z * 2 + (x + y) * 0.8],
  };

  // 1. Rotate red arc (axis 0) hit-test at 13px offset & dragTurn non-zero
  const rotateGizmo: TransformGizmo = { origin: [0, 0, 0], turn: [0, 1, 2], turnSnap: () => 5 };
  const rotLayout = layout(rotateGizmo, P);
  const redArc = rotLayout.arcs.find(a => a.axis === 0)!;
  assert.ok(redArc && redArc.points.length > 5);
  const midRed = redArc.points[9];
  const hitRed = hitTest([midRed[0] + 12, midRed[1]], rotateGizmo, [], P);
  assert.deepEqual(hitRed, { kind: 'turn', axis: 0 });
  const rotDeg = dragTurn(redArc.points[4], redArc.points[14], [0, 0, 0], 0, P);
  assert.ok(Math.abs(rotDeg) > 5, `expected non-trivial rotate delta, got ${rotDeg}`);

  // 2. Chamfer Distance & angle arc
  const chamferSpec = resolveChamferAngleGizmoSpec(
    { at: [16, 0, 16], dir: [0.707, 0, 0.707] },
    [0, 1, 0],
    { profile: 'distance-angle', angle: 45 },
  );
  assert.ok(chamferSpec);
  const chamferGizmo: TransformGizmo = {
    origin: chamferSpec.origin,
    turnRings: [{
      id: 'chamfer-angle',
      axis: chamferSpec.axis,
      radial: chamferSpec.radial,
      label: 'Angle',
      snapDeg: 1,
      valueDeg: chamferSpec.value,
      rangeDeg: [chamferSpec.min, chamferSpec.max],
    }],
  };
  const chLayout = layout(chamferGizmo, P);
  assert.equal(chLayout.customArcs.length, 1);
  const chPts = chLayout.customArcs[0].points;
  const hitCh = hitTest([chPts[9][0] + 12, chPts[9][1]], chamferGizmo, [], P);
  assert.deepEqual(hitCh, { kind: 'turn-ring', index: 0 });
  const chDeg = dragAbout(chPts[4], chPts[14], chamferSpec.origin, chamferSpec.axis, P);
  assert.ok(Math.abs(chDeg) > 1, `expected non-zero chamfer angle delta, got ${chDeg}`);

  // 3. Draft tilt arc
  const draftSpec = resolveDraftTiltGizmoSpec(
    { at: [32, 16, 8], dir: [1, 0, 0] },
    { deg: 5, pull: 'z' },
  );
  assert.ok(draftSpec);
  const draftGizmo: TransformGizmo = {
    origin: draftSpec.origin,
    turnRings: [{
      id: 'draft-tilt',
      axis: draftSpec.axis,
      radial: draftSpec.radial,
      label: 'Draft',
      snapDeg: 1,
      valueDeg: draftSpec.value,
      rangeDeg: [draftSpec.min, draftSpec.max],
    }],
  };
  const drLayout = layout(draftGizmo, P);
  assert.equal(drLayout.customArcs.length, 1);
  const drPts = drLayout.customArcs[0].points;
  const hitDr = hitTest([drPts[9][0], drPts[9][1] + 12], draftGizmo, [], P);
  assert.deepEqual(hitDr, { kind: 'turn-ring', index: 0 });
  const drDeg = dragAbout(drPts[4], drPts[14], draftSpec.origin, draftSpec.axis, P);
  assert.ok(Math.abs(drDeg) > 1, `expected non-zero draft tilt delta, got ${drDeg}`);

  // 4. Shell thickness arrow
  const boxBody = {
    key: 'b0',
    mesh: {
      bounds: { min: [0, 0, 0], max: [32, 32, 16] },
      faces: [{ index: 0, centroid: [16, 16, 16], normal: [0, 0, 1], kind: 'plane' }],
      edges: [],
    },
  } as unknown as BodyResult;
  const shellSpec = resolveShellThicknessHandleSpec(
    { cmd: { id: 'shell' }, ctx: { selection: { faces: [{ body: 0, face: 0 }], edges: [], bodies: [] } }, values: { t: 2 } },
    [boxBody],
  );
  assert.ok(shellSpec);
  const shellHandle: FeatureHandle = {
    id: 't',
    at: shellSpec.at,
    dir: shellSpec.dir,
    label: 'Wall thickness',
    value: 2,
    toValue: (start, mm) => Math.max(0.2, start + mm),
    format: v => `${v} mm`,
    onDrag: () => {},
  };
  const pAt = P.project(shellHandle.at);
  const pEnd = P.project([shellHandle.at[0], shellHandle.at[1], shellHandle.at[2] - 20]);
  const hitShell = hitTest([pEnd[0] + 12, pEnd[1]], null, [shellHandle], P);
  assert.deepEqual(hitShell, { kind: 'handle', index: 0 });
  const shellMm = dragAlong(pAt, pEnd, shellHandle.at, shellHandle.dir, P);
  assert.ok(shellMm > 5, `expected positive shell drag delta along inward normal, got ${shellMm}`);
});
