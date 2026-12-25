import { readSessionControllerSource } from './helpers/readSessionControllerSource';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { bodySteps, ROBOT_POSE_PRESETS, buildRoboticsArmStudioDoc } from '@barocss/cad-model/app';
import { addAssemblyStep, stepsOf } from '@barocss/cad-model/assembly';
import { emptyDoc, featureLabel, rectanglePart, withNode, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { arbitrateStudioKeyEvent } from '../src/app/commands/inputArbitrator';
import {
  clearLastSavedSnapshot,
  clearRecovery,
  offerRecovery,
  settleRecovery,
  writeLastSavedSnapshot,
  writeRecovery,
} from '../src/app/recovery';
import { switchTool } from '../src/app/sketchControls';
import { countDocumentSolids, formatBcadSaveToast, formatProjectSaveToast } from '../src/files/exportToastFormat';

const SRC_ROOT = resolve(import.meta.dirname, '../src');

class FakeStorage {
  map = new Map<string, string>();
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, v); }
  removeItem(k: string) { this.map.delete(k); }
}

function makeFakeElement(tag: string, attrs: Record<string, string> = {}, parent?: unknown): Element {
  const el = {
    tagName: tag.toUpperCase(),
    getAttribute(name: string) {
      return attrs[name] ?? null;
    },
    closest(selector: string): Element | null {
      const selectors = selector.split(',').map(s => s.trim());
      let cur: any = el;
      while (cur) {
        for (const sel of selectors) {
          if (sel === cur.tagName.toLowerCase()) return cur;
          const attrMatch = /^\[([a-z0-9_-]+)(?:="([^"]*)")?\]$/i.exec(sel);
          if (attrMatch) {
            const [, attrName, expected] = attrMatch;
            const val = cur.getAttribute?.(attrName);
            if (expected === undefined ? val !== null : val === expected) return cur;
          }
        }
        cur = cur.parentElement ?? null;
      }
      return null;
    },
    parentElement: parent ?? null,
  };
  return el as unknown as Element;
}

test('#678 Sketch shortcuts (L, C, I, Shift+O) dispatch cleanly when focus is on Left Model Tree tab or treeitem row, while text inputs remain isolated', () => {
  const treeScope = makeFakeElement('aside', { 'data-focus-scope': 'model-tree' });
  const tabDiv = makeFakeElement('div', { role: 'tab' }, treeScope);
  const treeItemDiv = makeFakeElement('div', { role: 'treeitem' }, treeScope);
  const childSpanInTab = makeFakeElement('span', {}, tabDiv);
  const renameInput = makeFakeElement('input', { type: 'text' }, treeScope);

  for (const target of [tabDiv, treeItemDiv, childSpanInTab]) {
    for (const [key, code, shiftKey] of [
      ['l', 'KeyL', false],
      ['c', 'KeyC', false],
      ['i', 'KeyI', false],
      ['O', 'KeyO', true],
    ] as const) {
      const decision = arbitrateStudioKeyEvent(
        { key, code, shiftKey, ctrlKey: false, altKey: false, metaKey: false, target },
        { mode: 'sketch', dialogBlocked: false, paletteOpen: false },
      );
      assert.equal(
        decision.action,
        'dispatch-viewport',
        `expected sketch shortcut ${shiftKey ? 'Shift+' : ''}${key} on ${target.tagName}[role=${target.getAttribute('role')}] to dispatch`,
      );
    }
  }

  const blockedInRename = arbitrateStudioKeyEvent(
    { key: 'l', code: 'KeyL', shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, target: renameInput },
    { mode: 'sketch', dialogBlocked: false, paletteOpen: false },
  );
  assert.equal(blockedInRename.action, 'block-native');
});

