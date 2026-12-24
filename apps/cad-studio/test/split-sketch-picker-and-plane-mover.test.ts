import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDoc, withNode, type SketchNode } from '@barocss/cad-model/doc';
import { commands } from '@barocss/cad-model/app';
import {
  classifySketchPlanePreset,
  listSplitSketchOptions,
  pickDefaultSplitSketchIndex,
  repositionSketchPlaneInDoc,
  resolveSketchNodePlane,
} from '../src/app/splitToolPicker';
import { resolveActiveProfilePick, shouldKeepProfilesVisibleForActiveCommand } from '../src/app/commandFirstProfile';
import { resolveCurvePatternGuideSpec } from '../src/viewport/curvePatternGuide';
import {
  computeSketchWorldCenter,
  rotateSketchInDoc,
  scaleSketchInDoc,
  translateSketchInDoc,
} from '../src/app/sketchSpatialTransform';
import {
  append3DCircleToDraft,
  append3DRectangleToDraft,
  buildExtrudeFromPlanarSkeletonLoop,
  extractClosedPlanarLoopFromSkeleton,
  orthonormalBasisFromNormal,
} from '../src/skeleton/skeletonPlanarLoop';
import { onArbitraryPlane, pickDominantWorkPlaneFromRay } from '../src/skeleton/skeletonTool';

