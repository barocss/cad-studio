import { enMessages, koMessages } from '../src/i18n/locales/index.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { emptyDoc, withNode, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { xyPlane, type SketchShape } from '@barocss/cad-model/sketch';
import {
  bendDraftSegment3D,
  build3DSkeletonSweepDocument,
  resolveDirect3DSweepLaunchTarget,
  canFilletVertex3D,
  filletDraftCorner3D,
  healDeleteVertexInDraft3D,
  insertMidPointInDraft3D,
  lift2DSweepPathTo3D,
  rebuildSweepsFromSkeleton,
  sampleSkeletonSegment3D,
  segmentHitTest3D,
  updateBezierControlPoint3D,
} from '../src/skeleton/skeletonCurveBridge';
import { removeFromDraft, type SkeletonDraft } from '../src/skeleton/skeletonTool';
import { skeletonSessionNode } from '../src/skeleton/useSkeletonEditor';
import {
  buildStandaloneSweepDocument,
  readOpenPathSweepMeta,
  updateOpenPathSweepSection,
} from '../src/sketch/openPathSweepBridge';

test('3D spatial curve ops: 3D Bend (Arc & Bézier), 3D Corner Fillet, Mid-Path Insert, Heal-Delete & handle drag', () => {
  const draft: SkeletonDraft = {
    points: [
      [0, 0, 0],
      [40, 0, 0],
      [40, 0, 40],
    ],
    segments: [
      [0, 1],
      [1, 2],
    ],
    constraints: [],
  };

  assert.equal(canFilletVertex3D(draft, 1), true);
  assert.equal(canFilletVertex3D(draft, 0), false);

  // 1. Exact 3D Corner Fillet (in XZ plane spanned by [0,0,0]->[40,0,0]->[40,0,40])
  const filleted = filletDraftCorner3D(draft, 1, 8);
  assert.equal(filleted.ok, true);
  assert.equal(filleted.draft.segments.length, 3);
  const arcCurve = filleted.draft.curves?.[filleted.arcSegmentIndex];
  assert.ok(arcCurve && arcCurve.kind === 'arc', '3D corner fillet must emit exact 3D circular arc');
  assert.ok(Math.abs(filleted.appliedRadiusMm - 8) < 1e-3);

  // Sampled 3D arc has smooth interior points
  const [aIdx, bIdx] = filleted.draft.segments[filleted.arcSegmentIndex];
  const samples = sampleSkeletonSegment3D(filleted.draft.points[aIdx], filleted.draft.points[bIdx], arcCurve, 16);
  assert.equal(samples.length, 17);

  // 2. Mid-path point insert on the 3D arc segment preserves curve continuity
  const splitArc = insertMidPointInDraft3D(filleted.draft, filleted.arcSegmentIndex, 0.5);
  assert.equal(splitArc.ok, true);
  assert.equal(splitArc.draft.segments.length, 4);

  // 3. Heal-Delete the inserted arc vertex heals cleanly back to single arc
  const healed = healDeleteVertexInDraft3D(splitArc.draft, splitArc.insertedVertexIndex);
  assert.equal(healed.ok, true);
  assert.equal(healed.draft.segments.length, 3);
  assert.equal(healed.healedKind, 'arc');

  // 4. Direct 3D Bend into Cubic Bézier + handle drag + curved hit-testing
  const bent = bendDraftSegment3D(draft, 0, [20, 12, 0], {
    targetKind: 'cubic-bezier',
    planeNormal: [0, 0, 1],
    planeOrigin: [20, 0, 0],
  });
  assert.equal(bent.ok, true);
  assert.equal(bent.curve.kind, 'cubic-bezier');

  const movedHandle = updateBezierControlPoint3D(bent.draft, 0, 'c1', [14, 18, 6]);
  assert.equal(movedHandle.curves?.[0]?.kind, 'cubic-bezier');
  if (movedHandle.curves?.[0]?.kind === 'cubic-bezier') {
    assert.deepEqual(movedHandle.curves[0].c1, [14, 18, 6]);
  }

  // Curved screen hit-test finds curved segment near its elevated midpoint
  const orthoProject = (p: readonly number[]) => [p[0] * 2, p[1] * 2];
  const midHit = segmentHitTest3D(40, 24, orthoProject, bent.draft, 12);
  assert.ok(midHit && midHit.segment === 0, 'segmentHitTest3D must hit curved 3D Bézier midpoint');

  // skeletonSessionNode & removeFromDraft preserve curves
  const node = skeletonSessionNode({ node: null, draft: movedHandle, name: 'PipePath3D' });
  assert.equal(node.curves?.length, 2);
  assert.equal(node.curves?.[0]?.kind, 'cubic-bezier');
  const trimmed = removeFromDraft(movedHandle, { points: [], segments: [1], constraints: [] });
  assert.equal(trimmed.segments.length, 1);
  assert.equal(trimmed.curves?.[0]?.kind, 'cubic-bezier');
});

