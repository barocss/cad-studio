import { readSessionControllerSource } from './helpers/readSessionControllerSource';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { commands } from '@barocss/cad-model/app';
import { emptyDoc, type StudioDoc } from '@barocss/cad-model/doc';
import type { SketchState } from '@barocss/cad-model/sketch';
import {
  isMultiProfileCommand,
  resolveActiveProfilePick,
  shouldKeepProfilesVisibleForActiveCommand,
} from '../src/app/commandFirstProfile.ts';
import {
  createDocumentTabDocStore,
  type DocumentTabHistoryEntry,
} from '../src/app/documentTabDocs.ts';
import {
  addDocumentTab,
  createDefaultDocumentTabs,
} from '../src/app/documentTabs.ts';
import { awaitingSelectionGuidance } from '../src/app/useFeatureDiagnostic.ts';
import { WORKSPACE_PALETTE_COMMANDS } from '../src/app/workspacePaletteCommands.ts';
import { t as studioT } from '../src/i18n/studioI18n.ts';
import {
  applyShapesToSketch,
  getSketchShapes,
  isDegenerateSketchShape,
} from '../src/sketch/sketch2dTransform.ts';
import { paletteList } from '../src/ui/paletteList.ts';

const srcRoot = path.resolve(process.cwd(), 'src');

