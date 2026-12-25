import { enMessages, koMessages } from '../src/i18n/locales/index.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import type { FaceTable, Mate, Problem } from '@barocss/cad-model/assembly';
import type { PartInstance, StudioDoc } from '@barocss/cad-model/doc';
import {
  canFlipMateForRecovery,
  computeInstanceDofBadge,
  computeMateDraftPreviewTransforms,
  defaultPartForMateStep,
  evaluateMatePrerequisites,
  filterCompatibleFaceEntries,
  formatFaceOptionLabels,
  localizeJointProblemMessage,
  mateKindAcceptsOriginPlane,
} from '../src/assembly/mateUx';
import {
  DIRECT_INSTANCE_DRAG_DEADZONE_PX,
  projectDirectInstanceDrag,
  resolveDirectInstanceDragTarget,
} from '../src/assembly/directInstanceDrag';
import { convertBodiesToInstances, extractBodyDoc } from '../src/assembly/convertBodiesToInstances';
import { faceLabel, MatePanel } from '../src/ui/MatePanel';
import { InstanceHostRow } from '../src/ui/OutlinerInstances';

const emptyDoc = (): StudioDoc => ({
  format: 'barocss-cad-model',
  schema: 3,
  units: 'mm',
  nodes: [],
  parameters: {},
  outputs: {},
});

const inst = (id: string, name: string, grounded?: true): PartInstance => ({
  id,
  name,
  doc: emptyDoc(),
  position: [0, 0, 0],
  rotation: [0, 0, 0],
  ...(grounded ? { grounded: true as const } : {}),
});

test('ASM-07: formatFaceOptionLabels hides raw topology IDs by default and disambiguates duplicates', () => {
  const table: FaceTable = {
    'n1.top': { kind: 'plane', point: [0, 0, 10], normal: [0, 0, 1] },
    'n1.side0': { kind: 'cylinder', point: [0, 0, 0], axis: [0, 0, 1], radius: 20, outer: true },
    'n2.side3': { kind: 'cylinder', point: [30, 0, 0], axis: [0, 0, 1], radius: 20, outer: true },
  };
  const entries = Object.keys(table);
  const human = formatFaceOptionLabels(entries, table, faceLabel, false);
  assert.deepEqual(human, [
    { id: 'n1.top', label: 'Top face' },
    { id: 'n1.side0', label: 'Round face Ø40 #1' },
    { id: 'n2.side3', label: 'Round face Ø40 #2' },
  ]);
  assert.ok(human.every(o => !o.label.includes('n1.side0') && !o.label.includes('n2.side3')));

  const withTech = formatFaceOptionLabels(entries, table, faceLabel, true);
  assert.equal(withTech[1]?.label, 'Round face Ø40 #1 · n1.side0');
  assert.equal(withTech[2]?.label, 'Round face Ø40 #2 · n2.side3');
});

test('ASM-07: evaluateMatePrerequisites returns causal diagnostics for gear, rack-pinion, and slot', () => {
  const flatOnly: FaceTable = { 'n1.top': { kind: 'plane', point: [0, 0, 0], normal: [0, 0, 1] } };
  const cylTable: FaceTable = {
    'n1.bore': { kind: 'cylinder', point: [0, 0, 0], axis: [0, 0, 1], radius: 10, outer: false },
  };
  const slotTable: FaceTable = {
    'n1.slot0': {
      kind: 'slot',
      slotKind: 'straight',
      length: 40,
      width: 8,
      start: [0, 0, 0],
      end: [40, 0, 0],
      normal: [0, 0, 1],
    } as any,
  };

  const parts = [inst('p1', 'Gear A'), inst('p2', 'Gear B')];

  // Basic mate returns null
  assert.equal(evaluateMatePrerequisites('coincident', () => flatOnly, parts, []), null);

  // Gear with only 1 cylindrical part -> missing
  const gearMissing = evaluateMatePrerequisites('gear', p => (p === 'p1' ? cylTable : flatOnly), parts, []);
  assert.equal(gearMissing?.severity, 'missing');
  assert.equal(gearMissing?.checks[0]?.met, false);

  // Gear with 2 cylindrical parts but no rotary support mate -> warn
  const gearWarn = evaluateMatePrerequisites('gear', p => (p === 'p1' || p === 'p2' ? cylTable : flatOnly), parts, []);
  assert.equal(gearWarn?.severity, 'warn');
  assert.equal(gearWarn?.checks[0]?.met, true);
  assert.equal(gearWarn?.checks[1]?.met, false);

  // Gear with 2 cylindrical parts + 1 concentric support mate -> ready
  const supportMate: Mate = { id: 'm1', kind: 'concentric', a: { part: 'base', face: 'c' }, b: { part: 'p1', face: 'n1.bore' } };
  const gearReady = evaluateMatePrerequisites('gear', p => (p === 'p1' || p === 'p2' ? cylTable : flatOnly), parts, [supportMate]);
  assert.equal(gearReady?.severity, 'ready');

  // Slot without any slot face -> missing
  const slotMissing = evaluateMatePrerequisites('slot', () => cylTable, parts, []);
  assert.equal(slotMissing?.severity, 'missing');
  assert.equal(slotMissing?.checks[0]?.met, false);

  // Slot with slot face + cylindrical pin -> ready
  const slotReady = evaluateMatePrerequisites('slot', p => (p === 'p1' ? slotTable : cylTable), parts, []);
  assert.equal(slotReady?.severity, 'ready');
  assert.equal(slotReady?.checks[0]?.met, true);
  assert.equal(slotReady?.checks[1]?.met, true);

  // Rack-pinion without cylinder -> missing; with cylinder + plane -> ready
  const rpMissing = evaluateMatePrerequisites('rack-pinion', () => flatOnly, parts, []);
  assert.equal(rpMissing?.severity, 'missing');
  const rpReady = evaluateMatePrerequisites('rack-pinion', p => (p === 'p1' ? cylTable : flatOnly), parts, []);
  assert.equal(rpReady?.severity, 'ready');
});