function zExtent(positions: ArrayLike<number>): { minZ: number; maxZ: number } {
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 2; i < positions.length; i += 3) {
    const z = positions[i];
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minZ, maxZ };
}

test('1-Click 3D Sketch -> 3D Pipe & Rect Sweep evaluates valid non-planar B-Rep solid and parametrically rebuilds', () => {
  const baseDraft: SkeletonDraft = {
    points: [
      [0, 0, 0],
      [45, 0, 0],
      [45, 0, 40],
      [45, 35, 40],
    ],
    segments: [
      [0, 1],
      [1, 2],
      [2, 3],
    ],
    constraints: [],
  };
  const f1 = filletDraftCorner3D(baseDraft, 2, 10);
  assert.equal(f1.ok, true);
  const f2 = filletDraftCorner3D(f1.draft, 1, 10);
  assert.equal(f2.ok, true);

  const skelNode = skeletonSessionNode({ node: null, draft: f2.draft, name: '3D Harness' });
  const doc0 = withNode(emptyDoc(), skelNode);

  // 1-Click 3D Pipe Ø8
  const builtPipe = build3DSkeletonSweepDocument(doc0, 0, {
    profileKind: 'circle',
    diameterMm: 8,
    wallMm: 0,
  });
  assert.equal(builtPipe.ok, true);
  const meta = readOpenPathSweepMeta(builtPipe.nextDoc.nodes[builtPipe.sweepNodeIndex]);
  assert.ok(meta && meta.pathSkeleton === 0 && meta.pathSketch === null);

  const ev1 = evaluateDoc(builtPipe.nextDoc);
  assert.equal(ev1.bodies.length, 1, '3D Pipe must evaluate to 1 valid solid body');
  const bb1 = zExtent(ev1.bodies[0].mesh.positions);
  assert.ok(bb1.maxZ - bb1.minZ > 35, '3D Pipe must extend smoothly into +Z space');

  // Edit 3D Skeleton (lift the free terminal endpoint [45, 35, 40] -> [45, 35, 70]) and parametrically rebuild!
  const editedSkel = builtPipe.nextDoc.nodes[0] as Extract<ModelNode, { kind: 'skeleton' }>;
  const liftedPoints = editedSkel.points.map(pt =>
    Number(pt[1]) > 30 ? ([Number(pt[0]), Number(pt[1]), 70] as [number, number, number]) : pt,
  );
  const docEdited: StudioDoc = {
    ...builtPipe.nextDoc,
    nodes: builtPipe.nextDoc.nodes.map((n, i) => (i === 0 ? { ...editedSkel, points: liftedPoints } : n)),
  };
  const rebuilt = rebuildSweepsFromSkeleton(docEdited, 0);
  assert.equal(rebuilt.updatedCount, 1);

  const ev2 = evaluateDoc(rebuilt.doc);
  assert.equal(ev2.bodies.length, 1);
  const bb2 = zExtent(ev2.bodies[0].mesh.positions);
  assert.ok(bb2.maxZ > bb1.maxZ + 15, 'Parametric 3D rebuild must follow lifted Z vertex');

  // Live section edit (Circle Pipe Ø8 -> Rect 10x6) works seamlessly on 3D-skeleton Sweep!
  const rectSwapped = updateOpenPathSweepSection(rebuilt.doc, builtPipe.sweepNodeIndex, {
    profileKind: 'rectangle',
    widthMm: 10,
    heightMm: 6,
  });
  assert.equal(rectSwapped.ok, true);
  const ev3 = evaluateDoc(rectSwapped.nextDoc);
  assert.equal(ev3.bodies.length, 1);
});

