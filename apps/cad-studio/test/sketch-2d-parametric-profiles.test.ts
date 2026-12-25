import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyDoc, withNode, type SketchNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { profileOf, xyPlane, type SketchState } from '@barocss/cad-model/sketch';
import { captureAuthoredSketchSource, restoreAuthoredSketchSource } from '../src/sketch/authoredSketchSource';
import { createDraftHistory, draftHistoryState, restoreDraftHistory } from '../src/sketch/draftHistory';
import { getSketchShapes } from '../src/sketch/sketch2dTransformCore';
import {
  PARAMETRIC_PROFILE_KINDS,
  createDefaultParametricProfileDraft,
  draftFromParametricProfileMeta,
  evaluateParametricProfileDraft,
  findSelectedParametricProfileGroup,
  insertParametricProfileIntoSketch,
  parseParametricProfileDraft,
  replaceParametricProfileInSketch,
} from '../src/sketch/sketchParametricProfiles';

function emptySketch(): SketchState {
  return {
    tool: 'select',
    shape: null,
    done: [],
    plane: xyPlane(),
  };
}

test('create: all 4 standard 2D parametric profiles build valid analytic shapes with saved metadata', () => {
  for (const kind of PARAMETRIC_PROFILE_KINDS) {
    const draft = createDefaultParametricProfileDraft(kind, [10, -5]);
    const evalRes = evaluateParametricProfileDraft(draft);
    assert.equal(evalRes.ok, true, `${kind} default draft must be valid`);
    if (!evalRes.ok) continue;
    assert.ok(evalRes.result.shapes.length >= 1, `${kind} must emit >= 1 shape`);

    const inserted = insertParametricProfileIntoSketch(emptySketch(), evalRes.result.spec);
    assert.equal(inserted.ok, true, `${kind} insertion must succeed`);
    if (!inserted.ok) continue;

    const shapes = getSketchShapes(inserted.nextSketch);
    assert.equal(shapes.length, evalRes.result.shapes.length);
    for (const sh of shapes) {
      assert.equal(sh.parametricProfile?.kind, kind, `${kind} shape must carry parametricProfile metadata`);
    }
  }
});

test('live validation refusal rejects invalid parameters cleanly without throwing', () => {
  // 1. Involute gear: bore larger than root diameter
  const badGear = {
    ...createDefaultParametricProfileDraft('involute-gear'),
    module: '2',
    teeth: '12',
    boreDiameter: '40',
  };
  const gearRes = evaluateParametricProfileDraft(badGear);
  assert.equal(gearRes.ok, false);
  if (!gearRes.ok) assert.ok(gearRes.error.length > 0);

  // 2. Bolt circle: overlapping bolt holes
  const badBolt = {
    ...createDefaultParametricProfileDraft('bolt-circle'),
    pcd: '20',
    holeDiameter: '15',
    count: '8',
  };
  const boltRes = evaluateParametricProfileDraft(badBolt);
  assert.equal(boltRes.ok, false);

  // 3. Keyway shaft: keyWidth >= diameter
  const badKeyway = {
    ...createDefaultParametricProfileDraft('keyway-shaft'),
    diameter: '12',
    keyWidth: '14',
    keyDepth: '3',
  };
  const keywayRes = evaluateParametricProfileDraft(badKeyway);
  assert.equal(keywayRes.ok, false);

  // 4. Hex nut: bore >= acrossFlats
  const badHex = {
    ...createDefaultParametricProfileDraft('hex-nut'),
    acrossFlats: '17',
    boreDiameter: '17',
  };
  const hexRes = evaluateParametricProfileDraft(badHex);
  assert.equal(hexRes.ok, false);

  // 5. Empty / non-finite field
  const emptyField = {
    ...createDefaultParametricProfileDraft('hex-nut'),
    acrossFlats: '',
  };
  const emptyRes = evaluateParametricProfileDraft(emptyField);
  assert.equal(emptyRes.ok, false);
});

