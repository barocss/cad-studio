import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { emptyDoc, type StudioDoc } from '@barocss/cad-model/engine/doc';
import { createNamedSectionView, editSectionViewPlane } from '../src/app/namedSectionViews';
import { arbitrateStudioKeyEvent, isOpenHelpKeyEvent } from '../src/app/commands/inputArbitrator';
import { starterCommandForPrereq } from '../src/app/starterCatalogs';

test('#707 editSectionViewPlane updates auto-generated axis names (Section X / 단면 X) on axis switch and preserves custom names', () => {
  const box = { min: [0, 0, 0] as [number, number, number], max: [100, 100, 100] as [number, number, number] };

  const koView = createNamedSectionView([], '단면 X', { box, axis: 'x', activate: true });
  assert.ok(koView);
  const koY = editSectionViewPlane(koView!, { axis: 'y' }, box);
  assert.equal(koY?.name, '단면 Y');
  const koZ = editSectionViewPlane(koY!, { axis: 'z' }, box);
  assert.equal(koZ?.name, '단면 Z');

  const enView = createNamedSectionView([], 'Section X', { box, axis: 'x', activate: true });
  assert.ok(enView);
  const enZ = editSectionViewPlane(enView!, { axis: 'z' }, box);
  assert.equal(enZ?.name, 'Section Z');

  const customView = createNamedSectionView([], 'Housing Cut', { box, axis: 'x', activate: true });
  assert.ok(customView);
  const customY = editSectionViewPlane(customView!, { axis: 'y' }, box);
  assert.equal(customY?.name, 'Housing Cut');
});

test('#699 Shift+/ and ? pass through panel scopes and non-text controls to open ShortcutHelp, while staying blocked in text inputs', () => {
  const questionEvent = { key: '?', code: 'Slash', shiftKey: true, ctrlKey: false, altKey: false, metaKey: false };
  assert.equal(isOpenHelpKeyEvent(questionEvent), true);

  const panelButton = {
    tagName: 'BUTTON',
    getAttribute: () => null,
    closest: (selector: string) => selector.includes('data-focus-scope')
      ? { getAttribute: (attr: string) => (attr === 'data-focus-scope' ? 'model-tree' : null) }
      : null,
  } as unknown as EventTarget;

  const panelDecision = arbitrateStudioKeyEvent(
    { ...questionEvent, target: panelButton },
    { mode: 'modeling', activeCommand: false, dialogBlocked: false, paletteOpen: false },
  );
  assert.equal(panelDecision.action, 'dispatch-viewport');

  const textInput = {
    tagName: 'INPUT',
    type: 'text',
    getAttribute: () => null,
    closest: () => null,
  } as unknown as EventTarget;

  const inputDecision = arbitrateStudioKeyEvent(
    { ...questionEvent, target: textInput },
    { mode: 'modeling', activeCommand: false, dialogBlocked: false, paletteOpen: false },
  );
  assert.equal(inputDecision.action, 'block-native');
});

test('#698 ViewContextMenu exposes primary Edit feature action on single-body right-click', () => {
  const src = readFileSync(resolve(import.meta.dirname, '../src/ui/ViewContextMenu.tsx'), 'utf8');
  assert.match(src, /setEditNode\(value:\s*number\s*\|\s*null\):\s*void/);
  assert.match(src, /canEditSingleBodyFeature[\s\S]*?label:\s*t\('inspector\.hero\.editFeature'\)[\s\S]*?setEditNode\(singleBodyNodeIdx\)/);
});

test('#704 starterCommandForPrereq does not suggest Create a Frame first when an active frame-member already exists', () => {
  const withoutFrame: StudioDoc = emptyDoc();
  assert.ok(starterCommandForPrereq('gusset', 'Select a frame corner first.', withoutFrame));

  const withFrameMember: StudioDoc = {
    ...emptyDoc(),
    nodes: [{ kind: 'frame-member', profile: 'rhs', width: 40, height: 40, thickness: 3, length: 300 } as unknown as StudioDoc['nodes'][number]],
  };
  assert.equal(starterCommandForPrereq('gusset', 'Select a frame corner first.', withFrameMember), null);
});

test('#701 & #725 useStudioCommandApply selects newly created body and triggers auto-fit when bodies are added', () => {
  const src = readFileSync(resolve(import.meta.dirname, '../src/state/useStudioCommandApply.ts'), 'utf8');
  assert.match(src, /if \(addedIndices\.length > 0\)[\s\S]*?setSelection\(\{\s*faces:\s*\[\],\s*edges:\s*\[\],\s*bodies:\s*\[addedIndices\[addedIndices\.length - 1\]\]\s*\}\)/);
  assert.match(src, /if \(\(wasEmpty \|\| addedBodyCreated\) && onFirstBodyCreated\)[\s\S]*?requestAnimationFrame\(\(\) => onFirstBodyCreated\(\)\)/);
});
