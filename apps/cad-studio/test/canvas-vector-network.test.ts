import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Polygon, SketchState } from '@barocss/cad-model/sketch';
import {
  applyCanvasDirectBend,
  clickCanvasPaintBucket,
  collectActiveCanvasCornerHandles,
  commitCornerRadiusDrag,
  createEmptyCanvasVectorNetwork,
  dragBezierTangentHandle,
  evaluateCanvasPaintBucketHover,
  exportVectorNetworkToSketchShapes,
  getPenRubberBandPreview,
  getVisibleTangentHandles,
  healDeleteVectorNetworkSegment,
  importSketchToVectorNetwork,
  moveVectorNetworkVertex,
  penDragHandleOnPlacedVertex,
  penEndChain,
  penPlaceVertex,
  resolveSelectedCornerVertexIndices,
  unifySketchVectorNetwork,
  vertexDegree,
} from '../src/sketch/canvasVectorNetwork';
import {
  classifySketchInspectorContext,
  computeSketchTreeAutoCollapseTransition,
  resolveActiveSketchDockSlot,
  resolveValidConstraintsForSelection,
} from '../src/sketch/sketchToolDockModel';
import {
  applyMultiVertexCornerRadius,
  applyVertexCornerRadius,
  collectSketchRegions,
  computeVertexCornerHandles,
  flattenSketchBooleanGroup,
  resolveCornerDragTargetIndices,
} from '../src/sketch/vectorNetworkSketch';
import { TOOLS } from '../src/app/sketchControls';
import { arbitrateStudioKeyEvent } from '../src/app/commands/inputArbitrator';
import { computeRibbonSketchDofSummary } from '../src/sketch/sketchRibbonDof';
import { computeSketchDofReport } from '../src/sketch/sketchDofReport';

function makeSketchState(shapes: SketchState['done']): SketchState {
  const list = shapes ?? [];
  return {
    plane: { origin: [0, 0, 0], normal: [0, 0, 1], x: [1, 0, 0], y: [0, 1, 0] },
    tool: 'select',
    shape: list.length > 0 ? list[list.length - 1] : null,
    done: list.length > 1 ? list.slice(0, -1) : [],
    picked: [],
    editDim: null,
    history: [],
    future: [],
  } as unknown as SketchState;
}

