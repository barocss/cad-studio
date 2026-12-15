import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import {
  cosmeticThreadOverlays,
  threadsOf,
} from '@barocss/cad-model/app';
import {
  createCommandStack,
  currentDoc,
  emptyDoc,
  redo as redoStack,
  starterDoc,
  undo as undoStack,
  withNode,
  type ModelNode,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import {
  evaluateDoc,
} from '@barocss/cad-model/engine';
import {
  bendAllowance,
  bendDeduction,
} from '@barocss/cad-sheet';
import {
  applyInlineParamToFeatureWithStack,
  applyInlineParamToSketchWithStack,
} from '../src/app/inlineDimensionHelper';
import { InstanceInspector, worldToInstanceLocal } from '../src/ui/InstanceInspector';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { STUDIO_LOCALE_STORAGE_KEY, type StudioLocale } from '../src/i18n/studioI18n';
import {
  applyCotsCollisionOverride,
  applyCotsPhysicalOverride,
  CotsPhysicalOverrideControls,
  resetCotsCollisionOverride,
  resetCotsPhysicalOverride,
} from '../src/ui/CotsPhysicalOverrideControls';
import {
  applyFaceThreadPreset,
  applyHoleThreadPreset,
  applySheetUnfoldMethod,
  setFaceThreadMode,
  TierAKernelControls,
} from '../src/ui/TierAKernelControls';

function withLocale<T>(locale: StudioLocale, fn: () => T): T {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const store = new Map<string, string>([[STUDIO_LOCALE_STORAGE_KEY, locale]]);
  (globalThis as Record<string, unknown>).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    },
  };
  try {
    return fn();
  } finally {
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
  }
}

