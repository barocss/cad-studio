import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, withNode, type PartInstance, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import type { JointTree } from '@barocss/cad-model/robot';
import {
  addDocumentContactPair,
  setDocumentContactAllComponents,
  toggleDocumentContactSets,
} from '../src/app/v0524DocumentStates';
import {
  resolveInstanceDragContactScope,
  resolveInstanceMoveWithContactSets,
} from '../src/assembly/contactSetsDrag';
import { formatContactStopBadge } from '../src/viewport/gizmoContactStop';
import { contactStopMarks } from '../src/viewport/ContactStopMarks';
import {
  applyJointLimitToDoc,
  clampJointPoseToSettings,
  jointLimitDraftFromJoint,
  validateJointLimitDraft,
} from '../src/assembly/jointLimitEditor';
import { JointsPanel } from '../src/ui/JointsPanel';
import {
  addDocumentTab,
  createDefaultDocumentTabs,
  deleteDocumentTab,
  duplicateDocumentTab,
} from '../src/app/documentTabs';
import {
  createDocumentTabDocStore,
  ROOT_DOC_SLOT_ID,
} from '../src/app/documentTabDocs';

function makeBoxBody(minX: number, minY: number, w: number, d: number, h: number, keySuffix: string): BodyResult {
  let doc = emptyDoc();
  const s = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [minX, minY], max: [minX + w, minY + d] });
  doc = withNode(s, { kind: 'extrude', sketch: s.nodes.length - 1, height: h });
  const evaluated = evaluateDoc(doc, 1);
  if (!evaluated.ok || !evaluated.bodies.length) {
    throw new Error('Failed to evaluate synthetic box body');
  }
  return { ...evaluated.bodies[0], key: `body:${keySuffix}` };
}

function makeInstance(id: string, name: string, x: number): PartInstance {
  return {
    id,
    name,
    part: emptyDoc(),
    position: [x, 0, 0],
    rotation: [0, 0, 0],
  };
}