test('ASM-07: computeInstanceDofBadge produces (f), (0), (-N), and (!)', () => {
  const g = inst('g', 'Base', true);
  const pFull = inst('pFull', 'Bracket');
  const pUnder = inst('pUnder', 'Link');
  const pFree = inst('pFree', 'Bolt');
  const pConf = inst('pConf', 'ConflictPart');
  const mates: Mate[] = [
    { id: 'm1', kind: 'fastened', a: { part: 'g', face: 'f0' }, b: { part: 'pFull', face: 'f0' } },
    { id: 'm2', kind: 'concentric', a: { part: 'g', face: 'f1' }, b: { part: 'pUnder', face: 'f1' } },
    { id: 'm3', kind: 'coincident', a: { part: 'g', face: 'f2' }, b: { part: 'pConf', face: 'f2' } },
  ];
  const freedom = {
    pFull: { slides: 0, turns: 0 },
    pUnder: { slides: 1, turns: 1 },
  };
  const problems: Problem[] = [{ mate: 'm3', reason: 'Over-constrained' }];

  assert.equal(computeInstanceDofBadge(g, freedom, problems, mates).code, '(f)');
  assert.equal(computeInstanceDofBadge(pFull, freedom, problems, mates).code, '(0)');
  assert.equal(computeInstanceDofBadge(pUnder, freedom, problems, mates).code, '(-2)');
  assert.equal(computeInstanceDofBadge(pFree, freedom, problems, mates).code, '(-6)');
  assert.equal(computeInstanceDofBadge(pConf, freedom, problems, mates).code, '(!)');
  assert.equal(canFlipMateForRecovery('coincident'), true);
  assert.equal(canFlipMateForRecovery('lock'), false);
});

test('#722: convertBodiesToInstances extracts each body cleanly without duplicating prior solids', () => {
  const multiBaseDoc: StudioDoc = {
    ...emptyDoc(),
    nodes: [
      { kind: 'base-feature', id: 'n0', name: 'base_link', brep: 'stub0', units: 'mm' } as any,
      { kind: 'base-feature', id: 'n1', name: 'link1', brep: 'stub1', units: 'mm' } as any,
      { kind: 'base-feature', id: 'n2', name: 'link2', brep: 'stub2', units: 'mm' } as any,
    ],
  };
  const bodies = [
    { key: '0', ref: { node: 0 } },
    { key: '1', ref: { node: 1 } },
    { key: '2', ref: { node: 2 } },
  ] as any[];

  const converted = convertBodiesToInstances(multiBaseDoc, bodies);
  assert.equal(converted.length, 3);
  assert.equal(converted[0]?.name, 'base_link');
  assert.equal(converted[0]?.grounded, true);
  assert.equal(converted[0]?.doc.nodes.length, 1);
  assert.equal(converted[1]?.name, 'link1');
  assert.equal(converted[1]?.grounded, undefined);
  assert.equal(converted[1]?.doc.nodes.length, 1);
  assert.equal((converted[1]?.doc.nodes[0] as any)?.name, 'link1');
  assert.equal(converted[2]?.name, 'link2');
  assert.equal(converted[2]?.doc.nodes.length, 1);
  assert.equal((converted[2]?.doc.nodes[0] as any)?.name, 'link2');

  // Parametric multi-body doc: body 1 depends on sketch 0 -> extrude 1; body 2 depends on sketch 2 -> extrude 3
  const paramDoc: StudioDoc = {
    ...emptyDoc(),
    nodes: [
      { kind: 'sketch', plane: 'xy', shapes: [] } as any,
      { kind: 'extrude', sketch: 0, distance: 10 } as any,
      { kind: 'sketch', plane: 'xy', shapes: [] } as any,
      { kind: 'extrude', sketch: 2, distance: 20 } as any,
    ],
  };
  const part2 = extractBodyDoc(paramDoc, 3);
  assert.equal(part2.nodes.length, 2);
  assert.equal((part2.nodes[1] as any)?.sketch, 0);
});

