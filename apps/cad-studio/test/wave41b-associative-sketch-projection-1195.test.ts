import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import type { SketchNode, StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import {
  breakSketchProjectionLink,
  inspectSketchProjections,
  xyPlane,
  type SketchState,
} from '@barocss/cad-model/sketch';
import { registerDefaultCadExtensions } from '@barocss/cad-worker';
import {
  breakActiveSketchProjectionLink,
  getSketchProjectedRefs,
  inspectActiveSketchProjections,
  inspectCommittedSketchProjectionHealth,
  mergeProjectedRefs,
  reconcileProjectedRefsForSketchNode,
  withSketchProjectedRefs,
} from '../src/sketch/associativeProjection';
import { executeProject3DToSketch } from '../src/sketch/project3dToSketch';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { SketchPanel } from '../src/ui/SketchPanel';
import { createConstraintInspection } from '../src/sketch/constraintInspection';
import { OrbitCamera } from '../src/viewport/camera';
import { drawSketchOverlay } from '../src/viewport/sketchOverlay';
import type { SketchLengthLabelLayout } from '../src/viewport/sketchLengthLabelLayout';

registerDefaultCadExtensions();

function walkElements(nodes: ReactNode, out: ReactElement<Record<string, unknown>>[] = []): ReactElement<Record<string, unknown>>[] {
  for (const child of Children.toArray(nodes)) {
    if (!isValidElement<Record<string, unknown>>(child)) continue;
    out.push(child);
    if (child.props.children) walkElements(child.props.children as ReactNode, out);
  }
  return out;
}

function makeBaseBoxDoc(width = 20, height = 10, depth = 10): StudioDoc {
  return {
    version: 1,
    parameters: {},
    nodes: [
      {
        kind: 'sketch',
        profile: 'rectangle',
        min: [0, 0],
        max: [width, height],
      },
      {
        kind: 'extrude',
        sketch: 0,
        height: depth,
      },
    ],
    outputs: { b0: { node: 1, side: 'only' } },
  };
}

function makeLengthLayout(): SketchLengthLabelLayout {
  return {
    position: () => undefined,
    reset: () => {},
    cancel: () => false,
    handlers: () => ({
      onPointerDown() {},
      onPointerMove() {},
      onPointerUp() {},
      onPointerCancel() {},
      onLostPointerCapture() {},
      onClick() {},
      onDoubleClick() {},
    }),
  };
}

test('1. projectedRefs round-trip: 3D face projection -> SketchState -> SketchNode -> evaluateDoc updates downstream extrude when upstream box width changes', () => {
  const baseDoc = makeBaseBoxDoc(20, 10, 10);
  const baseEval = evaluateDoc(baseDoc, 1);
  assert.equal(baseEval.ok, true, `baseEval failed: ${baseEval.ok ? '' : JSON.stringify(baseEval.error)}`);
  if (!baseEval.ok) return;
  assert.ok(baseEval.bodies.length >= 1, 'upstream box must evaluate to at least one body');

  const topPlane = {
    origin: [0, 0, 15] as [number, number, number],
    normal: [0, 0, 1] as [number, number, number],
    xAxis: [1, 0, 0] as [number, number, number],
  };

  // Project parallel face loop from upstream box onto offset XY plane
  const projRes = executeProject3DToSketch({
    existingShapes: [],
    bodies: baseEval.bodies,
    plane: topPlane,
    mode: 'face-loop',
  });
  assert.equal(projRes.ok, true);
  assert.ok(projRes.projectedRefs.length >= 1, 'projectedRefs should be captured from live BodyResult');

  const topFaceRef = projRes.projectedRefs.find(r => r.entityName.includes('top')) ?? projRes.projectedRefs[0];
  assert.equal(topFaceRef.mode, 'project');
  assert.equal(topFaceRef.entityKind, 'face');

  // Store on SketchState draft and verify round-trip helpers
  const draft = withSketchProjectedRefs(
    {
      plane: topPlane,
      tool: 'select',
      shape: projRes.shapes[0],
      done: [],
    },
    mergeProjectedRefs(undefined, [topFaceRef]),
  );
  assert.equal(getSketchProjectedRefs(draft).length, 1);

  // Commit to SketchNode + downstream Extrude
  const rawSketchNode: SketchNode = {
    kind: 'sketch',
    profile: 'rectangle',
    min: [0, 0],
    max: [20, 10],
    plane: topPlane,
  };
  const reconciled = reconcileProjectedRefsForSketchNode(getSketchProjectedRefs(draft), rawSketchNode);
  assert.ok(reconciled && reconciled.length === 1);
  assert.equal(reconciled[0].target.kind, 'rectangle');

  const linkedDoc: StudioDoc = {
    ...baseDoc,
    nodes: [
      ...baseDoc.nodes,
      { ...rawSketchNode, projectedRefs: reconciled },
      { kind: 'extrude', sketch: 2, height: 5 },
    ],
    outputs: { b0: { node: 1, side: 'only' }, b1: { node: 3, side: 'only' } },
  };

  // Verify initial status is resolved
  const initialStatuses = inspectSketchProjections(linkedDoc, 2);
  assert.equal(initialStatuses.length, 1);
  assert.equal(initialStatuses[0].status, 'resolved');

  // Mutate upstream box width from 20 -> 40 and re-evaluate
  const resizedDoc: StudioDoc = {
    ...linkedDoc,
    nodes: linkedDoc.nodes.map((n, idx) =>
      idx === 0 && n.kind === 'sketch' && n.profile === 'rectangle'
        ? { ...n, max: [40, 10] as [number, number] }
        : n,
    ),
  };

  const resizedEval = evaluateDoc(resizedDoc, 2);
  assert.equal(resizedEval.ok, true);
  if (!resizedEval.ok) return;
  const downstreamBody = resizedEval.bodies.find(b => b.ref?.node === 3);
  assert.ok(downstreamBody, 'downstream extrude body should exist after upstream resize');
  const widthX = downstreamBody.mesh.bounds.max[0] - downstreamBody.mesh.bounds.min[0];
  assert.ok(
    Math.abs(widthX - 40) < 0.05,
    `downstream extrude width should associatively update to 40mm, got ${widthX}`,
  );
});

test('2. breakSketchProjectionLink & breakActiveSketchProjectionLink detach link and freeze coordinates on subsequent upstream edits', () => {
  const baseDoc = makeBaseBoxDoc(20, 10, 10);
  const baseEval = evaluateDoc(baseDoc, 1);
  assert.equal(baseEval.ok, true);
  if (!baseEval.ok) return;
  const topPlane = {
    origin: [0, 0, 15] as [number, number, number],
    normal: [0, 0, 1] as [number, number, number],
    xAxis: [1, 0, 0] as [number, number, number],
  };

  const projRes = executeProject3DToSketch({
    existingShapes: [],
    bodies: baseEval.bodies,
    plane: topPlane,
    mode: 'face-loop',
  });
  const topFaceRef = projRes.projectedRefs.find(r => r.entityName.includes('top')) ?? projRes.projectedRefs[0];
  const rawSketchNode: SketchNode = {
    kind: 'sketch',
    profile: 'rectangle',
    min: [0, 0],
    max: [20, 10],
    plane: topPlane,
  };
  const reconciled = reconcileProjectedRefsForSketchNode([topFaceRef], rawSketchNode)!;

  // Start with upstream width = 40 so live projected coordinates are 40x10
  const resizedLinkedDoc: StudioDoc = {
    version: 1,
    parameters: {},
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [40, 10] },
      { kind: 'extrude', sketch: 0, height: 10 },
      { ...rawSketchNode, projectedRefs: reconciled },
      { kind: 'extrude', sketch: 2, height: 5 },
    ],
    outputs: { b0: { node: 1, side: 'only' }, b1: { node: 3, side: 'only' } },
  };

  // Break the link on the active sketch draft + doc
  const activeDraft = withSketchProjectedRefs(
    { plane: topPlane, tool: 'select', shape: { kind: 'rectangle', a: [0, 0], b: [40, 10] }, done: [], editNode: 2 },
    reconciled,
  );
  const { nextSketch, nextDoc } = breakActiveSketchProjectionLink(resizedLinkedDoc, activeDraft, reconciled[0].id);
  assert.equal(getSketchProjectedRefs(nextSketch).length, 0);

  const detachedDoc = breakSketchProjectionLink(resizedLinkedDoc, 2, reconciled[0].id);
  assert.equal(inspectSketchProjections(detachedDoc, 2).length, 0);
  assert.equal(inspectSketchProjections(nextDoc, 2).length, 0);

  // Now resize upstream box width from 40 -> 60: detached sketch MUST stay frozen at 40mm!
  const furtherResizedDoc: StudioDoc = {
    ...detachedDoc,
    nodes: detachedDoc.nodes.map((n, idx) =>
      idx === 0 && n.kind === 'sketch' && n.profile === 'rectangle'
        ? { ...n, max: [60, 10] as [number, number] }
        : n,
    ),
  };
  const frozenEval = evaluateDoc(furtherResizedDoc, 3);
  assert.equal(frozenEval.ok, true);
  if (!frozenEval.ok) return;
  const downstreamBody = frozenEval.bodies.find(b => b.ref?.node === 3);
  assert.ok(downstreamBody);
  const widthX = downstreamBody.mesh.bounds.max[0] - downstreamBody.mesh.bounds.min[0];
  assert.ok(
    Math.abs(widthX - 40) < 0.05,
    `after Break Link, downstream extrude width must remain frozen at 40mm (not 60mm), got ${widthX}`,
  );
});

