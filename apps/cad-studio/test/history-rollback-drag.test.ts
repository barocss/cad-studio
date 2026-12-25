import { readSessionControllerSource } from './helpers/readSessionControllerSource';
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

  const sessionSrc = readSessionControllerSource();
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

test('#1488 Tab & Slot timeline chip dispatches re-edit, exposes context menu, and uncollapses Inspect dock from Labs', async () => {
  const { computeImplicitlySuppressedNodes } = await import('../src/ui/FeatureHistoryBar');
  const { buildHistoryChipSummary } = await import('../src/ui/historyChipSummary');
  const { createHistoryFeatureNavigation } = await import('../src/state/useHistoryEditorSession');
  const { editFields } = await import('@barocss/cad-model/app');

  const plateA = { kind: 'sheet-base', id: 'plateA', width: 40, length: 25, thickness: 1.5 };
  const plateB = { kind: 'sheet-base', id: 'plateB', width: 26, length: 18, thickness: 1.5 };
  const tabSlot = {
    kind: 'tab-and-slot',
    id: 'ts1',
    plateA: { node: 1, side: 'solid' },
    edges: ['e0'],
    plateB: { node: 0, side: 'solid' },
    faces: ['f0'],
    length: 4,
    height: 4,
    count: 3,
    edgeOffset: 2,
    clearance: 0.1,
    through: true,
  };
  const nodes = [plateA, plateB, tabSlot] as unknown as import('@barocss/cad-model/doc').ModelNode[];
  const doc = { format: 'barocss-cad-model', version: 1, parameters: {}, nodes, outputs: {} } as unknown as import('@barocss/cad-model/doc').StudioDoc;

  // 1. Tab & Slot exposes editable fields for re-edit in NodeEditor.
  const fields = editFields(nodes, 2, {});
  const fieldKeys = fields.map(f => f.key);
  assert.ok(fieldKeys.includes('length'), 'Tab & Slot must expose Tab length field');
  assert.ok(fieldKeys.includes('height'), 'Tab & Slot must expose Tab height field');
  assert.ok(fieldKeys.includes('count'), 'Tab & Slot must expose Tab count field');
  assert.ok(fieldKeys.includes('clearance'), 'Tab & Slot must expose Slot clearance field');

  // 2. Timeline chip summary resolves "Tab & Slot 4×4 × 3" and FeatureHistoryBar wires onClick + onContextMenu.
  const summary = buildHistoryChipSummary(doc, 2, nodes.length, 'en');
  assert.equal(summary.label, 'Tab & Slot 4×4 × 3');
  const barSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/FeatureHistoryBar.tsx'), 'utf8');
  assert.match(barSrc, /onClick=\{openHistoryFeature\}/);
  assert.match(barSrc, /onContextMenu=\{e => \{ e\.preventDefault\(\); e\.stopPropagation\(\); setHistoryMenu\(/);

  // 3. Left-clicking timeline chip dispatches prepare + openFromHistory for tab-and-slot.
  const calls: string[] = [];
  const nav = createHistoryFeatureNavigation({
    doc,
    editNode: null,
    hasEditorDraft: () => false,
    readFeatureTransitionDraft: () => null,
    switchWhenReady: action => action(),
    changes: {
      prepare: (idx, node) => { calls.push(`prepare:${idx}:${node.kind}`); },
      openCommand: () => { calls.push('openCommand'); },
      openFromHistory: idx => { calls.push(`openFromHistory:${idx}`); },
      setEditNode: idx => { calls.push(`setEditNode:${idx}`); },
    },
  });
  nav.openHistoryFeature({
    currentTarget: { dataset: { nodeIndex: '2' } } as unknown as HTMLButtonElement,
  } as unknown as import('react').MouseEvent<HTMLButtonElement>);
  assert.deepEqual(calls, ['prepare:2:tab-and-slot', 'openFromHistory:2']);

  // 4. Implicit suppression tracks plateA / plateB dependencies of tab-and-slot.
  const suppressedNodes = [
    { ...plateA, suppressed: true },
    plateB,
    tabSlot,
  ] as unknown as import('@barocss/cad-model/doc').ModelNode[];
  const implicit = computeImplicitlySuppressedNodes(suppressedNodes);
  assert.equal(implicit.has(2), true, 'Suppressing plateB must mark downstream tab-and-slot as implicitly suppressed');

  // 5. App.tsx & useStudioSessionController.ts switch back to Inspect and expand dock on editNode !== null.
  const appSrc = readFileSync(resolve(import.meta.dirname, '../src/App.tsx'), 'utf8');
  assert.match(appSrc, /if \(editNode === null\) return;[\s\S]*setDesignPluginTab\(null\);[\s\S]*setDockTab\('inspect'\);[\s\S]*layout\.setDockCollapsed\(false\);/);
  const ctrlSrc = readSessionControllerSource();
  assert.match(ctrlSrc, /createHistoryFeatureNavigation\(\{[\s\S]*if \(layout\.dockCollapsed\) layout\.setDockCollapsed\(false\);/);
});

test('#1521 Rib timeline chip exposes right-click context menu & Mirror timeline edit opens dedicated Mirror editor with all 3 Result modes', async () => {
  const { createMirrorHistoryEditCommand, isMirrorHistoryNode } = await import('../src/app/mirrorHistoryEditEnhance');
  const { buildHistoryChipSummary } = await import('../src/ui/historyChipSummary');

  // 1. Rib timeline chip renders with data-node-kind and onContextMenu identically to other feature chips.
  const barSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/FeatureHistoryBar.tsx'), 'utf8');
  assert.match(barSrc, /data-node-kind=\{n\.kind\}/);
  const menuSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/FeatureHistoryMenu.tsx'), 'utf8');
  assert.match(menuSrc, /canPromoteDirectNode\(doc, i\)/);

  const base = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [{ kind: 'box', id: 'b0', size: [32, 32, 16] }],
    outputs: { solid: { node: 0, side: 'solid' } },
    nextId: 1,
  } as unknown as import('@barocss/cad-model/doc').StudioDoc;
  const ribDoc = {
    ...base,
    nodes: [
      ...base.nodes,
      { kind: 'rib', id: 'rib1', parent: { node: 0, side: 'solid' }, min: [-10, -1, 15], max: [10, 1, 21] },
    ],
  } as unknown as import('@barocss/cad-model/doc').StudioDoc;
  const ribSummary = buildHistoryChipSummary(ribDoc, 1, ribDoc.nodes.length, 'ko');
  assert.ok(ribSummary.label.length > 0, 'Rib timeline chip must produce a non-empty localized label');

  // 2. Mirror timeline edit routes to dedicated Mirror Feature Editor with Plane, Plane at, Result (combined/separate/reflected) + 3D handle.
  const mirrorDoc = {
    ...base,
    nodes: [
      ...base.nodes,
      {
        kind: 'mirror',
        id: 'mir1',
        parent: { node: 0, side: 'solid' },
        plane: 'yz',
        made: { command: 'mirror', values: { plane: 'yz', at: 0 }, nodes: 1 },
      },
    ],
    outputs: { solid: { node: 1, side: 'solid' } },
  } as unknown as import('@barocss/cad-model/doc').StudioDoc;

  assert.equal(isMirrorHistoryNode(mirrorDoc, 1), true);
  const cmd = createMirrorHistoryEditCommand(mirrorDoc, 1);
  assert.ok(cmd, 'createMirrorHistoryEditCommand must return a dedicated Mirror editor command');
  const ctx = { doc: mirrorDoc, bodies: [], selection: { faces: [], edges: [], bodies: [] } } as unknown as import('@barocss/cad-model/app').Ctx;
  assert.equal(cmd.available(ctx).ok, true);
  const defaults = cmd.defaults!(ctx);
  assert.equal(defaults.plane, 'yz');
  assert.equal(defaults.at, 0);
  assert.equal(defaults.result, 'combined');

  const fields = cmd.fields!(ctx, defaults);
  const resultField = fields.find(f => f.key === 'result');
  assert.ok(resultField && resultField.kind === 'choice', 'Mirror editor must expose Result dropdown');
  const resultValues = resultField.options.map(o => o.value);
  assert.deepEqual(resultValues, ['combined', 'separate', 'reflected']);

  const handles = cmd.handles!(ctx, defaults);
  assert.equal(handles.length, 1, 'Mirror editor must expose 3D mirror plane gizmo handle');
  assert.equal(handles[0]?.key, 'at');

  // Switching Result -> separate duplicates the original body so BOTH original and reflected bodies stay live (#1839).
  const separateDoc = cmd.build!(ctx, { plane: 'xz', at: 5, result: 'separate' });
  const sepMirrorIdx = separateDoc.nodes.length - 1;
  const sepMirror = separateDoc.nodes[sepMirrorIdx];
  assert.equal(sepMirror?.kind, 'mirror');
  if (sepMirror?.kind === 'mirror') {
    assert.equal(sepMirror.keep, false);
    assert.equal(sepMirror.made?.values?.result, 'separate');
  }
  assert.equal(Object.keys(separateDoc.outputs).length, 2, 'Result=separate must output both original and reflected bodies');

  // Re-opening the separate Mirror node reads result === 'separate' and allows switching back to 'reflected' or 'combined'.
  const sepCmd = createMirrorHistoryEditCommand(separateDoc, sepMirrorIdx)!;
  const sepCtx = { ...ctx, doc: separateDoc };
  assert.equal(sepCmd.defaults!(sepCtx).result, 'separate');
  const combinedAgain = sepCmd.build!(sepCtx, { plane: 'yz', at: 0, result: 'combined' });
  const combMirror = combinedAgain.nodes[combinedAgain.nodes.length - 1];
  assert.equal(combMirror?.kind === 'mirror' ? combMirror.keep : 'wrong', undefined);
  assert.equal(Object.keys(combinedAgain.outputs).length, 1, 'Result=combined must collapse back to single merged output');

  // Verify openFeatureEditor routes mirror nodes to createMirrorHistoryEditCommand.
  const ctrlSrc = readSessionControllerSource();
  assert.match(ctrlSrc, /isMirrorHistoryNode\(docNow\.current, index\)/);
  assert.match(ctrlSrc, /createMirrorHistoryEditCommand\(docNow\.current, index\)/);
});

test('#1527 bottom timeline delegates right-click across all chips, opens upward near bottom, and localizes reorder & dependency tags', async () => {
  const { localizeHistoryReorderError } = await import('../src/state/useFeatureHistory');

  assert.match(
    localizeHistoryReorderError('It is built on the step before it: it cannot come first.', 'ko'),
    /이전 단계를 기반으로/,
  );
  assert.equal(
    localizeHistoryReorderError('It is built on the step before it: it cannot come first.', 'en'),
    'It is built on the step before it: it cannot come first.',
  );

  const barSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/FeatureHistoryBar.tsx'), 'utf8');
  assert.match(barSrc, /closest<HTMLButtonElement>\('button\[data-node-index\]'\)/);

  const ctxMenuSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/ContextMenu.tsx'), 'utf8');
  assert.match(ctxMenuSrc, /side=\{preferTop \? 'top' : 'bottom'\}/);

  const depSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/FeatureDependencyInspector.tsx'), 'utf8');
  assert.match(depSrc, /localizeDependencyRelation\(entry\.relation,\s*t\)/);
  assert.match(depSrc, /formatTreeFeatureLabel\(entry\.label,\s*locale\)/);
  assert.match(depSrc, /formatTreeFeatureLabel\(report\.target\.label,\s*locale\)/);
});

test('#1839 Mirror re-edit Separate bodies keeps BOTH original + mirrored live bodies, unifies 3-way Result labels, and localizes Edit Offset face', async () => {
  const { commands } = await import('@barocss/cad-model/app');
  const { evaluateDoc } = await import('@barocss/cad-model/engine');
  const { createMirrorHistoryEditCommand, MIRROR_RESULT_OPTIONS } = await import('../src/app/mirrorHistoryEditEnhance');
  const { t } = await import('../src/i18n/studioI18n');
  const { localizedCommandTooltipLabel } = await import('../src/ui/commandI18n');

  // 1. Unified 3-way Result labels match Create (`mirror` command) and Re-Edit (`MIRROR_RESULT_OPTIONS`).
  const baseMirror = commands.find(c => c.id === 'mirror')!;
  const baseFields = baseMirror.fields!(
    { doc: { schema: 3, parameters: {}, nodes: [], outputs: {} }, bodies: [], selection: { bodies: [], faces: [], edges: [], sketches: [] } } as unknown as import('@barocss/cad-model/app').Ctx,
    { plane: 'yz', at: 0 },
  );
  const baseResultField = baseFields.find(f => f.key === 'result');
  assert.ok(baseResultField && baseResultField.kind === 'choice');
  assert.deepEqual(
    baseResultField.options.map(o => ({ value: o.value, label: o.label })),
    MIRROR_RESULT_OPTIONS.map(o => ({ value: o.value, label: o.label })),
  );

  // 2. Real kernel evaluation: Box -> Mirror (combined, at=30) -> Re-edit Result to 'separate' -> MUST evaluate to 2 separate bodies (original + mirrored)!
  const doc: import('@barocss/cad-model/doc').StudioDoc = {
    schema: 3,
    parameters: {},
    nodes: [
      { id: 's1', kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 20] },
      { id: 'e1', kind: 'extrude', sketch: 0, height: 10 },
      { id: 't1', kind: 'translate', parent: { node: 1, side: 'solid' }, offset: [-30, 0, 0] },
      { id: 'm1', kind: 'mirror', parent: { node: 2, side: 'solid' }, plane: 'yz' },
      { id: 't2', kind: 'translate', parent: { node: 3, side: 'solid' }, offset: [30, 0, 0], made: { command: 'mirror', values: { plane: 'yz', at: 30 }, nodes: 3 } },
    ],
    outputs: { b4: { node: 4, side: 'solid' } },
  };
  const evBefore = evaluateDoc(doc, 0);
  assert.equal(evBefore.ok, true);
  if (evBefore.ok) assert.equal(evBefore.bodies.length, 1);

  const editCmd = createMirrorHistoryEditCommand(doc, 4)!;
  assert.ok(editCmd);
  const ctx = { doc, bodies: evBefore.ok ? evBefore.bodies : [], selection: { bodies: [], faces: [], edges: [], sketches: [] } } as unknown as import('@barocss/cad-model/app').Ctx;
  const separateDoc = editCmd.build!(ctx, { plane: 'yz', at: 30, result: 'separate' });
  const evSeparate = evaluateDoc(separateDoc, 0);
  assert.equal(evSeparate.ok, true, 'Separate-body mirror re-edit must evaluate cleanly');
  if (evSeparate.ok) {
    assert.equal(evSeparate.bodies.length, 2, 'Mirror re-edit Result=separate must keep BOTH original and mirrored bodies (2 bodies, never deleting original)');
  }

  // Switching separate -> combined collapses back cleanly to 1 body.
  const reEditSeparate = createMirrorHistoryEditCommand(separateDoc, separateDoc.nodes.length - 1)!;
  assert.ok(reEditSeparate, 'Separate-body mirror must still open Mirror editor on re-select');
  assert.equal(reEditSeparate.defaults!({ ...ctx, doc: separateDoc }).result, 'separate');
  const backToCombined = reEditSeparate.build!({ ...ctx, doc: separateDoc }, { plane: 'yz', at: 30, result: 'combined' });
  const evCombined = evaluateDoc(backToCombined, 0);
  assert.equal(evCombined.ok, true);
  if (evCombined.ok) assert.equal(evCombined.bodies.length, 1);

  // 3. Edit Offset face header localizes in KO while preserving EN label.
  const offsetEditCmd = { id: 'offset-face-edit', label: 'Edit Offset face' } as import('@barocss/cad-model/app').Command;
  assert.equal(localizedCommandTooltipLabel(offsetEditCmd, (k, v) => t('ko', k, v), 'ko'), '면 오프셋 편집');
  assert.equal(localizedCommandTooltipLabel(offsetEditCmd, (k, v) => t('en', k, v), 'en'), 'Edit Offset face');
});