test('ASM-07: MatePanel renders Step 2 moving-part label, clean face labels, prereq card, and 1-click conflict actions', () => {
  const p1 = inst('p1', 'Housing', true);
  const p2 = inst('p2', 'Shaft');
  const table: FaceTable = {
    'n1.side0': { kind: 'cylinder', point: [0, 0, 0], axis: [0, 0, 1], radius: 10, outer: true },
    'n1.top': { kind: 'plane', point: [0, 0, 10], normal: [0, 0, 1] },
  };
  assert.equal(defaultPartForMateStep([p1, p2], 2, 'p1'), 'p2');

  // Step 2 draft with Gear mate -> shows Moving part label, clean geometry labels (no `· n1.side0`), prereq banner
  const draftHtml = renderToStaticMarkup(
    createElement(MatePanel, {
      assembly: {
        mates: [],
        problems: [],
        freedom: {},
        selected: null,
        draft: {
          kind: 'gear',
          picks: [{ ref: { part: 'p1', face: 'n1.side0' } }],
          flip: false,
          distance: 0,
          angle: 90,
        },
        tableFor: () => table,
        start: () => {},
        cancel: () => {},
        setDraft: () => {},
        pickFace: () => {},
        select: () => {},
        edit: () => null,
        remove: () => {},
        lock: () => null,
        ground: () => null,
      } as any,
      instances: [p1, p2],
      onRefused: () => {},
    }),
  );
  assert.match(draftHtml, /Moving part \(moves\)/);
  assert.doesNotMatch(draftHtml, /Reference of/);
  assert.match(draftHtml, /value="n1\.side0"[^>]*>Round face Ø20<\/option>/);
  assert.doesNotMatch(draftHtml, /· n1\.side0/);
  assert.match(draftHtml, /data-mate-prereq-guide="gear"/);
  assert.match(draftHtml, /data-mate-show-tech-ids="true"/);

  // Conflict state -> shows 1-click inspect, flip, unfix, delete actions
  const conflictMate: Mate = { id: 'm1', kind: 'coincident', a: { part: 'p1', face: 'n1.top' }, b: { part: 'p2', face: 'n1.top' } };
  const conflictHtml = renderToStaticMarkup(
    createElement(MatePanel, {
      assembly: {
        mates: [conflictMate],
        problems: [{ mate: 'm1', reason: 'Cannot satisfy both mates' }],
        freedom: {},
        selected: null,
        draft: null,
        tableFor: () => table,
        start: () => {},
        cancel: () => {},
        setDraft: () => {},
        pickFace: () => {},
        select: () => {},
        edit: () => null,
        remove: () => {},
        lock: () => null,
        ground: () => null,
      } as any,
      instances: [p1, p2],
      onRefused: () => {},
    }),
  );
  assert.match(conflictHtml, /data-mate-conflict-actions/);
  assert.match(conflictHtml, /data-conflict-action="inspect"/);
  assert.match(conflictHtml, /data-conflict-action="flip"/);
  assert.match(conflictHtml, /data-conflict-action="unfix"/);
  assert.match(conflictHtml, /data-conflict-action="delete"/);
});

