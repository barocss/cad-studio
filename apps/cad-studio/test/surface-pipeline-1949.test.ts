import assert from 'node:assert/strict';
import test from 'node:test';
import { starterDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { commands, editCommand, type Ctx } from '@barocss/cad-model/app';
import { resolveStudioCommand } from '../src/app/directFaceRevolve.ts';
import { classifyCommandPrereq } from '../src/app/commandPrereq.ts';
import { isZeroDeltaNeutralField } from '../src/app/commandZeroNeutral.ts';
import { DOMAIN_RIBBON_GROUPS } from '../src/app/designRibbonDomains.ts';
import { formatStudioBodyName, humanizeHudStepText } from '../src/app/humanizeEntityIds.ts';
import { isMultiTargetPickCommand } from '../src/app/commandFirstProfile.ts';
import { sanitizeRemovedHistoryBaseFeatureName } from '../src/state/useFeatureHistory.ts';
import { formatTreeFeatureLabel, translateNodeChoiceLabel, translateNoticeText } from '../src/i18n/fieldsRibbonI18n.ts';
import {
  withNetworkSurfaceEditHandles,
  withOffsetSurfaceEditHandles,
  withRuledSurfaceEditHandles,
  withSurfacePatchEditHandles,
  withTrimSurfaceEditCommand,
} from '../src/viewport/gizmos/historyEditGizmo.ts';
import { saveStudioLocale } from '../src/i18n/studioI18n.ts';

function findCommand(id: string) {
  const cmd = commands.find(c => c.id === id);
  assert.ok(cmd, `command ${id} must exist`);
  return cmd;
}

test('#1949 End-to-end Surface pipeline: Ruled -> Extend (linear default) -> Trim (auto-centered) -> Thicken -> watertight Solid', () => {
  let doc = starterDoc();
  let ev = evaluateDoc(doc, 0);
  assert.ok(ev.ok);

  const ruledCmd = findCommand('ruled-surface');
  const extendCmd = findCommand('extend-surface');
  const trimCmd = findCommand('trim-surface');
  const thickenCmd = findCommand('thicken');
  const sewCmd = findCommand('sew');

  // 1. Ruled prerequisite badge is Edge (not Surf), and Thicken/Sew hints are distinct
  const emptyCtx: Ctx = { doc, bodies: ev.bodies, selection: { faces: [], edges: [], bodies: [] } };
  const ruledAvailEmpty = ruledCmd.available(emptyCtx);
  assert.equal(ruledAvailEmpty.ok, false);
  assert.equal(classifyCommandPrereq(ruledAvailEmpty.reason).badge, 'Edge');
  assert.notEqual(thickenCmd.hint, sewCmd.hint);
  assert.match(thickenCmd.hint ?? '', /thickness|solid/i);
  assert.match(sewCmd.hint ?? '', /stitch|join/i);

  // 2. Create a Ruled surface off face 0 of the starter box
  const faceCtx: Ctx = { doc, bodies: ev.bodies, selection: { faces: [{ body: 0, face: 0 }], edges: [], bodies: [] } };
  assert.equal(ruledCmd.available(faceCtx).ok, true);
  doc = ruledCmd.build!(faceCtx, ruledCmd.defaults!(faceCtx));
  ev = evaluateDoc(doc, 1);
  assert.ok(ev.ok, `Ruled surface failed: ${ev.ok ? '' : ev.error}`);
  const sheetIdx = ev.bodies.findIndex(b => b.topology?.kind === 'sheet');
  assert.ok(sheetIdx >= 0, 'Ruled surface must produce an open sheet body');

  // 3. Selecting the open sheet body unlocks Extend, Trim, AND Thicken
  const sheetCtx: Ctx = { doc, bodies: ev.bodies, selection: { faces: [], edges: [], bodies: [sheetIdx] } };
  assert.equal(extendCmd.available(sheetCtx).ok, true, 'Extend must unlock on open sheet');
  assert.equal(trimCmd.available(sheetCtx).ok, true, 'Trim must unlock on open sheet');
  assert.equal(thickenCmd.available(sheetCtx).ok, true, 'Thicken must unlock on open sheet');

  // 4. Extend defaults to linear (G1) and succeeds along the open ruled boundary edge (v-max)
  const extendDefaults = extendCmd.defaults!(sheetCtx);
  assert.equal(extendDefaults.mode, 'linear');
  doc = extendCmd.build!(sheetCtx, { ...extendDefaults, side: 'v-max' });
  ev = evaluateDoc(doc, 2);
  assert.ok(ev.ok, `Extend surface failed: ${ev.ok ? '' : JSON.stringify(ev.error)}`);
  const extSheetIdx = ev.bodies.findIndex(b => b.topology?.kind === 'sheet');
  assert.ok(extSheetIdx >= 0);

  // 5. Trim auto-centers its default cut plane on the sheet and succeeds out-of-the-box
  const extCtx: Ctx = { doc, bodies: ev.bodies, selection: { faces: [], edges: [], bodies: [extSheetIdx] } };
  const trimDefaults = trimCmd.defaults!(extCtx);
  doc = trimCmd.build!(extCtx, trimDefaults);
  ev = evaluateDoc(doc, 3);
  assert.ok(ev.ok, `Trim surface with auto-centered defaults failed: ${ev.ok ? '' : ev.error}`);
  const trimmedSheetIdx = ev.bodies.findIndex(b => b.topology?.kind === 'sheet');
  assert.ok(trimmedSheetIdx >= 0, 'Trimmed result must remain a valid open sheet');

  // 6. Thicken turns the open sheet body into a watertight Solid with positive volume
  const trimCtx: Ctx = { doc, bodies: ev.bodies, selection: { faces: [], edges: [], bodies: [trimmedSheetIdx] } };
  assert.equal(thickenCmd.available(trimCtx).ok, true);
  doc = thickenCmd.build!(trimCtx, { ...thickenCmd.defaults!(trimCtx), t: 2 });
  ev = evaluateDoc(doc, 4);
  assert.ok(ev.ok, `Thicken sheet body failed: ${ev.ok ? '' : ev.error}`);
  assert.equal(ev.bodies.filter(b => b.topology?.kind === 'sheet').length, 0, 'Thicken must consume the open sheet body');
  assert.equal(ev.bodies.length, 2, 'Starter box + thickened solid body');
  const thickenedSolid = ev.bodies[1];
  assert.equal(thickenedSolid.topology?.kind, 'solid', 'Thickened sheet must be a closed solid');
  assert.ok((thickenedSolid.volume ?? 0) > 0, `Thickened solid must have positive volume, got ${thickenedSolid.volume}`);
});

test('Surface, direct-edit & multi-body regression batch: offset 0mm, network/ruled/patch/trim re-edit gizmos, blend ribbon & body name, transform-face multi-pick, remove-history root name', () => {
  // 1. Offset surface 0 mm copy-surface is NOT blocked as zero-delta neutral
  assert.equal(isZeroDeltaNeutralField('offset-surface', 'distance', { distance: 0 }), false);

  // 2. Transform-face supports multi-face accumulation without requiring Shift
  assert.equal(isMultiTargetPickCommand('transform-face'), true);

  // 3. Surface -> Patch dropdown includes blend-surface
  const patchGroup = DOMAIN_RIBBON_GROUPS.surface.flatMap(g => g.items).find(item => typeof item !== 'string' && item.id === 'surface-patch-split');
  assert.ok(patchGroup && typeof patchGroup !== 'string' && patchGroup.menuIds.includes('blend-surface'));

  // 4. Re-edit gizmos mount for network-surface, ruled-surface, surface-patch, offset-surface, and body-tool trim-surface
  const baseDoc = starterDoc();
  const baseEv = evaluateDoc(baseDoc, 0);
  assert.ok(baseEv.ok);
  const dummyBase = {
    id: 'edit',
    label: 'Edit',
    available: () => ({ ok: true as const }),
    defaults: () => ({ distance: 5, width: 40, depth: 30, centerHeight: 10, length: 12, bulge: 0, keep: 'positive' }),
    fields: () => [
      { key: 'distance', label: 'Distance', kind: 'mm' as const },
      { key: 'width', label: 'Width (U)', kind: 'mm' as const },
      { key: 'keep', label: 'Keep side', kind: 'choice' as const, options: [{ value: 'positive', label: 'Positive' }] },
    ],
  };
  const mockCtx = (nodes: typeof baseDoc.nodes): Ctx => ({
    doc: { ...baseDoc, nodes },
    bodies: baseEv.bodies,
    selection: { faces: [], edges: [], bodies: [] },
  });

  const netNodes = [{ kind: 'network-surface', id: 'n1', width: 40, depth: 30, centerHeight: 10 } as never];
  assert.equal(withNetworkSurfaceEditHandles(dummyBase, 0, netNodes).handles?.(mockCtx(netNodes), { width: 40, depth: 30, centerHeight: 10 }).length, 3);

  const ruledNodes = [{ kind: 'ruled-surface', id: 'n1', parent: { node: 0, side: 'solid' }, length: 12 } as never];
  assert.equal(withRuledSurfaceEditHandles(dummyBase, 0, ruledNodes).handles?.(mockCtx(ruledNodes), { length: 12 }).length, 1);

  const patchNodes = [{ kind: 'surface-patch', id: 'n1', bulge: 0 } as never];
  assert.equal(withSurfacePatchEditHandles(dummyBase, 0, patchNodes).handles?.(mockCtx(patchNodes), { bulge: 0 })[0]?.key, 'bulge');

  const offNodes = [{ kind: 'offset-surface', id: 'n1', parent: { node: 0, side: 'solid' }, distance: 5 } as never];
  const offWrapped = withOffsetSurfaceEditHandles(dummyBase, 0, offNodes);
  assert.ok((offWrapped.steps?.(mockCtx(offNodes), { distance: 5 }).length ?? 0) >= 1);

  const trimBodyNodes = [
    ...baseDoc.nodes,
    { kind: 'trim-surface', id: 'n_trim', parent: { node: 1, side: 'solid' }, tool: { kind: 'body', target: { node: 1, side: 'solid' } }, keep: 'positive' } as never,
  ];
  const trimWrapped = withTrimSurfaceEditCommand(dummyBase, trimBodyNodes.length - 1, trimBodyNodes);
  const trimFields = trimWrapped.fields?.(mockCtx(trimBodyNodes), { toolMode: 'body' }) ?? [];
  assert.ok(trimFields.some(f => f.key === 'toolMode'));
  assert.equal(trimWrapped.handles?.(mockCtx(trimBodyNodes), { toolMode: 'body' }).length, 1);

  // 5. Remove History preserves primary root body label (Box) instead of small boolean tool (Cylinder)
  const prevUnionDoc = {
    ...baseDoc,
    nodes: [
      { kind: 'sketch', id: 'n0', profile: 'rectangle', min: [0, 0], max: [80, 60] },
      { kind: 'extrude', id: 'n1', sketch: 0, height: 30, made: { command: 'box', values: { w: 80, d: 60, h: 30 } } },
      { kind: 'sketch', id: 'n2', profile: 'circle', center: [40, 30], radius: 10 },
      { kind: 'extrude', id: 'n3', sketch: 2, height: 12, made: { command: 'cylinder', values: { r: 10, h: 12 } } },
      { kind: 'union', id: 'n4', left: { node: 1, side: 'solid' }, right: { node: 3, side: 'solid' } },
    ],
    outputs: { b0: { node: 4, side: 'solid' } },
  } as unknown as typeof baseDoc;
  const collapsedDoc = {
    ...baseDoc,
    nodes: [{ kind: 'base-feature', id: 'n5', name: 'Cylinder Ø20×12', brep: {}, units: 'mm' }],
    outputs: { b0: { node: 0, side: 'solid' } },
  } as unknown as typeof baseDoc;
  const sanitized = sanitizeRemovedHistoryBaseFeatureName(prevUnionDoc, collapsedDoc, {
    key: 'b0',
    ref: { node: 4, side: 'solid' },
    mesh: { bounds: { min: [0, 0, 0], max: [80, 60, 42] } },
  } as never);
  assert.equal((sanitized.nodes[0] as { name?: string }).name, 'Box 80×60×30');

  // 6. Humanize underscore edge IDs, blend-surface body naming, and KO surface/direction strings
  assert.equal(humanizeHudStepText('Missing edge n10_e4'), 'Missing edge Edge 5');
  saveStudioLocale('ko');
  try {
    const blendDoc = {
      ...baseDoc,
      nodes: [{ kind: 'blend-surface', id: 'n1', a: { node: 0, side: 'sheet' }, b: { node: 0, side: 'sheet' }, continuity: 'g2' }],
    } as unknown as typeof baseDoc;
    assert.equal(formatStudioBodyName(blendDoc, { key: 'b0', ref: { node: 0, side: 'sheet' }, topology: { kind: 'sheet' } } as never), '곡면 블렌드 1');
    assert.equal(translateNodeChoiceLabel('ko', 'Normal'), '법선 방향');
    assert.equal(formatTreeFeatureLabel('Edit Trim surface', 'ko'), '곡면 트림 편집');
    assert.match(translateNoticeText('ko', 'Blend surface: Bulge A must be between 0.05 and 4.'), /곡면 블렌드: 볼록도 A/);
    assert.match(translateNoticeText('ko', 'Surface patch: bulge must be a finite number in [-2, 2].'), /곡면 패치: 볼록도/);
  } finally {
    saveStudioLocale('en');
  }

  // 7. Ruled surface accepts a single open 2D sketch curve directly via Studio wrapper (#1731)
  const openSketchDoc = {
    ...baseDoc,
    nodes: [
      { kind: 'sketch', id: 'n_open', profile: 'polygon', points: [[0, 0], [30, 0], [30, 20]], closed: false, plane: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] } },
    ],
    outputs: {},
  } as unknown as typeof baseDoc;
  const wrappedRuled = resolveStudioCommand(commands.find(c => c.id === 'ruled-surface')!);
  const openCtx: Ctx = { doc: openSketchDoc, bodies: [], selection: { faces: [], edges: [], bodies: [], sketches: [0] } };
  assert.equal(wrappedRuled.available(openCtx).ok, true);
  const builtRuledFromSketch = wrappedRuled.build!(openCtx, { ...wrappedRuled.defaults!(openCtx), length: 15 });
  assert.equal(builtRuledFromSketch.nodes.at(-1)?.kind, 'surface-extrude');

  // 8. Network surface re-edit produces a distinct immutable doc snapshot preserving downstream union (#1731)
  const chainNodes = [
    { kind: 'network-surface', id: 'n0', width: 40, depth: 30, uCrown: 12, vCrown: 8, centerHeight: 10, twist: 15, mode: 'smooth', flip: false },
    { kind: 'thicken', id: 'n1', parent: { node: 0, side: 'sheet' }, thickness: 3, side: 'one' },
    { kind: 'sketch', id: 'n2', profile: 'rectangle', min: [0, 0], max: [20, 20] },
    { kind: 'extrude', id: 'n3', sketch: 2, height: 10 },
    { kind: 'union', id: 'n4', left: { node: 1, side: 'solid' }, right: { node: 3, side: 'solid' } },
  ] as unknown as typeof baseDoc.nodes;
  const chainDoc = { ...baseDoc, nodes: chainNodes };
  const nsEdit = editCommand(0, chainNodes, chainDoc)!;
  const nsWrapped = withNetworkSurfaceEditHandles(nsEdit, 0, chainNodes);
  const nsCtx: Ctx = { doc: chainDoc, bodies: [], selection: { faces: [], edges: [], bodies: [] } };
  const editedDoc = nsWrapped.build!(nsCtx, { ...nsWrapped.defaults!(nsCtx), width: 60 });
  assert.notEqual(editedDoc, chainDoc);
  assert.equal((editedDoc.nodes[0] as { width?: number }).width, 60);
  assert.equal((chainDoc.nodes[0] as { width?: number }).width, 40);
  assert.equal(editedDoc.nodes[4]?.kind, 'union');
});
