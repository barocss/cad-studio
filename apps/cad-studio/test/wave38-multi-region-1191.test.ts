import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import {
  editFields,
  extrudeCommand,
  revolveCommand,
  type Ctx,
  type Selection,
} from '@barocss/cad-model/app';
import { emptyDoc, withNode, type SketchNode, type StudioDoc } from '@barocss/cad-model/doc';
import { partBreps } from '@barocss/cad-model/engine';
import {
  isMultiRegionCommand,
  resolveActiveProfilePick,
  restoreMultiRegionSelectionForNode,
  toggleProfileRegionSelection,
} from '../src/app/commandFirstProfile';
import type { Active } from '../src/app/commandState';
import { freeSketchProfile } from '../src/app/freeSketchProfile';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { findMissingI18nKeys, t as translate } from '../src/i18n/studioI18n';
import { createValueStore } from '../src/state/valueStore';
import { Hud, resolveHudMultiRegionCount } from '../src/ui/Hud';

const rectLoop = (x0: number, y0: number, x1: number, y1: number) => [
  { kind: 'line' as const, start: [x0, y0] as [number, number] },
  { kind: 'line' as const, start: [x1, y0] as [number, number] },
  { kind: 'line' as const, start: [x1, y1] as [number, number] },
  { kind: 'line' as const, start: [x0, y1] as [number, number] },
];

function makeMultiRegionSketchDoc(): StudioDoc {
  const sketch: SketchNode = {
    kind: 'sketch',
    id: 'sk0',
    profile: 'rectangle',
    min: [10, 0],
    max: [20, 10],
    regions: [
      rectLoop(30, 0, 40, 10),
      rectLoop(50, 0, 60, 10),
    ],
  };
  return withNode(emptyDoc(), sketch);
}

function makeCtx(doc: StudioDoc, selection: Selection): Ctx {
  return {
    doc,
    bodies: [],
    selection,
    direct: [],
    preview: false,
  };
}

test('Wave 38 (#1191): toggleProfileRegionSelection accumulates, sorts, dedupes, toggles off, and switches sketches cleanly', () => {
  const empty: Selection = { faces: [], edges: [], bodies: [] };

  // Plain click selects single region
  const s1 = toggleProfileRegionSelection(empty, 0, 2, false);
  assert.deepEqual(s1.sketches, [0]);
  assert.deepEqual(s1.profileRegions, { sketch: 0, indices: [2] });

  // Accumulate (Shift+Click in idle or plain click in active Extrude/Revolve) sorts & dedupes
  const s2 = toggleProfileRegionSelection(s1, 0, 0, true);
  assert.deepEqual(s2.profileRegions, { sketch: 0, indices: [0, 2] });

  const s3 = toggleProfileRegionSelection(s2, 0, 1, true);
  assert.deepEqual(s3.profileRegions, { sketch: 0, indices: [0, 1, 2] });

  // Clicking an already-selected region toggles it off
  const s4 = toggleProfileRegionSelection(s3, 0, 1, true);
  assert.deepEqual(s4.profileRegions, { sketch: 0, indices: [0, 2] });

  // Clicking a region on a different sketch switches cleanly
  const sOther = toggleProfileRegionSelection(s4, 1, 0, true);
  assert.deepEqual(sOther.sketches, [1]);
  assert.deepEqual(sOther.profileRegions, { sketch: 1, indices: [0] });

  // Toggling off the last remaining region returns empty selection (idle deselect)
  const sCleared = toggleProfileRegionSelection(sOther, 1, 0, true);
  assert.equal(sCleared.sketches, undefined);
  assert.equal(sCleared.profileRegions, undefined);

  // Plain click (accumulate=false) replaces previous multi-region selection
  const sReplaced = toggleProfileRegionSelection(s4, 0, 1, false);
  assert.deepEqual(sReplaced.profileRegions, { sketch: 0, indices: [1] });
});

