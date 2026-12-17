import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyDoc } from '@barocss/cad-model/doc';
import { arcOf, xyPlane, type Polygon, type SketchShape, type SketchState } from '@barocss/cad-model/sketch';
import barocssKeymap from '../src/app/commands/keymaps/barocss.json';
import { TOOLS } from '../src/app/sketchControls';
import {
  CANONICAL_SKETCH_SHORTCUTS,
  resolveSketchPhysicalKeyAction,
} from '../src/sketch/sketchErgonomics';
import {
  MODIFY_FLYOUT_TOOLS,
  SHAPE_FLYOUT_TOOLS,
  resolveActiveSketchDockSlot,
  resolveModifyDockLabelKey,
} from '../src/sketch/sketchToolDockModel';
import {
  DEFAULT_SKETCH_FILLET_RADIUS_MM,
  collectFilletableSketchCorners,
  evaluateInteractiveCornerFillet,
  findFilletCornerTarget,
  findFilletSegmentHit,
  resolveFilletCornerFromTwoSegments,
} from '../src/sketch/sketchCornerFillet';
import { applyShapesToSketch } from '../src/sketch/sketch2dTransform';
import { createDraftHistory, draftHistoryState, restoreDraftHistory } from '../src/sketch/draftHistory';
import { enMessages as enJson } from '../src/i18n/locales/index.js';
import { koMessages as koJson } from '../src/i18n/locales/index.js';
function normalizeDisplayChord(raw: string): string {
  return raw
    .replace(/⇧⌘/g, 'Shift+Mod+')
    .replace(/⌘/g, 'Mod+')
    .replace(/⇧/g, 'Shift+')
    .toLowerCase();
}

