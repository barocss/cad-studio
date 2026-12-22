import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import type { Ctx, Selection } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult, DisplayEdge, DisplayFace, DisplayMesh, Vec3 } from '@barocss/cad-model/engine';
import { bandHighlight } from '../src/app/bandHighlight';
import { filletFaceSelectionFeedback } from '../src/app/filletFaceSelectionFeedback';
import { filletSelection, newFilletActive, pickedFilletSelection } from '../src/app/filletFamily';
import { diagnoseFilletBottleneck, expandTangentEdgeChain } from '../src/app/filletTangentAndBottleneck';
import { safeBodyMesh, sanitizeSelectionForBodies } from '../src/app/tabSwitchSafety';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { findMissingI18nKeys, t as translate } from '../src/i18n/studioI18n';
import { HudAllEdgesScopeBar } from '../src/ui/HudSecondaryControls';
import {
  computeExplodedBounds,
  computeExplodeTrails,
  computeSafeExplodeOffsets,
} from '../src/viewport/assemblyExplode';
import { instancePoses } from '../src/viewport/instancePose';
import { pmiSelection } from '../src/viewport/pmiGeometry';

function makeBoxBody(
  key: string,
  min: Vec3,
  max: Vec3,
  extraEdges?: DisplayEdge[],
): BodyResult {
  const cx = (min[0] + max[0]) * 0.5;
  const cy = (min[1] + max[1]) * 0.5;
  const cz = (min[2] + max[2]) * 0.5;
  const faces: DisplayFace[] = [
    { index: 0, id: 1, name: 'top', kind: 'plane', normal: [0, 0, 1], centroid: [cx, cy, max[2]], area: (max[0] - min[0]) * (max[1] - min[1]) } as DisplayFace,
    { index: 1, id: 2, name: 'front', kind: 'plane', normal: [0, -1, 0], centroid: [cx, min[1], cz], area: (max[0] - min[0]) * (max[2] - min[2]) } as DisplayFace,
    { index: 2, id: 3, name: 'right', kind: 'plane', normal: [1, 0, 0], centroid: [max[0], cy, cz], area: (max[1] - min[1]) * (max[2] - min[2]) } as DisplayFace,
  ];
  const edges: DisplayEdge[] = extraEdges ?? [
    { index: 0, faces: [0, 1], a: [min[0], min[1], max[2]], b: [max[0], min[1], max[2]], straight: true, names: ['e0'], nativeLength: max[0] - min[0] } as DisplayEdge,
    { index: 1, faces: [0, 2], a: [max[0], min[1], max[2]], b: [max[0], max[1], max[2]], straight: true, names: ['e1'], nativeLength: max[1] - min[1] } as DisplayEdge,
  ];
  const edgeLines: number[] = [];
  const edgeOfSegment: number[] = [];
  for (const e of edges) {
    edgeLines.push(...e.a, ...e.b);
    edgeOfSegment.push(e.index, e.index);
  }
  const mesh: DisplayMesh = {
    positions: new Float32Array([
      min[0], min[1], min[2],
      max[0], min[1], min[2],
      max[0], max[1], max[2],
    ]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2]),
    faceOfVertex: new Int32Array([0, 0, 0]),
    edgeLines: new Float32Array(edgeLines),
    edgeOfSegment: new Int32Array(edgeOfSegment),
    faces,
    edges,
    bounds: { min, max },
  } as DisplayMesh;
  return { key, mesh, family: 'solid', ref: { node: 0, side: 'solid' } } as unknown as BodyResult;
}

/**
 * Builds an extruded rounded-rectangle top-rim loop (4 straight sides + 4 tangent quarter-arcs)
 * on Z = 10, so adjacent straight/arc segments meet with G1 tangent continuity (0° angle).
 */
