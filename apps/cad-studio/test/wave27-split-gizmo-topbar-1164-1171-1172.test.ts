import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { emptyDoc, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import {
  SPLIT_GIZMO_SOFT_MARGIN_MM,
  clampSplitPlaneOffset,
  resolveSplitPlaneGizmoSpec,
} from '../src/viewport/useCommandGizmos';
import {
  buildNodeEditorPreviewDoc,
  shouldEvaluateNodeEditorPreview,
} from '../src/app/useNodeEditorHistoryPreview';
import {
  hitTestConstructionPlanes,
  patchCommandFromConstructionPlane,
  type ConstructionPlaneVisual,
} from '../src/viewport/constructionPlanes';
import { OrbitCamera } from '../src/viewport/camera';

const STUDIO_SRC = path.resolve(import.meta.dirname, '../src');

// ---------------------------------------------------------------------------
// 1. TopBar Duplicate Workspace Switcher Removal
// ---------------------------------------------------------------------------
test('Wave 27 #1: StudioTopBar removes redundant workspace switcher while LeftNavigationPanel owns workspace switching', () => {
  const topBarSrc = readFileSync(path.join(STUDIO_SRC, 'ui/StudioTopBar.tsx'), 'utf8');
  const railSrc = readFileSync(path.join(STUDIO_SRC, 'ui/LeftNavigationPanel.tsx'), 'utf8');

  assert.doesNotMatch(topBarSrc, /data-workspace-mode=/, 'TopBar must not render duplicate workspace switcher');
  assert.doesNotMatch(topBarSrc, /data-workspace-btn=/, 'TopBar must not render duplicate workspace buttons');
  assert.match(topBarSrc, /WORKSPACE_PALETTE_COMMAND_EVENT/, 'TopBar retains command palette workspace routing');
  assert.match(topBarSrc, /\[data-rail-mode="/, 'TopBar delegates workspace palette events to left Workbench Rail');

  assert.match(railSrc, /data-workbench-rail="true"/, 'Left Workbench Rail exists as single workspace switcher');
  assert.match(railSrc, /data-workspace-mode=\{workbenchRail\.activeWorkspace\}/, 'Left rail exposes workspace mode attribute');
  assert.match(railSrc, /data-workspace-btn=/, 'Left rail exposes workspace button identifiers');
});

// ---------------------------------------------------------------------------
// 2. Split Plane Mouse-Drag Gizmo
// ---------------------------------------------------------------------------
test('Wave 27 #2: Split plane gizmo resolves X/Y/Z and custom oblique normals and soft-clamps inside [min+0.25, max-0.25]', () => {
  const bounds = { min: [0, -10, 5] as const, max: [40, 30, 25] as const };

  // Cardinal X axis
  const xSpec = resolveSplitPlaneGizmoSpec(bounds, { axis: 'x', at: 18 });
  assert.ok(xSpec);
  assert.equal(xSpec.axisIndex, 0);
  assert.deepEqual(xSpec.normal, [1, 0, 0]);
  assert.deepEqual(xSpec.origin, [18, 10, 15]);
  assert.equal(xSpec.minProj, 0);
  assert.equal(xSpec.maxProj, 40);

  // Cardinal Z axis
  const zSpec = resolveSplitPlaneGizmoSpec(bounds, { axis: 'z', at: 12 });
  assert.ok(zSpec);
  assert.equal(zSpec.axisIndex, 2);
  assert.deepEqual(zSpec.normal, [0, 0, 1]);
  assert.deepEqual(zSpec.origin, [20, 10, 12]);

  // Custom oblique normal (1, 1, 0)
  const obliqueSpec = resolveSplitPlaneGizmoSpec(bounds, { axis: 'n', nx: 1, ny: 1, nz: 0, at: 20 });
  assert.ok(obliqueSpec);
  assert.equal(obliqueSpec.axisIndex, null);
  assert.ok(Math.abs(obliqueSpec.normal[0] - Math.SQRT1_2) < 1e-6);
  assert.ok(Math.abs(obliqueSpec.normal[1] - Math.SQRT1_2) < 1e-6);
  assert.equal(obliqueSpec.normal[2], 0);
  assert.ok(obliqueSpec.minProj < obliqueSpec.maxProj);

  // Zero custom normal returns null safely
  assert.equal(resolveSplitPlaneGizmoSpec(bounds, { axis: 'n', nx: 0, ny: 0, nz: 0, at: 0 }), null);

  // Soft clamp inside [min + 0.25, max - 0.25]
  assert.equal(SPLIT_GIZMO_SOFT_MARGIN_MM, 0.25);
  assert.equal(clampSplitPlaneOffset(-5, 0, 40), 0.25);
  assert.equal(clampSplitPlaneOffset(0, 0, 40), 0.25);
  assert.equal(clampSplitPlaneOffset(40, 0, 40), 39.75);
  assert.equal(clampSplitPlaneOffset(99, 0, 40), 39.75);
  assert.equal(clampSplitPlaneOffset(17.345, 0, 40), 17.35);

  // Very thin body (< 0.5mm) falls back to midpoint without NaN or empty split
  assert.equal(clampSplitPlaneOffset(10, 5, 5.2), 5.1);

  const gizmoSrc = readFileSync(path.join(STUDIO_SRC, 'viewport/useCommandGizmos.ts'), 'utf8');
  assert.match(gizmoSrc, /active\?\.cmd\.id === 'split'/, 'useCommandGizmos wires split 3D drag gizmo');
  assert.match(gizmoSrc, /clampSplitPlaneOffset\(/, 'useCommandGizmos soft-clamps split drag offset');
});

// ---------------------------------------------------------------------------
// 3. #1164 Face Selection R/C/A Guard & Modeless Quick Draw Esc/Enter/Chrome
// ---------------------------------------------------------------------------
test('Wave 27 #3 (#1164): Face selection guards bare R/C/A, Quick Draw Esc/Enter works, and fullSketchChrome is separated', () => {
  const kbSrc = readFileSync(path.join(STUDIO_SRC, 'app/useStudioKeyboard.ts'), 'utf8');
  const barSrc = readFileSync(path.join(STUDIO_SRC, 'ui/ModelessQuickDrawBar.tsx'), 'utf8');
  const overlaysSrc = readFileSync(path.join(STUDIO_SRC, 'app/controllers/stageOverlays/StageDocksAndNoticesOverlays.tsx'), 'utf8');
  const appSrc = readFileSync(path.join(STUDIO_SRC, 'App.tsx'), 'utf8');
  const inspectorSrc = readFileSync(path.join(STUDIO_SRC, 'app/controllers/StudioInspectorColumn.tsx'), 'utf8');

  // 1) Bare R/C/A not hijacked on 3D face selection (Shift required to launch Quick Draw via keyboard)
  assert.match(kbSrc, /event\.shiftKey && !active && !draft && bindings\.quickDrawKey\?\.\(event\)/);

  // 2) Esc immediately cancels Quick Draw when no open chain is active
  assert.match(kbSrc, /else if \(draft && !active && bindings\.quickDraw\?\.active\) \{[\s\S]*?bindings\.quickDraw\.cancel\(\);/);

  // 3) Enter / Mod+Enter commits 3D solid when Quick Draw has a closed profile
  assert.match(kbSrc, /if \(bindings\.quickDraw\?\.active && bindings\.quickDraw\.hasClosedProfile && !event\.altKey\) \{[\s\S]*?bindings\.quickDraw\.commitDefaultSolid\(\);/);

  // 4) Height input handles Enter (commit) and Escape (cancel)
  assert.match(barSrc, /activeTool: QuickDrawTool \| null/);
  assert.match(barSrc, /onKeyDown=\{e => \{[\s\S]*?onExtrudeJoin\(\);[\s\S]*?onCancel\(\);/);
  assert.match(overlaysSrc, /sketch\.tool === 'rectangle' \|\| sketch\.tool === 'circle'[\s\S]*?: null/);

  // 5) No double UI chrome (sketching-ui3 / StudioSketchInspector gated by !c.quickDraw.session)
  assert.match(appSrc, /const fullSketchChrome = Boolean\(sketch && !c\.quickDraw\.session\);/);
  assert.match(inspectorSrc, /sketching: Boolean\(sketch && !c\.quickDraw\.session\)/);
});

// ---------------------------------------------------------------------------
// 4. #1171 Feature History Re-Edit (NodeEditor) Live 3D Viewport Preview
// ---------------------------------------------------------------------------
test('Wave 27 #4 (#1171): NodeEditor builds transient preview doc without mutating original and gates eligibility cleanly', () => {
  const baseDoc: StudioDoc = withNode(emptyDoc(), {
    kind: 'box',
    w: 20,
    d: 20,
    h: 10,
  });
  const modifiedNodes = baseDoc.nodes.map((n, i) => (i === 0 && n.kind === 'box' ? { ...n, h: 25 } : n));
  const previewDoc = buildNodeEditorPreviewDoc(baseDoc, modifiedNodes);

  assert.equal((baseDoc.nodes[0] as { h: number }).h, 10, 'original committed doc stays untouched');
  assert.equal((previewDoc.nodes[0] as { h: number }).h, 25, 'preview doc reflects live draft value');

  // Eligibility checks
  assert.equal(
    shouldEvaluateNodeEditorPreview({
      sameDraftScope: true,
      nodeKind: 'extrude',
      suppressed: false,
      changed: true,
      ordinaryLocked: false,
      hasInvalidNumber: false,
      hasLengthProblem: false,
      hasExprDraft: false,
    }),
    true,
  );
  assert.equal(
    shouldEvaluateNodeEditorPreview({
      sameDraftScope: true,
      nodeKind: 'align',
      suppressed: false,
      changed: true,
      ordinaryLocked: false,
      hasInvalidNumber: false,
      hasLengthProblem: false,
      hasExprDraft: false,
    }),
    false,
    'align uses dedicated useAlignHistoryPreview',
  );
  assert.equal(
    shouldEvaluateNodeEditorPreview({
      sameDraftScope: true,
      nodeKind: 'fillet',
      suppressed: false,
      changed: false,
      ordinaryLocked: false,
      hasInvalidNumber: false,
      hasLengthProblem: false,
      hasExprDraft: false,
    }),
    false,
    'unchanged draft does not trigger preview',
  );
  assert.equal(
    shouldEvaluateNodeEditorPreview({
      sameDraftScope: true,
      nodeKind: 'shell',
      suppressed: false,
      changed: true,
      ordinaryLocked: false,
      hasInvalidNumber: true,
      hasLengthProblem: false,
      hasExprDraft: false,
    }),
    false,
    'invalid numeric draft does not trigger preview',
  );

  const histPreviewSrc = readFileSync(path.join(STUDIO_SRC, 'app/useStudioHistoryPreviews.ts'), 'utf8');
  const nodeEditorSrc = readFileSync(path.join(STUDIO_SRC, 'ui/NodeEditor.tsx'), 'utf8');
  assert.match(histPreviewSrc, /useNodeEditorHistoryPreview/);
  assert.match(histPreviewSrc, /nodeEditorPreviewBodies/);
  assert.match(nodeEditorSrc, /liveNodePreviewResult\?\.kind === 'error'/);
});

// ---------------------------------------------------------------------------
// 5. #1172 3D Viewport Construction Plane Direct Click (No Solid Punch-Through)
// ---------------------------------------------------------------------------
test('Wave 27 #5 (#1172): Construction planes hit-test directly in viewport, prioritize front plane, and patch split/mirror', () => {
  const cam = new OrbitCamera();
  cam.target = [0, 0, 0];
  cam.distance = 120;
  cam.yaw = 0;
  cam.pitch = 0.3;

  const frontPlane: ConstructionPlaneVisual = {
    id: 'cp-front',
    kind: 'offset-plane',
    index: 2,
    label: 'Offset Plane 1',
    origin: [0, 0, 25],
    normal: [0, 0, 1],
    xAxis: [1, 0, 0],
    yAxis: [0, 1, 0],
    halfSize: 20,
  };
  const backPlane: ConstructionPlaneVisual = {
    id: 'cp-back',
    kind: 'midplane',
    index: 3,
    label: 'Midplane 1',
    origin: [0, 0, -25],
    normal: [0, 0, 1],
    xAxis: [1, 0, 0],
    yAxis: [0, 1, 0],
    halfSize: 20,
  };
  const previewPlane: ConstructionPlaneVisual = {
    ...frontPlane,
    id: '__preview_offset-plane__',
    origin: [0, 0, 30],
    preview: true,
  };

  const w = 800;
  const h = 600;
  const [sx, sy] = cam.project(frontPlane.origin, w, h);

  // Preview planes are ignored; closest non-preview plane wins
  const hit = hitTestConstructionPlanes([backPlane, previewPlane, frontPlane], cam, w, h, sx, sy);
  assert.ok(hit, 'clicking construction plane center hits it');
  assert.equal(hit.id, 'cp-front', 'closest non-preview construction plane wins');

  // Far corner misses all planes
  assert.equal(hitTestConstructionPlanes([frontPlane], cam, w, h, 5, 5), null);

  // Patch split with axis-aligned construction plane
  const splitAxis = patchCommandFromConstructionPlane('split', { axis: 'x', at: 0 }, frontPlane);
  assert.deepEqual(splitAxis, { axis: 'z', at: 25, planeFace: 'Offset Plane 1' });

  // Patch split with oblique construction plane
  const obliquePlane: ConstructionPlaneVisual = {
    ...frontPlane,
    id: 'cp-angle',
    kind: 'plane-at-angle',
    label: 'Plane at Angle 1',
    origin: [10, 10, 0],
    normal: [Math.SQRT1_2, Math.SQRT1_2, 0],
  };
  const splitOblique = patchCommandFromConstructionPlane('split', { axis: 'x', at: 0 }, obliquePlane);
  assert.ok(splitOblique);
  assert.equal(splitOblique.axis, 'n');
  assert.equal(splitOblique.planeFace, 'Plane at Angle 1');
  assert.ok(Math.abs(Number(splitOblique.at) - 10 * Math.SQRT2) < 0.01);

  // Patch mirror with axis-aligned construction plane vs oblique plane
  const mirrorAxis = patchCommandFromConstructionPlane('mirror', { plane: 'yz', at: 0, pickPlane: 'yes' }, frontPlane);
  assert.deepEqual(mirrorAxis, { plane: 'xy', at: 25, planeFace: 'Offset Plane 1', pickPlane: '' });
  assert.equal(patchCommandFromConstructionPlane('mirror', { plane: 'yz', at: 0 }, obliquePlane), null);

  // Verify pointer input checks construction planes BEFORE GPU solid pickFace
  const pointerSrc = readFileSync(path.join(STUDIO_SRC, 'viewport/viewportPointerInput.ts'), 'utf8');
  const cpHitPos = pointerSrc.indexOf('hitTestConstructionPlanes(propsRef.current.constructionPlanes');
  const solidPickPos = pointerSrc.indexOf('const hit = pickAt(r, x, y, frontFace)');
  assert.ok(cpHitPos > 0 && solidPickPos > cpHitPos, 'construction plane hit-test must run before solid face pick');
});