test('re-edit replaces all sibling shapes of a parametric profile group atomically while preserving unrelated shapes', () => {
  // Start with an unrelated rectangle + bolt circle (8 shapes: outer + center + 6 holes) + hex nut (2 shapes)
  let sk = emptySketch();
  const rect = { kind: 'rectangle' as const, a: [-80, -20] as [number, number], b: [-50, 20] as [number, number] };
  sk = { ...sk, shape: null, done: [rect] };

  const boltDraft = createDefaultParametricProfileDraft('bolt-circle', [0, 0]);
  const boltParsed = parseParametricProfileDraft(boltDraft);
  assert.equal(boltParsed.ok, true);
  if (!boltParsed.ok) return;
  const afterBolt = insertParametricProfileIntoSketch(sk, boltParsed.spec);
  assert.equal(afterBolt.ok, true);
  if (!afterBolt.ok) return;
  sk = afterBolt.nextSketch;
  assert.equal(getSketchShapes(sk).length, 1 + 8); // rect + 8 bolt-circle circles

  const hexDraft = createDefaultParametricProfileDraft('hex-nut', [80, 0]);
  const hexParsed = parseParametricProfileDraft(hexDraft);
  assert.equal(hexParsed.ok, true);
  if (!hexParsed.ok) return;
  const afterHex = insertParametricProfileIntoSketch(sk, hexParsed.spec);
  assert.equal(afterHex.ok, true);
  if (!afterHex.ok) return;
  sk = afterHex.nextSketch;
  assert.equal(getSketchShapes(sk).length, 1 + 8 + 2);

  // Select one of the bolt-circle hole shapes (index 3) and locate its entire sibling group
  const group = findSelectedParametricProfileGroup(sk, [3]);
  assert.ok(group);
  assert.equal(group.meta.kind, 'bolt-circle');
  assert.equal(group.indices.length, 8);
  assert.deepEqual(group.indices, [1, 2, 3, 4, 5, 6, 7, 8]);

  // Pre-populate edit draft and change hole count 6 -> 4 and remove outer flange (outerDiameter = 0)
  const editDraft = draftFromParametricProfileMeta(group.meta);
  assert.equal(editDraft.mode, 'edit');
  assert.equal(editDraft.pcd, '40');
  const updatedDraft = { ...editDraft, count: '4', outerDiameter: '0' };
  const updatedParsed = parseParametricProfileDraft(updatedDraft);
  assert.equal(updatedParsed.ok, true);
  if (!updatedParsed.ok) return;

  const replaced = replaceParametricProfileInSketch(sk, group.meta, updatedParsed.spec);
  assert.equal(replaced.ok, true);
  if (!replaced.ok) return;

  const finalShapes = getSketchShapes(replaced.nextSketch);
  // 1 rect + 5 bolt-circle circles (center + 4 holes, no outer) + 2 hex-nut shapes = 8
  assert.equal(finalShapes.length, 1 + 5 + 2);
  assert.equal(finalShapes[0].kind, 'rectangle');
  assert.equal(finalShapes[1].parametricProfile?.kind, 'bolt-circle');
  assert.equal(finalShapes[6].parametricProfile?.kind, 'hex-nut');
  assert.equal(finalShapes[7].parametricProfile?.kind, 'hex-nut');
  assert.deepEqual(replaced.replacedIndices, [1, 2, 3, 4, 5]);
});

