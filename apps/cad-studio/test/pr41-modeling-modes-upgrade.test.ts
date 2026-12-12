import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeRibbonSketchDofSummary,
  SKETCH_CONSTRAINT_PRESETS,
} from '../src/sketch/sketchRibbonDof';
import { extractSceneFrameMembers } from '../src/ui/FrameStandardCatalogSection';

test('PR #41 Mode #1: Sketch ribbon exposes 7 CAD constraints & computes live DOF status pill', () => {
  assert.equal(SKETCH_CONSTRAINT_PRESETS.length, 7);
  assert.deepEqual(
    SKETCH_CONSTRAINT_PRESETS.map(p => p.id),
    ['coincident', 'parallel', 'perpendicular', 'tangent', 'equal', 'symmetric', 'fix'],
  );

  // Empty sketch -> Ready
  const empty = computeRibbonSketchDofSummary({ done: [] } as unknown as Parameters<typeof computeRibbonSketchDofSummary>[0]);
  assert.equal(empty.tone, 'idle');
  assert.equal(empty.dof, 0);
  assert.equal(empty.label, 'Ready · 0 entities');

  // Unconstrained circle -> Under-defined · 3 DOF
  const under = computeRibbonSketchDofSummary({
    done: [{ kind: 'circle', cx: 0, cy: 0, r: 10 }],
  } as unknown as Parameters<typeof computeRibbonSketchDofSummary>[0]);
  assert.equal(under.tone, 'under-defined');
  assert.equal(under.dof, 3);
  assert.equal(under.label, 'Under-defined · 3 DOF');
});

test('PR #41 Mode #6: FrameStandardCatalogSection derives Cut-List BOM from real 3D scene frame nodes (zero dummy seeds)', () => {
  // Standard solid doc (no frame nodes) -> empty scene rows (no hardcoded dummy IPE120 / SHS rows!)
  const solidDoc = {
    nodes: [{ kind: 'sketch' }, { kind: 'extrude' }],
  } as unknown as Parameters<typeof extractSceneFrameMembers>[0];
  assert.deepEqual(extractSceneFrameMembers(solidDoc, []), []);

  // Document with real 3D frame nodes -> extracted live scene rows with exact lengths & codes
  const frameDoc = {
    nodes: [
      { kind: 'frame', sectionCode: 'IPE120', length: 1450, corner: 'mitre' },
      { kind: 'frame-member', profile: 'SHS 50x50x4', length: 720 },
    ],
  } as unknown as Parameters<typeof extractSceneFrameMembers>[0];
  const rows = extractSceneFrameMembers(frameDoc, []);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].code, 'IPE120');
  assert.equal(rows[0].lengthMm, 1450);
  assert.equal(rows[0].endCut, 'mitre-45');
  assert.equal(rows[0].source, 'scene');
  assert.equal(rows[1].code, 'SHS 50x50x4');
  assert.equal(rows[1].lengthMm, 720);
  assert.equal(rows[1].endCut, 'square');
});