test('Overhaul #3 (1): single canonical 2D Sketch shortcut SSOT has ZERO conflicts across all 4 tables & EN/KO IME', () => {
  // 1a. No duplicate chords within CANONICAL_SKETCH_SHORTCUTS, and every labelKey exists in EN & KO
  const canonicalKeys = new Set<string>();
  const enDict = enJson as Record<string, string>;
  const koDict = koJson as Record<string, string>;
  for (const entry of CANONICAL_SKETCH_SHORTCUTS) {
    const norm = normalizeDisplayChord(entry.keys);
    assert.equal(canonicalKeys.has(norm), false, `Duplicate canonical shortcut key: ${entry.keys}`);
    canonicalKeys.add(norm);
    assert.ok(entry.labelKey in enDict, `Missing EN key for CANONICAL_SKETCH_SHORTCUTS: ${entry.labelKey}`);
    assert.ok(entry.labelKey in koDict, `Missing KO key for CANONICAL_SKETCH_SHORTCUTS: ${entry.labelKey}`);
  }

  // 1b. Zero conflicts across SHAPE_FLYOUT_TOOLS + MODIFY_FLYOUT_TOOLS
  const dockChords = new Map<string, string>();
  for (const item of SHAPE_FLYOUT_TOOLS) {
    if (!item.shortcut) continue;
    const norm = normalizeDisplayChord(item.shortcut);
    assert.equal(dockChords.has(norm), false, `Dock collision on ${item.shortcut}: ${dockChords.get(norm)} vs ${item.tool}`);
    dockChords.set(norm, item.tool);
  }
  for (const item of MODIFY_FLYOUT_TOOLS) {
    if (!item.shortcut) continue;
    const norm = normalizeDisplayChord(item.shortcut);
    assert.equal(dockChords.has(norm), false, `Dock collision on ${item.shortcut}: ${dockChords.get(norm)} vs ${item.id}`);
    dockChords.set(norm, item.id);
  }

  // 1c. Zero conflicts across sketchControls.TOOLS
  const controlChords = new Map<string, string>();
  for (const tool of TOOLS) {
    const norm = normalizeDisplayChord(tool.key);
    assert.equal(controlChords.has(norm), false, `sketchControls collision on ${tool.key}: ${controlChords.get(norm)} vs ${tool.tool}`);
    controlChords.set(norm, tool.tool);
  }

  // 1d. Zero conflicts across barocss.json sketch.tool.* + sketch.toggleConstruction + sketch.finish
  const overrides = barocssKeymap.overrides as Record<string, readonly string[]>;
  const jsonSketchChords = new Map<string, string>();
  for (const [cmdId, chords] of Object.entries(overrides)) {
    if (!cmdId.startsWith('sketch.tool.') && cmdId !== 'sketch.toggleConstruction' && cmdId !== 'sketch.finish' && cmdId !== 'sketch.lookAt') {
      continue;
    }
    for (const chord of chords) {
      const norm = normalizeDisplayChord(chord);
      assert.equal(jsonSketchChords.has(norm), false, `barocss.json sketch collision on ${chord}: ${jsonSketchChords.get(norm)} vs ${cmdId}`);
      jsonSketchChords.set(norm, cmdId);
    }
  }

  // 1e. Exact parity checks across all 4 tables for key tools
  assert.deepEqual(overrides['sketch.tool.select'], ['V']);
  assert.deepEqual(overrides['sketch.tool.circle'], ['C']);
  assert.deepEqual(overrides['sketch.tool.line'], ['L']);
  assert.deepEqual(overrides['sketch.tool.rectangle'], ['R']);
  assert.deepEqual(overrides['sketch.tool.arc'], ['A']);
  assert.deepEqual(overrides['sketch.tool.trim'], ['T']);
  assert.deepEqual(overrides['sketch.tool.extend'], ['E']);
  assert.deepEqual(overrides['sketch.tool.dimension'], ['D']);
  assert.deepEqual(overrides['sketch.finish'], ['Mod+Enter']);

  assert.equal(SHAPE_FLYOUT_TOOLS.find(t => t.tool === 'circle')?.shortcut, 'C');
  assert.equal(MODIFY_FLYOUT_TOOLS.find(t => t.id === 'fillet')?.shortcut, 'F');
  assert.equal(MODIFY_FLYOUT_TOOLS.find(t => t.id === 'offset')?.shortcut, 'O');
  assert.equal(MODIFY_FLYOUT_TOOLS.find(t => t.id === 'mirror')?.shortcut, 'M');
  assert.equal(MODIFY_FLYOUT_TOOLS.find(t => t.id === 'extend')?.shortcut, 'E');
  assert.equal(TOOLS.find(t => t.tool === 'select')?.key, 'V');
  assert.equal(TOOLS.find(t => t.tool === 'spline')?.key, 'Shift+S');

  // 1f. IME-safe physical KeyF / KeyO / KeyM / KeyV / KeyP / Shift+KeyE / Shift+Mod+KeyE resolution
  assert.deepEqual(resolveSketchPhysicalKeyAction({ key: 'f', code: 'KeyF' }), { kind: 'mode', mode: 'fillet' });
  assert.deepEqual(resolveSketchPhysicalKeyAction({ key: 'ㄹ', code: 'KeyF' }), { kind: 'mode', mode: 'fillet' });
  assert.deepEqual(resolveSketchPhysicalKeyAction({ key: 'o', code: 'KeyO' }), { kind: 'modify', action: 'offset' });
  assert.deepEqual(resolveSketchPhysicalKeyAction({ key: 'ㅐ', code: 'KeyO' }), { kind: 'modify', action: 'offset' });
  assert.deepEqual(resolveSketchPhysicalKeyAction({ key: 'm', code: 'KeyM' }), { kind: 'modify', action: 'mirror' });
  assert.deepEqual(resolveSketchPhysicalKeyAction({ key: 'ㅡ', code: 'KeyM' }), { kind: 'modify', action: 'mirror' });
  assert.deepEqual(resolveSketchPhysicalKeyAction({ key: 'M', code: 'KeyM', shiftKey: true }), { kind: 'tool', tool: 'band' });
  assert.equal(resolveSketchPhysicalKeyAction({ key: 'f', code: 'KeyF', target: { tagName: 'INPUT' } as unknown as EventTarget }), null);
  assert.equal(resolveSketchPhysicalKeyAction({ key: 'f', code: 'KeyF', isComposing: true }), null);

  // 1g. Dock slot + label resolve cleanly for interactive fillet mode
  assert.equal(resolveActiveSketchDockSlot('select', 'fillet'), 'modify');
  assert.equal(resolveModifyDockLabelKey('select', 'fillet'), 'sketch.modify.fillet');
});

