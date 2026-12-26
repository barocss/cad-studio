import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { convexHull } from '@barocss/cad';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, placeBody, type BodyResult } from '@barocss/cad-model/engine';
import { rotationMatrix } from '@barocss/cad-model/engine/placement';
import { solveDoc } from '@barocss/cad-model/assembly';
import { tablesFor } from '@barocss/cad-model/assembly';
import { BASE } from '@barocss/cad-model/assembly';
import { jointTreeOf } from '@barocss/cad-model/robot';
import { sweepLinks } from '@barocss/cad-model/robot';
import { workspaceMap } from '@barocss/cad-model/robot';
import { mapRobotWorkspace, workspaceSampleProblem } from '../src/robot/RobotWorkspacePanel';

function fixture(name: string) {
  const doc = JSON.parse(readFileSync(resolve(process.cwd(), `../../packages/barocss-cad/conformance/rm/${name}/case.json`), 'utf8')).input.document as StudioDoc;
  const original = structuredClone(doc), solved = solveDoc(doc);
  const tree = jointTreeOf(solved.doc, { instances: solved.doc.instances ?? [], problems: solved.problems }, tablesFor(solved.doc));
  assert.equal(tree.problems.length, 0);
  const bodies = new Map<string, BodyResult[]>();
  const evaluate = (part: StudioDoc) => { const result = evaluateDoc(part, 1); assert.ok(result.ok, JSON.stringify(result)); return result.bodies; };
  bodies.set(BASE, evaluate(solved.doc));
  for (const inst of solved.doc.instances ?? []) {
    const rotation = [...rotationMatrix(inst.rotation)];
    bodies.set(inst.id, evaluate(inst.doc).map(body => placeBody({ ...body, mesh: { ...body.mesh, positions: body.mesh.positions.slice(), normals: body.mesh.normals.slice(), edgeLines: body.mesh.edgeLines.slice() } }, rotation, inst.position)));
  }
  const readBodies = (part: string) => bodies.get(part);
  const links = sweepLinks(tree, readBodies, points => convexHull(points).positions);
  // This fixture's serial chain has exactly one leaf; avoid repeating production's depth reduction.
  const leaves = tree.links.filter(link => !tree.joints.some(joint => joint.parent === link.id));
  const end = name === 'chain-2r' ? leaves[0].id : 'b';
  if (name === 'chain-2r') assert.equal(leaves.length, 1);
  const origin = tree.joints.find(joint => joint.child === end)!.origin;
  const hull = links.find(link => link.link === end)!.hull;
  const points = Array.from({ length: hull.length / 3 }, (_, index) => Array.from(hull.slice(index * 3, index * 3 + 3)));
  // Stable sorting keeps the first hull corner when distances tie, as the previous inspector did.
  const tool = points.sort((a, b) => Math.hypot(...b.map((value, k) => value - origin[k])) - Math.hypot(...a.map((value, k) => value - origin[k])))[0];
  return { doc, original, tree, readBodies, links, end, tool };
}

test('workspace extraction keeps the deepest-link farthest-hull tool and deterministic map without document edits', () => {
  const f = fixture('chain-2r'), beforeTree = structuredClone(f.tree);
  const expected = workspaceMap(f.tree, { link: f.end, tool: f.tool, samples: 128, h: 10 });
  const actual = mapRobotWorkspace(f.tree, f.readBodies, 128, 10, false);
  assert.deepEqual(actual, expected);
  assert.deepEqual(mapRobotWorkspace(f.tree, f.readBodies, 128, 10, false), actual);
  assert.ok(actual.voxels.length > 0);
  assert.notDeepEqual(actual, workspaceMap(f.tree, { link: f.end, samples: 128, h: 10 }), 'the hull tip, not the joint origin, is mapped');
  assert.deepEqual(f.doc, f.original);
  assert.deepEqual(f.tree, beforeTree);
});

test('contact-free mapping passes the native link geometry only when requested', () => {
  const f = fixture('ccd-post');
  const unfiltered = workspaceMap(f.tree, { link: f.end, tool: f.tool, samples: 128, h: 10 });
  const filtered = workspaceMap(f.tree, { link: f.end, tool: f.tool, samples: 128, h: 10, links: f.links });
  assert.deepEqual(mapRobotWorkspace(f.tree, f.readBodies, 128, 10, false), unfiltered);
  assert.deepEqual(mapRobotWorkspace(f.tree, f.readBodies, 128, 10, true), filtered);
  assert.ok(filtered.excluded > 0, 'the post fixture exercises exclusion, not only the no-contact branch');
  assert.equal(unfiltered.excluded, 0);
  assert.deepEqual(f.doc, f.original);
});