function makeRoundedRectBody(): BodyResult {
  const r = 6;
  const w = 40;
  const h = 24;
  const z = 10;
  const faces: DisplayFace[] = [
    { index: 0, id: 1, name: 'top', kind: 'plane', normal: [0, 0, 1], centroid: [0, 0, z], area: w * h } as DisplayFace,
    { index: 1, id: 2, name: 'side', kind: 'cylinder', normal: [1, 0, 0], centroid: [w / 2, 0, z / 2], area: 100 } as DisplayFace,
  ];
  const ptsOfArc = (cx: number, cy: number, a0: number, a1: number, steps = 8): Vec3[] => {
    const out: Vec3[] = [];
    for (let i = 0; i <= steps; i++) {
      const a = a0 + ((a1 - a0) * i) / steps;
      out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, z]);
    }
    return out;
  };
  const x0 = -w / 2 + r;
  const x1 = w / 2 - r;
  const y0 = -h / 2 + r;
  const y1 = h / 2 - r;

  const polylines: { name: string; straight: boolean; pts: Vec3[] }[] = [
    { name: 'top.bottom', straight: true, pts: [[x0, -h / 2, z], [x1, -h / 2, z]] },
    { name: 'top.arcBR', straight: false, pts: ptsOfArc(x1, y0, -Math.PI / 2, 0) },
    { name: 'top.right', straight: true, pts: [[w / 2, y0, z], [w / 2, y1, z]] },
    { name: 'top.arcTR', straight: false, pts: ptsOfArc(x1, y1, 0, Math.PI / 2) },
    { name: 'top.top', straight: true, pts: [[x1, h / 2, z], [x0, h / 2, z]] },
    { name: 'top.arcTL', straight: false, pts: ptsOfArc(x0, y1, Math.PI / 2, Math.PI) },
    { name: 'top.left', straight: true, pts: [[-w / 2, y1, z], [-w / 2, y0, z]] },
    { name: 'top.arcBL', straight: false, pts: ptsOfArc(x0, y0, Math.PI, Math.PI * 1.5) },
  ];

  const edges: DisplayEdge[] = [];
  const edgeLines: number[] = [];
  const edgeOfSegment: number[] = [];
  polylines.forEach((poly, idx) => {
    const first = poly.pts[0];
    const last = poly.pts[poly.pts.length - 1];
    let length = 0;
    for (let i = 0; i + 1 < poly.pts.length; i++) {
      const p = poly.pts[i];
      const q = poly.pts[i + 1];
      edgeLines.push(...p, ...q);
      edgeOfSegment.push(idx, idx);
      length += Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    }
    edges.push({
      index: idx,
      faces: [0, 1],
      a: first,
      b: last,
      straight: poly.straight,
      names: [poly.name],
      nativeLength: length,
    } as DisplayEdge);
  });

  const mesh: DisplayMesh = {
    positions: new Float32Array([-w / 2, -h / 2, 0, w / 2, -h / 2, 0, w / 2, h / 2, z]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2]),
    faceOfVertex: new Int32Array([0, 0, 0]),
    edgeLines: new Float32Array(edgeLines),
    edgeOfSegment: new Int32Array(edgeOfSegment),
    faces,
    edges,
    bounds: { min: [-w / 2, -h / 2, 0], max: [w / 2, h / 2, z] },
  } as DisplayMesh;

  return { key: 'rounded-rect', mesh, family: 'solid', ref: { node: 0, side: 'solid' } } as unknown as BodyResult;
}

