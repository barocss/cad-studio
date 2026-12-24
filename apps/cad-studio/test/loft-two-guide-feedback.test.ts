import test from 'node:test';
import assert from 'node:assert/strict';
import type { Active } from '../src/app/commandState';
import { loftTwoGuideFeedback } from '../src/app/loftTwoGuideFeedback';
const state = (detail: string, guide = 'a', guideB = 'b') => ({ cmd: { id: 'loft' }, preview: 'error', values: { guide, guideB }, error: { detail } }) as unknown as Active;
test('two-guide refusals identify the field and repair without changing input', () => {
  assert.equal(loftTwoGuideFeedback(state('Choose two different quadratic Bézier guides.', ''))?.field, 'guide');
  assert.equal(loftTwoGuideFeedback(state('Choose two different quadratic Bézier guides.', 'b'))?.field, 'guideB');
  for (const index of [1, 2]) {
    const key = index === 1 ? 'guide' : 'guideB', side = index === 1 ? 'min X' : 'max X';
    const input = state(`loft: two guides require guide ${index} endpoints to exactly match the ${side}, min Y corners of both sections`), before = JSON.stringify(input);
    assert.equal(loftTwoGuideFeedback(input)?.field, key);
    assert.match(loftTwoGuideFeedback(input)!.text, /lower and upper/);
    assert.equal(JSON.stringify(input), before);
    const conicAnchor = index === 1 ? 'min X (-X) conic antipodes' : 'max X (+X) conic antipodes';
    assert.equal(loftTwoGuideFeedback(state(`loft: two guides require guide ${index} endpoints to exactly match the ${conicAnchor} of both sections`))?.field, key);
    assert.equal(loftTwoGuideFeedback(state(`loft: two guides require guide ${index} endpoints to exactly match the ${side}, min Y base corners of both sections`))?.field, key);
    assert.equal(loftTwoGuideFeedback(state(`loft: two guides require the middle control of guide ${index} to lie on the section midplane`))?.field, key);
  }
});
test('unrelated errors and inactive preview states keep their original path', () => {
  for (const detail of ['unrelated kernel error', 'loft: two guides require guide 2 to stay to the right of guide 1 by a positive control gap', 'Both guides must be quadratic Bézier curves.']) assert.equal(loftTwoGuideFeedback(state(detail)), undefined);
  const input = state('Choose two different quadratic Bézier guides.', '');
  assert.equal(loftTwoGuideFeedback({ ...input, error: { title: 'Invalid input', hint: 'BarocssError: [DIRECT_PICK] Choose two different quadratic Bézier guides.', detail: '' } })?.field, 'guide');
  for (const preview of ['ok', 'busy', 'input'] as Active['preview'][]) assert.equal(loftTwoGuideFeedback({ ...input, preview }), undefined);
  assert.equal(loftTwoGuideFeedback({ ...input, cmd: { ...input.cmd, id: 'sweep' } }), undefined);
  assert.equal(loftTwoGuideFeedback(state(input.error!.detail, 'a', '')), undefined);
});

