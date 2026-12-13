import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Polygon, SketchState } from '@barocss/cad-model/sketch';
import {
  applyCanvasDirectBend,
  clickCanvasPaintBucket,
  collectActiveCanvasCornerHandles,
  createEmptyCanvasVectorNetwork,
  dragBezierTangentHandle,
  evaluateCanvasPaintBucketHover,
  exportVectorNetworkToSketchShapes,
  getVisibleTangentHandles,
  moveVectorNetworkVertex,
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
});