test('#678 switchTool and drag-draw pointer release reject 0x0 and Wx0 degenerate rectangles without leaving 0x0 residue', () => {
  const plane = { origin: [0, 0, 0] as [number, number, number], normal: [0, 0, 1] as [number, number, number], xAxis: [1, 0, 0] as [number, number, number], yAxis: [0, 1, 0] as [number, number, number] };
  const zeroByZero = {
    plane,
    tool: 'rectangle' as const,
    construct: true,
    shape: { kind: 'rectangle' as const, a: [5, 5] as [number, number], b: [5, 5] as [number, number], construction: true as const },
  };
  const elevenByZero = {
    plane,
    tool: 'rectangle' as const,
    construct: true,
    shape: { kind: 'rectangle' as const, a: [0, 0] as [number, number], b: [11, 0] as [number, number], construction: true as const },
  };
  const switched0 = switchTool(zeroByZero, 'polygon');
  assert.equal(switched0.tool, 'polygon');
  assert.equal(switched0.shape, null);
  assert.equal(switched0.done?.length ?? 0, 0, '0x0 construction rectangle must not be parked into done');

  const switched11 = switchTool(elevenByZero, 'circle');
  assert.equal(switched11.tool, 'circle');
  assert.equal(switched11.shape, null);
  assert.equal(switched11.done?.length ?? 0, 0, '11x0 degenerate rectangle must not be parked into done');

  const ptrSrc = readFileSync(resolve(SRC_ROOT, 'viewport/viewportPointerInput.ts'), 'utf8');
  const histSrc = readFileSync(resolve(SRC_ROOT, 'sketch/useSketchDraftHistory.ts'), 'utf8');
  assert.match(ptrSrc, /rectPendingAnchor\.current = \{ at: \[at\[0\], at\[1\]\], center: isCenter \}/, '#678: Click #1 defers emitting 0x0 rectangle until non-degenerate second corner');
  assert.match(ptrSrc, /committedRect\.b\[0\] - committedRect\.a\[0\][\s\S]*?'placement-cancel'/);
  assert.match(histSrc, /origin === 'placement-cancel'/);
});

test('#661 Save toast counts evaluated 3-body solids accurately and crash recovery offers newest saved Plate doc over stale older Bracket offer', () => {
  let threeBodyDoc = rectanglePart(20, 20, 6);
  threeBodyDoc = withNode(
    withNode(threeBodyDoc, { kind: 'sketch', profile: 'rectangle', min: [30, 0], max: [50, 20] }),
    { kind: 'extrude', sketch: 2, height: 6 },
  );
  threeBodyDoc = withNode(
    withNode(threeBodyDoc, { kind: 'sketch', profile: 'rectangle', min: [60, 0], max: [80, 20] }),
    { kind: 'extrude', sketch: 4, height: 6 },
  );
  const ev = evaluateDoc(threeBodyDoc, 1);
  assert.equal(ev.ok, true);
  if (!ev.ok) return;
  assert.equal(ev.bodies.length, 3);
  assert.equal(countDocumentSolids(threeBodyDoc, ev.bodies), 3);
  const koToast = formatBcadSaveToast({ fileName: 'Plate.bcad', bytes: 2048, solidCount: countDocumentSolids(threeBodyDoc, ev.bodies), locale: 'ko' });
  assert.match(koToast.hint, /솔리드 3개/);
  const koProjToast = formatProjectSaveToast({ fileName: 'Plate', solidCount: countDocumentSolids(threeBodyDoc, ev.bodies), locale: 'ko' });
  assert.match(koProjToast.hint, /솔리드 3개/);

  const prevStorage = (globalThis as unknown as { localStorage?: unknown }).localStorage;
  const storage = new FakeStorage();
  (globalThis as unknown as { localStorage: FakeStorage }).localStorage = storage;
  try {
    const bracketDoc = { format: 'barocss-cad-model', version: 3, nodes: [{ kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [10, 10] }] as unknown as ModelNode[] } as unknown as StudioDoc;
    assert.equal(writeRecovery('Bracket-01', bracketDoc), 'ok');
    // Reload #1 sets Bracket-01 aside in studio.recovery.offered
    const firstOffer = offerRecovery();
    assert.equal(firstOffer?.fileName, 'Bracket-01');

    // User creates/edits Plate (3 bodies) and saves it without answering the old banner
    clearRecovery();
    assert.equal(writeLastSavedSnapshot('Plate', threeBodyDoc), 'ok');

    // Reload #2 must offer the newly saved Plate document, never the stale Bracket-01 offer
    const secondOffer = offerRecovery();
    assert.ok(secondOffer);
    assert.equal(secondOffer?.fileName, 'Plate');
    assert.equal(secondOffer?.kind, 'saved');
    settleRecovery();
    clearLastSavedSnapshot();
  } finally {
    (globalThis as unknown as { localStorage?: unknown }).localStorage = prevStorage;
  }
});