test('#748 Contact Sets selected-pairs stops designated pair and passes cleanly through non-designated instances', () => {
  // Layout along +X: Block A [0..20], Block C [35..45] (unpaired, closer!), Block B [50..60] (paired!)
  const bodyA = makeBoxBody(0, 0, 20, 20, 20, 'instA');
  const bodyC = makeBoxBody(35, -5, 10, 30, 30, 'instC');
  const bodyB = makeBoxBody(50, -5, 10, 30, 30, 'instB');

  const instanceBodies = new Map<string, { key: string; bodies: readonly BodyResult[] }>([
    ['instA', { key: 'kA', bodies: [bodyA] }],
    ['instB', { key: 'kB', bodies: [bodyB] }],
    ['instC', { key: 'kC', bodies: [bodyC] }],
  ]);

  let doc: StudioDoc = {
    ...emptyDoc(),
    instances: [
      makeInstance('instA', 'Block A', 0),
      makeInstance('instB', 'Block B', 50),
      makeInstance('instC', 'Block C', 35),
    ],
  };

  // Enable document Contact Sets in Selected Pairs mode and pair ONLY (instA, instB)
  doc = toggleDocumentContactSets(doc, true, { allComponents: false, clearanceMm: 0 }).doc;
  const paired = addDocumentContactPair(doc, 'instA', 'instB');
  assert.equal(paired.ok, true);
  doc = paired.doc;

  // Dragging Block A by +40 mm passes right through unpaired Block C (x=35) and stops at Block B (x=50 -> delta=30)
  const pairMove = resolveInstanceMoveWithContactSets({
    doc,
    movingInstanceId: 'instA',
    movingBodies: [bodyA],
    baseBodies: [],
    instanceBodies,
    startOffset: [0, 0, 0],
    targetOffset: [40, 0, 0],
    toolbarSettings: { enabled: false, clearanceMm: 0 },
  });
  assert.equal(pairMove.scope.active, true);
  assert.equal(pairMove.scope.source, 'contact-sets');
  assert.equal(pairMove.scope.mode, 'selected-pairs');
  assert.deepEqual([...pairMove.scope.allowedInstanceIds], ['instB']);
  assert.ok(Math.abs(pairMove.result.move[0] - 30) < 1e-3, `expected stop at x=30 against Block B, got ${pairMove.result.move[0]}`);
  assert.ok(pairMove.result.feedback !== null);
  assert.equal(pairMove.result.feedback.movingInstanceName, 'Block A');
  assert.equal(pairMove.result.feedback.hitInstanceName, 'Block B');
  assert.equal(pairMove.result.feedback.contactSetMode, 'selected-pairs');
  assert.equal(formatContactStopBadge(pairMove.result.feedback), '0.00 mm Contact · Block A ↔ Block B');

  // Verify ContactStopMarks carries pair & mode metadata in SVG overlay
  const marksHtml = renderToStaticMarkup(
    React.createElement(
      'svg',
      null,
      contactStopMarks(
        pairMove.result.feedback,
        { size: 20, project: ([x, y]) => [x + 100, y + 100] } as Parameters<typeof contactStopMarks>[1],
        800,
        600,
      ),
    ),
  );
  assert.match(marksHtml, /data-contact-pair="Block A:Block B"/);
  assert.match(marksHtml, /data-contact-set-mode="selected-pairs"/);

  // Dragging unpaired Block C passes freely (no obstacle in scope)
  const unpairedMove = resolveInstanceMoveWithContactSets({
    doc,
    movingInstanceId: 'instC',
    movingBodies: [bodyC],
    baseBodies: [],
    instanceBodies,
    startOffset: [0, 0, 0],
    targetOffset: [20, 0, 0],
    toolbarSettings: { enabled: false, clearanceMm: 0 },
  });
  assert.equal(unpairedMove.scope.active, false);
  assert.deepEqual(unpairedMove.result.move, [20, 0, 0]);
  assert.equal(unpairedMove.result.feedback, null);

  // Switching to All Components mode with 2 mm clearance stops Block A at Block C (gap 15 - 2 = 13 mm)
  doc = setDocumentContactAllComponents(doc, true).doc;
  doc = toggleDocumentContactSets(doc, true, { allComponents: true, clearanceMm: 2 }).doc;
  const allMove = resolveInstanceMoveWithContactSets({
    doc,
    movingInstanceId: 'instA',
    movingBodies: [bodyA],
    baseBodies: [],
    instanceBodies,
    startOffset: [0, 0, 0],
    targetOffset: [40, 0, 0],
    toolbarSettings: { enabled: false, clearanceMm: 0 },
  });
  assert.equal(allMove.scope.mode, 'all');
  assert.ok(Math.abs(allMove.result.move[0] - 13) < 1e-2, `expected stop at x=13 against Block C, got ${allMove.result.move[0]}`);
  assert.ok(allMove.result.feedback !== null);
  assert.equal(formatContactStopBadge(allMove.result.feedback), '2.00 mm Contact · Block A ↔ Block C');

  // Disabling doc.contactSets falls back to toolbar Contact Stop settings
  doc = toggleDocumentContactSets(doc, false).doc;
  const toolbarFallback = resolveInstanceDragContactScope({
    doc,
    movingInstanceId: 'instA',
    baseBodies: [],
    instanceBodies,
    toolbarSettings: { enabled: true, clearanceMm: 1 },
  });
  assert.equal(toolbarFallback.active, true);
  assert.equal(toolbarFallback.source, 'toolbar');
  assert.equal(toolbarFallback.clearanceMm, 1);
});