test('ASM-07: InstanceHostRow renders DOF badge pills and EN/KO i18n keys stay in sync', () => {
  const rowHtml = renderToStaticMarkup(
    createElement(InstanceHostRow, {
      inst: inst('p2', 'Link 2'),
      selected: false,
      isOpen: false,
      dofBadge: { code: '(-2)', kind: 'under', dof: 2, slides: 1, turns: 1 },
      onToggle: () => {},
      onPick: () => {},
    }),
  );
  assert.match(rowHtml, /data-instance-dof="\(-2\)"/);
  assert.match(rowHtml, /data-instance-dof-kind="under"/);

  const en = enMessages as Record<string, string>;
  const ko = koMessages as Record<string, string>;
  const pr2Keys = Object.keys(en).filter(k => k.startsWith('mate.') || k.startsWith('tree.dof.'));
  assert.ok(pr2Keys.length >= 60, `expected >= 60 PR2 i18n keys, got ${pr2Keys.length}`);
  for (const key of pr2Keys) {
    assert.ok(key in ko && ko[key].trim().length > 0, `missing KO translation for ${key}`);
  }
});

test('ASM-08 (#1625): Parallel/Perpendicular mate kinds, live flip preview transforms, Concentric creation axis dropdown, and direct body DOF drag', () => {
  assert.equal(mateKindAcceptsOriginPlane('parallel'), true);
  assert.equal(mateKindAcceptsOriginPlane('perpendicular'), true);
  const faceTable: FaceTable = {
    'n1.top': { kind: 'plane', origin: [0, 0, 10], normal: [0, 0, 1] },
    'n1.hole0': { kind: 'cylinder', origin: [0, 0, 0], axis: [0, 0, 1], radius: 4, outer: false },
  };
  assert.deepEqual(filterCompatibleFaceEntries(['n1.top', 'n1.hole0'], faceTable, 'parallel').entries, ['n1.top', 'n1.hole0']);
  assert.deepEqual(filterCompatibleFaceEntries(['n1.top', 'n1.hole0'], faceTable, 'perpendicular').entries, ['n1.top', 'n1.hole0']);

  const baseInst = inst('p2', 'Moving');
  const flippedInst: PartInstance = { ...baseInst, position: [0, 0, 20], rotation: [180, 0, 0] };
  const previewMap = computeMateDraftPreviewTransforms([baseInst], [flippedInst]);
  assert.ok(previewMap && previewMap.has('p2'));
  assert.equal(computeMateDraftPreviewTransforms([baseInst], [baseInst]), null);

  const concentricDraftHtml = renderToStaticMarkup(
    createElement(MatePanel, {
      assembly: {
        mates: [],
        problems: [],
        freedom: {},
        selected: null,
        draft: { kind: 'concentric', distance: 10, angle: 90, flip: false, axisAlign: 'reversed', picks: [] },
        tableFor: () => faceTable,
        start: () => {},
        cancel: () => {},
        setDraft: () => {},
        pickFace: () => {},
        select: () => {},
        edit: () => null,
        remove: () => {},
        lock: () => null,
        ground: () => null,
      } as any,
      instances: [inst('p1', 'Base', true), baseInst],
      onRefused: () => {},
    }),
  );
  assert.match(concentricDraftHtml, /value="parallel"/);
  assert.match(concentricDraftHtml, /value="perpendicular"/);
  assert.match(concentricDraftHtml, /data-mate-draft-axes="true"/);

  const localizedMultiDof = localizeJointProblemMessage(
    { code: 'NOT_A_JOINT', message: 'part has more than one degree of freedom', parts: ['p2'] },
    id => (id === 'p2' ? 'Link 2' : id),
    (key, vars) => `${key}:${vars?.part ?? ''}`,
  );
  assert.equal(localizedMultiDof, 'jointsPanel.problem.notSingleDof:Link 2');

  assert.equal(resolveDirectInstanceDragTarget(inst('p1', 'Fixed', true), [0, 0, 0], undefined, undefined), null);
  const freeTarget = resolveDirectInstanceDragTarget(baseInst, [0, 0, 0], undefined, undefined);
  assert.ok(freeTarget && freeTarget.moveAxes.length === 3);
  const basis = { right: [1, 0, 0] as [number, number, number], up: [0, 1, 0] as [number, number, number], forward: [0, 0, -1] as [number, number, number], mmPerPx: 0.5 };
  assert.equal(projectDirectInstanceDrag(freeTarget!, DIRECT_INSTANCE_DRAG_DEADZONE_PX - 1, 0, basis), null);
  const freeDrag = projectDirectInstanceDrag(freeTarget!, 20, -10, basis);
  assert.ok(freeDrag && freeDrag.kind === 'move');
  assert.ok(Math.abs(freeDrag.delta[0] - 10) < 1e-6 && Math.abs(freeDrag.delta[1] - 5) < 1e-6);
});