test('Lift 2D Sweep Path to 3D preserves exact arcs/Béziers and enables true out-of-plane 3D editing', () => {
  const shapes2d: SketchShape[] = [
    {
      kind: 'polygon',
      points: [
        [0, 0],
        [35, 0],
        [55, 20],
      ],
      bulges: [0, 0.35],
      closed: false,
      pending: false,
    },
  ];
  const created2d = buildStandaloneSweepDocument(emptyDoc(), xyPlane(), shapes2d, {
    profileKind: 'circle',
    diameterMm: 8,
    wallMm: 0,
  });
  assert.equal(created2d.ok, true);

  // Lift 2D Sweep Path to 3D Skeleton
  const lifted = lift2DSweepPathTo3D(created2d.nextDoc, created2d.sweepNodeIndex);
  assert.equal(lifted.ok, true);
  const skelNode = lifted.nextDoc.nodes[lifted.skeletonIndex];
  assert.ok(skelNode && skelNode.kind === 'skeleton');
  assert.equal(skelNode.segments.length, 2);
  assert.equal(skelNode.curves?.[1]?.kind, 'arc', 'Lifted 3D skeleton must preserve exact analytic 3D arc');

  const meta = readOpenPathSweepMeta(lifted.nextDoc.nodes[lifted.sweepIndex]);
  assert.ok(meta && meta.pathSkeleton === lifted.skeletonIndex && meta.pathSketch === null && !meta.embeddedPath);

  // Lift the final 3D vertex up to Z = 35mm and rebuild -> true non-planar 3D solid!
  const raisedPoints = skelNode.points.map((pt, idx) =>
    idx === skelNode.points.length - 1 ? ([pt[0], pt[1], 35] as [number, number, number]) : pt,
  );
  const raisedDoc: StudioDoc = {
    ...lifted.nextDoc,
    nodes: lifted.nextDoc.nodes.map((n, i) =>
      i === lifted.skeletonIndex ? { ...skelNode, points: raisedPoints } : n,
    ),
  };
  const rebuilt = rebuildSweepsFromSkeleton(raisedDoc, lifted.skeletonIndex);
  assert.equal(rebuilt.updatedCount, 1);
  const ev = evaluateDoc(rebuilt.doc);
  assert.equal(ev.bodies.length, 1);
  assert.ok(zExtent(ev.bodies[0].mesh.positions).maxZ > 28, 'Lifted 2D->3D sweep must become genuinely 3D non-planar');
});

test('EN/KO locale parity for all sketch3d.* and liftTo3d i18n keys', () => {
  const en = enMessages as Record<string, string>;
  const ko = koMessages as Record<string, string>;
  assert.deepEqual(Object.keys(en).sort(), Object.keys(ko).sort());
  const required = [
    'sketch.sweepBridge.liftTo3d',
    'sketch.sweepBridge.badge3dPath',
    'sketch3d.title',
    'sketch3d.tool.select',
    'sketch3d.tool.pen',
    'sketch3d.tool.bend',
    'sketch3d.tool.fillet',
    'sketch3d.sweepPipe',
    'sketch3d.sweepRect',
    'sketch3d.healDelete',
  ];
  for (const key of required) {
    assert.ok(en[key]?.trim(), `en.json missing ${key}`);
    assert.ok(ko[key]?.trim(), `ko.json missing ${key}`);
  }
  assert.ok(en['sketch3d.hint.curveOnFace']?.trim(), 'en.json missing sketch3d.hint.curveOnFace');
  assert.ok(ko['sketch3d.hint.curveOnFace']?.trim(), 'ko.json missing sketch3d.hint.curveOnFace');
});