test('Wave 37B Pillar 1 (#1192): G1 tangent-chain expansion, default-ON HUD toggle, and bottleneck diagnostic', () => {
  const roundedBody = makeRoundedRectBody();

  // 1. Clicking 1 edge on a rounded-rect loop expands to all 8 G1-continuous tangent edges.
  const chain = expandTangentEdgeChain(roundedBody, 0, 0);
  assert.equal(chain.length, 8, `Expected full 8-edge tangent loop, got ${chain.length}`);
  assert.deepEqual(
    chain.map(e => e.edge).sort((a, b) => a - b),
    [0, 1, 2, 3, 4, 5, 6, 7],
  );

  // 2. newFilletActive defaults tangentPropagation to ON; normal click propagates chain,
  // while Shift+Click (additive=true) or tangentPropagation=false toggles single edge.
  const emptyDoc: StudioDoc = { format: 'barocss-cad-model', schema: 3, units: 'mm', parameters: {}, nodes: [], outputs: {}, nextId: 0 };
  const ctx: Ctx = {
    doc: emptyDoc,
    bodies: [roundedBody],
    selection: { faces: [], edges: [], bodies: [] },
  } as unknown as Ctx;

  const active = newFilletActive('edge', ctx);
  assert.equal(active.tangentPropagation, true);

  const propagated = pickedFilletSelection(active, { face: null, edge: { body: 0, edge: 0 } }, false);
  assert.equal(propagated?.edges.length, 8);

  const singleShift = pickedFilletSelection(active, { face: null, edge: { body: 0, edge: 0 } }, true);
  assert.equal(singleShift?.edges.length, 1);
  assert.equal(singleShift?.edges[0].edge, 0);

  const singleToggleOff = pickedFilletSelection(
    { ...active, tangentPropagation: false },
    { face: null, edge: { body: 0, edge: 0 } },
    false,
  );
  assert.equal(singleToggleOff?.edges.length, 1);

  // 3. HudAllEdgesScopeBar renders the Tangent propagation toggle with default ON state.
  const markup = renderToStaticMarkup(
    React.createElement(
      StudioLocaleProvider,
      { locale: 'en' },
      React.createElement(HudAllEdgesScopeBar, {
        active,
        onToggleTangentPropagation: () => {},
      }),
    ),
  );
  assert.ok(markup.includes('data-hud-tangent-propagation="true"'));
  assert.ok(markup.includes('data-tangent-propagation-enabled="true"'));
  assert.ok(markup.includes(translate('en', 'hud.field.tangentPropagation')));

  // 4. Bottleneck edge diagnostic identifies the tightest limiting edge and max safe radius.
  const bracketEdges: DisplayEdge[] = [
    { index: 0, faces: [0, 1], a: [0, 0, 10], b: [60, 0, 10], straight: true, names: ['long-edge'], nativeLength: 60 } as DisplayEdge,
    { index: 1, faces: [0, 2], a: [60, 0, 10], b: [60, 5, 10], straight: true, names: ['thin-rib-edge'], nativeLength: 5 } as DisplayEdge,
  ];
  const bracketBody = makeBoxBody('bracket', [0, 0, 0], [60, 20, 10], bracketEdges);
  const bottleneck = diagnoseFilletBottleneck(
    [bracketBody],
    [
      { body: 0, edge: 0 },
      { body: 0, edge: 1 },
    ],
    8,
  );
  assert.ok(bottleneck, 'Expected bottleneck diagnostic for overflowing radius');
  assert.equal(bottleneck.limitingEdge.edge, 1);
  assert.equal(bottleneck.edgeName, 'thin-rib-edge');
  assert.ok(bottleneck.maxSafeRadiusMm > 0 && bottleneck.maxSafeRadiusMm <= 2.5, `Expected tight max radius <= 2.5mm, got ${bottleneck.maxSafeRadiusMm}`);
  assert.ok(bottleneck.segments.length >= 1, 'Expected 3D segments for viewport bottleneck highlight');

  // 5. EN/KO i18n key parity check.
  assert.equal(findMissingI18nKeys('en', 'ko').ok, true);
  assert.equal(findMissingI18nKeys('ko', 'en').ok, true);
});

test('Wave 37B Pillar 2 (#1187): Tab-switch out-of-bounds body/selection guards never throw mesh undefined', () => {
  const partBody = makeBoxBody('part-0', [0, 0, 0], [20, 20, 20]);
  const staleSel: Selection = {
    faces: [{ body: 3, face: 1 }, { body: 0, face: 99 }, { body: 0, face: 0 }],
    edges: [{ body: 4, edge: 2 }, { body: 0, edge: 0 }],
    bodies: [2, 0, -1],
  };

  // 1. safeBodyMesh and sanitizeSelectionForBodies guard out-of-bounds indices cleanly.
  assert.equal(safeBodyMesh([partBody], 3), undefined);
  assert.equal(safeBodyMesh([], 0), undefined);
  assert.ok(safeBodyMesh([partBody], 0));

  const cleaned = sanitizeSelectionForBodies(staleSel, [partBody]);
  assert.deepEqual(cleaned.faces, [{ body: 0, face: 0 }]);
  assert.deepEqual(cleaned.edges, [{ body: 0, edge: 0 }]);
  assert.deepEqual(cleaned.bodies, [0]);

  const cleanedEmpty = sanitizeSelectionForBodies(staleSel, []);
  assert.deepEqual(cleanedEmpty, { faces: [], edges: [], bodies: [] });

  // 2. Downstream consumers (bandHighlight, filletSelection, filletFaceSelectionFeedback, pmiSelection)
  // never throw when bodies shrink or contain undefined entries during tab transitions.
  assert.doesNotThrow(() => {
    bandHighlight([undefined as unknown as BodyResult, partBody], [{ side: 'a', parent: { node: 0, side: 'solid' }, names: ['e0'] }]);
    filletSelection('full-round', { bodies: [partBody], selection: staleSel } as unknown as Ctx);
    filletFaceSelectionFeedback({
      cmd: { id: 'face-fillet', available: () => ({ ok: true }) },
      fillet: { type: 'face', radiusMode: 'constant' },
      ctx: { bodies: [partBody], selection: staleSel },
      values: {},
      preview: 'ok',
    } as unknown as Parameters<typeof filletFaceSelectionFeedback>[0]);
    pmiSelection(
      { id: 'ann-1', kind: 'distance', targets: [{ edge: 'e0' }, { face: 'top' }] } as unknown as Parameters<typeof pmiSelection>[0],
      [undefined as unknown as BodyResult, partBody],
    );
  });
});

