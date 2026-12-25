import assert from 'node:assert/strict';
import test from 'node:test';
import { isValidElement, type ReactElement } from 'react';
import {
  arcOf,
  openProfileOf,
  profileOf,
  xyPlane,
  type Polygon,
  type SketchShape,
  type SketchState,
} from '@barocss/cad-model/sketch';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { dropStaleMade, type ModelNode, type SketchNode, type StudioDoc } from '@barocss/cad-model/doc';
import {
  closestPointOnArc,
  exportVectorNetworkToSketchShapes,
  importSketchToVectorNetwork,
  moveVectorNetworkVertex,
} from '../src/sketch/canvasVectorNetwork';
import {
  findExactClosestPointOnSegment,
  findMidPathInsertTarget,
  insertMidPathVertexOnSegment,
} from '../src/sketch/sketchVectorWaveA';
import {
  buildOpenPathSweepDocument,
  findDependentOpenPathSweeps,
  hasSweepableShapeInSketchState,
  isSweepPathSketch,
  preserveOpenPathSweepMade,
  readOpenPathSweepMeta,
  resolveSelectedOpenPathSweepTarget,
  sketchNodeToSweepPath3D,
  syncDependentOpenPathSweeps,
  updateOpenPathSweepSection,
} from '../src/sketch/openPathSweepBridge';
import { MODIFY_FLYOUT_TOOLS, SHAPE_FLYOUT_TOOLS } from '../src/sketch/sketchToolDockModel';
import {
  SKETCH_MODIFY_FLYOUT_ICON_IDS,
  SKETCH_SHAPE_FLYOUT_ICON_IDS,
  SketchFlyoutIcon,
  type SketchFlyoutIconId,
} from '../src/ui/sketchFlyoutIcons';
import { enMessages as enLocale } from '../src/i18n/locales/index.js';
import { koMessages as koLocale } from '../src/i18n/locales/index.js';
function computeMeshVolume(mesh: { readonly positions: ArrayLike<number>; readonly indices: ArrayLike<number> }): number {
  const pos = mesh.positions;
  const idx = mesh.indices;
  let vol = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3;
    const b = idx[i + 1] * 3;
    const c = idx[i + 2] * 3;
    const x0 = pos[a], y0 = pos[a + 1], z0 = pos[a + 2];
    const x1 = pos[b], y1 = pos[b + 1], z1 = pos[b + 2];
    const x2 = pos[c], y2 = pos[c + 1], z2 = pos[c + 2];
    vol += (x0 * (y1 * z2 - y2 * z1) - y0 * (x1 * z2 - x2 * z1) + z0 * (x1 * y2 - x2 * y1)) / 6;
  }
  return Math.abs(vol);
}

function makeSketchState(shapes: SketchShape[]): SketchState {
  return {
    plane: xyPlane(),
    tool: 'select',
    shape: shapes[0] ?? null,
    done: shapes.slice(1),
  };
}

// =============================================================================
// Scope 1: Major Arc (>180°) Exact Math, Mid-Path Insert, Vertex Drag & Curve Import
// =============================================================================