test('#677 Model Tree bodySteps includes joined Extrude boss feature (Cylinder 14 -> Cylinder 18) on union solid', () => {
  let bossDoc = rectanglePart(40, 20, 8);
  bossDoc = withNode(bossDoc, {
    kind: 'sketch',
    profile: 'circle',
    center: [20, 10],
    radius: 6,
    plane: { origin: [0, 0, 8], normal: [0, 0, 1], xAxis: [1, 0, 0] },
  });
  bossDoc = withNode(bossDoc, { kind: 'extrude', sketch: 2, height: 14 });
  bossDoc = withNode(bossDoc, { kind: 'union', left: { node: 1, side: 'solid' }, right: { node: 3, side: 'solid' } });

  const steps = bodySteps(bossDoc.nodes, 4);
  assert.deepEqual(steps, [1, 3, 4]);
  assert.deepEqual(
    steps.map(k => featureLabel(bossDoc.nodes[k], k, bossDoc.nodes)),
    ['Extrude 8', 'Cylinder 14', 'Union'],
  );

  const editedNodes = bossDoc.nodes.map((n, k) => (k === 3 && n.kind === 'extrude' ? { ...n, height: 18 } : n));
  assert.deepEqual(
    bodySteps(editedNodes, 4).map(k => featureLabel(editedNodes[k], k, editedNodes)),
    ['Extrude 8', 'Cylinder 18', 'Union'],
  );
});

test('#620 & #562 Assembly Insert Part opens Library drawer with file-insert CTA, and Robot Arm base_link creates a Base assembly step', () => {
  const appSrc = readFileSync(resolve(SRC_ROOT, 'App.tsx'), 'utf8');
  const libSrc = readFileSync(resolve(SRC_ROOT, 'ui/LibraryPanel.tsx'), 'utf8');
  const stepsHookSrc = readFileSync(resolve(SRC_ROOT, 'app/useAssemblyStepReview.ts'), 'utf8');
  const bodyRowsSrc = readFileSync(resolve(SRC_ROOT, 'ui/BodyBrowserRows.tsx'), 'utf8');
  const hudCssSrc = readFileSync(resolve(SRC_ROOT, 'ui/viewport-hud-layout.css'), 'utf8');

  assert.match(appSrc, /hasDedicatedInspectorSurface/, '#620: dedicated surfaces (libraryOpen) must uncollapse/unhide right drawer');
  assert.match(libSrc, /data-library-insert-part-input="true"/, '#620: LibraryPanel exposes direct .bcad/.json part file insertion');
  assert.match(stepsHookSrc, /convertBodiesToInstances/, '#562: multi-body selection auto-converts and creates assembly step');
  assert.match(bodyRowsSrc, /data-body-selected=\{sel \? 'true' : undefined\}/, '#562: body row exposes full-row click and selection marker');
  assert.match(hudCssSrc, /\.ol-row:not\(\.sel\):not\(:focus-within\) \.ol-eye-ghost:not\(\.on\)/, '#562: unselected body row hover must not shift button.ol by 72px');

  const robotDoc = buildRoboticsArmStudioDoc(ROBOT_POSE_PRESETS[0]);
  assert.ok((robotDoc.instances?.length ?? 0) >= 5);
  const withBaseStep = addAssemblyStep(robotDoc, { name: 'base_link', add: [] });
  assert.equal(stepsOf(withBaseStep.doc).length, 1);
  assert.equal(stepsOf(withBaseStep.doc)[0]?.name, 'base_link');
  assert.deepEqual(stepsOf(withBaseStep.doc)[0]?.add, []);
});

test('#621 Drawing Undo -> Manufacture transition preloads ManufactureWorkspacePanel, flushes sync drawing recovery, and preserves workspace across seamless reload handoff', () => {
  const inspColSrc = readFileSync(resolve(SRC_ROOT, 'app/controllers/StudioInspectorColumn.tsx'), 'utf8');
  const sessionSrc = readSessionControllerSource();
  const stageSrc = readFileSync(resolve(SRC_ROOT, 'app/controllers/stageOverlays/useStageDocumentTabs.ts'), 'utf8');

  assert.match(inspColSrc, /void loadManufactureWorkspacePanel\(\)\.catch/, '#621: ManufactureWorkspacePanel preloads on idle');
  assert.match(sessionSrc, /const commitDrawing = useCallback[\s\S]*?writeRecovery\(fileNameNow\.current,\s*updatedDoc,\s*meta\)/, '#621: Drawing edits flush synchronous recovery');
  assert.match(sessionSrc, /restoreFromRecovery\(handoff,\s*\{\s*preserveWorkspace:\s*true\s*\}\)/, '#621: Seamless reload handoff preserves Manufacture workspace');
  assert.match(stageSrc, /!options\?\.preserveWorkspace && activeTab && activeTab\.workspaceTarget !== workspace/);
});