test('Wave 38 (#1191): active Extrude & Revolve HUDs accumulate regions without Shift and preserve edited params', () => {
  assert.equal(isMultiRegionCommand('extrude'), true);
  assert.equal(isMultiRegionCommand('revolve'), true);
  assert.equal(isMultiRegionCommand('loft'), false);

  const doc = makeMultiRegionSketchDoc();
  const initialSel: Selection = {
    faces: [],
    edges: [],
    bodies: [],
    sketches: [0],
    profileRegions: { sketch: 0, indices: [0] },
  };
  const ctx0 = makeCtx(doc, initialSel);
  const extrudeActive: Active = {
    cmd: extrudeCommand,
    ctx: ctx0,
    values: { ...extrudeCommand.defaults!(ctx0), h: 25, draft: 5 },
    preview: 'ok',
  };

  // Plain click on region 2 while Extrude is active accumulates [0, 2] and updates values.region to '0,2'
  const resAdd = resolveActiveProfilePick(extrudeActive, prev => toggleProfileRegionSelection(prev, 0, 2, true));
  assert.equal(resAdd.kind, 'retarget');
  assert.deepEqual(resAdd.selection.profileRegions, { sketch: 0, indices: [0, 2] });
  assert.equal(resAdd.active.values.region, '0,2');
  assert.equal(resAdd.active.values.h, 25);
  assert.equal(resAdd.active.values.draft, 5);
  assert.equal(resAdd.active.preview, 'busy');

  // Clicking region 0 toggles it off -> leaves [2]
  const resRemove = resolveActiveProfilePick(resAdd.active, prev => toggleProfileRegionSelection(prev, 0, 0, true));
  assert.equal(resRemove.kind, 'retarget');
  assert.deepEqual(resRemove.selection.profileRegions, { sketch: 0, indices: [2] });
  assert.equal(resRemove.active.values.region, '2');

  // Clicking last remaining region 2 is rejected so active Extrude keeps 1 minimum
  const resReject = resolveActiveProfilePick(resRemove.active, prev => toggleProfileRegionSelection(prev, 0, 2, true));
  assert.equal(resReject.kind, 'reject');

  // Active Revolve accumulates regions and preserves angle & axis
  const revolveActive: Active = {
    cmd: revolveCommand,
    ctx: ctx0,
    values: { ...revolveCommand.defaults!(ctx0), deg: 180, axis: 'y' },
    preview: 'ok',
  };
  const revAdd = resolveActiveProfilePick(revolveActive, prev => toggleProfileRegionSelection(prev, 0, 2, true));
  assert.equal(revAdd.kind, 'retarget');
  assert.deepEqual(revAdd.selection.profileRegions, { sketch: 0, indices: [0, 2] });
  assert.equal(revAdd.active.values.region, '0,2');
  assert.equal(revAdd.active.values.deg, 180);
  assert.equal(revAdd.active.values.axis, 'y');
});

test('Wave 38 (#1191): SDK v0.5.73 multi-region Extrude & Revolve build atomically, evaluate cleanly, and preserve regions on History re-edit', () => {
  const baseDoc = makeMultiRegionSketchDoc();
  const multiSel: Selection = {
    faces: [],
    edges: [],
    bodies: [],
    sketches: [0],
    profileRegions: { sketch: 0, indices: [0, 2] },
  };

  // 1. 2-region Extrude
  const extCtx = makeCtx(baseDoc, multiSel);
  assert.equal(extrudeCommand.available(extCtx).ok, true);
  const extDefaults = extrudeCommand.defaults!(extCtx);
  assert.equal(extDefaults.region, '0,2');
  const extDoc = extrudeCommand.build(extCtx, { ...extDefaults, h: 15 });
  assert.equal(extDoc.nodes.length, baseDoc.nodes.length + 1, 'multi-region Extrude must be 1 atomic node for single-step Undo');
  const extNode = extDoc.nodes[1];
  assert.equal(extNode.kind, 'extrude');
  assert.deepEqual(extNode.regions, [0, 2]);
  const extBreps = partBreps(extDoc);
  assert.equal(extBreps.length, 1, 'atomic multi-region Extrude emits 1 feature output');
  assert.equal(extBreps[0].brep.bodies.length, 2, '2-region Extrude evaluates to 2 disjoint solid bodies');

  // History re-edit restores profileRegions and preserves node.regions after editing height
  const restoredExtSel = restoreMultiRegionSelectionForNode(extNode, 0);
  assert.deepEqual(restoredExtSel?.profileRegions, { sketch: 0, indices: [0, 2] });
  const extEditFields = editFields(extDoc.nodes, 1, extDoc.parameters);
  const hField = extEditFields.find(f => f.key === 'h' && f.kind === 'number');
  assert.ok(hField && hField.kind === 'number');
  const editedExtNodes = hField.set(extDoc.nodes, 22);
  const editedExtNode = editedExtNodes[1];
  assert.equal(editedExtNode.kind, 'extrude');
  assert.deepEqual(editedExtNode.regions, [0, 2], 'History re-edit must preserve all selected regions');
  assert.equal(editedExtNode.height, 22);

  // 2. 2-region Revolve
  const revCtx = makeCtx(baseDoc, multiSel);
  assert.equal(revolveCommand.available(revCtx).ok, true);
  const revDefaults = revolveCommand.defaults!(revCtx);
  assert.equal(revDefaults.region, '0,2');
  const revDoc = revolveCommand.build(revCtx, { ...revDefaults, axis: 'y', deg: 180 });
  assert.equal(revDoc.nodes.length, baseDoc.nodes.length + 1, 'multi-region Revolve must be 1 atomic node for single-step Undo');
  const revNode = revDoc.nodes[1];
  assert.equal(revNode.kind, 'revolve');
  assert.deepEqual(revNode.regions, [0, 2]);
  const revBreps = partBreps(revDoc);
  assert.equal(revBreps.length, 1, 'atomic multi-region Revolve emits 1 feature output');
  assert.equal(revBreps[0].brep.bodies.length, 2, '2-region Revolve evaluates to 2 disjoint solid bodies');

  // History re-edit restores profileRegions and preserves node.regions after editing angle
  const restoredRevSel = restoreMultiRegionSelectionForNode(revNode, 0);
  assert.deepEqual(restoredRevSel?.profileRegions, { sketch: 0, indices: [0, 2] });
  const revEditFields = editFields(revDoc.nodes, 1, revDoc.parameters);
  const degField = revEditFields.find(f => f.key === 'deg' && f.kind === 'number');
  assert.ok(degField && degField.kind === 'number');
  const editedRevNodes = degField.set(revDoc.nodes, 270);
  const editedRevNode = editedRevNodes[1];
  assert.equal(editedRevNode.kind, 'revolve');
  assert.deepEqual(editedRevNode.regions, [0, 2], 'History re-edit must preserve all selected regions on Revolve');
  assert.equal(editedRevNode.angle, 270);
});