describe('v0.5.23 Core Kernel Studio UI wiring (Step B)', () => {
  it('1. Cosmetic vs Modeled Thread + Standard ISO/UNC Preset + 3D Overlay (#3858)', () => {
    const shaftBase = withNode(
      withNode(emptyDoc(), { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 5 }),
      { kind: 'extrude', sketch: 0, height: 20 },
    );
    const evBase = evaluateDoc(shaftBase);
    assert.equal(evBase.ok, true);
    if (!evBase.ok) throw new Error('shaftBase failed');
    const cylFace = evBase.bodies[0].mesh.faces.find(f => f.kind !== 'plane')?.name;
    assert.ok(cylFace, 'Expected cylindrical shaft face');

    const baseThread: Extract<ModelNode, { kind: 'face-thread' }> = {
      kind: 'face-thread',
      parent: { node: 1, side: 'solid' },
      face: cylFace,
      mode: 'modeled',
      pitch: 1.5,
      diameter: 10,
      length: 12,
    };

    const cosmeticThread = setFaceThreadMode(applyFaceThreadPreset(baseThread, 'M10x1.5'), 'cosmetic');
    assert.equal(cosmeticThread.mode, 'cosmetic');
    assert.equal(cosmeticThread.designation, 'M10x1.5');
    assert.equal(cosmeticThread.diameter, 10);
    assert.equal(cosmeticThread.pitch, 1.5);

    const cosmeticDoc = withNode(shaftBase, cosmeticThread);
    const evCos = evaluateDoc(cosmeticDoc);
    assert.equal(evCos.ok, true);
    if (!evCos.ok) throw new Error('cosmetic face-thread failed');
    const own = threadsOf(cosmeticDoc.nodes, {}, evCos.bodies[0].cosmeticThreads);
    const overlays = cosmeticThreadOverlays(own, evCos.bodies[0].mesh);
    assert.ok(overlays.length >= 1, 'cosmeticThreadOverlays must emit 3D viewport ring overlays');
    assert.ok(overlays[0].lineSegments.length >= 12, 'cosmetic thread ring must include 3D line segments');

    // Hole Standard Thread Preset resizes tap drill radius cleanly
    const doc0 = starterDoc();
    const holeIdx = doc0.nodes.findIndex(n => n.kind === 'hole');
    const origHole = doc0.nodes[holeIdx] as Extract<ModelNode, { kind: 'hole' }>;
    const tappedM8 = applyHoleThreadPreset(origHole, 'M8x1.25');
    assert.equal(tappedM8.thread, 'M8x1.25');
    assert.equal(tappedM8.radius, 3.4); // M8x1.25 tap drill = 6.8 mm -> R = 3.4 mm
    const clearedHole = applyHoleThreadPreset(tappedM8, null);
    assert.equal(clearedHole.thread, undefined);

    const ftKoHtml = withLocale('ko', () =>
      renderToStaticMarkup(
        createElement(
          StudioLocaleProvider,
          null,
          createElement(TierAKernelControls, { node: cosmeticThread, parameters: {}, onPatch: () => {} }),
        ),
      ),
    );
    assert.ok(ftKoHtml.includes('나사산 표현'));
    assert.ok(ftKoHtml.includes('코스메틱'));
    assert.ok(ftKoHtml.includes('모델링'));
    assert.ok(ftKoHtml.includes('표준 규격 프리셋'));
    assert.ok(ftKoHtml.includes('M10x1.5'));
    assert.ok(ftKoHtml.includes('1/4-20 UNC'));
  });

  it('2. Inline Parameter Definition `name = expr` in Feature & Sketch with 1-step Undo/Redo (#3889)', () => {
    const base = withNode(
      withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [30, 20] }),
      { kind: 'extrude', sketch: 0, height: 10 },
    );
    const stack0 = createCommandStack(base);

    // Feature field: `h = 25 mm` creates parameter `h = 25`, binds extrude height, 1 Undo reverts both!
    const featStep = applyInlineParamToFeatureWithStack(stack0, { feature: 1, field: 'h' }, 'h = 25 mm');
    assert.equal(featStep.result.ok, true);
    assert.equal(currentDoc(featStep.stack).parameters.h, 25);
    const extNode = currentDoc(featStep.stack).nodes[1] as Extract<ModelNode, { kind: 'extrude' }>;
    assert.deepEqual(extNode.height, { parameter: 'h' });

    // Sketch dimension: `w = 40` creates parameter `w = 40`, binds rectangle width, 1 Undo reverts both!
    const sketchStep = applyInlineParamToSketchWithStack(featStep.stack, { sketch: 0, dimKey: 'w' }, 'w = 40');
    assert.equal(sketchStep.result.ok, true);
    assert.equal(currentDoc(sketchStep.stack).parameters.w, 40);

    // Single Undo reverses sketch `w = 40` completely
    const undone1 = undoStack(sketchStep.stack);
    assert.equal('w' in currentDoc(undone1).parameters, false);
    assert.equal(currentDoc(undone1).parameters.h, 25);

    // Second Undo reverses feature `h = 25 mm` completely
    const undone2 = undoStack(undone1);
    assert.equal('h' in currentDoc(undone2).parameters, false);
    assert.equal((currentDoc(undone2).nodes[1] as Extract<ModelNode, { kind: 'extrude' }>).height, 10);

    // Redo restores `h = 25` cleanly
    const redone = redoStack(undone2);
    assert.equal(currentDoc(redone).parameters.h, 25);
    assert.deepEqual((currentDoc(redone).nodes[1] as Extract<ModelNode, { kind: 'extrude' }>).height, { parameter: 'h' });
  });

  it('3. COTS Physical Override & Collision Proxy on Body & Instance (#3877)', () => {
    const doc0 = starterDoc();
    const ev0 = evaluateDoc(doc0);
    assert.equal(ev0.ok, true);
    if (!ev0.ok) throw new Error('starterDoc failed');
    const bodyKey = ev0.bodies[0].key;

    // Body physical override
    const physRes = applyCotsPhysicalOverride(doc0, { kind: 'body', bodyKey }, {
      massKg: 1.25,
      centerOfMassLocal: [10, 20, 5],
      provenance: 'vendor_datasheet',
      sourceNote: 'NEMA23 Datasheet Rev.B',
    });
    assert.equal(physRes.ok, true);
    if (!physRes.ok) throw new Error(physRes.error);
    assert.equal(physRes.doc.bodies?.[bodyKey]?.physicalOverride?.massKg, 1.25);
    assert.equal(physRes.doc.bodies?.[bodyKey]?.physicalOverride?.provenance, 'vendor_datasheet');

    // Invalid mass rejected cleanly
    const badPhys = applyCotsPhysicalOverride(doc0, { kind: 'body', bodyKey }, {
      massKg: -2,
      provenance: 'measured',
    });
    assert.equal(badPhys.ok, false);

    // Body collision proxy (decoupled from physical override!)
    const colRes = applyCotsCollisionOverride(physRes.doc, { kind: 'body', bodyKey }, {
      enabled: true,
      mode: 'box',
      marginMm: 2,
    });
    assert.equal(colRes.ok, true);
    if (!colRes.ok) throw new Error(colRes.error);
    assert.equal(colRes.doc.bodies?.[bodyKey]?.collisionOverride?.mode, 'box');
    assert.equal(colRes.doc.bodies?.[bodyKey]?.collisionOverride?.marginMm, 2);
    assert.equal(colRes.doc.bodies?.[bodyKey]?.physicalOverride?.massKg, 1.25, 'Collision override must never alter physical override');

    // Resetting collision keeps physical override; resetting physical clears it
    const resetCol = resetCotsCollisionOverride(colRes.doc, { kind: 'body', bodyKey });
    assert.equal(resetCol.bodies?.[bodyKey]?.collisionOverride, undefined);
    assert.equal(resetCol.bodies?.[bodyKey]?.physicalOverride?.massKg, 1.25);
    const resetPhys = resetCotsPhysicalOverride(resetCol, { kind: 'body', bodyKey });
    assert.equal(resetPhys.bodies?.[bodyKey]?.physicalOverride, undefined);

    // Instance target round-trip
    const asmDoc: StudioDoc = {
      ...emptyDoc(),
      instances: [{ id: 'motor_1', name: 'NEMA23', doc: starterDoc(), position: [0, 0, 0], rotation: [0, 0, 0] }],
    };
    const instPhys = applyCotsPhysicalOverride(asmDoc, { kind: 'instance', instanceId: 'motor_1' }, {
      massKg: 0.68,
      provenance: 'measured',
    });
    assert.ok(instPhys.ok);
    if (instPhys.ok) {
      assert.equal(instPhys.doc.instances?.[0].physicalOverride?.massKg, 0.68);
    }

    // #369: worldToInstanceLocal converts world-placed instance centroid back into local part frame (centerOfMassLocal)
    assert.deepEqual(
      worldToInstanceLocal([110, 30, 10], [60, 0, 0], [0, 0, 0]),
      [50, 30, 10],
      'Translated instance centroid must map back to local part frame',
    );
    assert.deepEqual(
      worldToInstanceLocal([10, 70, 30], [10, 20, 30], [0, 0, 90]),
      [50, 0, 0],
      'Z-rotated + translated instance centroid must invert Rz(90)',
    );
    assert.deepEqual(
      worldToInstanceLocal([10, 20, 40], [10, 20, 30], [90, 0, 90]),
      [0, 10, 0],
      'Compound Rz(90)·Rx(90) placement must invert cleanly',
    );

    const cotsKoHtml = withLocale('ko', () =>
      renderToStaticMarkup(
        createElement(
          StudioLocaleProvider,
          null,
          createElement(CotsPhysicalOverrideControls, {
            doc: colRes.doc,
            target: { kind: 'body', bodyKey },
            defaultExpanded: true,
            onCommitDoc: () => {},
          }),
        ),
      ),
    );
    assert.ok(cotsKoHtml.includes('COTS 물성 · 충돌 프록시'));
    assert.ok(cotsKoHtml.includes('제조사 데이터시트'));
    assert.ok(cotsKoHtml.includes('충돌 프록시'));
    assert.ok(cotsKoHtml.includes('바운딩 박스'));
    assert.equal(cotsKoHtml.includes('<details'), false, 'COTS controls must not consume raw <details> budget');
  });

  it('4. Sheet Metal Unfold Method: K-Factor | Bend Deduction | Bend Allowance (#3868)', () => {
    const sheetBase: Extract<ModelNode, { kind: 'sheet-base' }> = {
      kind: 'sheet-base',
      sketch: 0,
      thickness: 2,
      bendRadius: 2,
      kFactor: 0.4,
    };

    // Press-brake 90° Bend Deduction = 3.6 mm -> solves exact equivalent K-factor
    const bdRes = applySheetUnfoldMethod(sheetBase, { unfoldMethod: 'deduction', value: 3.6 });
    assert.equal(bdRes.ok, true);
    if (!bdRes.ok) throw new Error(bdRes.error);
    assert.ok(bdRes.node.kFactor !== undefined && bdRes.node.kFactor > 0.3 && bdRes.node.kFactor < 0.5);

    // Press-brake 90° Bend Allowance = 4.4 mm -> solves exact equivalent K-factor
    const baRes = applySheetUnfoldMethod(sheetBase, { unfoldMethod: 'allowance', value: 4.4 });
    assert.equal(baRes.ok, true);
    if (!baRes.ok) throw new Error(baRes.error);
    assert.ok(baRes.node.kFactor !== undefined && baRes.node.kFactor > 0.35 && baRes.node.kFactor < 0.45);

    // Out-of-range Bend Deduction cleanly refused without throwing
    const badBd = applySheetUnfoldMethod(sheetBase, { unfoldMethod: 'deduction', value: 25 });
    assert.equal(badBd.ok, false);

    // #369 (2): Thick sheet (thickness = 8 mm, R = 4 mm) keeps BD/BA round-trip exact to 3 decimals (no ±0.001 snap-back!)
    const thickSheet: Extract<ModelNode, { kind: 'sheet-base' }> = {
      kind: 'sheet-base',
      sketch: 0,
      thickness: 8,
      bendRadius: 4,
      kFactor: 0.4,
    };
    const bdThick = applySheetUnfoldMethod(thickSheet, { unfoldMethod: 'deduction', value: 13.5 });
    assert.equal(bdThick.ok, true);
    if (!bdThick.ok) throw new Error(bdThick.error);
    const roundTrippedBd = Math.round(bendDeduction(Math.PI / 2, 4, 8, bdThick.node.kFactor!) * 1000) / 1000;
    assert.equal(roundTrippedBd, 13.5, `Thick sheet BD must round-trip without ±0.001 drift, got ${roundTrippedBd}`);
    const baThick = applySheetUnfoldMethod(thickSheet, { unfoldMethod: 'allowance', value: 11.25 });
    assert.equal(baThick.ok, true);
    if (!baThick.ok) throw new Error(baThick.error);
    const roundTrippedBa = Math.round(bendAllowance(Math.PI / 2, 4, 8, baThick.node.kFactor!) * 1000) / 1000;
    assert.equal(roundTrippedBa, 11.25, `Thick sheet BA must round-trip without ±0.001 drift, got ${roundTrippedBa}`);

    // #369 (3): InstanceInspector passes real evaluated calculatedMassKg & calculatedComMm (never 0.1 kg fallback!)
    const partDoc = starterDoc();
    const evPart = evaluateDoc(partDoc);
    assert.equal(evPart.ok, true);
    if (!evPart.ok) throw new Error('starterDoc eval failed');
    const asmWithInst: StudioDoc = {
      ...emptyDoc(),
      instances: [{ id: 'part_1', name: 'Bracket', doc: partDoc, position: [0, 0, 0], rotation: [0, 0, 0] }],
    };
    const instHtml = withLocale('ko', () =>
      renderToStaticMarkup(
        createElement(
          StudioLocaleProvider,
          null,
          createElement(InstanceInspector, {
            model: { doc: asmWithInst, selectedId: 'part_1', entry: { bodies: evPart.bodies } },
            bearing: { selected: null, blocked: false, pending: false, close: () => {}, apply: async () => {} },
            assembly: { ground: () => undefined, without: () => {} },
            changes: {
              commitInstances: () => true,
              commitParts: () => true,
              commitAssembly: () => true,
              patternEdit: () => undefined,
              startInPlace: () => {},
              clearSelection: () => {},
            },
            onNotice: () => {},
          }),
        ),
      ),
    );
    assert.ok(instHtml.includes('data-cots-controls="instance"'), 'InstanceInspector must mount COTS controls');
    assert.equal(instHtml.includes('value="0.1"'), false, 'InstanceInspector must not fall back to 0.1 kg when evaluated bodies exist');

    const sheetKoHtml = withLocale('ko', () =>
      renderToStaticMarkup(
        createElement(
          StudioLocaleProvider,
          null,
          createElement(TierAKernelControls, { node: sheetBase, parameters: {}, onPatch: () => {} }),
        ),
      ),
    );
    assert.ok(sheetKoHtml.includes('전개 방식'));
    assert.ok(sheetKoHtml.includes('K-계수'));
    assert.ok(sheetKoHtml.includes('굽힘 차감 (BD)'));
    assert.ok(sheetKoHtml.includes('굽힘 보정 (BA)'));
    assert.ok(sheetKoHtml.includes('data-sheet-unfold-readout="true"'));
  });
});
