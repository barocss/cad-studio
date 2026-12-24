import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rollbackMarkerFromPointerX, type HistoryChipSpan } from '../src/ui/historyRollbackDrag';

test('#2155 rollbackMarkerFromPointerX maps horizontal drag across visible chips', () => {
  const chips: HistoryChipSpan[] = [
    { nodeIndex: 1, left: 100, right: 130 }, // Extrude (mid = 115)
    { nodeIndex: 2, left: 134, right: 164 }, // Hole (mid = 149)
    { nodeIndex: 3, left: 168, right: 198 }, // Fillet (mid = 183)
  ];
  const totalNodes = 4;

  // Dragging past the rightmost chip midpoint restores the end (null)
  assert.equal(rollbackMarkerFromPointerX(chips, 190, totalNodes), null);
  assert.equal(rollbackMarkerFromPointerX(chips, 183, totalNodes), null);

  // Dragging between Hole and Fillet rolls back after Hole (nodeIndex 2 -> marker 3)
  assert.equal(rollbackMarkerFromPointerX(chips, 166, totalNodes), 3);
  assert.equal(rollbackMarkerFromPointerX(chips, 150, totalNodes), 3);

  // Dragging left of Hole midpoint rolls back after Extrude (nodeIndex 1 -> marker 2)
  assert.equal(rollbackMarkerFromPointerX(chips, 132, totalNodes), 2);
  assert.equal(rollbackMarkerFromPointerX(chips, 115, totalNodes), 2);

  // Dragging far left still keeps the first feature instead of emptying the part
  assert.equal(rollbackMarkerFromPointerX(chips, 40, totalNodes), 2);
});

test('#2155 FeatureHistoryBar wires pointer-drag and inline marker placement with ew-resize grab area', () => {
  const src = readFileSync(resolve(import.meta.dirname, '../src/ui/FeatureHistoryBar.tsx'), 'utf8');
  const css = readFileSync(resolve(import.meta.dirname, '../src/styles.css'), 'utf8');
  assert.match(src, /rollbackMarkerFromPointerX/);
  assert.match(src, /onPointerDown=\{handleMarkerPointerDown\}/);
  assert.match(src, /onPointerMove=\{handleMarkerPointerMove\}/);
  assert.match(src, /inlineMarkerRendered = true/);
  assert.match(css, /\.marker\s*\{[^}]*cursor:\s*ew-resize/);
});

test('#1434 rollback keepLater defaults ON, stays interactive during busy commands, and parent suppression marks dependent children', async () => {
  const { computeImplicitlySuppressedNodes } = await import('../src/ui/FeatureHistoryBar');
  const { commitStudioModel } = await import('../src/state/studioModelCommit');
  const { rectanglePart } = await import('@barocss/cad-model/doc');

  const sessionSrc = readFileSync(resolve(import.meta.dirname, '../src/app/controllers/useStudioSessionController.ts'), 'utf8');
  assert.match(sessionSrc, /useState\(true\)/, 'keepLaterOnRollback must default to true');

  const barSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/FeatureHistoryBar.tsx'), 'utf8');
  assert.match(barSrc, /keepLater = true/);
  assert.match(barSrc, /data-keep-later-toggle="true"/);
  assert.match(barSrc, /closest\('\[data-keep-later-toggle="true"\]'\)/);

  // Parent suppression propagates transitively to dependent children.
  const base = rectanglePart(40, 30, 20);
  const nodes = [
    base.nodes[0],
    { ...base.nodes[1], suppressed: true },
    { kind: 'hole', parent: { node: 1, side: 'solid' }, on: 'n1.top', center: [0, 0], radius: 4 } as unknown as typeof base.nodes[0],
    { kind: 'fillet', parent: { node: 2, side: 'solid' }, edges: ['n1.top|n1.side0'], radius: 2 } as unknown as typeof base.nodes[0],
  ];
  const implicit = computeImplicitlySuppressedNodes(nodes);
  assert.equal(implicit.has(1), false, 'explicitly suppressed parent is not implicit');
  assert.equal(implicit.has(2), true, 'direct child of suppressed parent must be implicitly suppressed');
  assert.equal(implicit.has(3), true, 'transitive grandchild must also be implicitly suppressed');

  // commitStudioModel defaults keepLater=true when omitted and produces localized toast.
  let toastTitle = '';
  let committedDoc = base;
  const extended = {
    ...base,
    nodes: [
      ...base.nodes,
      { kind: 'hole', id: 'n2', parent: { node: 1, side: 'solid' }, on: 'n1.top', center: [0, 0], radius: 4 } as unknown as typeof base.nodes[0],
    ],
  };
  const inserted = {
    ...base,
    nodes: [
      ...base.nodes,
      { kind: 'fillet', id: 'n3', parent: { node: 1, side: 'solid' }, edges: ['n1.top|n1.side0'], radius: 2 } as unknown as typeof base.nodes[0],
    ],
  };
  const ok = commitStudioModel({
    next: inserted,
    mode: { capture: false, whole: false, authored: false },
    source: { doc: extended, marker: 2, bodies: [], evaluated: () => base },
    changes: {
      canChangeDocument: () => true,
      pushUndo: () => {},
      setDoc: d => { committedDoc = d; return true; },
      setMarker: () => {},
      setDirty: () => {},
      setEditNode: () => {},
      retireBodies: () => {},
      setSelection: () => {},
      setToast: n => { toastTitle = n.title; },
    },
  });
  assert.equal(ok, true);
  assert.equal(committedDoc.nodes.length, 4, 'later feature must be preserved and replayed by default');
  assert.ok(toastTitle.length > 0, 'localized rollback insertion toast must be emitted');
});

