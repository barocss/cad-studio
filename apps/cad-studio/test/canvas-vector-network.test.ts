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
  importSketchToVectorNetwork,
  moveVectorNetworkVertex,
  penDragHandleOnPlacedVertex,
  penEndChain,
  penPlaceVertex,
  vertexDegree,
} from '../src/sketch/canvasVectorNetwork';
import {
  applyVertexCornerRadius,
  collectSketchRegions,
  computeVertexCornerHandles,
  flattenSketchBooleanGroup,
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

describe('Issue #72 — Canvas-First Figma Vector Network & PR #71 Bug Fixes', () => {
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
});
