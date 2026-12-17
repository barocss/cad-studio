import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { emptyDoc, withNode } from '@barocss/cad-model/doc';
import { xyPlane } from '@barocss/cad-model/sketch';
import { applyFeatureHeroParamEdit } from '../src/ui/featureHeroModel';
import { arbitrateStudioKeyEvent } from '../src/app/commands/inputArbitrator';

function makeRectPlateWithHoleDoc(depth?: number) {
  let doc = emptyDoc();
  doc = withNode(doc, {
    kind: 'sketch',
    plane: xyPlane(),
    profile: 'rectangle',
    min: [0, 0],
    max: [64, 32],
  });
  doc = withNode(doc, {
    kind: 'extrude',
    sketch: 0,
    height: 8,
  });
  doc = withNode(doc, {
    kind: 'hole',
    parent: { node: 1, side: 'solid' },
    center: [32, 16],
    radius: 4,
    ...(depth !== undefined ? { depth } : {}),
  });
  return doc;
}

test('FeatureHeroCard hole diameter edit rejects oversized diameters that destroy the host body', () => {
  const plate = makeRectPlateWithHoleDoc();

  // Valid diameter increase (Ø8 -> Ø12) succeeds.
  const okEdit = applyFeatureHeroParamEdit(plate, 2, 'diameter', 12);
  assert.equal(okEdit.ok, true);
  if (okEdit.ok) {
    assert.equal((okEdit.nextDoc.nodes[2] as { radius: number }).radius, 6);
  }

  // Zero and negative values are rejected.
  assert.deepEqual(applyFeatureHeroParamEdit(plate, 2, 'diameter', 0), {
    ok: false,
    errorKey: 'inspector.hero.invalidValue',
  });
  assert.deepEqual(applyFeatureHeroParamEdit(plate, 2, 'diameter', -10), {
    ok: false,
    errorKey: 'inspector.hero.invalidValue',
  });

  // Oversized through-hole diameters that engulf the 64x32 plate are rejected.
  assert.deepEqual(applyFeatureHeroParamEdit(plate, 2, 'diameter', 100), {
    ok: false,
    errorKey: 'inspector.hero.invalidValue',
  });
  assert.deepEqual(applyFeatureHeroParamEdit(plate, 2, 'diameter', 9999), {
    ok: false,
    errorKey: 'inspector.hero.invalidValue',
  });

  // Full-depth blind hole that pierces through the 8mm plate is also rejected.
  const fullBlind = makeRectPlateWithHoleDoc(8);
  assert.deepEqual(applyFeatureHeroParamEdit(fullBlind, 2, 'diameter', 100), {
    ok: false,
    errorKey: 'inspector.hero.invalidValue',
  });

  // Shallow blind hole (depth < height) keeps a floor slab so it is not rejected by engulf check.
  const shallowBlind = makeRectPlateWithHoleDoc(4);
  assert.equal(applyFeatureHeroParamEdit(shallowBlind, 2, 'diameter', 100).ok, true);

  // Cylinder host body rejects concentric hole diameter >= outer diameter.
  let cyl = emptyDoc();
  cyl = withNode(cyl, {
    kind: 'sketch',
    plane: xyPlane(),
    profile: 'circle',
    center: [0, 0],
    radius: 15,
  });
  cyl = withNode(cyl, { kind: 'extrude', sketch: 0, height: 10 });
  cyl = withNode(cyl, { kind: 'hole', parent: { node: 1, side: 'solid' }, center: [0, 0], radius: 4 });
  assert.deepEqual(applyFeatureHeroParamEdit(cyl, 2, 'diameter', 30), {
    ok: false,
    errorKey: 'inspector.hero.invalidValue',
  });
  assert.equal(applyFeatureHeroParamEdit(cyl, 2, 'diameter', 20).ok, true);
});

test('InlineSketchDimension undo/redo shortcuts route to sketch history instead of native text undo', () => {
  const dimInput = {
    tagName: 'INPUT',
    type: 'text',
    classList: { contains: (c: string) => c === 'dim-edit' },
    getAttribute: (name: string) => {
      if (name === 'type') return 'text';
      if (name === 'inputmode') return 'decimal';
      return null;
    },
    closest: (selector: string) => (selector.includes('.dim-edit') ? dimInput : null),
  } as unknown as EventTarget;

  // Standard Ctrl+Z / Cmd+Z in sketch mode routes to dispatch-viewport.
  const ctrlZ = arbitrateStudioKeyEvent(
    { key: 'z', code: 'KeyZ', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, target: dimInput },
    { mode: 'sketch', activeCommand: false, dialogBlocked: false, paletteOpen: false },
  );
  assert.equal(ctrlZ.action, 'dispatch-viewport');

  // Korean IME (key='ㅋ', code='KeyZ') is handled identically.
  const imeUndo = arbitrateStudioKeyEvent(
    { key: 'ㅋ', code: 'KeyZ', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, target: dimInput },
    { mode: 'sketch', activeCommand: false, dialogBlocked: false, paletteOpen: false },
  );
  assert.equal(imeUndo.action, 'dispatch-viewport');

  // Korean IME Redo (Ctrl+Y, key='ㅛ', code='KeyY').
  const imeRedo = arbitrateStudioKeyEvent(
    { key: 'ㅛ', code: 'KeyY', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, target: dimInput },
    { mode: 'sketch', activeCommand: false, dialogBlocked: false, paletteOpen: false },
  );
  assert.equal(imeRedo.action, 'dispatch-viewport');

  // InlineSketchDimension.tsx checks isUndoRedoKeyEvent before stopPropagation.
  const inlineSrc = readFileSync(
    resolve(process.cwd(), 'src/ui/InlineSketchDimension.tsx'),
    'utf8',
  );
  const undoIdx = inlineSrc.indexOf('isUndoRedoKeyEvent(event.nativeEvent)');
  const stopIdx = inlineSrc.indexOf('event.stopPropagation()');
  assert.ok(undoIdx > 0 && stopIdx > undoIdx, 'undo/redo guard must run before stopPropagation');

  // useStudioKeyboard.ts includes isInlineDimensionEditorTarget in sketch undo path.
  const kbSrc = readFileSync(
    resolve(process.cwd(), 'src/app/useStudioKeyboard.ts'),
    'utf8',
  );
  assert.match(kbSrc, /isInlineDimensionEditorTarget\(target\)\)\s*&&\s*\(undoKey \|\| redoYKey\)/);
});

test('useDocumentHistoryActions reads live refs and emits undo/redo toasts only when state changes', () => {
  const src = readFileSync(
    resolve(process.cwd(), 'src/state/useDocumentHistoryActions.ts'),
    'utf8',
  );
  assert.match(src, /const sourceDoc = current\.current;/);
  assert.match(src, /const sourceMarker = currentMarker\.current;/);
  assert.match(src, /const changed = entry\.doc !== sourceDoc \|\| entry\.marker !== sourceMarker;/);
  assert.match(src, /if \(!entry\.documentBoundary && changed\)/);
});