test('3-step Undo/Redo round-trip on draftHistory cleanly removes and restores profiles', () => {
  const doc = emptyDoc();
  const history = createDraftHistory();
  const s0 = emptySketch();

  // Step 1: Insert Hex Nut (2 shapes)
  const hexSpec = parseParametricProfileDraft(createDefaultParametricProfileDraft('hex-nut', [0, 0]));
  assert.equal(hexSpec.ok, true);
  if (!hexSpec.ok) return;
  const r1 = insertParametricProfileIntoSketch(s0, hexSpec.spec);
  assert.equal(r1.ok, true);
  if (!r1.ok) return;
  const s1 = r1.nextSketch;
  history.push(draftHistoryState(doc, s0), draftHistoryState(doc, s1));

  // Step 2: Insert Involute Gear (2 shapes: gear + bore)
  const gearSpec = parseParametricProfileDraft(createDefaultParametricProfileDraft('involute-gear', [60, 0]));
  assert.equal(gearSpec.ok, true);
  if (!gearSpec.ok) return;
  const r2 = insertParametricProfileIntoSketch(s1, gearSpec.spec);
  assert.equal(r2.ok, true);
  if (!r2.ok) return;
  const s2 = r2.nextSketch;
  history.push(draftHistoryState(doc, s1), draftHistoryState(doc, s2));
  assert.equal(getSketchShapes(s2).length, 4);

  // Step 3: Re-edit Involute Gear (teeth 18 -> 24, bore 10 -> 14, keyway true)
  const gearGroup = findSelectedParametricProfileGroup(s2, [2]);
  assert.ok(gearGroup);
  const gearEditSpec = parseParametricProfileDraft({
    ...draftFromParametricProfileMeta(gearGroup.meta),
    teeth: '24',
    boreDiameter: '14',
    keyway: true,
  });
  assert.equal(gearEditSpec.ok, true);
  if (!gearEditSpec.ok) return;
  const r3 = replaceParametricProfileInSketch(s2, gearGroup.meta, gearEditSpec.spec);
  assert.equal(r3.ok, true);
  if (!r3.ok) return;
  const s3 = r3.nextSketch;
  history.push(draftHistoryState(doc, s2), draftHistoryState(doc, s3));
  const s3GearMeta = getSketchShapes(s3)[2].parametricProfile;
  assert.equal(s3GearMeta?.kind, 'involute-gear');
  if (s3GearMeta?.kind === 'involute-gear') {
    assert.equal(s3GearMeta.params.teeth, 24);
    assert.equal(s3GearMeta.params.keyway, true);
  }

  // Undo 3 -> 2 -> 1 -> 0
  let cur = s3;
  const u1 = history.undo(draftHistoryState(doc, cur));
  assert.ok(u1);
  cur = restoreDraftHistory(cur, u1);
  assert.equal(getSketchShapes(cur).length, 4);
  const restoredGearMeta = getSketchShapes(cur)[2].parametricProfile;
  assert.equal(restoredGearMeta?.kind, 'involute-gear');
  if (restoredGearMeta?.kind === 'involute-gear') {
    assert.equal(restoredGearMeta.params.teeth, 18);
    assert.equal(restoredGearMeta.params.keyway, false);
  }

  const u2 = history.undo(draftHistoryState(doc, cur));
  assert.ok(u2);
  cur = restoreDraftHistory(cur, u2);
  assert.equal(getSketchShapes(cur).length, 2);
  assert.equal(getSketchShapes(cur)[0].parametricProfile?.kind, 'hex-nut');

  const u3 = history.undo(draftHistoryState(doc, cur));
  assert.ok(u3);
  cur = restoreDraftHistory(cur, u3);
  assert.equal(getSketchShapes(cur).length, 0);

  // Redo 0 -> 1 -> 2 -> 3
  const d1 = history.redo(draftHistoryState(doc, cur));
  assert.ok(d1);
  cur = restoreDraftHistory(cur, d1);
  assert.equal(getSketchShapes(cur).length, 2);

  const d2 = history.redo(draftHistoryState(doc, cur));
  assert.ok(d2);
  cur = restoreDraftHistory(cur, d2);
  assert.equal(getSketchShapes(cur).length, 4);

  const d3 = history.redo(draftHistoryState(doc, cur));
  assert.ok(d3);
  cur = restoreDraftHistory(cur, d3);
  assert.equal(getSketchShapes(cur).length, 4);
  const redoneMeta = getSketchShapes(cur)[2].parametricProfile;
  assert.equal(redoneMeta?.kind, 'involute-gear');
  if (redoneMeta?.kind === 'involute-gear') {
    assert.equal(redoneMeta.params.teeth, 24);
    assert.equal(redoneMeta.params.keyway, true);
  }
});

test('finish sketch -> evaluateDoc 3D extrude produces valid 3D solids for all 4 standard profiles', () => {
  for (const kind of PARAMETRIC_PROFILE_KINDS) {
    const draft = createDefaultParametricProfileDraft(kind, [0, 0]);
    const parsed = parseParametricProfileDraft(draft);
    assert.equal(parsed.ok, true, `${kind} parse must succeed`);
    if (!parsed.ok) continue;

    const inserted = insertParametricProfileIntoSketch(emptySketch(), parsed.spec);
    assert.equal(inserted.ok, true, `${kind} insert must succeed`);
    if (!inserted.ok) continue;

    const shapes = getSketchShapes(inserted.nextSketch);
    const built = profileOf(shapes, {}, { allowNested: true });
    assert.ok(!('error' in built), `${kind} must convert to a valid SketchNode on Finish Sketch: ${'error' in built ? built.error : ''}`);
    if ('error' in built) continue;

    let doc: StudioDoc = emptyDoc();
    doc = withNode(doc, { ...built.node, plane: xyPlane() });
    doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });

    const evaluated = evaluateDoc(doc);
    assert.equal(evaluated.error ?? null, null, `${kind} 3D extrude must evaluate without error: ${JSON.stringify(evaluated.error)}`);
    const solid = evaluated.bodies[0];
    assert.ok(solid, `${kind} must produce a 3D body`);
    assert.ok(solid.mesh.positions.length > 0, `${kind} 3D body must have non-empty mesh positions`);
    assert.ok(solid.mesh.indices.length > 0, `${kind} 3D body must have non-empty mesh triangles`);
  }
});