test('3. inspectSketchProjections detects broken links, SketchPanel & sketchOverlay render diagnostics, and EN/KO i18n keys have 100% parity', () => {
  const brokenRef = {
    id: 'proj:project:n1:face:n1.missing_face',
    mode: 'project' as const,
    sourceBody: { node: 1, side: 'only' },
    entityName: 'n1.missing_face',
    entityKind: 'face' as const,
    target: { kind: 'rectangle' as const },
  };
  const docWithBrokenLink: StudioDoc = {
    version: 1,
    parameters: {},
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 10] },
      { kind: 'extrude', sketch: 0, height: 10 },
      {
        kind: 'sketch',
        profile: 'rectangle',
        min: [0, 0],
        max: [20, 10],
        projectedRefs: [brokenRef],
      },
    ],
  };

  const health = inspectCommittedSketchProjectionHealth(docWithBrokenLink, 2);
  assert.equal(health.total, 1);
  assert.equal(health.brokenCount, 1);
  assert.equal(health.statuses[0].status, 'broken');

  const activeDraft: SketchState = withSketchProjectedRefs(
    {
      plane: xyPlane(),
      tool: 'select',
      shape: { kind: 'rectangle', a: [0, 0], b: [20, 10] },
      done: [],
      editNode: 2,
    },
    [brokenRef],
  );
  const activeStatuses = inspectActiveSketchProjections(docWithBrokenLink, activeDraft);
  assert.equal(activeStatuses.length, 1);
  assert.equal(activeStatuses[0].status, 'broken');

  // Render SketchPanel and assert required data attributes & Break Link button
  const html = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(SketchPanel, {
        sketch: activeDraft,
        constraintInspection: createConstraintInspection(),
        constraintDocument: docWithBrokenLink,
        toolLabel: 'Select',
        error: null,
        onShape: () => {},
        onReplaceSketch: () => {},
      }),
    ),
  );
  assert.ok(html.includes('data-sketch-projected-links="true"'), 'SketchPanel should render data-sketch-projected-links');
  assert.ok(html.includes(`data-sketch-projected-ref="${brokenRef.id}"`), 'SketchPanel should render projected ref row');
  assert.ok(html.includes('data-sketch-projected-status="broken"'), 'SketchPanel should render broken status badge');
  assert.ok(html.includes(`data-sketch-break-link="${brokenRef.id}"`), 'SketchPanel should render Break Link button');

  // Render sketchOverlay and verify associative projected curve visual styling
  const cam = new OrbitCamera();
  cam.ortho = true;
  cam.target = [10, 5, 0];
  cam.distance = 80;
  cam.azimuth = 0;
  cam.elevation = Math.PI / 2;
  const items: ReactNode[] = [];
  drawSketchOverlay({
    sk: activeDraft,
    shape: activeDraft.shape,
    cam,
    w: 800,
    h: 600,
    draft: { cursor: null },
    bezierPoles: [],
    ellipse: null,
    centreArc: null,
    bandCache: { current: null },
    picking: true,
    cutting: false,
    banding: false,
    dimensions: {},
    doc: docWithBrokenLink,
    lengthLabelLayout: makeLengthLayout(),
    items,
  });
  const elements = walkElements(items);
  const projectedEl = elements.find(el => el.props['data-sketch-projected-curve'] === 'true');
  assert.ok(projectedEl, 'sketchOverlay should mark projected curve with data-sketch-projected-curve="true"');
  assert.equal(projectedEl.props['data-sketch-projected-broken'], 'true', 'broken projected curve should be flagged');

  // Verify 100% EN/KO i18n key parity for sketch-tools.json
  const enJson = JSON.parse(readFileSync(resolve(process.cwd(), 'src/i18n/locales/en/sketch-tools.json'), 'utf8')) as Record<string, string>;
  const koJson = JSON.parse(readFileSync(resolve(process.cwd(), 'src/i18n/locales/ko/sketch-tools.json'), 'utf8')) as Record<string, string>;
  const requiredKeys = [
    'sketch.projectedLinks.title',
    'sketch.projectedLinks.breakAll',
    'sketch.projectedLinks.breakLink',
    'sketch.projectedLinks.modeProject',
    'sketch.projectedLinks.modeIntersect',
    'sketch.projectedLinks.statusResolved',
    'sketch.projectedLinks.statusBroken',
    'sketch.projectedLinks.brokenTreeTip',
    'sketch.projectedLinks.brokenNodeNotice',
    'sketch.projectedLinks.linkedSummary',
  ];
  for (const key of requiredKeys) {
    assert.ok(typeof enJson[key] === 'string' && enJson[key].length > 0, `missing EN key ${key}`);
    assert.ok(typeof koJson[key] === 'string' && koJson[key].length > 0, `missing KO key ${key}`);
  }
  assert.deepEqual(Object.keys(enJson).sort(), Object.keys(koJson).sort(), 'EN/KO sketch-tools.json keys must match 100%');
});