describe('Issue #72 — Canvas-First Vector Network & PR #71 Bug Fixes', () => {
  it('Bug #1: resolves B shortcut collision (Bezier moved to Shift+B, Paint Bucket owns B)', () => {
    const bezierTool = TOOLS.find(t => t.tool === 'bezier');
    assert.ok(bezierTool, 'bezier tool must exist');
    assert.equal(bezierTool.key, 'Shift+B');
  });

  it('Bug #2: Direct Canvas Paint Bucket hover & click toggles Solid <-> Hole without Dock chips', () => {
    const sketch = makeSketchState([
      { kind: 'rectangle', a: [0, 0], b: [40, 20] },
      { kind: 'rectangle', a: [40, 0], b: [80, 20] },
    ]);
    const hover = evaluateCanvasPaintBucketHover(sketch, [20, 10]);
    assert.ok(hover.hoveredRegion, 'hovering inside left rectangle must hit a region');
    assert.ok(hover.hoverReadout?.includes('mm²'), 'hover readout must include live area');

    const toggled1 = clickCanvasPaintBucket(sketch, [20, 10], false);
    assert.ok(toggled1, 'clicking directly on canvas region must toggle it');
    assert.equal(toggled1.result.mode, 'solid');
    assert.equal(toggled1.next.selectedRegionIds?.length, 1);

    // Shift+Click adjacent region dissolves shared internal wall
    const toggled2 = clickCanvasPaintBucket(toggled1.next, [60, 10], true);
    assert.ok(toggled2);
    assert.equal(toggled2.result.selectedRegionIds.length, 2);
    assert.ok(toggled2.result.dissolvedWalls.length >= 1, 'shared wall between adjacent regions must dissolve');

    // Clicking selected region again flips it back to Hole / Excluded
    const toggled3 = clickCanvasPaintBucket(toggled2.next, [20, 10], false);
    assert.ok(toggled3);
    assert.equal(toggled3.result.mode, 'hole');
    assert.equal(toggled3.result.selectedRegionIds.length, 1);
  });

  it('Bug #3: Exact-curve Flatten fits circular Arc bulges and eliminates 0 mm² degenerate slivers', () => {
    const sketch = makeSketchState([
      { kind: 'rectangle', a: [-20, -20], b: [20, 20] },
      { kind: 'circle', c: [20, 0], r: 15 },
    ]);
    const flattened = flattenSketchBooleanGroup(sketch, {
      id: 'bool-1',
      op: 'union',
      sourceIndices: [0, 1],
      active: true,
    });
    assert.equal(flattened.ok, true);
    if (!flattened.ok) return;
    assert.equal(flattened.flattenedCount, 1);
    const primary = flattened.next.shape as Polygon;
    assert.equal(primary.kind, 'polygon');
    assert.ok(
      primary.points.length < 24,
      `expected compact exact-curve polygon instead of 37+ faceted points, got ${primary.points.length}`,
    );
    assert.ok(
      (primary.bulges ?? []).some(b => Math.abs(b) > 1e-4),
      'flattened Rectangle+Circle union must preserve exact circular arc bulges',
    );
    const regions = collectSketchRegions([primary]);
    assert.ok(regions.length >= 1);
    assert.ok(regions.every(r => r.area >= 1e-3), 'no degenerate 0 mm² regions allowed');
  });

  it('Bug #4: On-canvas circular corner-radius handles appear and apply on vertices adjacent to Arcs', () => {
    const polyWithArc: Polygon = {
      kind: 'polygon',
      points: [
        [0, 0],
        [60, 0],
        [60, 40],
        [0, 40],
      ],
      bulges: [0, 0.35, 0, 0], // edge 1 (right side) is a curved Arc!
      closed: true,
      pending: false,
    };
    const handles = computeVertexCornerHandles(polyWithArc, [0, 1, 2, 3]);
    assert.equal(handles.length, 4, 'all 4 corners including vertices 1 & 2 adjacent to Arc must expose handles');

    const rounded = applyVertexCornerRadius(polyWithArc, [1], 5);
    assert.equal(rounded.ok, true, 'rounding a vertex adjacent to an Arc must succeed');
    if (rounded.ok) {
      assert.ok(rounded.shape.points.length > polyWithArc.points.length);
    }

    const active = collectActiveCanvasCornerHandles(makeSketchState([polyWithArc]));
    assert.ok(active && active.handles.length === 4);
  });

  it('Bug #5: E/B/P shortcuts work in Sketch mode even when a Dock button holds focus (while blocking text inputs & IME)', () => {
    const dockButton = {
      tagName: 'BUTTON',
      getAttribute: () => null,
      closest: (sel: string) =>
        sel === '[data-focus-scope]'
          ? { getAttribute: () => 'inspector' }
          : null,
    } as unknown as EventTarget;

    const decisionE = arbitrateStudioKeyEvent(
      { key: 'e', code: 'KeyE', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, target: dockButton },
      { mode: 'sketch', dialogBlocked: false, paletteOpen: false },
    );
    assert.equal(decisionE.action, 'dispatch-viewport');

    const decisionB = arbitrateStudioKeyEvent(
      { key: 'b', code: 'KeyB', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, target: dockButton },
      { mode: 'sketch', dialogBlocked: false, paletteOpen: false },
    );
    assert.equal(decisionB.action, 'dispatch-viewport');

    // Text input in inspector must still be strictly blocked
    const textInput = {
      tagName: 'INPUT',
      type: 'text',
      getAttribute: (k: string) => (k === 'type' ? 'text' : null),
      closest: (sel: string) =>
        sel === '[data-focus-scope]'
          ? { getAttribute: () => 'inspector' }
          : null,
    } as unknown as EventTarget;
    const blockedText = arbitrateStudioKeyEvent(
      { key: 'e', code: 'KeyE', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, target: textInput },
      { mode: 'sketch', dialogBlocked: false, paletteOpen: false },
    );
    assert.equal(blockedText.action, 'block-native');
  });

  it('Bug #6: Sketch Ribbon DOF summary does not report Over-constrained on under-defined polygon', () => {
    const sketch = makeSketchState([
      {
        kind: 'polygon',
        points: [
          [0, 0],
          [50, 0],
          [50, 30],
          [0, 30],
        ],
        closed: true,
        pending: false,
      },
    ]);
    const summary = computeRibbonSketchDofSummary(sketch);
    assert.notEqual(summary.tone, 'over-constrained');
    assert.ok(summary.dof >= 0);
  });

  it('Canvas Pen Tool (P): click+drag Cubic Bézier diamond tangent handles, Alt cusp break, Shift 15° snap & degree-3 branching', () => {
    let net = createEmptyCanvasVectorNetwork('pen');
    // Place sharp vertex v1 at (0, 0)
    const p1 = penPlaceVertex(net, [0, 0]);
    net = p1.next;
    // Place smooth Cubic Bézier vertex v2 at (40, 0) with drag handle (10, 10)
    const p2 = penPlaceVertex(net, [40, 0], [10, 10]);
    net = p2.next;
    // Place vertex v3 at (80, 0) — automatically inherits mirrored outgoing tangent from v2
    const p3 = penPlaceVertex(net, [80, 0], [10, 0]);
    net = p3.next;

    assert.equal(net.segments.length, 2);
    assert.equal(net.segments[0].kind, 'cubic-bezier');
    assert.equal(net.segments[1].kind, 'cubic-bezier');

    // Select v2 only and inspect live diamond tangent handles
    net = { ...net, selectedVertexIds: [p2.placedVertexId], selectedSegmentIds: [] };
    const handles = getVisibleTangentHandles(net);
    assert.equal(handles.length, 2, 'smooth Bézier vertex must expose 2 live diamond tangent handles');

    // Drag first handle with Shift (15° snap) — mirrors paired handle automatically
    net = dragBezierTangentHandle(net, net.segments[0].id, 'end', [30, 10], { shiftKey: true });
    const mirrored = net.segments[1].tangentStart!;
    const dragged = net.segments[0].tangentEnd!;
    assert.ok(Math.abs(mirrored[0] + dragged[0]) < 0.2 && Math.abs(mirrored[1] + dragged[1]) < 0.2);

    // Drag with Alt/Option — breaks symmetry into independent cusp without moving paired handle
    const beforeAlt = net.segments[1].tangentStart!;
    net = dragBezierTangentHandle(net, net.segments[0].id, 'end', [25, -15], { altKey: true });
    assert.deepEqual(net.segments[1].tangentStart, beforeAlt);

    // Branch a 3rd edge directly from v2 (arbitrary-degree branching)
    net = { ...net, activeVertexId: p2.placedVertexId };
    const p4 = penPlaceVertex(net, [40, 35]);
    net = p4.next;
    assert.equal(vertexDegree(net, p2.placedVertexId), 3, 'v2 must support degree-3 arbitrary branching');

    // Rubber-band drag v2 moves vertex while keeping all 3 incident segments connected
    net = moveVectorNetworkVertex(net, p2.placedVertexId, [45, 5]);
    const movedV2 = net.vertices.find(v => v.id === p2.placedVertexId)!;
    assert.equal(movedV2.x, 45);
    assert.equal(movedV2.y, 5);

    // Export back to SketchShape[] seamlessly
    const exported = exportVectorNetworkToSketchShapes(net);
    assert.ok(exported.some(s => s.kind === 'bezier'));
  });

  it('Direct Canvas Bend Tool (⌘+Drag Circular Arc & ⌥+⌘+Drag Cubic Bézier)', () => {
    let net = createEmptyCanvasVectorNetwork('pen');
    net = penPlaceVertex(net, [0, 0]).next;
    net = penPlaceVertex(net, [60, 0]).next;
    const segId = net.segments[0].id;

    // ⌘+Drag -> exact Circular Arc with R readout
    const arcBent = applyCanvasDirectBend(net, segId, [30, 15], { altKey: false });
    assert.equal(arcBent.ok, true);
    if (arcBent.ok) {
      assert.equal(arcBent.feedback.kind, 'arc');
      assert.ok(arcBent.feedback.readout.startsWith('R '));
      assert.equal(arcBent.next.segments[0].kind, 'arc');
    }

    // ⌥+⌘+Drag -> Cubic Bézier with live diamond tangent handles
    const bezBent = applyCanvasDirectBend(net, segId, [30, 18], { altKey: true });
    assert.equal(bezBent.ok, true);
    if (bezBent.ok) {
      assert.equal(bezBent.feedback.kind, 'cubic-bezier');
      assert.equal(bezBent.next.segments[0].kind, 'cubic-bezier');
      assert.ok(bezBent.next.segments[0].tangentStart && bezBent.next.segments[0].tangentEnd);
    }
  });

  it('Issue #83: Circle shapes are preserved when syncing to and from CanvasVectorNetwork', () => {
    const sketch = makeSketchState([
      { kind: 'rectangle', a: [-30, -20], b: [30, 20] },
      { kind: 'circle', c: [0, 0], r: 8 },
    ]);
    let net = importSketchToVectorNetwork(sketch);
    assert.equal(net.preservedShapes?.length, 1);
    assert.equal(net.preservedShapes?.[0].kind, 'circle');

    // Place a new pen segment and export back
    net = penPlaceVertex(net, [40, 0]).next;
    net = penPlaceVertex(net, [60, 10]).next;
    const exported = exportVectorNetworkToSketchShapes(net);
    const circle = exported.find(s => s.kind === 'circle');
    assert.ok(circle, 'Circle must NOT be dropped on Vector Network round-trip');
    if (circle?.kind === 'circle') {
      assert.deepEqual(circle.c, [0, 0]);
      assert.equal(circle.r, 8);
    }
  });

  it('Issue #90: Pen (P) click-and-drag mutates incoming segment to Cubic Bézier in place, supports Alt symmetry break, rubber-band preview & Esc chain end', () => {
    let net = createEmptyCanvasVectorNetwork('pen');
    // 1. Click vertex 1
    const p1 = penPlaceVertex(net, [0, 0]);
    net = p1.next;
    assert.equal(net.vertices.length, 1);

    // Live rubber-band preview from v1 to hover cursor
    const rb1 = getPenRubberBandPreview(net, [40, 0]);
    assert.ok(rb1);
    assert.equal(rb1.kind, 'line');
    assert.deepEqual(rb1.from, [0, 0]);
    assert.deepEqual(rb1.to, [40, 0]);

    // 2. PointerDown vertex 2 -> places anchor + straight incoming segment
    const p2 = penPlaceVertex(net, [40, 0]);
    net = p2.next;
    assert.equal(net.vertices.length, 2);
    assert.equal(net.segments.length, 1);
    assert.ok(p2.createdSegmentId);

    // 3. PointerMove (drag) -> mutates p2 & incoming segment IN PLACE (no duplicate vertex/segment!)
    net = penDragHandleOnPlacedVertex(net, p2.placedVertexId, p2.createdSegmentId, [12, 10]);
    assert.equal(net.vertices.length, 2, 'drag must not create duplicate vertices');
    assert.equal(net.segments.length, 1, 'drag must not create duplicate segments');
    assert.equal(net.segments[0].kind, 'cubic-bezier');
    assert.ok(net.segments[0].tangentStart && net.segments[0].tangentEnd);
    assert.deepEqual(net.segments[0].tangentEnd, [-12, -10]);
    assert.deepEqual(net.pendingOutHandle, [12, 10]);

    // Live rubber-band preview from smooth v2 is now cubic-bezier!
    const rb2 = getPenRubberBandPreview(net, [80, 0]);
    assert.ok(rb2);
    assert.equal(rb2.kind, 'cubic-bezier');
    assert.deepEqual(rb2.cp1, [52, 10]);

    // Visible handles include live outgoing pending handle
    const visibleHandles = getVisibleTangentHandles(net);
    assert.ok(visibleHandles.some(h => h.end === 'pending-out'));

    // Alt-drag breaks symmetry without moving incoming tangentEnd
    net = penDragHandleOnPlacedVertex(net, p2.placedVertexId, p2.createdSegmentId, [15, -8], { altKey: true });
    assert.deepEqual(net.segments[0].tangentEnd, [-12, -10], 'Alt break must preserve incoming handle');
    assert.deepEqual(net.pendingOutHandle, [15, -8]);

    // 4. Esc while Pen chain active ends ONLY the current open chain
    net = penEndChain(net);
    assert.equal(net.activeVertexId, null);
    assert.equal(net.pendingOutHandle, null);
    assert.equal(net.vertices.length, 2);
    assert.equal(net.segments.length, 1);
    assert.equal(getPenRubberBandPreview(net, [80, 0]), null);
  });

  it('Issue #90: Corner-radius dot drag commits actual rounded arc geometry into SketchState (smoothly against basePolygon)', () => {
    const sketch = makeSketchState([{ kind: 'rectangle', a: [0, 0], b: [60, 40] }]);
    const collected = collectActiveCanvasCornerHandles(sketch);
    assert.ok(collected && collected.handles.length === 4);

    // Simulate live drag across 3 pointerMove steps (R=4 -> R=6 -> R=8) against basePolygon
    let cur = sketch;
    for (const r of [4, 6, 8]) {
      const committed = commitCornerRadiusDrag(cur, collected.target, collected.polygon, 1, r);
      assert.equal(committed.ok, true);
      if (!committed.ok) return;
      cur = committed.next;
      assert.equal(cur.shape?.kind, 'polygon');
      if (cur.shape?.kind === 'polygon') {
        assert.equal(cur.shape.points.length, 5, 'dragging against basePolygon must not compound-split vertices');
        assert.ok((cur.shape.bulges ?? []).some(b => Math.abs(b) > 1e-4), 'committed shape must contain real circular arc bulge');
      }
    }
  });

  it('Issue #90: Top Bar DOF and Right Dock DOF read the exact same canonical computeSketchDofReport value', () => {
    const cases: SketchState[] = [
      makeSketchState([{ kind: 'rectangle', a: [0, 0], b: [50, 30] }]),
      makeSketchState([{ kind: 'circle', c: [10, 10], r: 12 }]),
      makeSketchState([
        { kind: 'rectangle', a: [0, 0], b: [60, 40] },
        { kind: 'circle', c: [30, 20], r: 8 },
      ]),
      makeSketchState([
        {
          kind: 'polygon',
          points: [[0, 0], [50, 0], [50, 30], [0, 30]],
          closed: true,
          pending: false,
        },
      ]),
    ];
    for (const sk of cases) {
      const topBar = computeRibbonSketchDofSummary(sk);
      const rightDock = computeSketchDofReport(sk);
      assert.ok(rightDock, 'DOF report must exist for non-empty sketch');
      assert.equal(topBar.dof, rightDock.dof, `Top Bar DOF (${topBar.dof}) must match Right Dock DOF (${rightDock.dof})`);
    }
  });

  it('Issues #89 & #90: Zero fixed 400x400 SVG overlay & zero fixed floating overlay collisions in source', () => {
    const vnOverlaySrc = readFileSync(resolve(process.cwd(), 'src/ui/CanvasVectorNetworkOverlay.tsx'), 'utf8');
    const sketchOverlaySrc = readFileSync(resolve(process.cwd(), 'src/viewport/sketchOverlay.tsx'), 'utf8');
    const quadSrc = readFileSync(resolve(process.cwd(), 'src/ui/QuadViewportOverlay.tsx'), 'utf8');
    const collabSrc = readFileSync(resolve(process.cwd(), 'src/ui/CollabRoomBar.tsx'), 'utf8');
    const tabsSrc = readFileSync(resolve(process.cwd(), 'src/ui/DocumentTabStrip.tsx'), 'utf8');

    assert.equal(vnOverlaySrc.includes('CANVAS_VIEWBOX_SIZE'), false, 'must remove fixed 400x400 viewBox constant');
    assert.equal(vnOverlaySrc.includes('viewBox='), false, 'must not use hardcoded viewBox SVG');
    assert.equal(vnOverlaySrc.includes('fixed inset-0 z-20'), false, 'must not render fixed fullscreen overlay');
    assert.ok(vnOverlaySrc.includes('data-camera-projected="true"'), 'must render camera-projected viewport SVG');
    assert.equal(sketchOverlaySrc.includes('viewBox="0 0 400 400"'), false);

    assert.equal(quadSrc.includes('fixed top-14'), false, 'QuadViewportOverlay must not overlap SubD Ribbon tab');
    assert.equal(collabSrc.includes('fixed top-12 right-4'), false, 'CollabRoomBar must not overlap Ribbon right utility');
    assert.equal(tabsSrc.includes('fixed bottom-1'), false, 'DocumentTabStrip must not overlap FeatureHistoryBar');
  });

  it('Issue #93 (Live Bug Fix): Pen (P) 3-click triangle & closed Bézier loop weld cleanly (3 vertices, 0 open ends, 1 Paint Bucket region)', () => {
    // 1. Straight 3-click Pen triangle
    let tri = createEmptyCanvasVectorNetwork('pen');
    tri = penPlaceVertex(tri, [0, 0]).next;
    tri = penPlaceVertex(tri, [40, 0]).next;
    tri = penPlaceVertex(tri, [20, 30]).next;
    const closedTri = penPlaceVertex(tri, [0.4, 0.2], null, {}, 2.5);
    assert.equal(closedTri.closedLoop, true, 'clicking near v1 must close the loop');
    assert.equal(closedTri.next.vertices.length, 3, 'welding back to v1 must produce exactly 3 vertices (0 duplicates)');
    assert.equal(closedTri.next.segments.length, 3);

    const triShapes = exportVectorNetworkToSketchShapes(closedTri.next);
    assert.equal(triShapes.length, 1);
    assert.equal(triShapes[0].kind, 'polygon');
    if (triShapes[0].kind === 'polygon') {
      assert.equal(triShapes[0].closed, true, 'exported Pen triangle must be closed (0 open ends)');
      assert.equal(triShapes[0].points.length, 3);
    }
    const triSketch = makeSketchState(triShapes);
    const triRegions = collectSketchRegions(triShapes);
    assert.equal(triRegions.length, 1, 'closed Pen triangle must yield 1 Paint Bucket region');
    assert.ok(triRegions[0].area > 500);
    const triCorners = collectActiveCanvasCornerHandles(triSketch);
    assert.ok(triCorners && triCorners.handles.length === 3, 'closed Pen triangle must expose 3 corner-radius handles');

    // 2. Closed Cubic Bézier Pen loop
    let bez = createEmptyCanvasVectorNetwork('pen');
    bez = penPlaceVertex(bez, [0, 0]).next;
    const b2 = penPlaceVertex(bez, [50, 0]);
    bez = penDragHandleOnPlacedVertex(b2.next, b2.placedVertexId, b2.createdSegmentId, [10, 15]);
    const b3 = penPlaceVertex(bez, [25, 40]);
    bez = penDragHandleOnPlacedVertex(b3.next, b3.placedVertexId, b3.createdSegmentId, [-15, 0]);
    const closedBez = penPlaceVertex(bez, [0.2, 0.1], null, {}, 2.5);
    assert.equal(closedBez.closedLoop, true);
    assert.equal(closedBez.next.vertices.length, 3, 'closed Bézier loop must weld to 3 vertices');
    const bezShapes = exportVectorNetworkToSketchShapes(closedBez.next);
    assert.equal(bezShapes.length, 1);
    assert.equal(bezShapes[0].kind, 'polygon');
    if (bezShapes[0].kind === 'polygon') {
      assert.equal(bezShapes[0].closed, true, 'closed Bézier loop must export as closed contour (0 open ends)');
    }
    assert.equal(collectSketchRegions(bezShapes).length, 1, 'closed Bézier loop must yield 1 Paint Bucket region');

    // 3. Open-contour-only Bézier sketch: Top Bar DOF and Right Dock DOF agree cleanly
    const openBezSketch = makeSketchState([
      { kind: 'bezier', poles: [[0, 0], [10, 15], [30, 15], [40, 0]] },
    ]);
    const openTop = computeRibbonSketchDofSummary(openBezSketch);
    const openDock = computeSketchDofReport(openBezSketch);
    assert.ok(openDock && openTop.dof === openDock.dof && openTop.dof > 0);
  });

  it('Issue #93: Unified Vector Network splits Rect+Circle intersections (preserving exact Circle) and supports Vector Network Heal-Delete', () => {
    const sketch = makeSketchState([
      { kind: 'rectangle', a: [-20, -20], b: [20, 20] },
      { kind: 'circle', c: [20, 0], r: 12 },
    ]);
    const unified = unifySketchVectorNetwork(sketch);
    assert.ok(unified.splitCount >= 2, `expected Rect right edge to split at exact Circle crossings, got ${unified.splitCount}`);
    assert.ok(
      unified.network.preservedShapes?.some(s => s.kind === 'circle'),
      'exact analytic Circle must be preserved (never tessellated)',
    );

    // Adjacent 2-cell rectangle sharing interior wall -> Heal-Delete removes interior wall & merges seam vertices
    const twoCells = makeSketchState([
      { kind: 'rectangle', a: [0, 0], b: [40, 20] },
      { kind: 'rectangle', a: [40, 0], b: [80, 20] },
    ]);
    const net2 = importSketchToVectorNetwork(twoCells);
    // Find shared interior vertical wall at x=40 (between (40,0) and (40,20))
    const sharedWall = net2.segments.find(seg => {
      const va = net2.vertices.find(v => v.id === seg.startVertexId);
      const vb = net2.vertices.find(v => v.id === seg.endVertexId);
      return va && vb && va.x === 40 && vb.x === 40;
    });
    assert.ok(sharedWall, 'must detect shared interior wall at x=40');
    // Remove duplicate overlapping wall segment if two rects both emitted (40,0)-(40,20)
    const dedupedNet = {
      ...net2,
      segments: net2.segments.filter((seg, idx, arr) => {
        const key = [seg.startVertexId, seg.endVertexId].sort().join(':');
        return arr.findIndex(o => [o.startVertexId, o.endVertexId].sort().join(':') === key) === idx;
      }),
    };
    const healed = healDeleteVectorNetworkSegment(dedupedNet, sharedWall.id, false);
    assert.equal(healed.ok, true);
    if (healed.ok) {
      assert.equal(healed.healedVertices.length, 2, 'Heal-Delete must heal both collinear seam vertices at x=40');
      assert.equal(healed.next.vertices.length, 4, 'merged outer rectangle must have cleanly healed 4 corner vertices');
      assert.equal(healed.next.segments.length, 4);
    }
  });

  it('Issue #94: 2D Sketch 7-Slot Dock tool exclusivity, Auto-Collapse Tree restore, and Progressive Inspector context switching', () => {
    // 1. Strictly ONE active dock slot at a time
    assert.equal(resolveActiveSketchDockSlot('rectangle', null), 'shapes');
    assert.equal(resolveActiveSketchDockSlot('rectangle', 'pen'), 'pen');
    assert.equal(resolveActiveSketchDockSlot('rectangle', 'bend'), 'bend');
    assert.equal(resolveActiveSketchDockSlot('rectangle', 'paint-bucket'), 'paint-bucket');
    assert.equal(resolveActiveSketchDockSlot('dimension', null), 'dimension');
    assert.equal(resolveActiveSketchDockSlot('trim', null), 'modify');
    assert.equal(resolveActiveSketchDockSlot('select', null), 'select');

    // 2. Auto-Collapse Left Model Tree on Sketch Entry & Restore on Exit
    const enter = computeSketchTreeAutoCollapseTransition({
      wasSketching: false,
      isSketching: true,
      currentBrowserOpen: true,
      savedBrowserOpen: null,
    });
    assert.equal(enter.nextBrowserOpen, false, 'entering Sketch must auto-collapse Left Tree');
    assert.equal(enter.nextSavedBrowserOpen, true, 'must remember prior open state');

    const exit = computeSketchTreeAutoCollapseTransition({
      wasSketching: true,
      isSketching: false,
      currentBrowserOpen: false,
      savedBrowserOpen: enter.nextSavedBrowserOpen,
    });
    assert.equal(exit.nextBrowserOpen, true, 'exiting Sketch must restore prior Left Tree state');
    assert.equal(exit.nextSavedBrowserOpen, null);

    // 3. Progressive Disclosure Inspector contexts & valid Floating Constraint Pill filtering
    const basePoly: Polygon = {
      kind: 'polygon',
      points: [[0, 0], [50, 0], [50, 30], [0, 30]],
      bulges: [0, 0.3, 0, 0],
      closed: true,
      pending: false,
    };
    const idleSketch = makeSketchState([basePoly]);
    assert.equal(classifySketchInspectorContext(idleSketch).kind, 'idle');
    assert.equal(resolveValidConstraintsForSelection(idleSketch).length, 0);

    const vertSketch = { ...idleSketch, picked: [{ kind: 'point' as const, i: 0 }] };
    assert.equal(classifySketchInspectorContext(vertSketch).kind, 'vertex');

    const lineEdgeSketch = { ...idleSketch, picked: [{ kind: 'edge' as const, i: 0 }] };
    assert.equal(classifySketchInspectorContext(lineEdgeSketch).kind, 'edge');
    assert.deepEqual(
      resolveValidConstraintsForSelection(lineEdgeSketch).map(c => c.id),
      ['horizontal', 'vertical', 'fix'],
    );

    const arcEdgeSketch = { ...idleSketch, picked: [{ kind: 'edge' as const, i: 1 }] };
    assert.deepEqual(
      resolveValidConstraintsForSelection(arcEdgeSketch).map(c => c.id),
      ['fix'],
    );

    const multiLinesSketch = {
      ...idleSketch,
      picked: [{ kind: 'edge' as const, i: 0 }, { kind: 'edge' as const, i: 2 }],
    };
    assert.equal(classifySketchInspectorContext(multiLinesSketch).kind, 'multi');
    assert.ok(resolveValidConstraintsForSelection(multiLinesSketch).some(c => c.id === 'parallel'));
    assert.ok(resolveValidConstraintsForSelection(multiLinesSketch).some(c => c.id === 'perpendicular'));
  });

  it('Wave 62B: Uniform ~14px screen-space corner-radius handle inset across mixed short/long edges', () => {
    // L-shape with mixed 100mm, 60mm, 40mm, and 16mm edges
    const lPoly: Polygon = {
      kind: 'polygon',
      closed: true,
      points: [
        [0, 0],
        [100, 0],
        [100, 16],
        [40, 16],
        [40, 100],
        [0, 100],
      ],
    };
    const indices = [0, 1, 2, 3, 4, 5];

    // At zoom pxPerMm = 2, preferredInsetMm = 14 / 2 = 7 mm (~14px screen-space)
    const pxPerMm = 2;
    const preferredInsetMm = 14 / Math.max(pxPerMm, 0.25);
    const uniformHandles = computeVertexCornerHandles(lPoly, indices, preferredInsetMm);
    assert.equal(uniformHandles.length, 6);

    const insetOf = (idx: number) => {
      const h = uniformHandles.find(item => item.vertexIndex === idx)!;
      return Math.hypot(h.handlePosition[0] - h.vertex[0], h.handlePosition[1] - h.vertex[1]);
    };

    // Corners with long edges (idx 0: 100x100, idx 4: 84x40, idx 5: 40x100) all sit at exact 7.0 mm (14px)!
    for (const longIdx of [0, 4, 5]) {
      assert.ok(
        Math.abs(insetOf(longIdx) * pxPerMm - 14) < 1e-6,
        `long corner #${longIdx} must sit at uniform 14px screen depth, got ${(insetOf(longIdx) * pxPerMm).toFixed(3)}px`,
      );
    }

    // Short corners (idx 1 & 2 adjacent to 16mm edge): maxInset = 16 * 0.45 * 0.5 = 3.6 mm -> clamped cleanly!
    for (const shortIdx of [1, 2]) {
      const d = insetOf(shortIdx);
      assert.ok(d <= 3.6 + 1e-6 && d > 0, `short corner #${shortIdx} must clamp safely to <= 3.6mm, got ${d}`);
    }

    // Backwards compatibility when preferredInsetMm is omitted
    const legacyHandles = computeVertexCornerHandles(lPoly, indices);
    assert.equal(legacyHandles.length, 6);
    const legacyLong0 = Math.hypot(
      legacyHandles[0]!.handlePosition[0] - legacyHandles[0]!.vertex[0],
      legacyHandles[0]!.handlePosition[1] - legacyHandles[0]!.vertex[1],
    );
    assert.ok(legacyLong0 > 15, 'omitting preferredInsetMm must preserve legacy proportional inset behavior');
  });

  it('Wave 62B: Multi-corner & all-corner simultaneous fillet drag (+ Alt single-corner override & adjacent-edge safety)', () => {
    const all = [0, 1, 2, 3];
    // 1. Target resolution matrix
    assert.deepEqual(resolveCornerDragTargetIndices(all, 2, [], false), [0, 1, 2, 3], 'empty sel -> all corners');
    assert.deepEqual(resolveCornerDragTargetIndices(all, 2, [], true), [2], 'Alt + empty sel -> single corner');
    assert.deepEqual(resolveCornerDragTargetIndices(all, 1, [0, 1, 3], false), [0, 1, 3], 'multi sel -> selected corners');
    assert.deepEqual(resolveCornerDragTargetIndices(all, 1, [0, 1, 3], true), [1], 'Alt + multi sel -> single corner');
    assert.deepEqual(resolveCornerDragTargetIndices(all, 1, [1], false), [1], 'single sel matching dragged -> single corner');
    assert.deepEqual(resolveCornerDragTargetIndices(all, 2, [1], false), [2], 'dragging unselected corner with 1 other selected -> dragged corner');

    // 2. Simultaneous ALL-corner fillet on 20x20 square with oversized R=15 (adjacent corners share 20mm edges!)
    const square: Polygon = {
      kind: 'polygon',
      closed: true,
      points: [[0, 0], [20, 0], [20, 20], [0, 20]],
    };
    const allRes = applyMultiVertexCornerRadius(square, [0, 1, 2, 3], 15);
    assert.equal(allRes.ok, true, 'all-corner oversized drag must succeed cleanly via symmetric clamping');
    if (allRes.ok) {
      assert.equal(allRes.appliedCount, 4, 'all 4 corners must be filleted');
      assert.equal(allRes.clamped, true, 'oversized R=15 on 20x20 square must report clamped=true');
      assert.ok(allRes.appliedRadius <= 9.0 + 1e-3, `clamped radius must be <= 9.0mm (< edge/2), got ${allRes.appliedRadius}`);
      assert.equal(allRes.shape.points.length, 8, '4 filleted corners must produce exactly 8 vertices');
      const arcCount = (allRes.shape.bulges ?? []).filter(b => Math.abs(b) > 1e-4).length;
      assert.equal(arcCount, 4, 'all 4 corners must have exact circular arc bulges');
      // Verify no edge inverted or collapsed past midpoint: every straight segment has length >= 1.5 mm
      const pts = allRes.shape.points;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i]!;
        const b = pts[(i + 1) % pts.length]!;
        const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
        assert.ok(segLen >= 1.5, `segment ${i} length ${segLen.toFixed(3)}mm must remain strictly positive (no overlap)`);
      }
    }

    // 3. Multi-selected corner fillet via commitCornerRadiusDrag + resolveSelectedCornerVertexIndices
    const sketch = makeSketchState([{ kind: 'rectangle', a: [0, 0], b: [60, 40] }]);
    const collected = collectActiveCanvasCornerHandles(sketch, undefined, 0, 7);
    assert.ok(collected && collected.handles.length === 4);
    const net = importSketchToVectorNetwork(sketch);
    // Select two vertices (0 and 2) in the vector network
    const selNet = {
      ...net,
      selectedVertexIds: [net.vertices[0]!.id, net.vertices[2]!.id],
    };
    const selectedCornerIndices = resolveSelectedCornerVertexIndices(selNet, collected.handles);
    assert.equal(selectedCornerIndices.length, 2, 'must resolve 2 selected polygon corner indices');

    const multiCommit = commitCornerRadiusDrag(sketch, collected.target, collected.polygon, selectedCornerIndices, 6);
    assert.equal(multiCommit.ok, true);
    if (multiCommit.ok) {
      assert.equal(multiCommit.appliedCount, 2, 'must fillet exactly the 2 selected corners');
      assert.equal(multiCommit.appliedRadius, 6);
      assert.equal(multiCommit.shape.points.length, 6, '2 filleted corners on 4-gon must yield 6 vertices');
      const bulges = (multiCommit.shape.bulges ?? []).filter(b => Math.abs(b) > 1e-4);
      assert.equal(bulges.length, 2, 'must produce exactly 2 circular arc bulges');
    }
  });
});