test('#1522 Loft guide dropdowns expose 3D Skeleton splines & open 2D sketch splines, bind cleanly, and persist in NodeEditor with KO labels', async () => {
  const { commands } = await import('@barocss/cad-model/app');
  const { emptyDoc, withNode } = await import('@barocss/cad-model/doc');
  const { evaluateDoc } = await import('@barocss/cad-model/engine');
  const { resolveStudioCommand } = await import('../src/app/directFaceRevolve');
  const { augmentNodeEditorFields } = await import('../src/ui/NodeEditor');
  const { translateNodeFieldLabel, translateNodeChoiceLabel } = await import('../src/i18n/fieldsRibbonI18n');

  let doc = emptyDoc();
  // Section 1: 40x30 rectangle at Z=0 (corners at ±20, ±15)
  doc = withNode(doc, {
    kind: 'sketch',
    profile: 'rectangle',
    min: [-20, -15],
    max: [20, 15],
  });
  // Section 2: 24x18 rectangle at Z=50 (corners at ±12, ±9)
  doc = withNode(doc, {
    kind: 'sketch',
    profile: 'rectangle',
    min: [-12, -9],
    max: [12, 9],
    plane: { origin: [0, 0, 50], normal: [0, 0, 1], xAxis: [1, 0, 0] },
  });
  // 3D Skeleton spline passing through section corners (20, 15, 0) -> (26, 15, 25) -> (12, 9, 50)
  doc = withNode(doc, {
    kind: 'skeleton',
    name: 'Skeleton 4',
    points: [
      [20, 15, 0],
      [26, 15, 25],
      [12, 9, 50],
    ],
    segments: [
      [0, 1],
      [1, 2],
    ],
  });
  // Open 2D spline sketch on XZ plane (`closed: false`, matching Sketch finishOpenPath)
  doc = withNode(doc, {
    kind: 'sketch',
    profile: 'loop',
    closed: false,
    plane: { origin: [0, 0, 0], normal: [0, -1, 0], xAxis: [1, 0, 0] },
    segments: [
      { kind: 'line', start: [20, 0], end: [30, 25] },
      { kind: 'line', start: [30, 25], end: [12, 50] },
    ],
  });

  const baseLoft = commands.find(c => c.id === 'loft')!;
  const studioLoft = resolveStudioCommand(baseLoft);
  const ctx = {
    doc,
    bodies: [],
    selection: { faces: [], edges: [], bodies: [], sketches: [0, 1] },
  };
  const fields = studioLoft.fields(ctx, studioLoft.defaults(ctx));
  const guide1 = fields.find(f => f.key === 'guide');
  const guide2 = fields.find(f => f.key === 'guideB');
  assert.ok(guide1 && guide1.kind === 'choice', 'Loft must expose primary guide dropdown');
  assert.ok(guide2 && guide2.kind === 'choice', 'Loft must expose second guide dropdown');

  const g1Values = guide1.options.map(o => o.value);
  const g2Values = guide2.options.map(o => o.value);
  assert.ok(g1Values.includes('skeleton:2'), `guide dropdown must include 3D Skeleton spline, got: ${g1Values.join(', ')}`);
  assert.ok(g1Values.includes('sketch:3'), `guide dropdown must include open 2D sketch spline, got: ${g1Values.join(', ')}`);
  assert.ok(!g1Values.includes('sketch:0') && !g1Values.includes('sketch:1'), 'guide dropdown must exclude loft profile sketches');
  assert.ok(g2Values.includes('skeleton:2'), `second guide dropdown must include 3D Skeleton spline, got: ${g2Values.join(', ')}`);
  assert.ok(g2Values.includes('sketch:3'), `second guide dropdown must include open 2D sketch spline, got: ${g2Values.join(', ')}`);

  // Build guided loft using the 3D Skeleton spline and verify it evaluates cleanly
  const builtGuided = studioLoft.build!(ctx, { ...studioLoft.defaults(ctx), guide: 'skeleton:2' });
  const loftNode = builtGuided.nodes.at(-1);
  assert.equal(loftNode?.kind, 'loft');
  assert.ok(loftNode?.kind === 'loft' && loftNode.guide?.kind === 'nurbs', 'Loft node must bind skeleton guide as NURBS');
  const evGuided = evaluateDoc(builtGuided, 1);
  assert.ok(evGuided.ok && evGuided.bodies.length === 1, `Guided loft from 3D Skeleton must evaluate cleanly: ${evGuided.ok ? '' : evGuided.error.detail}`);

  // Build straight loft and verify timeline re-edit (NodeEditor) exposes guide & guideB slots
  const builtStraight = studioLoft.build!(ctx, studioLoft.defaults(ctx));
  const straightIdx = builtStraight.nodes.length - 1;
  const reeditFields = augmentNodeEditorFields([], builtStraight.nodes, straightIdx, null, builtStraight);
  const reeditGuide1 = reeditFields.find(f => f.key === 'guide');
  const reeditGuide2 = reeditFields.find(f => f.key === 'guideB');
  assert.ok(reeditGuide1 && reeditGuide1.kind === 'choice', 'NodeEditor loft re-edit must expose guide selector');
  assert.ok(reeditGuide2 && reeditGuide2.kind === 'choice', 'NodeEditor loft re-edit must expose guideB selector');
  assert.ok(reeditGuide1.options.some(o => o.value === 'skeleton:2'), 'NodeEditor guide selector must include 3D Skeleton');
  assert.ok(reeditGuide1.options.some(o => o.value === 'sketch:3'), 'NodeEditor guide selector must include open 2D sketch');

  // Binding a guide in timeline re-edit mutates the loft node cleanly
  const updatedNodes = reeditGuide1.set(builtStraight.nodes, 'skeleton:2');
  const updatedLoft = updatedNodes[straightIdx];
  assert.ok(updatedLoft?.kind === 'loft' && updatedLoft.guide?.kind === 'nurbs', 'Timeline re-edit must attach guide to loft node');
  assert.equal(reeditGuide1.get(updatedNodes), 'skeleton:2');

  // Korean localization of Loft timeline re-edit labels
  assert.equal(translateNodeFieldLabel('ko', 'Section 1 source'), '단면 1 원본');
  assert.equal(translateNodeFieldLabel('ko', 'Section 2 source'), '단면 2 원본');
  assert.equal(translateNodeFieldLabel('ko', 'Section 1 · height'), '단면 1 · 높이');
  assert.equal(translateNodeFieldLabel('ko', 'Section 2 · height'), '단면 2 · 높이');
  assert.equal(translateNodeFieldLabel('ko', 'Guide curve'), '가이드 곡선');
  assert.equal(translateNodeFieldLabel('ko', 'Second guide curve'), '두 번째 가이드 곡선');
  assert.equal(translateNodeChoiceLabel('ko', 'Auto consume'), '자동 소비');
});