test('Wave 37B Pillar 3 (#1188): Assembly explode separates coincident-centroid instances, emits trails, and expands auto-fit bounds', () => {
  // Simulate a Pan-tilt style coaxial assembly where 3 instances share the exact same centroid [40, 40, 25].
  const baseBody = makeBoxBody('base', [0, 0, 0], [80, 80, 10]);
  const panBody = makeBoxBody('pan', [25, 25, 10], [55, 55, 40]);
  const tiltBody = makeBoxBody('tilt', [25, 25, 10], [55, 55, 40]);
  const cameraBody = makeBoxBody('cam', [25, 25, 10], [55, 55, 40]);

  const instances = [
    { id: 'pan', bodies: [panBody] },
    { id: 'tilt', bodies: [tiltBody] },
    { id: 'cam', bodies: [cameraBody] },
  ];

  // 1. At explode = 1.0 (100%), every non-grounded instance gets a non-zero offset AND
  // every pair of instances has non-zero relative separation (no zero-separation collapse!).
  const offsets = computeSafeExplodeOffsets([baseBody], instances, 1.0);
  assert.equal(offsets.size, 3);
  const explodedCenters: Vec3[] = [];
  for (const inst of instances) {
    const d = offsets.get(inst.id);
    assert.ok(d, `Missing explode offset for ${inst.id}`);
    const len = Math.hypot(d[0], d[1], d[2]);
    assert.ok(len >= 15, `Expected visible separation >= 15mm for ${inst.id}, got ${len.toFixed(2)}mm`);
    explodedCenters.push([40 + d[0], 40 + d[1], 25 + d[2]]);
  }
  for (let i = 0; i < explodedCenters.length; i++) {
    for (let j = i + 1; j < explodedCenters.length; j++) {
      const pairDist = Math.hypot(
        explodedCenters[i][0] - explodedCenters[j][0],
        explodedCenters[i][1] - explodedCenters[j][1],
        explodedCenters[i][2] - explodedCenters[j][2],
      );
      assert.ok(pairDist >= 10, `Expected distinct separation between instance ${i} and ${j}, got ${pairDist.toFixed(2)}mm`);
    }
  }

  // 2. Explode trails connect assembled origin -> exploded position for every moved instance.
  const trails = computeExplodeTrails(instances, offsets);
  assert.equal(trails.length, 3);
  for (const trail of trails) {
    assert.ok(trail.lengthMM >= 15);
    assert.deepEqual(trail.from, [40, 40, 25]);
    const d = offsets.get(trail.instanceId)!;
    assert.deepEqual(trail.to, [40 + d[0], 40 + d[1], 25 + d[2]]);
  }

  // 3. Exploded bounding box strictly expands beyond assembled bounds for camera auto-fit.
  const assembledBounds = computeExplodedBounds([baseBody], instances, new Map(), undefined, 0);
  const poseMap = instancePoses([baseBody], instances, null, 1.0);
  const explodedBounds = computeExplodedBounds([baseBody], instances, poseMap, undefined, 0.08);
  assert.ok(assembledBounds && explodedBounds);
  const assembledSpan = Math.hypot(
    assembledBounds.max[0] - assembledBounds.min[0],
    assembledBounds.max[1] - assembledBounds.min[1],
    assembledBounds.max[2] - assembledBounds.min[2],
  );
  const explodedSpan = Math.hypot(
    explodedBounds.max[0] - explodedBounds.min[0],
    explodedBounds.max[1] - explodedBounds.min[1],
    explodedBounds.max[2] - explodedBounds.min[2],
  );
  assert.ok(explodedSpan > assembledSpan * 1.2, `Expected exploded bounds span (${explodedSpan.toFixed(1)}) > 1.2x assembled (${assembledSpan.toFixed(1)})`);
});