test('#1141 & #1144 ShortcutHelp and SelectMenu are statically imported and SeamlessReloadHandoff guards docTabKey reset', () => {
  const overlaysSrc = [
    fs.readFileSync(path.join(srcRoot, 'app/controllers/stageOverlays/StageModalPortals.tsx'), 'utf8'),
    fs.readFileSync(path.join(srcRoot, 'app/controllers/stageOverlays/useStageDocumentTabs.ts'), 'utf8'),
  ].join('\n');
  const viewDisplaySrc = fs.readFileSync(
    path.join(srcRoot, 'ui/ViewDisplayControls.tsx'),
    'utf8',
  );
  assert.match(overlaysSrc, /import\s*\{\s*ShortcutHelp\s*\}\s*from\s*'(?:\.\.\/)+ui\/ShortcutHelp'/);
  assert.doesNotMatch(overlaysSrc, /const\s+ShortcutHelp\s*=\s*lazy\(/);
  assert.match(overlaysSrc, /restoredDocTabKeyRef\.current\s*===\s*docTabKey/);

  assert.match(viewDisplaySrc, /import\s*\{\s*SelectMenu\s*\}\s*from\s*'\.\/SelectMenu'/);
  assert.doesNotMatch(viewDisplaySrc, /const\s+SelectMenu\s*=\s*lazy\(/);
});

test('#1142 Labs demo replacement detaches project binding into isolated sandbox with EN/KO restore copy', () => {
  const controllerSrc = readSessionControllerSource();
  const appSrc = fs.readFileSync(path.join(srcRoot, 'App.tsx'), 'utf8');
  assert.match(controllerSrc, /const\s+commitFromLabs\s*=\s*useCallback\(/);
  assert.match(controllerSrc, /project\.detach\(\)/);
  assert.match(controllerSrc, /setFileName\('Labs Demo'\)/);
  assert.match(appSrc, /onCommit=\{c\.commitFromLabs\}/);
  assert.match(appSrc, /onRestoreFromSandbox=\{c\.restoreFromLabsDemo\}/);

  assert.ok(studioT('ko', 'labs.demoSandboxBadge').includes('샌드박스'));
  assert.ok(studioT('ko', 'labs.demoRestoreUserDoc', { name: 'Bracket-01' }).includes('Bracket-01'));
  assert.ok(studioT('en', 'labs.demoRestoreUserDoc', { name: 'Bracket-01' }).includes('Bracket-01'));
});

test('#1143 Palette prioritizes current-workspace BOM ahead of cross-workspace jump BOM deterministically', () => {
  const doc = emptyDoc();
  const ctx = {
    doc,
    bodies: [],
    selection: { faces: [], edges: [], bodies: [] },
  };
  const allCmds = [...commands, ...WORKSPACE_PALETTE_COMMANDS];

  const drawOrder = paletteList('BOM', ctx, allCmds, undefined, 'ko', 'Draw');
  assert.ok(drawOrder.length >= 2);
  assert.equal(drawOrder[0].c.id, 'drawing-bom-table');

  const assembleOrder = paletteList('BOM', ctx, allCmds, undefined, 'ko', 'Assemble');
  assert.ok(assembleOrder.length >= 2);
  assert.equal(assembleOrder[0].c.id, 'assembly-bom');

  assert.ok(studioT('ko', 'palette.jumpWorkspaceBadge', { workspace: '조립' }).includes('조립'));
});

test('#1144 Loft multi-profile command stages 1st profile in active selection and keeps profiles unlocked', () => {
  assert.equal(isMultiProfileCommand('loft'), true);
  assert.equal(isMultiProfileCommand('surface-loft'), true);
  assert.equal(isMultiProfileCommand('extrude'), false);
  assert.equal(shouldKeepProfilesVisibleForActiveCommand('loft'), true);

  const loftCmd = commands.find(c => c.id === 'loft');
  assert.ok(loftCmd, 'expected loft command');
  const doc: StudioDoc = {
    ...emptyDoc(),
    nodes: [
      {
        kind: 'sketch',
        profile: 'rectangle',
        w: 32,
        h: 27,
      } as StudioDoc['nodes'][number],
      {
        kind: 'sketch',
        profile: 'rectangle',
        w: 20,
        h: 21,
      } as StudioDoc['nodes'][number],
    ],
  };
  const initialActive = {
    cmd: loftCmd,
    ctx: { doc, bodies: [], selection: { faces: [], edges: [], bodies: [] } },
    values: {},
    preview: 'input' as const,
  };

  // 1st plain click stages sketch 0 instead of returning { kind: 'reject' }
  const firstPick = resolveActiveProfilePick(initialActive, () => ({
    faces: [],
    edges: [],
    bodies: [],
    sketches: [0],
  }));
  assert.equal(firstPick.kind, 'retarget');
  assert.deepEqual(firstPick.selection.sketches, [0]);

  // 2nd plain click accumulates [0, 1] and makes loft available
  const secondPick = resolveActiveProfilePick(firstPick.active, prev => ({
    faces: [],
    edges: [],
    bodies: [],
    sketches: [...(prev.sketches ?? []), 1],
  }));
  assert.equal(secondPick.kind, 'retarget');
  assert.deepEqual(secondPick.selection.sketches, [0, 1]);

  const guidance = awaitingSelectionGuidance('loft', { faces: [], edges: [], bodies: [], sketches: [0] }, 0, false);
  assert.ok(guidance && guidance.hint.length > 0);
});

test('#1145 Degenerate 0x0 rectangles are rejected and deleting elements never promotes finished shapes into active draft', () => {
  assert.equal(
    isDegenerateSketchShape({ kind: 'rectangle', a: [10, 10], b: [10, 10] }),
    true,
  );
  assert.equal(
    isDegenerateSketchShape({ kind: 'rectangle', a: [0, 0], b: [36, 26] }),
    false,
  );

  const rect36x26 = { ids: ['rect-1'], kind: 'rectangle' as const, a: [0, 0] as [number, number], b: [36, 26] as [number, number] };
  const rect0x0 = { ids: ['rect-degen'], kind: 'rectangle' as const, a: [12, 12] as [number, number], b: [12, 12] as [number, number] };

  const sketchInRectTool: SketchState = {
    plane: { origin: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], normal: [0, 0, 1] },
    tool: 'rectangle',
    done: [rect36x26],
    shape: rect0x0,
  };

  // Even without keepAllInDone, degenerate shapes are filtered out and rectangle tool keeps finished shapes in done
  const afterApply = applyShapesToSketch(sketchInRectTool, [rect36x26, rect0x0]);
  assert.equal(afterApply.shape, null);
  assert.equal(afterApply.done?.length, 1);
  assert.deepEqual(getSketchShapes(afterApply), [rect36x26]);

  // Explicit keepAllInDone (used by SketchLayersPanel delete) also leaves shape === null
  const sketchInSelectTool: SketchState = { ...sketchInRectTool, tool: 'select', done: [rect36x26], shape: null };
  const afterPanelUpdate = applyShapesToSketch(sketchInSelectTool, [rect36x26], undefined, { keepAllInDone: true });
  assert.equal(afterPanelUpdate.shape, null);
  assert.deepEqual(afterPanelUpdate.done, [rect36x26]);
});

test('#1146 & #1148 DocumentTabDocStore preserves per-slot Undo/Redo stacks and finds drawing-capable slots across empty Part tab visits', () => {
  let tabsState = createDefaultDocumentTabs();
  const store = createDocumentTabDocStore<string>(tabsState);

  const part1Doc: StudioDoc = {
    ...emptyDoc(),
    nodes: [
      { kind: 'sketch', profile: 'rectangle', w: 40, h: 40 } as StudioDoc['nodes'][number],
      { kind: 'extrude', sketch: 0, depth: 24 } as StudioDoc['nodes'][number],
    ],
    drawing: { views: ['front', 'top', 'right', 'iso'] } as StudioDoc['drawing'],
  };

  // Add Part 2 (empty) and switch to it, saving Part 1's doc + undo history
  tabsState = addDocumentTab(tabsState, 'part');
  const part2Tab = tabsState.tabs.find(t => t.id === tabsState.activeTabId)!;
  const addTransition = store.addTab(part2Tab, part1Doc, emptyDoc());
  assert.equal(addTransition.changed, true);

  const part1Undo: readonly DocumentTabHistoryEntry[] = [{ doc: emptyDoc(), marker: null }];
  store.setSlotMeta(addTransition.previousSlotId, {
    dirty: true,
    projectBinding: 'part-1-binding',
    undoStack: part1Undo,
    redoStack: [],
  });

  // Visiting Drawing while active doc is empty Part 2 finds Part 1 as drawing-capable candidate!
  const candidates = store.findDrawingCapableSlots(tabsState.tabs, emptyDoc(), addTransition.previousSlotId);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].slotId, addTransition.previousSlotId);
  assert.equal(candidates[0].hasAuthoredDrawing, true);

  // Switching back to Part 1 restores Part 1's exact Undo stack without tab-navigation pollution
  const part1Tab = tabsState.tabs[0];
  const backTransition = store.switchToTab(part1Tab, emptyDoc());
  assert.equal(backTransition.changed, true);
  assert.equal(backTransition.nextDoc, part1Doc);
  const restoredMeta = store.getSlotMeta(backTransition.activeSlotId);
  assert.equal(restoredMeta.undoStack?.length, 1);
  assert.equal(restoredMeta.projectBinding, 'part-1-binding');
});

test('#1147 Left Rail includes Draw workbench item and topbar workspace switcher is never clipped to 1x1px', () => {
  const railSrc = fs.readFileSync(path.join(srcRoot, 'ui/LeftNavigationPanel.tsx'), 'utf8');
  const layoutCss = fs.readFileSync(path.join(srcRoot, 'ui/viewport-hud-layout.css'), 'utf8');

  assert.match(railSrc, /id:\s*'Draw'/);
  assert.doesNotMatch(
    layoutCss,
    /\.studio\.ia-3panel:has\(\[data-workbench-rail='true'\]\)\s*\.topbar\s*>\s*\.mode\s*\{[^}]*clip-path:\s*inset\(50%\)/s,
  );
});