test('#747 jointLimitEditor validates user units, mutates doc.robot.joints cleanly, and clamps active poses', () => {
  const DEG = 180 / Math.PI;
  const revoluteJoint = {
    key: 'base~link1',
    type: 'revolute' as const,
    limit: { lower: -90 / DEG, upper: 90 / DEG, velocity: 120 / DEG, effort: 5 }, // solver: rad, rad/s, N·m
  };

  // Draft converts solver limits cleanly to user units (deg, deg/s, N·mm)
  const draft = jointLimitDraftFromJoint(revoluteJoint);
  assert.deepEqual(draft, { lower: '-90', upper: '90', velocity: '120', effort: '5000' });

  // Validation rejects malformed / inverted / non-positive values
  assert.deepEqual(
    validateJointLimitDraft('revolute', { lower: '-45', upper: '', velocity: '', effort: '' }),
    { ok: false, code: 'pair_required', field: 'upper' },
  );
  assert.deepEqual(
    validateJointLimitDraft('revolute', { lower: '45', upper: '45', velocity: '', effort: '' }),
    { ok: false, code: 'lower_gte_upper', field: 'upper' },
  );
  assert.deepEqual(
    validateJointLimitDraft('revolute', { lower: '-45', upper: '45', velocity: '0', effort: '' }),
    { ok: false, code: 'velocity_non_positive', field: 'velocity' },
  );
  assert.deepEqual(
    validateJointLimitDraft('prismatic', { lower: '-10', upper: '10', velocity: '50', effort: '-5' }),
    { ok: false, code: 'effort_non_positive', field: 'effort' },
  );

  // Valid revolute draft produces canonical user-unit settings and applies immutably to doc.robot.joints
  const valid = validateJointLimitDraft('revolute', { lower: '-45', upper: '45', velocity: '60', effort: '2500' });
  assert.equal(valid.ok, true);
  if (!valid.ok) assert.fail('Expected valid draft');
  assert.deepEqual(valid.settings, { lower: -45, upper: 45, velocity: 60, effort: 2500 });

  const baseDoc = emptyDoc();
  const updatedDoc = applyJointLimitToDoc(baseDoc, 'base~link1', valid.settings);
  assert.equal(baseDoc.robot, undefined);
  assert.deepEqual(updatedDoc.robot?.joints?.['base~link1'], { lower: -45, upper: 45, velocity: 60, effort: 2500 });

  // Immediate pose clamping pulls 75 deg down to 45 deg (in radians) and leaves 30 deg unchanged
  const clampedHigh = clampJointPoseToSettings('revolute', 75 / DEG, valid.settings);
  assert.ok(Math.abs(clampedHigh * DEG - 45) < 1e-9);
  const clampedLow = clampJointPoseToSettings('revolute', -80 / DEG, valid.settings);
  assert.ok(Math.abs(clampedLow * DEG - (-45)) < 1e-9);
  const untouched = clampJointPoseToSettings('revolute', 30 / DEG, valid.settings);
  assert.ok(Math.abs(untouched * DEG - 30) < 1e-9);

  // Clearing limits removes the joint entry cleanly
  const emptyValid = validateJointLimitDraft('revolute', { lower: '', upper: '', velocity: '', effort: '' });
  assert.deepEqual(emptyValid, { ok: true, settings: null });
  const clearedDoc = applyJointLimitToDoc(updatedDoc, 'base~link1', null);
  assert.equal(clearedDoc.robot?.joints, undefined);

  // JointsPanel renders Limits toggle for movable joints and omits it for fixed joints
  const tree: JointTree = {
    version: 1,
    base: 'base',
    links: [
      { id: 'base', part: 'base', name: 'Base' },
      { id: 'link1', part: 'link1', name: 'Link 1' },
      { id: 'link2', part: 'link2', name: 'Link 2' },
    ],
    joints: [
      {
        key: 'base~link1',
        type: 'revolute',
        parent: 'base',
        child: 'link1',
        origin: [0, 0, 0],
        axis: [0, 0, 1],
        limit: { lower: -45 / DEG, upper: 45 / DEG, velocity: 60 / DEG, effort: 2.5 },
        mates: ['m1'],
      },
      {
        key: 'link1~link2',
        type: 'fixed',
        parent: 'link1',
        child: 'link2',
        origin: [0, 0, 20],
        axis: [0, 0, 1],
        mates: ['m2'],
      },
    ],
    loops: [],
    couplings: [],
    problems: [],
    notes: [],
  };
  const html = renderToStaticMarkup(
    React.createElement(JointsPanel, {
      tree,
      instances: [makeInstance('link1', 'Link 1', 0), makeInstance('link2', 'Link 2', 20)],
      onBase: () => {},
      values: { 'base~link1': 0 },
      onValue: () => {},
      onHome: () => {},
      playing: null,
      onPlay: () => {},
      gears: [],
      onEditLimit: () => true,
    }),
  );
  assert.match(html, /data-joint-limit-toggle="base~link1"/);
  assert.doesNotMatch(html, /data-joint-limit-toggle="link1~link2"/);
});

