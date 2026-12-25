import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, withNode } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { xyPlane } from '@barocss/cad-model/sketch';
import { HandleValueBox } from '../src/viewport/HandleValueBox';
import { projectBodyEdgeOverlay } from '../src/viewport/edgeHighlightOverlay';
import { buildUnfoldedSheet3DBody } from '../src/sheet/sheetUnfold3d';
import type { BodyResult } from '@barocss/cad-model/engine';

test('#160: HandleValueBox hides cleanly during active drag (dragging: true) and renders parked when not dragging (dragging: false)', () => {
  const hiddenHtml = renderToStaticMarkup(
    createElement(HandleValueBox, {
      label: 'Radius',
      value: 3.5,
      unit: 'mm',
      at: [500, 320],
      width: 1200,
      height: 800,
      autoFocus: true,
      dragging: true,
      onType: () => {},
    }),
  );
  assert.equal(hiddenHtml, '', 'HandleValueBox MUST render nothing while dragging === true');

  const visibleHtml = renderToStaticMarkup(
    createElement(HandleValueBox, {
      label: 'Radius',
      value: 3.5,
      unit: 'mm',
      at: [500, 320],
      width: 1200,
      height: 800,
      autoFocus: true,
      dragging: false,
      onType: () => {},
    }),
  );
  assert.ok(visibleHtml.includes('data-gizmo-inline-input="true"'), 'HandleValueBox must render when dragging === false');
  assert.ok(visibleHtml.includes('value="3.5"'), 'HandleValueBox must display current numeric value when parked');
});

test('#161: projectBodyEdgeOverlay projects straight edges, curved arc/circle loops, near-plane clips, and hidden bodies accurately', () => {
  // 1. Box with straight edges + cylinder with closed circular rim edges
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', plane: xyPlane(), profile: 'rectangle', min: [0, 0], max: [40, 20] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });
  doc = withNode(doc, { kind: 'sketch', plane: xyPlane(), profile: 'circle', center: [80, 10], radius: 12 });
  doc = withNode(doc, { kind: 'extrude', sketch: 2, height: 10 });
  const ev = evaluateDoc(doc);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  assert.equal(ev.bodies.length, 2);

  const projectSeg = (a: readonly [number, number, number], b: readonly [number, number, number]) => {
    // Simple orthographic projection with near-plane clip at z < -50
    if (a[2] < -50 || b[2] < -50) return null;
    return [
      [100 + a[0] * 4, 200 - a[1] * 4 - a[2] * 2],
      [100 + b[0] * 4, 200 - b[1] * 4 - b[2] * 2],
    ] as const;
  };

  // Straight box edge -> pathD + 2 crisp endpoint dots
  const straightIdx = ev.bodies[0].mesh.edges.findIndex(e => e.straight);
  assert.ok(straightIdx >= 0);
  const straightRes = projectBodyEdgeOverlay({
    bodies: ev.bodies,
    edgeRefs: [{ body: 0, edge: straightIdx }],
    projectSegment: projectSeg,
  });
  assert.ok(straightRes.pathD.startsWith('M'), 'Straight edge must emit SVG M/L path');
  assert.equal(straightRes.endpoints.length, 2, 'Open straight edge must emit 2 endpoint dots');
  assert.ok(straightRes.segmentCount >= 1);

  // Curved closed circle rim edge on cylinder -> multi-segment chained pathD + 0 endpoint dots (closed loop!)
  const closedCircleIdx = ev.bodies[1].mesh.edges.findIndex(e => !e.straight);
  assert.ok(closedCircleIdx >= 0);
  const circleRes = projectBodyEdgeOverlay({
    bodies: ev.bodies,
    edgeRefs: [{ body: 1, edge: closedCircleIdx }],
    projectSegment: projectSeg,
  });
  assert.ok(circleRes.segmentCount >= 8, `Curved circular rim should project multi-segment polyline, got ${circleRes.segmentCount}`);
  assert.equal(circleRes.endpoints.length, 0, 'Closed circular loop edge must omit open endpoint dots');
  assert.ok(circleRes.pathD.includes('L'), 'Chained curved polyline should use compact L commands');

  // Hidden body -> skipped cleanly
  const hiddenRes = projectBodyEdgeOverlay({
    bodies: ev.bodies,
    edgeRefs: [{ body: 0, edge: straightIdx }],
    projectSegment: projectSeg,
    hiddenBodies: new Set([0]),
  });
  assert.equal(hiddenRes.pathD, '');
  assert.equal(hiddenRes.segmentCount, 0);

  // Near-plane clipped body (offset z = -100) -> skipped cleanly without NaN
  const clippedRes = projectBodyEdgeOverlay({
    bodies: ev.bodies,
    edgeRefs: [{ body: 0, edge: straightIdx }],
    projectSegment: projectSeg,
    offsets: [[0, 0, -100], [0, 0, 0]],
  });
  assert.equal(clippedRes.pathD, '');
  assert.equal(clippedRes.segmentCount, 0);
});