test('R7.7b / D281: authoredSource attached to SketchNode evaluates 3D extrude cleanly and round-trips parametricProfile on Edit Sketch for all 4 profile kinds', () => {
  const customDraftOverrides: Record<(typeof PARAMETRIC_PROFILE_KINDS)[number], Record<string, string | boolean>> = {
    'involute-gear': { pressureAngleDeg: '25', rotationDeg: '15' },
    'bolt-circle': { startAngleDeg: '30' },
    'keyway-shaft': { rotationDeg: '45' },
    'hex-nut': { rotationDeg: '12' },
  };

  for (const kind of PARAMETRIC_PROFILE_KINDS) {
    const draft = {
      ...createDefaultParametricProfileDraft(kind, [0, 0]),
      ...customDraftOverrides[kind],
    };
    const parsed = parseParametricProfileDraft(draft);
    assert.equal(parsed.ok, true, `${kind} parse must succeed`);
    if (!parsed.ok) continue;

    const inserted = insertParametricProfileIntoSketch(emptySketch(), parsed.spec);
    assert.equal(inserted.ok, true, `${kind} insert must succeed`);
    if (!inserted.ok) continue;

    const shapes = getSketchShapes(inserted.nextSketch);
    const built = profileOf(shapes, {}, { allowNested: true });
    assert.ok(!('error' in built), `${kind} profileOf must succeed`);
    if ('error' in built) continue;

    const authoredSource = captureAuthoredSketchSource(shapes, built.node);
    assert.ok(authoredSource, `${kind} must capture authoredSource to preserve parametricProfile metadata`);

    // Verify zero unit-suffixed keys exist anywhere inside serialized authoredSource.
    const serializedJson = JSON.stringify(authoredSource);
    assert.equal(serializedJson.includes('pressureAngleDeg'), false, `${kind} authoredSource must not contain pressureAngleDeg`);
    assert.equal(serializedJson.includes('rotationDeg'), false, `${kind} authoredSource must not contain rotationDeg`);
    assert.equal(serializedJson.includes('startAngleDeg'), false, `${kind} authoredSource must not contain startAngleDeg`);

    const sketchNode = {
      ...built.node,
      plane: xyPlane(),
      authoredSource,
    } as SketchNode;

    let doc: StudioDoc = emptyDoc();
    doc = withNode(doc, sketchNode);
    doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 10 });

    const evaluated = evaluateDoc(doc);
    assert.equal(evaluated.error ?? null, null, `${kind} with authoredSource must pass kernel R7.7b admit & evaluate without error: ${JSON.stringify(evaluated.error)}`);
    assert.equal(evaluated.bodies.length, 1, `${kind} with authoredSource must produce exactly 1 3D body`);
    assert.ok(evaluated.bodies[0].mesh.positions.length > 0, `${kind} 3D body must have non-empty mesh positions`);
    assert.ok(evaluated.bodies[0].mesh.indices.length > 0, `${kind} 3D body must have non-empty mesh indices`);

    // Verify Finish -> Edit Sketch restores canonical `*Deg` keys on parametricProfile.params.
    const restored = restoreAuthoredSketchSource(sketchNode, { shape: null, done: [] });
    assert.equal(restored.restored, true, `${kind} must restore from authoredSource`);
    const restoredShapes = [...(restored.done ?? []), ...(restored.shape ? [restored.shape] : [])];
    assert.equal(restoredShapes.length, shapes.length, `${kind} must restore all authored shapes`);

    const meta = restoredShapes[0]?.parametricProfile;
    assert.ok(meta, `${kind} restored shape must keep parametricProfile metadata`);
    assert.equal(meta.kind, kind);
    const restoredDraft = draftFromParametricProfileMeta(meta);
    if (meta.kind === 'involute-gear') {
      assert.equal(meta.params.pressureAngleDeg, 25);
      assert.equal(meta.params.rotationDeg, 15);
      assert.equal(restoredDraft.pressureAngleDeg, '25');
      assert.equal(restoredDraft.rotationDeg, '15');
    } else if (meta.kind === 'bolt-circle') {
      assert.equal(meta.params.startAngleDeg, 30);
      assert.equal(restoredDraft.startAngleDeg, '30');
    } else if (meta.kind === 'keyway-shaft') {
      assert.equal(meta.params.rotationDeg, 45);
      assert.equal(restoredDraft.rotationDeg, '45');
    } else if (meta.kind === 'hex-nut') {
      assert.equal(meta.params.rotationDeg, 12);
      assert.equal(restoredDraft.rotationDeg, '12');
    }
  }
});