test('#747 documentTabDocs keeps independent StudioDocs for Assembly 1 vs Assembly 2 and clones duplicates cleanly', () => {
  let tabs = createDefaultDocumentTabs('2026-12-16T00:00:00.000Z');
  const store = createDocumentTabDocStore(tabs);

  const part1 = tabs.tabs.find(t => t.id === 'tab-part-1')!;
  const asm1 = tabs.tabs.find(t => t.id === 'tab-assembly-1')!;
  const asm1Doc: StudioDoc = {
    ...emptyDoc(),
    instances: [makeInstance('arm-link-1', 'Arm Link 1', 10)],
  };

  // Default Part Studio 1 <-> Assembly 1 share root slot seamlessly without wiping the opened file
  const rootSwitch = store.switchToTab(asm1, asm1Doc);
  assert.equal(rootSwitch.changed, false);
  assert.equal(store.activeSlotId, ROOT_DOC_SLOT_ID);

  // Adding Assembly 2 creates an isolated empty StudioDoc and preserves Assembly 1 in root
  tabs = addDocumentTab(tabs, 'assembly', 'Assembly 2', '2026-12-16T00:01:00.000Z');
  const asm2 = tabs.tabs.find(t => t.id === tabs.activeTabId)!;
  const addRes = store.addTab(asm2, asm1Doc, emptyDoc());
  assert.equal(addRes.changed, true);
  assert.equal(addRes.activeSlotId, asm2.id);
  assert.equal(addRes.nextDoc?.instances?.length ?? 0, 0);

  // Mutating Assembly 2 does not contaminate Assembly 1
  const asm2Edited: StudioDoc = {
    ...addRes.nextDoc!,
    instances: [makeInstance('bracket-1', 'Bracket 1', 42), makeInstance('pin-1', 'Pin 1', 84)],
  };

  // Switching back to Assembly 1 restores arm-link-1 intact
  const backToAsm1 = store.switchToTab(asm1, asm2Edited);
  assert.equal(backToAsm1.changed, true);
  assert.equal(backToAsm1.activeSlotId, ROOT_DOC_SLOT_ID);
  assert.deepEqual(backToAsm1.nextDoc?.instances?.map(i => i.id), ['arm-link-1']);

  // Switching back to Assembly 2 restores bracket-1 & pin-1 intact
  const backToAsm2 = store.switchToTab(asm2, backToAsm1.nextDoc!);
  assert.equal(backToAsm2.changed, true);
  assert.deepEqual(backToAsm2.nextDoc?.instances?.map(i => i.id), ['bracket-1', 'pin-1']);

  // Duplicating Assembly 2 creates an independent deep clone
  tabs = duplicateDocumentTab(tabs, asm2.id, '2026-12-16T00:02:00.000Z');
  const asm2Copy = tabs.tabs.find(t => t.id === tabs.activeTabId)!;
  const dupRes = store.duplicateTab(asm2, asm2Copy, backToAsm2.nextDoc!);
  assert.equal(dupRes.changed, true);
  assert.notEqual(dupRes.nextDoc, backToAsm2.nextDoc);
  assert.deepEqual(dupRes.nextDoc?.instances?.map(i => i.id), ['bracket-1', 'pin-1']);
  dupRes.nextDoc!.instances![0].name = 'Mutated Copy Bracket';
  assert.equal(store.getDocForTab(asm2, dupRes.nextDoc!).instances?.[0].name, 'Bracket 1');

  // Deleting the active duplicate falls back cleanly to Assembly 2
  const nextAfterDelete = deleteDocumentTab(tabs, asm2Copy.id);
  const delRes = store.deleteTab(asm2Copy, nextAfterDelete, dupRes.nextDoc!);
  assert.equal(delRes.changed, true);
  assert.equal(delRes.activeSlotId, asm2.id);
  assert.equal(delRes.nextDoc?.instances?.[0].name, 'Bracket 1');

  // Deleting tab-part-1 while tab-assembly-1 still exists keeps root slot intact
  const nextWithoutPart1 = deleteDocumentTab(nextAfterDelete, part1.id);
  const delPart1 = store.deleteTab(part1, nextWithoutPart1, delRes.nextDoc!);
  assert.equal(delPart1.changed, false);
  assert.deepEqual(store.getDocForTab(asm1, delRes.nextDoc!).instances?.map(i => i.id), ['arm-link-1']);
});

test('Wave 3 EN/KO i18n keys exist and remain synchronized', () => {
  const en = JSON.parse(readFileSync(resolve(process.cwd(), 'src/i18n/locales/en.json'), 'utf8')) as Record<string, string>;
  const ko = JSON.parse(readFileSync(resolve(process.cwd(), 'src/i18n/locales/ko.json'), 'utf8')) as Record<string, string>;
  const requiredKeys = [
    'v0524.contactSets.selectedPairsHint',
    'jointsPanel.editLimits',
    'jointsPanel.closeLimits',
    'jointsPanel.limitMin',
    'jointsPanel.limitMax',
    'jointsPanel.limitVelocity',
    'jointsPanel.limitEffort',
    'jointsPanel.saveLimits',
    'jointsPanel.clearLimits',
    'jointsPanel.limitError.notFinite',
    'jointsPanel.limitError.pairRequired',
    'jointsPanel.limitError.lowerGteUpper',
    'jointsPanel.limitError.velocityPositive',
    'jointsPanel.limitError.effortPositive',
  ];
  for (const key of requiredKeys) {
    assert.ok(en[key] && en[key].trim().length > 0, `Missing EN key: ${key}`);
    assert.ok(ko[key] && ko[key].trim().length > 0, `Missing KO key: ${key}`);
  }
});