test('#1855: unfolded 3D sheet edges expose finite a/b endpoints and projectBodyEdgeOverlay never throws on missing edge endpoints', () => {
  const mockSheetBody = {
    key: 'sheet0',
    ref: { node: 0, side: 'solid' },
    mesh: {
      positions: new Float32Array([0, 0, 0, 80, 0, 0, 80, 60, 0]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      indices: new Uint32Array([0, 1, 2]),
      faceOfVertex: new Float32Array([0, 0, 0]),
      edgeLines: new Float32Array(0),
      edgeOfSegment: new Float32Array(0),
      bounds: { min: [0, 0, 0], max: [80, 60, 2] },
      faces: [],
      edges: [],
    },
    flat: {
      thickness: 2,
      area: 101.93 * 81.93,
      box: { min: [0, 0], max: [101.93, 81.93] },
      loops: [{
        outer: true,
        segments: [
          { kind: 'line', a: [0, 0], b: [101.93, 0] },
          { kind: 'line', a: [101.93, 0], b: [101.93, 81.93] },
          { kind: 'line', a: [101.93, 81.93], b: [0, 81.93] },
          { kind: 'line', a: [0, 81.93], b: [0, 0] },
        ],
      }],
      bends: [{ centre: [[0, 60], [101.93, 60]] }],
    },
    volume: 15225,
    area: 15000,
    centroid: [40, 30, 1],
  } as unknown as BodyResult;

  const unfolded = buildUnfoldedSheet3DBody(mockSheetBody);
  assert.ok(unfolded, 'Unfolded 3D sheet body should build cleanly');
  assert.ok(unfolded.mesh.edges.length > 0, 'Unfolded sheet body must have edges');
  for (const edge of unfolded.mesh.edges) {
    assert.ok(Array.isArray(edge.a) && edge.a.length === 3 && edge.a.every(Number.isFinite), 'Unfolded edge.a must be a finite Vec3');
    assert.ok(Array.isArray(edge.b) && edge.b.length === 3 && edge.b.every(Number.isFinite), 'Unfolded edge.b must be a finite Vec3');
  }

  const projectSeg = (a: readonly [number, number, number], b: readonly [number, number, number]) => [
    [100 + a[0], 200 - a[1]],
    [100 + b[0], 200 - b[1]],
  ] as const;

  const unfoldedOverlay = projectBodyEdgeOverlay({
    bodies: [unfolded],
    edgeRefs: [{ body: 0, edge: 0 }],
    projectSegment: projectSeg,
  });
  assert.ok(unfoldedOverlay.pathD.startsWith('M'));
  assert.equal(unfoldedOverlay.endpoints.length, 2);

  // Even if a synthetic edge lacks `a`/`b`, projectBodyEdgeOverlay must never throw `reading '0'`.
  const syntheticMissingEndpoints = {
    ...unfolded,
    mesh: {
      ...unfolded.mesh,
      edges: [{ id: 'e0', name: 'e0', kind: 'straight', length: 10, faces: [0], boundary: false }],
    },
  } as unknown as BodyResult;
  const safeOverlay = projectBodyEdgeOverlay({
    bodies: [syntheticMissingEndpoints],
    edgeRefs: [{ body: 0, edge: 0 }],
    projectSegment: projectSeg,
  });
  assert.ok(safeOverlay.segmentCount >= 1);
  assert.equal(safeOverlay.endpoints.length, 0);
});