describe('Split sketch picker & 3D sketch plane mover', () => {
  it('lists standalone sketches first with human-readable labels & plane tags', () => {
    let doc = emptyDoc();
    doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [40, 20] } as SketchNode);
    doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });
    doc = withNode(doc, {
      kind: 'sketch',
      profile: 'rectangle',
      min: [5, 0],
      max: [15, 20],
      plane: { origin: [0, 12, 0], xAxis: [1, 0, 0], normal: [0, -1, 0] },
    } as SketchNode);

    const optsKo = listSplitSketchOptions(doc, 'ko');
    assert.equal(optsKo.length, 2);
    assert.equal(optsKo[0]!.index, 2, 'standalone sketch should be prioritized first');
    assert.equal(optsKo[0]!.standalone, true);
    assert.match(optsKo[0]!.label, /XZ Y=12/);
    assert.equal(optsKo[1]!.index, 0);
    assert.equal(optsKo[1]!.standalone, false);
    assert.equal(pickDefaultSplitSketchIndex(doc), 2);
  });

  it('repositions a sketch plane in 3D space (preset, origin, normalOffset) and detaches planeRef', () => {
    let doc = emptyDoc();
    doc = withNode(doc, {
      kind: 'sketch',
      profile: 'circle',
      center: [0, 0],
      radius: 10,
      planeRef: 99,
    } as unknown as SketchNode);

    const moved = repositionSketchPlaneInDoc(doc, 0, { preset: 'yz', origin: [25, 4, 8] });
    assert.notEqual(moved, doc);
    const movedNode = moved.nodes[0] as SketchNode;
    assert.equal(movedNode.planeRef, undefined, 'planeRef should be detached when moving freely in 3D');
    assert.deepEqual(movedNode.plane?.origin, [25, 4, 8]);
    assert.equal(classifySketchPlanePreset(resolveSketchNodePlane(moved, 0)), 'yz');

    const shifted = repositionSketchPlaneInDoc(moved, 0, { normalOffset: 40 });
    assert.deepEqual((shifted.nodes[0] as SketchNode).plane?.origin, [40, 4, 8]);
  });

  it('keeps sketches visible & clickable during Split (toolKind=sketch) without dropping body selection', () => {
    assert.equal(shouldKeepProfilesVisibleForActiveCommand('split'), true);
    const splitCmd = commands.find(c => c.id === 'split')!;
    const active = {
      cmd: splitCmd,
      ctx: { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [0] } },
      values: { toolKind: 'sketch', toolSketch: 0, outputSide: 'both' },
      preview: 'ok' as const,
    };
    const res = resolveActiveProfilePick(active, () => ({ faces: [], edges: [], bodies: [], sketches: [2] }));
    assert.equal(res.kind, 'retarget');
    if (res.kind === 'retarget') {
      assert.deepEqual(res.selection.bodies, [0], 'target body selection must stay intact');
      assert.equal(res.active.values.toolSketch, 2, 'clicked sketch index must be written to toolSketch');
      assert.equal(res.active.preview, 'busy');
    }
  });

  it('samples 3D curve-pattern guide polyline + copy stations & allows direct sketch picking', () => {
    assert.equal(shouldKeepProfilesVisibleForActiveCommand('curve-body-pattern'), true);
    let doc = emptyDoc();
    doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [40, 20] } as SketchNode);

    const spec = resolveCurvePatternGuideSpec(doc, [], { guide: 'sketch:0', spacingMode: 'count', count: 5, startOffset: 0, endOffset: 0 });
    assert.ok(spec, 'curve pattern guide spec should resolve for rectangle sketch');
    assert.equal(spec.pathPoints.length, 5);
    assert.equal(spec.stationPoints.length, 5);
    assert.equal(spec.totalLengthMm, 120);

    const curveCmd = commands.find(c => c.id === 'curve-body-pattern')!;
    const active = {
      cmd: curveCmd,
      ctx: { doc, bodies: [], selection: { faces: [], edges: [], bodies: [0] } },
      values: { guide: '', spacingMode: 'count', count: 4 },
      preview: 'ok' as const,
    };
    const res = resolveActiveProfilePick(active, () => ({ faces: [], edges: [], bodies: [], sketches: [0] }));
    assert.equal(res.kind, 'retarget');
    if (res.kind === 'retarget') {
      assert.deepEqual(res.selection.bodies, [0]);
      assert.equal(res.active.values.guide, 'sketch:0');
    }
  });

  it('translates, rotates in-place, and scales a 2D sketch in 3D space', () => {
    let doc = emptyDoc();
    doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 10] } as SketchNode);

    const center0 = computeSketchWorldCenter(doc, 0);
    assert.deepEqual(center0, [10, 5, 0]);

    const moved = translateSketchInDoc(doc, 0, [5, -3, 12]);
    assert.deepEqual((moved.nodes[0] as SketchNode).plane?.origin, [5, -3, 12]);

    const rotated = rotateSketchInDoc(moved, 0, 0, 90);
    const rotNormal = (rotated.nodes[0] as SketchNode).plane?.normal;
    assert.ok(rotNormal && Math.abs(rotNormal[1] + 1) < 1e-3 && Math.abs(rotNormal[2]) < 1e-3, '90° X rotation should tilt XY normal to -Y');
    // Rotating about its own world center should preserve the 3D world center
    const centerAfterRot = computeSketchWorldCenter(rotated, 0);
    const centerBeforeRot = computeSketchWorldCenter(moved, 0);
    assert.ok(Math.hypot(centerAfterRot[0] - centerBeforeRot[0], centerAfterRot[1] - centerBeforeRot[1], centerAfterRot[2] - centerBeforeRot[2]) < 1e-2);

    const scaled = scaleSketchInDoc(doc, 0, 2);
    const rect = scaled.nodes[0] as Extract<SketchNode, { profile: 'rectangle' }>;
    assert.deepEqual(rect.min, [-10, -5]);
    assert.deepEqual(rect.max, [30, 15]);

    // Verify full float64 orthonormality across arbitrary non-90° rotations so kernel planarFrame never rejects the doc
    for (const deg of [15, 37, 45, 73.5, 135, 217]) {
      for (const axis of [0, 1, 2] as const) {
        const rDoc = rotateSketchInDoc(moved, 0, axis, deg);
        const plane = (rDoc.nodes[0] as SketchNode).plane!;
        const nLen = Math.hypot(plane.normal[0], plane.normal[1], plane.normal[2]);
        const xLen = Math.hypot(plane.xAxis[0], plane.xAxis[1], plane.xAxis[2]);
        const dot = plane.normal[0] * plane.xAxis[0] + plane.normal[1] * plane.xAxis[1] + plane.normal[2] * plane.xAxis[2];
        assert.ok(Math.abs(nLen - 1) < 1e-12, `normal must be unit length at ${deg}° axis ${axis}`);
        assert.ok(Math.abs(xLen - 1) < 1e-12, `xAxis must be unit length at ${deg}° axis ${axis}`);
        assert.ok(Math.abs(dot) < 1e-12, `normal·xAxis must be 0 at ${deg}° axis ${axis}`);
      }
    }
  });

  it('extracts closed coplanar 3D-sketch loop (rejects non-planar) and builds parametric Sketch+Extrude', () => {
    // Closed planar 20x10 rectangle tilted at z=12
    const planarDraft = {
      points: [[0, 0, 12], [20, 0, 12], [20, 10, 12], [0, 10, 12]] as [number, number, number][],
      segments: [[0, 1], [1, 2], [2, 3], [3, 0]] as [number, number][],
      constraints: [],
    };
    const loop = extractClosedPlanarLoopFromSkeleton(planarDraft);
    assert.ok(loop, 'closed planar 3D loop should be detected');
    assert.equal(loop.areaMm2, 200);
    assert.equal(loop.points2D.length, 4);

    // Non-planar 3D loop must return null
    const twistedDraft = {
      points: [[0, 0, 0], [20, 0, 0], [20, 10, 15], [0, 10, 0]] as [number, number, number][],
      segments: [[0, 1], [1, 2], [2, 3], [3, 0]] as [number, number][],
      constraints: [],
    };
    assert.equal(extractClosedPlanarLoopFromSkeleton(twistedDraft), null);

    const built = buildExtrudeFromPlanarSkeletonLoop(emptyDoc(), loop, 12);
    assert.equal(built.doc.nodes[built.sketchIndex]?.kind, 'sketch');
    assert.equal(built.doc.nodes[built.extrudeIndex]?.kind, 'extrude');

    // Coincident end vertex (like typing ΔXYZ back to origin creating a 5th point at [0,0,12]) must auto-weld & close
    const weldedDraft = {
      points: [[0, 0, 12], [20, 0, 12], [20, 10, 12], [0, 10, 12], [0, 0, 12]] as [number, number, number][],
      segments: [[0, 1], [1, 2], [2, 3], [3, 4]] as [number, number][],
      constraints: [],
    };
    const weldedLoop = extractClosedPlanarLoopFromSkeleton(weldedDraft);
    assert.ok(weldedLoop, 'coincident end vertex should auto-weld to form a closed planar loop');
    assert.equal(weldedLoop.areaMm2, 200);
    assert.equal(weldedLoop.points2D.length, 4);
  });

  it('projects 3D sketch points onto an arbitrary 45° camera-facing plane through the last vertex', () => {
    const s = Math.SQRT1_2;
    const viewNormal: [number, number, number] = [-s, -s, 0]; // 45° horizontal orbit
    const camOrigin: [number, number, number] = [50 * s, 50 * s, 0];
    const lastPt: [number, number, number] = [10, 0, 5];
    // Ray angled upward (+Z) from camera should land directly on the 45° plane through lastPt with Z > 5
    const hit = onArbitraryPlane(camOrigin, [-s, -s, 0.3], viewNormal, lastPt);
    assert.ok(hit, 'ray should intersect 45° view plane');
    assert.ok(hit[2] > 5, 'upward cursor ray on 45° camera plane must climb in +Z');
    // Verify hit lies exactly on the 45° plane passing through lastPt: dot(hit - lastPt, viewNormal) ≈ 0
    const planeErr = Math.abs((hit[0] - lastPt[0]) * viewNormal[0] + (hit[1] - lastPt[1]) * viewNormal[1] + (hit[2] - lastPt[2]) * viewNormal[2]);
    assert.ok(planeErr < 0.02, `hit must lie on 45° camera plane (err=${planeErr})`);
    assert.equal(pickDominantWorkPlaneFromRay([0, 0, -1]), 'xy');
    assert.equal(pickDominantWorkPlaneFromRay([0, -1, 0]), 'xz');
    assert.equal(pickDominantWorkPlaneFromRay([-1, 0, 0]), 'yz');
  });

  it('builds a closed 3D rectangle & 3D circle on an arbitrary 45° tilted plane ready for 1-click Extrude', () => {
    const basis = orthonormalBasisFromNormal([1, 1, 1]);
    const emptyDraft = { points: [], segments: [], constraints: [] };
    const anchor: [number, number, number] = [5, 5, 10];
    const opposite: [number, number, number] = [
      anchor[0] + basis.uAxis[0] * 20 + basis.vAxis[0] * 10,
      anchor[1] + basis.uAxis[1] * 20 + basis.vAxis[1] * 10,
      anchor[2] + basis.uAxis[2] * 20 + basis.vAxis[2] * 10,
    ];
    const rectDraft = append3DRectangleToDraft(emptyDraft, anchor, opposite, basis.uAxis, basis.vAxis);
    assert.ok(rectDraft);
    assert.equal(rectDraft.points.length, 4);
    assert.equal(rectDraft.segments.length, 4);
    const rectLoop = extractClosedPlanarLoopFromSkeleton(rectDraft);
    assert.ok(rectLoop, 'tilted 3D rectangle must be detected as a closed coplanar loop');
    assert.ok(Math.abs(rectLoop.areaMm2 - 200) < 0.5, `expected area ~200, got ${rectLoop.areaMm2}`);

    const rim: [number, number, number] = [
      anchor[0] + basis.uAxis[0] * 8,
      anchor[1] + basis.uAxis[1] * 8,
      anchor[2] + basis.uAxis[2] * 8,
    ];
    const circleDraft = append3DCircleToDraft(emptyDraft, anchor, rim, basis.uAxis, basis.vAxis, 24);
    assert.ok(circleDraft);
    assert.equal(circleDraft.points.length, 24);
    const circleLoop = extractClosedPlanarLoopFromSkeleton(circleDraft);
    assert.ok(circleLoop, 'tilted 3D circle must be detected as a closed coplanar loop');
    assert.ok(Math.abs(circleLoop.areaMm2 - Math.PI * 64) < 5, `expected circle area ~201, got ${circleLoop.areaMm2}`);
  });

  it('scales profile:loop sketches (segments, holes, outline) by 1.5x around centroid (#1311)', () => {
    const loopSketch = {
      kind: 'sketch' as const,
      profile: 'loop' as const,
      segments: [
        { kind: 'line' as const, start: [0, 0] as [number, number] },
        { kind: 'line' as const, start: [20, 0] as [number, number] },
        { kind: 'line' as const, start: [20, 10] as [number, number] },
        { kind: 'line' as const, start: [0, 10] as [number, number] },
      ],
      holes: [
        [{ kind: 'arc' as const, start: [12, 5] as [number, number], center: [10, 5] as [number, number], direction: 'ccw' as const }],
      ],
      outline: {
        points: [[0, 0], [20, 0], [20, 10], [0, 10]] as [number, number][],
        lengths: { 0: 20, 1: 10 },
      },
    };
    const doc = withNode(emptyDoc(), loopSketch);
    const scaledDoc = scaleSketchInDoc(doc, 0, 1.5);
    assert.notEqual(scaledDoc, doc);
    const scaled = scaledDoc.nodes[0] as typeof loopSketch;
    // Centroid is [10, 5]; scaling 20x10 by 1.5x gives [-5, -2.5] .. [25, 12.5] (30x15)
    assert.deepEqual(scaled.segments[0].start, [-5, -2.5]);
    assert.deepEqual(scaled.segments[1].start, [25, -2.5]);
    assert.deepEqual(scaled.segments[2].start, [25, 12.5]);
    assert.deepEqual(scaled.segments[3].start, [-5, 12.5]);
    assert.deepEqual(scaled.holes[0][0].start, [13, 5]);
    assert.deepEqual(scaled.holes[0][0].center, [10, 5]);
    assert.equal(scaled.outline.lengths[0], 30);
    assert.equal(scaled.outline.lengths[1], 15);
  });
});