test('#1678: 3D Sketch inspector clearance, snap triad guard, shared Skeleton visibility, curveOnFace reset, and KO i18n/Undo toast', async () => {
  const { describeHistoryAction } = await import('../src/state/studioHistoryControls');
  const { formatTreeFeatureLabel, translateNoticeText } = await import('../src/i18n/fieldsRibbonI18n');
  const { isSkeletonVisibleInTopLevelTree } = await import('../src/skeleton/skeletonBounds');
  const { createSkeletonSurfacePatchCommand } = await import('../src/skeleton/skeletonPlanarLoop');
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');

  // 1. Undo/Redo toast must NOT double-suffix "3D 패스 편집 편집"
  const beforeSkelDoc = withNode(emptyDoc(), {
    kind: 'skeleton',
    points: [[0, 0, 0], [40, 0, 0], [40, 30, 0], [0, 30, 10]],
    segments: [[0, 1], [1, 2], [2, 3], [3, 0]],
  } as never);
  const afterSkelDoc: StudioDoc = {
    ...beforeSkelDoc,
    nodes: [{
      ...(beforeSkelDoc.nodes[0] as Extract<StudioDoc['nodes'][number], { kind: 'skeleton' }>),
      points: [[0, 0, 0], [40, 0, 0], [40, 30, 0], [0, 30, 20]],
    }],
  };
  assert.equal(describeHistoryAction(beforeSkelDoc, afterSkelDoc, 'ko'), '3D 패스 편집');
  assert.equal(describeHistoryAction(beforeSkelDoc, afterSkelDoc, 'en'), '3D Path Edit');

  // 2. Korean localization for Skeleton tree/timeline labels & Surface sweep/ruled hints
  assert.equal(formatTreeFeatureLabel('Skeleton 3', 'ko'), '3D 패스 3');
  assert.equal(formatTreeFeatureLabel('Skeleton · 4 points, 4 segments', 'ko'), '3D 패스 · 점 4개, 선분 4개');
  assert.equal(formatTreeFeatureLabel('Thicken Surface patch · G1 2', 'ko'), '두께 주기 곡면 패치 · G1 2');
  assert.equal(
    translateNoticeText('ko', 'Select two sketches (Shift-click: Profile, then Path) for Sweep surface.'),
    koMessages['surfaceSweep.pickTwoSketches'],
  );
  assert.equal(
    translateNoticeText('ko', 'Select 1 or more edges on a single body for the ruled surface.'),
    koMessages['ruledSurface.pickBodyEdges'],
  );

  // 3. Shared Skeleton (referenced by Surface patch + Sweep 8×6) stays visible in top-level 3D Paths tree
  const sweptOnly = build3DSkeletonSweepDocument(beforeSkelDoc, 0, {
    profileKind: 'rectangle',
    widthMm: 8,
    heightMm: 6,
  });
  assert.equal(sweptOnly.ok, true);
  if (sweptOnly.ok) {
    assert.equal(
      isSkeletonVisibleInTopLevelTree(sweptOnly.nextDoc, 0),
      false,
      'Sweep-only skeleton remains owned under sweep body',
    );
    const patchCmd = createSkeletonSurfacePatchCommand(
      { id: 'surface-patch', label: 'Surface patch', icon: 'cad-surface-patch', group: 'surface', available: () => ({ ok: true }), build: () => sweptOnly.nextDoc } as never,
      [],
      0,
    );
    const sharedDoc = patchCmd.build!({ doc: sweptOnly.nextDoc } as never, { continuity: 'G1', bulge: 0 });
    assert.equal(
      isSkeletonVisibleInTopLevelTree(sharedDoc, 0),
      true,
      'Shared skeleton referenced by both Surface patch and Sweep must remain visible in top-level 3D Paths tree',
    );
  }

  // 4. Static invariants for inspector clearance CSS, snap triad guard, and curveOnFace reset/hint
  const cssSrc = readFileSync(resolve(process.cwd(), 'src/ui/viewport-hud-layout.css'), 'utf8');
  assert.match(cssSrc, /\.dock:has\(\[data-inspector-surface='skeleton'\]\)/, 'Right inspector must clear SkeletonFloatingDock');
  const marksSrc = readFileSync(resolve(process.cwd(), 'src/skeleton/SkeletonMarks.tsx'), 'utf8');
  assert.match(marksSrc, /const triadInteractive = !hover\?\.snap/, 'Triad hit-testing must disable when 3D snap is active');
  const editorSrc = readFileSync(resolve(process.cwd(), 'src/skeleton/useSkeletonEditor.tsx'), 'utf8');
  assert.ok((editorSrc.match(/setCurveOnFace\(false\)/g)?.length ?? 0) >= 2, 'curveOnFace must reset on both begin() and end()');
  const dockSrc = readFileSync(resolve(process.cwd(), 'src/ui/SkeletonFloatingDock.tsx'), 'utf8');
  assert.match(dockSrc, /editor\.curveOnFace[\s\S]*?'sketch3d\.hint\.curveOnFace'/, 'Active curveOnFace must show dedicated surface-projection guide');
});