test('#1435 Mirror saved edit exposes Result dropdown, 3D plane offset handle, and localized label/steps', async () => {
  const { commands } = await import('@barocss/cad-model/app');
  const { mirrorHistoryEdit } = await import('@barocss/cad-model/app/mirrorEdit');
  const { rectanglePart } = await import('@barocss/cad-model/doc');
  const { evaluateDoc } = await import('@barocss/cad-model/engine');
  const { enhanceMirrorHistoryEditCommand } = await import('../src/app/mirrorHistoryEditEnhance');

  const base = rectanglePart(40, 24, 10);
  const ev = evaluateDoc(base, 0);
  assert.ok(ev.ok);
  const ctx = { doc: base, bodies: ev.bodies, selection: { bodies: [0], edges: [], faces: [] } };
  const mirrorCmd = commands.find(c => c.id === 'mirror')!;
  const doc = mirrorCmd.build!(ctx, { plane: 'yz', at: 40 });
  const editIdx = doc.nodes.length - 1;
  const rawEdit = mirrorHistoryEdit(doc, editIdx);
  const enhanced = enhanceMirrorHistoryEditCommand(rawEdit, doc, editIdx)!;
  assert.ok(enhanced, 'enhanced mirror edit command must exist');
  const editCtx = { ...ctx, doc };
  const defaults = enhanced.defaults!(editCtx);
  assert.equal(defaults.result, 'combined');
  const fields = enhanced.fields!(editCtx, defaults);
  assert.ok(fields.some(fld => fld.key === 'result'), 'Mirror re-edit must include Result choice field');
  const handles = enhanced.handles!(editCtx, defaults);
  assert.equal(handles.length, 1, 'Mirror re-edit must provide 3D plane offset arrow handle');
  assert.equal(handles[0]?.key, 'at');
  assert.deepEqual(handles[0]?.dir, [1, 0, 0]);

  const builtReflected = enhanced.build!(editCtx, { ...defaults, result: 'reflected' });
  const mirrorNode = builtReflected.nodes.find(n => n.kind === 'mirror');
  assert.equal(mirrorNode?.kind === 'mirror' ? mirrorNode.keep : undefined, false);
});

test('#1426 Surface Loft re-edit exposes section selectors & order toggle, 3D tangent handles, and KO Undo label', async () => {
  const { augmentNodeEditorFields } = await import('../src/ui/NodeEditor');
  const { describeHistoryAction } = await import('../src/state/studioHistoryControls');
  const { resolveLoftHandleSpecs } = await import('../src/viewport/gizmos/sweepLoftPatternGizmo');

  const sk0 = { kind: 'sketch', id: 's0', profile: 'open', points: [[0, 0], [30, 0]], plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] } };
  const sk1 = { kind: 'sketch', id: 's1', profile: 'open', points: [[0, 0], [30, 10]], plane: { origin: [0, 0, 25], normal: [0, 0, 1], xAxis: [1, 0, 0] } };
  const loftNode = { kind: 'surface-loft', id: 'sl0', version: 1, sections: [0, 1] };
  const draft = [sk0, sk1, loftNode] as unknown as import('@barocss/cad-model/doc').StudioDoc['nodes'];

  const fields = augmentNodeEditorFields([], draft, 2, null);
  assert.ok(fields.some(fld => fld.key === 'surfaceLoftSection0'), '2-section surface-loft must expose Section 1 selector');
  assert.ok(fields.some(fld => fld.key === 'surfaceLoftSection1'), '2-section surface-loft must expose Section 2 selector');
  assert.ok(fields.some(fld => fld.key === 'surfaceLoftOrder'), '2-section surface-loft must expose Section order control');

  const orderField = fields.find(fld => fld.key === 'surfaceLoftOrder')!;
  assert.equal(orderField.kind, 'choice');
  if (orderField.kind === 'choice') {
    const reversed = orderField.set(draft, 'reverse');
    const revNode = reversed[2] as unknown as { sections: number[] };
    assert.deepEqual(revNode.sections, [1, 0]);
  }

  const beforeDoc: import('@barocss/cad-model/doc').StudioDoc = { format: 'barocss-cad-model', version: 1, parameters: {}, nodes: [sk0, sk1] as unknown as import('@barocss/cad-model/doc').StudioDoc['nodes'], outputs: {} };
  const afterDoc = { ...beforeDoc, nodes: draft };
  const koLabel = describeHistoryAction(beforeDoc, afterDoc, 'ko');
  assert.doesNotMatch(koLabel, /로프트\s+surface/i);
  assert.match(koLabel, /곡면 로프트/);

  const handles = resolveLoftHandleSpecs(
    {
      cmd: { id: 'surface-loft' } as unknown as import('@barocss/cad-model/app').Command,
      ctx: { doc: beforeDoc, bodies: [], selection: { faces: [], edges: [], bodies: [], sketches: [0, 1] } },
      values: {},
    },
    [],
  );
  assert.equal(handles.length, 2, 'surface-loft must provide start & end 3D tangent handles');
});