test('Wave 38 (#1191): freeSketchProfile enables region picking on multi-region sketches and Viewport highlights all pickedRegions', () => {
  const doc = makeMultiRegionSketchDoc();
  const profile = freeSketchProfile(doc, 0, doc.parameters);
  assert.equal(profile.outerCount, 3);
  assert.equal(profile.canPickRegion, true);
  assert.equal(profile.rings.length, 3);

  const viewportSrc = readFileSync(resolve(import.meta.dirname, '../src/viewport/view/viewportModelOverlays.tsx'), 'utf8');
  assert.match(viewportSrc, /pickedRegionSet\s*=\s*p\.pickedRegions\?\.length/);
  assert.match(viewportSrc, /data-picked-regions=\{p\.pickedRegions\?\.join\(','\)\}/);
  assert.match(viewportSrc, /data-region-selected=\{pickedRegionSet\?\.has\(k\)\s*\?\s*'true'\s*:\s*undefined\}/);
});

test('Wave 38 (#1191): Hud renders data-hud-multi-region-count badge with 100% EN/KO i18n parity', () => {
  const parity = findMissingI18nKeys();
  assert.equal(parity.ok, true, 'EN and KO i18n keys must remain in strict parity');
  assert.deepEqual(parity.missingInTarget, []);
  assert.deepEqual(parity.extraInTarget, []);
  assert.deepEqual(parity.emptyInTarget, []);
  assert.equal(translate('en', 'hud.multiRegionSelected', { count: 2 }), '2 regions selected');
  assert.equal(translate('ko', 'hud.multiRegionSelected', { count: 2 }), '2개 영역 선택됨');

  const doc = makeMultiRegionSketchDoc();
  const multiSel: Selection = {
    faces: [],
    edges: [],
    bodies: [],
    sketches: [0],
    profileRegions: { sketch: 0, indices: [0, 2] },
  };
  const ctx = makeCtx(doc, multiSel);
  const active: Active = {
    cmd: extrudeCommand,
    ctx,
    values: { ...extrudeCommand.defaults!(ctx), h: 12 },
    preview: 'ok',
  };
  assert.equal(resolveHudMultiRegionCount(active), 2);

  const store = createValueStore<Active | null>(active);
  const noop = () => {};
  const htmlEn = renderToStaticMarkup(
    React.createElement(
      StudioLocaleProvider,
      { initialLocale: 'en' },
      React.createElement(Hud, {
        store,
        onChange: noop,
        onApply: noop,
        onCancel: noop,
        onBoxPreset: () => false,
        onHoleOptions: () => false,
      }),
    ),
  );
  assert.match(htmlEn, /data-hud-multi-region-count="2"/);
  assert.match(htmlEn, /2 regions selected/);

  const htmlKo = renderToStaticMarkup(
    React.createElement(
      StudioLocaleProvider,
      { initialLocale: 'ko' },
      React.createElement(Hud, {
        store,
        onChange: noop,
        onApply: noop,
        onCancel: noop,
        onBoxPreset: () => false,
        onHoleOptions: () => false,
      }),
    ),
  );
  assert.match(htmlKo, /data-hud-multi-region-count="2"/);
  assert.match(htmlKo, /2개 영역 선택됨/);

  // Single region must NOT render the multi-region badge
  const singleCtx = makeCtx(doc, {
    faces: [],
    edges: [],
    bodies: [],
    sketches: [0],
    profileRegions: { sketch: 0, indices: [0] },
  });
  const singleActive: Active = {
    cmd: extrudeCommand,
    ctx: singleCtx,
    values: { ...extrudeCommand.defaults!(singleCtx), h: 12 },
    preview: 'ok',
  };
  assert.equal(resolveHudMultiRegionCount(singleActive), 0);
  const singleHtml = renderToStaticMarkup(
    React.createElement(
      StudioLocaleProvider,
      { initialLocale: 'en' },
      React.createElement(Hud, {
        store: createValueStore<Active | null>(singleActive),
        onChange: noop,
        onApply: noop,
        onCancel: noop,
        onBoxPreset: () => false,
        onHoleOptions: () => false,
      }),
    ),
  );
  assert.doesNotMatch(singleHtml, /data-hud-multi-region-count/);
});