test('an unlimited slide refuses without changing the tree or document', () => {
  const f = fixture('chain-2r');
  const tree = { ...f.tree, joints: f.tree.joints.map((joint, index) => index ? joint : { ...joint, type: 'prismatic' as const, limit: undefined }) };
  const before = structuredClone(tree);
  assert.throws(() => mapRobotWorkspace(tree, f.readBodies, 32, 10, false), /\[NO_RANGE\].*slide .*has no limits/);
  assert.deepEqual(tree, before);
  assert.deepEqual(f.doc, f.original);
});


test('workspace UI accepts every integer in its displayed range, not only step-1000 multiples', () => {
  for (const n of [100, 128, 200, 1001, 200000]) assert.equal(workspaceSampleProblem(n), null);
  for (const n of [0, 6, 99, 100.5, 200001, NaN, Infinity, -Infinity])
    assert.equal(workspaceSampleProblem(n), 'Enter a whole number from 100 to 200000.');
});

test('#1719: robot workflow exposes Edit frame, IK reach/collision guard, clearRedo, .mjcf accept & Assemble switch', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const root = path.resolve(import.meta.dirname, '../src');
  const gallerySrc = fs.readFileSync(path.join(root, 'ui/TemplateGalleryModal.tsx'), 'utf8');
  assert.match(gallerySrc, /\[data-rail-mode="Assemble"\]/);
  const importedSrc = fs.readFileSync(path.join(root, 'files/importedFile.ts'), 'utf8');
  assert.match(importedSrc, /\\.\(urdf\|mjcf\|xml\)\$/i);
  const topbarSrc = fs.readFileSync(path.join(root, 'ui/StudioTopBar.tsx'), 'utf8');
  assert.match(topbarSrc, /\.urdf,\.mjcf,\.xml/);
  const exportSrc = fs.readFileSync(path.join(root, 'robot/useRobotExports.ts'), 'utf8');
  assert.match(exportSrc, /robot\.export\.mjcfWrittenHint/);
  const jointsSrc = fs.readFileSync(path.join(root, 'ui/JointsPanel.tsx'), 'utf8');
  assert.match(jointsSrc, /data-robot-frame-edit=/);
  assert.match(jointsSrc, /jointsPanel\.ik\.unreachableBlocked/);
  assert.match(jointsSrc, /jointsPanel\.ik\.selfCollisionBlocked/);
  const inspSrc = fs.readFileSync(path.join(root, 'robot/RobotInspector.tsx'), 'utf8');
  assert.match(inspSrc, /clearRedo\?\.\(\)/);
  assert.match(inspSrc, /onImportRobotFile/);

  const { buildRobotIkTransformGizmo } = await import('../src/robot/robotIkTargetStore');
  let lastMoved: readonly [number, number, number] | null = null;
  let lastDone = false;
  let cancelled = false;
  const gizmo = buildRobotIkTransformGizmo({
    active: true,
    origin: [100, 200, 300],
    targetLabel: 'frame:tcp',
    onMove: (next, done) => { lastMoved = next; lastDone = done; },
    onCancel: () => { cancelled = true; },
  });
  assert.ok(gizmo, 'active IK target must produce a 3D XYZ TransformGizmo');
  assert.deepEqual(gizmo!.origin, [100, 200, 300]);
  assert.deepEqual(gizmo!.move, [0, 1, 2]);
  gizmo!.onMove?.([15, -20, 5], false);
  assert.deepEqual(lastMoved, [115, 180, 305]);
  assert.equal(lastDone, false);
  gizmo!.onMove?.([25, -10, 0], true);
  assert.deepEqual(lastMoved, [125, 190, 300]);
  assert.equal(lastDone, true);
  gizmo!.onCancel?.(1, 'escape');
  assert.equal(cancelled, true);
  assert.equal(buildRobotIkTransformGizmo({
    active: true,
    origin: [NaN, 0, 0],
    targetLabel: 'frame:tcp',
    onMove: () => {},
    onCancel: null,
  }), null);

  const { classifyPastedRobotXml } = await import('../src/robot/RobotXmlPasteImport');
  assert.equal(classifyPastedRobotXml('   ').ok, false);
  assert.equal(classifyPastedRobotXml('<svg/>').ok, false);
  const urdf = classifyPastedRobotXml('<robot name="arm"><link name="base"/></robot>');
  assert.equal(urdf.ok, true);
  if (urdf.ok) {
    assert.equal(urdf.kind, 'urdf');
    assert.equal(urdf.fileName, 'pasted-robot.urdf');
  }
  const mjcf = classifyPastedRobotXml('<mujoco model="bot"><worldbody/></mujoco>');
  assert.equal(mjcf.ok, true);
  if (mjcf.ok) {
    assert.equal(mjcf.kind, 'mjcf');
    assert.equal(mjcf.fileName, 'pasted-robot.mjcf');
  }
});
