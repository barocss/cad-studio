import test from 'node:test';
import assert from 'node:assert/strict';
import { starterDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, partSnapshot } from '@barocss/cad-model/engine';
import { commands, type Ctx } from '@barocss/cad-model/app';
import { layoutSheet, projectViews, toSheet, type DrawingSection, type DrawingSettings } from '@barocss/cad-model/drawing';
import { prepareSketchLaunch, canAutoSnapSketchFacePlane, shouldOfferSketchPlanePicker } from '../src/sketch/sketchLaunch';
import { freeSketchProfile } from '../src/app/freeSketchProfile';
import { resolveSketchNodePlane } from '../src/app/splitToolPicker';
import { computeSketchWorldCenter } from '../src/app/sketchSpatialTransform';
import { hitSectionCutLine } from '../src/ui/drawing/sectionCutDrag';
import { emptyDoc, withNode } from '@barocss/cad-model/doc';

test('#2150 prepareSketchLaunch pre-selects an active Construction Plane when no face is picked', () => {
  const base = starterDoc();
  const ev0 = evaluateDoc(base, 0);
  assert.ok(ev0.ok);
  const opCmd = commands.find(c => c.id === 'offset-plane')!;
  const opCtx: Ctx = { doc: base, bodies: ev0.bodies, selection: { bodies: [], faces: [], edges: [], sketches: [] } };
  const doc = opCmd.build!(opCtx, { ...opCmd.defaults!(opCtx), source: 'datum:xy', offset: 20 });
  const cpIdx = doc.nodes.length - 1;
  const ev = evaluateDoc(doc, 0);
  assert.ok(ev.ok);

  const launch = prepareSketchLaunch({
    command: 'sketch',
    doc,
    ctx: { doc, bodies: ev.bodies, selection: { bodies: [], faces: [], edges: [], sketches: [] } },
    hasPlacedSelection: false,
    constructionPlaneRef: cpIdx,
  });
  assert.ok(launch.ok);
  assert.equal(launch.sketch.anchor?.kind, 'construction');
  assert.equal(launch.sketch.anchor?.planeRef, cpIdx);
  assert.equal(launch.sketch.plane.origin[2], 20);
});

test('#2150 hitSectionCutLine catches Section A-A arrow tails and widened 5 mm corridor', () => {
  const doc = starterDoc();
  const snap = partSnapshot(doc);
  const views = projectViews(snap.outputs.map(o => o.brep)).views;
  const settings: DrawingSettings = { sheet: 'A4', projection: 'third', dimensions: [] };
  const layout = layoutSheet(views, settings);
  const sections: DrawingSection[] = [{ id: 'A', view: 'front', at: 16 }];
  const topView = layout.views.top;
  // Grab 5 mm vertically off the cut line AND 9 mm past the right edge (over the A arrow tail)
  const nearTail = toSheet(topView, [views.top.max[0] + 9 / topView.scale, 16]);
  const hit = hitSectionCutLine([nearTail[0], nearTail[1] + 5], layout, views, sections, settings.orientation);
  assert.ok(hit, 'expected Section A-A cut line hit near A arrow tail with 5 mm vertical offset');
  assert.equal(hit.section.at, 16);

  // #2156: Grabbing directly on the perpendicular "A" arrowhead/label (~9 mm above left end) also catches
  const leftEnd = toSheet(topView, [views.top.min[0] - 11 / topView.scale, 16]);
  const arrowHeadHit = hitSectionCutLine([leftEnd[0], leftEnd[1] - 9], layout, views, sections, settings.orientation);
  assert.ok(arrowHeadHit, 'expected Section A-A cut line hit on perpendicular left A arrowhead/label');
  assert.equal(arrowHeadHit.section.id, 'A');
});

test('#2160 liveSectionA reuses liveSectionList item identity and SheetSettings excludes primary Section A-A by value', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const wsSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/DrawingWorkspace.tsx'), 'utf8');
  const ssSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/drawing/SheetSettings.tsx'), 'utf8');
  assert.match(wsSrc, /liveSectionList\.find\(x => x\.id === sectionA\.id && x\.view === sectionA\.view\)/);
  assert.match(ssSrc, /sectionList\.filter\(x => x !== sectionA && !\(sectionA && x\.id === sectionA\.id && x\.view === sectionA\.view\)\)/);
});