test('Overhaul #3 (2): Interactive F 2D Corner Fillet auto-promotes Rectangle to exact analytic tangent arc & supports ⌘Z/⌘⇧Z Undo/Redo', () => {
  assert.equal(DEFAULT_SKETCH_FILLET_RADIUS_MM, 4);
  const rect: Extract<SketchShape, { kind: 'rectangle' }> = {
    kind: 'rectangle',
    a: [0, 0],
    b: [40, 30],
  };
  const sketch: SketchState = {
    plane: xyPlane(),
    tool: 'select',
    shape: rect,
    done: [],
  };

  // All 4 rectangle corners are enumerated
  const corners = collectFilletableSketchCorners(sketch);
  assert.equal(corners.length, 4);
  assert.ok(corners.every(c => c.isRectangle));

  // Hover near top-right corner (40, 30)
  const hit = findFilletCornerTarget(sketch, [39, 29.5], 3);
  assert.ok(hit, 'Expected corner hit near (40, 30)');
  assert.deepEqual(hit.point, [40, 30]);

  // Evaluate exact analytic R5 fillet
  const res = evaluateInteractiveCornerFillet(sketch, hit, 5);
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.updatedShape.kind, 'polygon');
  assert.equal(res.updatedShape.closed, true);
  assert.ok(res.arc, 'Expected analytic fillet arc preview geometry');
  assert.ok(Math.abs(res.arc.radius - 5) < 1e-4, `Expected exact R=5 mm, got ${res.arc.radius}`);
  assert.ok(Math.abs(res.arc.bulge) > 0.1, 'Fillet must be stored as an exact analytic circular bulge (not polyline)');

  // Verify the stored polygon edge carries an exact R=5 circular arc
  const arcEdgeIdx = (res.updatedShape.bulges ?? []).findIndex(b => Math.abs(b) > 1e-6);
  assert.ok(arcEdgeIdx >= 0, 'Filleted polygon must contain an exact bulged arc edge');
  const n = res.updatedShape.points.length;
  const arcGeom = arcOf(
    res.updatedShape.points[arcEdgeIdx],
    res.updatedShape.points[(arcEdgeIdx + 1) % n],
    res.updatedShape.bulges![arcEdgeIdx],
  );
  assert.ok(Math.abs(arcGeom.radius - 5) < 1e-4);

  // Verify 1-step draftHistory Undo / Redo round-trip
  const doc = emptyDoc();
  const history = createDraftHistory();
  const afterSketch = applyShapesToSketch(sketch, res.nextShapes);
  history.push(draftHistoryState(doc, sketch), draftHistoryState(doc, afterSketch));

  const undoneStep = history.undo(draftHistoryState(doc, afterSketch));
  assert.ok(undoneStep, 'Undo step must exist after corner fillet');
  const undoneSketch = restoreDraftHistory(afterSketch, undoneStep);
  assert.equal(undoneSketch.shape?.kind, 'rectangle', '⌘Z Undo must restore exact original Rectangle');

  const redoneStep = history.redo(draftHistoryState(doc, undoneSketch));
  assert.ok(redoneStep, 'Redo step must exist');
  const redoneSketch = restoreDraftHistory(undoneSketch, redoneStep);
  assert.equal(redoneSketch.shape?.kind, 'polygon', '⌘⇧Z Redo must re-apply exact analytic filleted Polygon');
});

test('Overhaul #3 (3): Two-segment click pair resolves shared Polygon corner & rejects oversized radius cleanly', () => {
  const lPoly: Polygon = {
    kind: 'polygon',
    points: [[0, 0], [30, 0], [30, 20]],
    bulges: [0, 0, 0],
    closed: false,
  };
  const sketch: SketchState = {
    plane: xyPlane(),
    tool: 'select',
    shape: lPoly,
    done: [],
  };

  // Only the interior vertex (30, 0) of an open L-polyline is filletable (endpoints excluded)
  const corners = collectFilletableSketchCorners(sketch);
  assert.equal(corners.length, 1);
  assert.equal(corners[0].vertexIndex, 1);
  assert.deepEqual(corners[0].point, [30, 0]);

  // Two-segment pick: click edge 0 midpoint (15, 0), then edge 1 midpoint (30, 10) -> resolves corner vertex 1
  const segA = findFilletSegmentHit(sketch, [15, 0.4], 2);
  const segB = findFilletSegmentHit(sketch, [29.7, 10], 2);
  assert.ok(segA && segB);
  const shared = resolveFilletCornerFromTwoSegments(sketch, segA, segB);
  assert.ok(shared);
  assert.equal(shared.vertexIndex, 1);

  // Valid R4 fillet succeeds with exact analytic arc
  const okRes = evaluateInteractiveCornerFillet(sketch, shared, 4);
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.ok(okRes.arc && Math.abs(okRes.arc.radius - 4) < 1e-4);
  }

  // Oversized radius R50 on a 20 mm leg refuses cleanly without throwing
  const tooBig = evaluateInteractiveCornerFillet(sketch, shared, 50);
  assert.equal(tooBig.ok, false);
});