test('#151 Scope 1: Major Arc (>180° CCW & CW) exact closest point, mid-path insert, drag & 3D Sweep rebuild', () => {
  // 250° CCW major horseshoe arc: bulge = tan(250° / 4) ≈ 1.921
  const sweepDeg = 250;
  const sweepRad = (sweepDeg * Math.PI) / 180;
  const radius = 25;
  const startPt: [number, number] = [radius, 0];
  const endPt: [number, number] = [
    Math.round(radius * Math.cos(sweepRad) * 100) / 100,
    Math.round(radius * Math.sin(sweepRad) * 100) / 100,
  ];
  const bulge = Math.tan(sweepRad / 4);
  assert.ok(Math.abs(bulge) > 1.5, 'precondition: major arc |bulge| > 1');

  const arcPoly: Polygon = {
    kind: 'polygon',
    points: [startPt, endPt],
    bulges: [bulge, 0],
    closed: false,
    pending: false,
  };
  const net = importSketchToVectorNetwork(makeSketchState([arcPoly]));
  assert.equal(net.segments.length, 1);
  assert.equal(net.segments[0].kind, 'arc');

  const exactArc = arcOf(startPt, endPt, bulge);
  for (const frac of [0.25, 0.5, 0.75]) {
    const ang = exactArc.start + exactArc.sweep * frac;
    const onArc: [number, number] = [
      exactArc.center[0] + Math.cos(ang) * exactArc.radius,
      exactArc.center[1] + Math.sin(ang) * exactArc.radius,
    ];
    const direct = closestPointOnArc(startPt, endPt, bulge, onArc);
    assert.ok(direct.dist < 1e-4, `closestPointOnArc dist=${direct.dist}`);
    assert.ok(Math.abs(direct.t - frac) < 1e-3, `expected t=${frac}, got ${direct.t}`);

    const segHit = findExactClosestPointOnSegment(net, net.segments[0], onArc);
    assert.ok(segHit && segHit.dist < 1e-4);
    assert.ok(Math.abs(segHit.t - frac) < 1e-3);

    const midTarget = findMidPathInsertTarget(net, [onArc[0] + 0.5, onArc[1] - 0.5], 4);
    assert.ok(midTarget, `hover + dot should activate at frac=${frac} on 250° major arc`);
    assert.equal(midTarget.segmentKind, 'arc');
  }

  // Also check CW major arc (-250°, bulge < -1)
  const cwBulge = -bulge;
  const cwArc = arcOf(startPt, endPt, cwBulge);
  const cwMidAng = cwArc.start + cwArc.sweep * 0.5;
  const cwMidPt: [number, number] = [
    cwArc.center[0] + Math.cos(cwMidAng) * cwArc.radius,
    cwArc.center[1] + Math.sin(cwMidAng) * cwArc.radius,
  ];
  const cwHit = closestPointOnArc(startPt, endPt, cwBulge, cwMidPt);
  assert.ok(cwHit.dist < 1e-4 && Math.abs(cwHit.t - 0.5) < 1e-3);

  // Split 250° arc at t = 0.5 -> 2 exact 125° sub-arcs -> drag mid vertex -> real kernel sweep!
  const split = insertMidPathVertexOnSegment(net, net.segments[0].id, 0.5);
  assert.equal(split.ok, true);
  if (!split.ok) return;
  assert.equal(split.next.segments.length, 2);
  assert.equal(split.next.vertices.length, 3);
  const totalSweep =
    4 * Math.atan(split.next.segments[0].bulge ?? 0) + 4 * Math.atan(split.next.segments[1].bulge ?? 0);
  assert.ok(Math.abs(totalSweep - sweepRad) < 1e-3, 'split sub-arcs must preserve exact 250° total sweep');

  // Drag the newly inserted mid-path vertex outward by +8 mm to reshape the path
  const midVert = split.next.vertices.find(v => v.id === split.insertedVertexId)!;
  const dragged = moveVectorNetworkVertex(split.next, midVert.id, [midVert.x - 8, midVert.y + 6]);
  const exported = exportVectorNetworkToSketchShapes(dragged);
  assert.equal(exported.length, 1, 'split + dragged open arc must stay 1 single continuous open path');
  assert.equal(exported[0].kind, 'polygon');
  if (exported[0].kind === 'polygon') {
    assert.equal(exported[0].closed, false);
    assert.equal(exported[0].points.length, 3);
  }

  const prof = openProfileOf(exported, xyPlane(), {});
  assert.ok(!('error' in prof), `openProfileOf failed: ${'error' in prof ? prof.error : ''}`);
  if ('error' in prof) return;

  const baseDoc: StudioDoc = { version: 1, parameters: {}, nodes: [prof.node] };
  const built = buildOpenPathSweepDocument(baseDoc, 0, { profileKind: 'circle', diameterMm: 8 });
  assert.equal(built.ok, true);
  if (!built.ok) return;

  const ev = evaluateDoc(built.nextDoc);
  assert.equal(ev.bodies.length, 1);
  assert.ok(computeMeshVolume(ev.bodies[0].mesh) > 1000, 'split & reshaped major arc pipe must have positive volume');
});