test('#1497 angled plane sketch locks against solid face hijack, transforms finished 3D outline/gizmo, and honors tree XZ pre-selection', () => {
  // 1. Box 80x90x50 + Plane at angle 30 deg on top edge + circle sketch referencing planeRef
  let doc = emptyDoc();
  doc = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [-40, -45], max: [40, 45] });
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 50 });
  const ev0 = evaluateDoc(doc, 0);
  assert.ok(ev0.ok);
  const topEdgeIdx = ev0.bodies[0]!.mesh.edges.findIndex(
    e => Math.abs(e.a[2] - 50) < 1e-3 && Math.abs(e.b[2] - 50) < 1e-3 && e.straight,
  );
  assert.ok(topEdgeIdx >= 0, 'expected a straight top edge on the box');
  const anglePlaneCmd = commands.find(c => c.id === 'plane-at-angle')!;
  const planeCtx: Ctx = { doc, bodies: ev0.bodies, selection: { bodies: [], faces: [], edges: [{ body: 0, edge: topEdgeIdx }], sketches: [] } };
  doc = anglePlaneCmd.build!(planeCtx, { ...anglePlaneCmd.defaults!(planeCtx), angle: 30 });
  const planeIdx = doc.nodes.length - 1;

  // Launch sketch on the angled construction plane
  const ev1 = evaluateDoc(doc, 0);
  assert.ok(ev1.ok);
  const angledLaunch = prepareSketchLaunch({
    command: 'sketch',
    doc,
    ctx: { doc, bodies: ev1.bodies, selection: { bodies: [], faces: [], edges: [], sketches: [] } },
    hasPlacedSelection: false,
    constructionPlaneRef: planeIdx,
  });
  assert.ok(angledLaunch.ok);
  assert.equal(angledLaunch.sketch.anchor?.kind, 'construction');
  // Plane hijack guard MUST lock angled construction plane against auto-snap to background solid face
  assert.equal(canAutoSnapSketchFacePlane(angledLaunch.sketch), false);

  // Add a finished circle sketch referencing planeRef (no inline plane)
  doc = withNode(doc, {
    kind: 'sketch',
    profile: 'circle',
    center: [0, 15],
    radius: 11.9,
    planeRef: planeIdx,
  });
  const sketchIdx = doc.nodes.length - 1;

  // Finished 3D profile rings and sketch gizmo center MUST transform via the 30-deg plane, NOT flatten on Z=0
  const resolvedPlane = resolveSketchNodePlane(doc, sketchIdx);
  assert.ok(Math.abs(resolvedPlane.normal[2]) < 0.99, `expected tilted normal, got ${JSON.stringify(resolvedPlane.normal)}`);
  const profile = freeSketchProfile(doc, sketchIdx);
  assert.ok(profile.rings.length > 0, 'expected finished sketch rings on angled plane');
  const zCoords = profile.rings[0]!.map(p => p[2]);
  const zSpread = Math.max(...zCoords) - Math.min(...zCoords);
  assert.ok(zSpread > 1.0, `expected 3D tilted circle ring with Z spread > 1 mm, got ${zSpread}`);
  assert.ok(Math.max(...zCoords) > 40, `expected circle elevated near top edge Z=50, got max Z=${Math.max(...zCoords)}`);

  const center = computeSketchWorldCenter(doc, sketchIdx);
  assert.ok(center[2] > 40, `expected SKETCH·CIRCLE gizmo center elevated on 30° plane, got Z=${center[2]}`);

  // 2. Tree XZ datum plane pre-selection must skip picker and launch directly on XZ, locked against face hijack
  assert.equal(
    shouldOfferSketchPlanePicker({
      command: 'sketch',
      ctx: { selection: { bodies: [], faces: [], edges: [], sketches: [] } },
      hasPlacedSelection: false,
      datumPlane: 'xz',
    }),
    false,
  );
  const xzLaunch = prepareSketchLaunch({
    command: 'sketch',
    doc,
    ctx: { doc, bodies: ev1.bodies, selection: { bodies: [], faces: [], edges: [], sketches: [] } },
    hasPlacedSelection: false,
    datumPlane: 'xz',
  });
  assert.ok(xzLaunch.ok);
  assert.equal(xzLaunch.sketch.anchor?.kind, 'xz');
  assert.ok(Math.abs(Math.abs(xzLaunch.sketch.plane.normal[1]) - 1) < 1e-6);
  assert.equal(canAutoSnapSketchFacePlane(xzLaunch.sketch), false);

  // Default unanchored XY launch still permits auto-snap
  const xyLaunch = prepareSketchLaunch({
    command: 'sketch',
    doc,
    ctx: { doc, bodies: ev1.bodies, selection: { bodies: [], faces: [], edges: [], sketches: [] } },
    hasPlacedSelection: false,
  });
  assert.ok(xyLaunch.ok);
  assert.equal(canAutoSnapSketchFacePlane(xyLaunch.sketch), true);
});