test('#1687: resolveDirect3DSweepLaunchTarget pairs custom 2D section sketch with 3D Skeleton path across all selection states', () => {
  const doc: StudioDoc = {
    version: 1,
    nodes: [
      {
        kind: 'skeleton',
        id: 'n0',
        points: [[0, 0, 0], [30, 0, 15], [60, 20, 30]],
        segments: [[0, 1], [1, 2]],
      },
      {
        kind: 'plane-along-path',
        id: 'n1',
        source: { kind: 'skeleton', skeleton: 0 },
        t: 0,
      },
      {
        kind: 'sketch',
        id: 'n2',
        profile: 'rectangle',
        min: [-5.8, -3.2],
        max: [5.8, 3.2],
        planeRef: 1,
      } as never,
    ],
  };

  // Case 1: Custom closed section sketch pre-selected -> Sweep pairs with hosted Skeleton 0
  assert.deepEqual(
    resolveDirect3DSweepLaunchTarget(doc, { faces: [], bodies: [], edges: [], sketches: [2] }, [], 'sweep-curve'),
    { skeletonIndex: 0, profileKind: 'existing-sketch', existingProfileSketchIndex: 2 },
  );

  // Case 2: Nothing selected -> Sweep pairs unconsumed closed sketch 2 with Skeleton 0
  assert.deepEqual(
    resolveDirect3DSweepLaunchTarget(doc, { faces: [], bodies: [], edges: [], sketches: [] }, [], 'sweep-curve'),
    { skeletonIndex: 0, profileKind: 'existing-sketch', existingProfileSketchIndex: 2 },
  );

  // Case 3: Skeleton 0 selected -> Sweep pairs with unconsumed closed sketch 2 instead of ignoring it
  assert.deepEqual(
    resolveDirect3DSweepLaunchTarget(doc, { faces: [], bodies: [], edges: [], sketches: [] }, [0], 'sweep-curve'),
    { skeletonIndex: 0, profileKind: 'existing-sketch', existingProfileSketchIndex: 2 },
  );

  // Case 4: Skeleton 0 selected -> Pipe still creates circular pipe when no sketch explicitly multi-selected
  assert.deepEqual(
    resolveDirect3DSweepLaunchTarget(doc, { faces: [], bodies: [], edges: [], sketches: [] }, [0], 'pipe'),
    { skeletonIndex: 0, profileKind: 'circle' },
  );
});