test('#151 Scope 1: importSketchToVectorNetwork handles ANY bezier pole count & open/closed polygon.beziers', () => {
  // 1. Quadratic 3-pole Bézier -> exact cubic degree elevation (0 dropped to preservedShapes!)
  const quadBezier: SketchShape = { kind: 'bezier', poles: [[0, 0], [20, 30], [40, 0]] };
  const quadNet = importSketchToVectorNetwork(makeSketchState([quadBezier]));
  assert.equal(quadNet.preservedShapes?.length ?? 0, 0);
  assert.equal(quadNet.segments.length, 1);
  assert.equal(quadNet.segments[0].kind, 'cubic-bezier');
  // Midpoint of quadratic [0,0], [20,30], [40,0] is [20, 15]; verify cubic handles reproduce [20, 15]
  const ts = quadNet.segments[0].tangentStart!;
  const te = quadNet.segments[0].tangentEnd!;
  const c1y = 0 + ts[1];
  const c2y = 0 + te[1];
  const midY = 0.125 * 0 + 0.375 * c1y + 0.375 * c2y + 0.125 * 0;
  assert.ok(Math.abs(midY - 15) < 0.05, `degree-elevated cubic midpoint y=${midY} should be 15`);

  // 2. Linear 2-pole Bézier
  const linNet = importSketchToVectorNetwork(makeSketchState([{ kind: 'bezier', poles: [[0, 0], [30, 10]] }]));
  assert.equal(linNet.preservedShapes?.length ?? 0, 0);
  assert.equal(linNet.segments.length, 1);
  assert.equal(linNet.segments[0].kind, 'line');

  // 3. Chained 7-pole cubic Bézier (2 spans)
  const chainNet = importSketchToVectorNetwork(
    makeSketchState([{ kind: 'bezier', poles: [[0, 0], [10, 20], [20, 20], [30, 0], [40, -20], [50, -20], [60, 0]] }]),
  );
  assert.equal(chainNet.preservedShapes?.length ?? 0, 0);
  assert.equal(chainNet.segments.length, 2);
  assert.equal(chainNet.segments[0].kind, 'cubic-bezier');
  assert.equal(chainNet.segments[1].kind, 'cubic-bezier');

  // 4. Open polygon carrying persisted `shape.beziers` (reopened without in-memory WeakMap)
  const openWithBeziers = {
    kind: 'polygon' as const,
    points: [[0, 0], [40, 0], [60, 20]] as [number, number][],
    closed: false,
    beziers: [{ index: 0, cp1: [12, 18] as [number, number], cp2: [28, -18] as [number, number] }],
  };
  const openBezNet = importSketchToVectorNetwork(makeSketchState([openWithBeziers]));
  assert.equal(openBezNet.segments.length, 2);
  assert.equal(openBezNet.segments[0].kind, 'cubic-bezier');
  assert.equal(openBezNet.segments[1].kind, 'line');

  // 5. Splitting an open Cubic Bézier exports ONE continuous open path accepted by openProfileOf + real Sweep kernel!
  const cubicNet = importSketchToVectorNetwork(
    makeSketchState([{ kind: 'bezier', poles: [[0, 0], [15, 25], [35, -25], [50, 0]] }]),
  );
  const splitBez = insertMidPathVertexOnSegment(cubicNet, cubicNet.segments[0].id, 0.5);
  assert.equal(splitBez.ok, true);
  if (!splitBez.ok) return;
  const exportedSplit = exportVectorNetworkToSketchShapes(splitBez.next);
  assert.equal(exportedSplit.length, 1, 'split open cubic Bézier must export as 1 continuous path');
  const prof = openProfileOf(exportedSplit, xyPlane(), {});
  assert.ok(!('error' in prof), `openProfileOf refused split cubic Bézier: ${'error' in prof ? prof.error : ''}`);
  if ('error' in prof) return;
  const built = buildOpenPathSweepDocument({ version: 1, parameters: {}, nodes: [prof.node] }, 0, {
    profileKind: 'circle',
    diameterMm: 6,
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;
  const ev = evaluateDoc(built.nextDoc);
  assert.equal(ev.bodies.length, 1);
  assert.ok(computeMeshVolume(ev.bodies[0].mesh) > 500);
});

// =============================================================================
// Scope 2: Infinite Re-Edit Loop + ALL 4 Selection Entry Points
// =============================================================================

test('#151 Scope 2: preserveOpenPathSweepMade & syncDependentOpenPathSweeps survive Edit #1 -> #2 -> #3 -> #4 -> Section Edit', () => {
  const arcNode: SketchNode = {
    kind: 'sketch',
    profile: 'loop',
    closed: false,
    segments: [{ kind: 'arc', start: [25, 0], center: [0, 0], direction: 'ccw' }],
    end: [-25, 0],
  } as SketchNode;
  const built = buildOpenPathSweepDocument({ version: 1, parameters: {}, nodes: [arcNode] }, 0, {
    profileKind: 'circle',
    diameterMm: 8,
    wallMm: 0,
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;

  let doc = built.nextDoc;
  const sweepIdx = built.sweepNodeIndex;
  assert.equal(isSweepPathSketch(doc, 0), true);
  assert.equal(findDependentOpenPathSweeps(doc, 0).length, 1);

  const applyEditAndSync = (nextPathNode: SketchNode) => {
    const beforeNodes = doc.nodes;
    const replaced = beforeNodes.map((n, k) => (k === 0 ? nextPathNode : n));
    // Simulate dropStaleMade running on edit (including even if sweep node itself changed!)
    const afterDrop = preserveOpenPathSweepMade(beforeNodes, dropStaleMade(beforeNodes, replaced));
    const synced = syncDependentOpenPathSweeps({ ...doc, nodes: afterDrop }, 0, beforeNodes);
    assert.equal(synced.updatedCount, 1);
    doc = synced.doc;
    const meta = readOpenPathSweepMeta(doc.nodes[sweepIdx]);
    assert.ok(meta !== null, 'sweep made metadata must NEVER be stripped across edits');
    assert.equal(meta.pathSketch, 0);
    const ev = evaluateDoc(doc);
    assert.equal(ev.bodies.length, 1);
    assert.ok(computeMeshVolume(ev.bodies[0].mesh) > 100);
  };

  // Edit #1: Modified arc
  applyEditAndSync({
    kind: 'sketch',
    profile: 'loop',
    closed: false,
    segments: [{ kind: 'arc', start: [30, 0], center: [0, 0], direction: 'ccw' }],
    end: [0, 30],
  } as SketchNode);

  // Edit #2: Swap to Straight Line
  applyEditAndSync({
    kind: 'sketch',
    profile: 'loop',
    closed: false,
    segments: [{ kind: 'line', start: [0, 0] }],
    end: [60, 0],
  } as SketchNode);

  // Edit #3: Swap to Closed Rectangle
  applyEditAndSync({
    kind: 'sketch',
    profile: 'rectangle',
    min: [0, 0],
    max: [50, 35],
  } as SketchNode);

  // Edit #4: Swap to Closed Circle
  applyEditAndSync({
    kind: 'sketch',
    profile: 'circle',
    center: [0, 0],
    radius: 25,
  } as SketchNode);

  // Section edit after 4 path edits + simulated dropStaleMade on History edit of sweep node
  const secRes = updateOpenPathSweepSection(doc, sweepIdx, { profileKind: 'rectangle', widthMm: 8, heightMm: 6 });
  assert.equal(secRes.ok, true);
  if (!secRes.ok) return;
  doc = secRes.nextDoc;
  const simulatedHistoryEditNodes = doc.nodes.map((n, k) =>
    k === sweepIdx && n.kind === 'sweep-curve' ? ({ ...n, name: 'Renamed Sweep' } as ModelNode) : n,
  );
  const droppedRaw = dropStaleMade(doc.nodes, simulatedHistoryEditNodes);
  assert.equal(readOpenPathSweepMeta(droppedRaw[sweepIdx]), null, 'precondition: raw dropStaleMade strips made when sweep edits');
  const preserved = preserveOpenPathSweepMade(doc.nodes, droppedRaw);
  assert.ok(readOpenPathSweepMeta(preserved[sweepIdx]) !== null, 'preserveOpenPathSweepMade restores sweep metadata');
});

test('#151 Scope 2: resolveSelectedOpenPathSweepTarget resolves ALL 4 selection entry points (Body, Face/Edge/Vertex, History Tree, Swapped Closed Sketch)', () => {
  const rectPath: SketchNode = { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [50, 35] };
  const built = buildOpenPathSweepDocument({ version: 1, parameters: {}, nodes: [rectPath] }, 0, {
    profileKind: 'circle',
    diameterMm: 8,
  });
  assert.equal(built.ok, true);
  if (!built.ok) return;

  const doc = built.nextDoc;
  const bodies = [{ ref: { node: built.sweepNodeIndex } }];
  const empty = { bodies: [] as number[], faces: [] as { body: number }[], edges: [] as { body: number }[], vertices: [] as { body: number }[], sketches: [] as number[] };

  // 1. Body selected
  const byBody = resolveSelectedOpenPathSweepTarget({ doc, bodies, editNode: null, selection: { ...empty, bodies: [0] } });
  assert.equal(byBody?.kind, 'live-edit');
  if (byBody?.kind === 'live-edit') assert.equal(byBody.sweepIndex, built.sweepNodeIndex);

  // 2a. Viewport Face click (default viewport click!)
  const byFace = resolveSelectedOpenPathSweepTarget({ doc, bodies, editNode: null, selection: { ...empty, faces: [{ body: 0 }] } });
  assert.equal(byFace?.kind, 'live-edit');

  // 2b. Viewport Edge click
  const byEdge = resolveSelectedOpenPathSweepTarget({ doc, bodies, editNode: null, selection: { ...empty, edges: [{ body: 0 }] } });
  assert.equal(byEdge?.kind, 'live-edit');

  // 2c. Viewport Vertex click
  const byVertex = resolveSelectedOpenPathSweepTarget({ doc, bodies, editNode: null, selection: { ...empty, vertices: [{ body: 0 }] } });
  assert.equal(byVertex?.kind, 'live-edit');

  // 3. History Tree Feature Editor (`editNode = sweepNodeIndex`)
  const byHistory = resolveSelectedOpenPathSweepTarget({ doc, bodies, editNode: built.sweepNodeIndex, selection: empty });
  assert.equal(byHistory?.kind, 'live-edit');

  // 4. History Tree Path Sketch selected — EVEN THOUGH swapped to closed Rectangle!
  const byClosedLinkedSketch = resolveSelectedOpenPathSweepTarget({ doc, bodies, editNode: null, selection: { ...empty, sketches: [0] } });
  assert.equal(byClosedLinkedSketch?.kind, 'live-edit');
  if (byClosedLinkedSketch?.kind === 'live-edit') assert.equal(byClosedLinkedSketch.meta.pathSketch, 0);

  // Also verify 2D sketch state helper recognizes closed shapes when editing a sweep path
  assert.equal(hasSweepableShapeInSketchState(makeSketchState([{ kind: 'rectangle', a: [0, 0], b: [40, 25] }])), true);
  assert.equal(hasSweepableShapeInSketchState(makeSketchState([{ kind: 'circle', c: [0, 0], r: 20 }])), true);
});

// =============================================================================
// Scope 3: Universal Shape Swap Matrix on REAL @barocss/cad-model Kernel
// =============================================================================

test('#151 Scope 3: Real kernel evaluates ALL 8 path shapes x Solid Pipe / Hollow Tube / Rect Section with volume > 0', () => {
  const slotProf = profileOf([{ kind: 'slot', a: [-20, 0], b: [20, 0], r: 12 }], {});
  assert.ok(!('error' in slotProf));
  if ('error' in slotProf) return;

  const hexPts: [number, number][] = Array.from({ length: 6 }, (_, i) => {
    const a = (i * Math.PI) / 3;
    return [Math.round(25 * Math.cos(a) * 100) / 100, Math.round(25 * Math.sin(a) * 100) / 100];
  });

  const pathCases: readonly { readonly name: string; readonly node: SketchNode }[] = [
    {
      name: 'straight-line',
      node: { kind: 'sketch', profile: 'loop', closed: false, segments: [{ kind: 'line', start: [0, 0] }], end: [50, 0] } as SketchNode,
    },
    {
      name: 'major-arc-250',
      node: {
        kind: 'sketch',
        profile: 'loop',
        closed: false,
        segments: [{ kind: 'arc', start: [25, 0], center: [0, 0], direction: 'ccw' }],
        end: [25 * Math.cos((250 * Math.PI) / 180), 25 * Math.sin((250 * Math.PI) / 180)],
      } as SketchNode,
    },
    {
      name: 'split-multi-arc',
      node: {
        kind: 'sketch',
        profile: 'loop',
        closed: false,
        segments: [
          { kind: 'arc', start: [25, 0], center: [0, 0], direction: 'ccw' },
          { kind: 'arc', start: [0, 25], center: [0, 0], direction: 'ccw' },
        ],
        end: [-25, 0],
      } as SketchNode,
    },
    {
      name: 'open-L-bend-polyline',
      node: {
        kind: 'sketch',
        profile: 'loop',
        closed: false,
        segments: [
          { kind: 'line', start: [0, 0] },
          { kind: 'line', start: [40, 0] },
        ],
        end: [40, 40],
      } as SketchNode,
    },
    {
      name: 'open-cubic-bezier',
      node: {
        kind: 'sketch',
        profile: 'curve',
        curves: [
          {
            degree: 3,
            knots: [0, 0, 0, 0, 1, 1, 1, 1],
            controlPoints: [[0, 0, 0], [18, 28, 0], [36, -24, 0], [56, 4, 0]],
            weights: [1, 1, 1, 1],
          },
        ],
      } as SketchNode,
    },
    {
      name: 'closed-rectangle',
      node: { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [50, 40] } as SketchNode,
    },
    {
      name: 'closed-circle',
      node: { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 25 } as SketchNode,
    },
    {
      name: 'closed-slot',
      node: slotProf.node,
    },
    {
      name: 'closed-hexagon',
      node: { kind: 'sketch', profile: 'polygon', points: hexPts, closed: true } as SketchNode,
    },
  ];

  const sectionCases = [
    { label: 'solid-pipe-Ø8', opts: { profileKind: 'circle' as const, diameterMm: 8, wallMm: 0 } },
    { label: 'hollow-tube-Ø8x1.5', opts: { profileKind: 'circle' as const, diameterMm: 8, wallMm: 1.5 } },
    { label: 'rect-8x6', opts: { profileKind: 'rectangle' as const, widthMm: 8, heightMm: 6 } },
  ];

  for (const pCase of pathCases) {
    const baseDoc: StudioDoc = { version: 1, parameters: {}, nodes: [pCase.node] };
    const extracted = sketchNodeToSweepPath3D(baseDoc, 0);
    assert.equal(extracted.ok, true, `sketchNodeToSweepPath3D failed for ${pCase.name}`);

    for (const sCase of sectionCases) {
      const built = buildOpenPathSweepDocument(baseDoc, 0, sCase.opts);
      assert.equal(built.ok, true, `buildOpenPathSweepDocument failed for ${pCase.name} + ${sCase.label}`);
      if (!built.ok) continue;
      const ev = evaluateDoc(built.nextDoc);
      assert.equal(ev.bodies.length, 1, `expected 1 body for ${pCase.name} + ${sCase.label}`);
      const vol = computeMeshVolume(ev.bodies[0].mesh);
      assert.ok(vol > 500, `expected positive B-Rep volume for ${pCase.name} + ${sCase.label}, got ${vol}`);
    }
  }
});

// =============================================================================
// Scope 4: Crisp 18px Icons on ALL Shapes & Modify Flyout Items + i18n Parity
// =============================================================================

function serializeElement(node: unknown): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(serializeElement).join('');
  if (isValidElement(node)) {
    const el = node as ReactElement<Record<string, unknown>>;
    const props = Object.entries(el.props)
      .filter(([k]) => k !== 'children')
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
      .join(' ');
    return `<${String(el.type)} ${props}>${serializeElement(el.props.children)}</${String(el.type)}>`;
  }
  return '';
}

test('#151 Scope 4: EVERY Shapes & Modify flyout item renders a bespoke 18px high-contrast SVG icon', () => {
  const expectedShapeIds: SketchFlyoutIconId[] = [
    ...(SHAPE_FLYOUT_TOOLS.map(item => item.tool) as SketchFlyoutIconId[]),
    'pencil',
    'trace-image',
  ];
  const expectedModifyIds: SketchFlyoutIconId[] = MODIFY_FLYOUT_TOOLS.map(item => item.id);

  assert.deepEqual([...SKETCH_SHAPE_FLYOUT_ICON_IDS], expectedShapeIds);
  assert.deepEqual([...SKETCH_MODIFY_FLYOUT_ICON_IDS], expectedModifyIds);

  const renderedSvgs = new Set<string>();
  for (const id of [...expectedShapeIds, ...expectedModifyIds]) {
    const el = SketchFlyoutIcon({ id });
    assert.equal(el.type, 'svg', `icon ${id} must render an <svg>`);
    const svgProps = el.props as Record<string, unknown>;
    const className = String(svgProps.className ?? '');
    assert.ok(className.includes('size-[18px]'), `icon ${id} must specify size-[18px]`);
    assert.ok(className.includes('shrink-0'), `icon ${id} must specify shrink-0`);
    assert.equal(svgProps['data-sketch-flyout-icon'], id, `icon ${id} must tag data-sketch-flyout-icon`);
    const markup = serializeElement(el);
    assert.ok(markup.includes('stroke="currentColor"'), `icon ${id} must use currentColor`);
    assert.ok(!markup.includes('accent'), `icon ${id} must NEVER use dark hover-surface accent class`);
    // Strip data attribute to verify every single icon has distinct geometry!
    const geom = markup.replace(/data-sketch-flyout-icon="[^"]+"/, '');
    assert.ok(!renderedSvgs.has(geom), `icon ${id} must have distinct geometry (not a duplicate SVG)`);
    renderedSvgs.add(geom);
  }
  assert.equal(renderedSvgs.size, expectedShapeIds.length + expectedModifyIds.length);
});

test('#151 hygiene: en.json and ko.json have 100% key parity', () => {
  const enKeys = Object.keys(enLocale).sort();
  const koKeys = Object.keys(koLocale).sort();
  assert.deepEqual(enKeys, koKeys);
});

test('#1853 open and degenerate-collinear 64x0 mm line segments on Y=0 side face produce distinct 3D pipe endpoints', () => {
  const sidePlane = {
    origin: [0, 0, 0] as [number, number, number],
    normal: [0, -1, 0] as [number, number, number],
    xAxis: [1, 0, 0] as [number, number, number],
  };

  // Case A: Explicit open 2-point horizontal line segment (64x0 mm) on Y=0 side face
  const openLineNode: SketchNode = {
    kind: 'sketch',
    plane: sidePlane,
    profile: 'polygon',
    points: [[0, 0], [64, 0]],
    closed: false,
  } as SketchNode;
  const openDoc = { version: 1 as const, parameters: {}, nodes: [openLineNode] };
  const openPath = sketchNodeToSweepPath3D(openDoc, 0);
  assert.equal(openPath.ok, true);
  if (!openPath.ok) return;
  const openPts = openPath.path.controlPoints;
  assert.deepEqual(openPts[0], [0, 0, 0]);
  assert.deepEqual(openPts[openPts.length - 1], [64, 0, 0]);
  const builtOpen = buildOpenPathSweepDocument(openDoc, 0, { profileKind: 'circle', diameterMm: 8, wallMm: 0 });
  assert.equal(builtOpen.ok, true);
  if (!builtOpen.ok) return;
  const evOpen = evaluateDoc(builtOpen.nextDoc);
  assert.equal(evOpen.bodies.length, 1);
  assert.ok(computeMeshVolume(evOpen.bodies[0].mesh) > 2500, '64 mm Ø8 pipe volume must be ~3217 mm³');

  // Case B: Degenerate collinear 3-point polygon with closed!==false (64x0 mm) on Y=0 side face
  // Previously mapped via closedPolylineToNurbs3D to start=[32,0,0], end=[32,0,0] and failed kernel build!
  const collinearClosedNode: SketchNode = {
    kind: 'sketch',
    plane: sidePlane,
    profile: 'polygon',
    points: [[0, 0], [64, 0], [32, 0]],
  } as SketchNode;
  const collinearDoc = { version: 1 as const, parameters: {}, nodes: [collinearClosedNode] };
  const collinearPath = sketchNodeToSweepPath3D(collinearDoc, 0);
  assert.equal(collinearPath.ok, true);
  if (!collinearPath.ok) return;
  const colPts = collinearPath.path.controlPoints;
  assert.deepEqual(colPts[0], [0, 0, 0]);
  assert.deepEqual(colPts[colPts.length - 1], [64, 0, 0]);
  const builtCollinear = buildOpenPathSweepDocument(collinearDoc, 0, { profileKind: 'circle', diameterMm: 8, wallMm: 0 });
  assert.equal(builtCollinear.ok, true);
  if (!builtCollinear.ok) return;
  const evCollinear = evaluateDoc(builtCollinear.nextDoc);
  assert.equal(evCollinear.bodies.length, 1);
  assert.ok(computeMeshVolume(evCollinear.bodies[0].mesh) > 2500, 'collinear 64x0 polygon pipe must build valid 3D solid');
});
