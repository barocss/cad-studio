import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { SketchShape, SketchState } from '@barocss/cad-model/sketch';
import { commands } from '@barocss/cad-model/app';
import { computeSlotRadiusFromPoint, defaultSlotRadius, resolveSlotPreviewRadius } from '../src/viewport/sketchDragDraw';
import { classifySketchLayerItems } from '../src/ui/SketchLayersPanel';
import { restoreNativeSlotShape } from '../src/sketch/restoreNativeSlots';
import {
  computeHvBadgeScreenPosition,
  isSegmentHorizontal,
  isSegmentVertical,
  resolveVerifiedHvBadgeKind,
} from '../src/sketch/hvBadgeGeometry';
import { finalizeSketchReplayState } from '../src/sketch/useSketchDraftHistory';
import { SKETCH_TOOL_LABEL_KEYS } from '../src/ui/SketchPanel';
import {
  displayUnitToMm,
  formatGridStepInUnit,
  formatLengthInUnit,
  mmToDisplayUnit,
  normalizeLengthUnit,
} from '../src/app/lengthUnitFormat';
import { sectionHandles } from '../src/ui/SectionBar';
import { middlePlane } from '../src/viewport/sectionView';
import { DOMAIN_RIBBON_GROUPS } from '../src/app/designRibbonDomains';
import { localizedRibbonLabel } from '../src/ui/commandI18n';
import { t as translateStudio, type StudioMessageKey } from '../src/i18n/studioI18n';
import { TOOLS } from '../src/app/sketchControls';

const makeTranslator = (locale: 'ko' | 'en') =>
  (key: StudioMessageKey, params?: Record<string, string | number>) => translateStudio(locale, key, params);

const ROOT = path.resolve(import.meta.dirname, '..');

test('#683: slot radius computation & stage-1 preview never produce zero width', () => {
  const a: [number, number] = [0, 0];
  const b: [number, number] = [44.4, 0];

  // Collinear snap onto centerline must fall back to a positive default radius instead of 0
  const snappedCollinear = computeSlotRadiusFromPoint(a, b, [20, 0], true, 1);
  assert.ok(snappedCollinear > 0, `expected positive radius on collinear snap, got ${snappedCollinear}`);
  assert.equal(snappedCollinear, defaultSlotRadius(a, b));

  // Unsnapped point on centerline must clamp to minR > 0
  const unsnappedZero = computeSlotRadiusFromPoint(a, b, [20, 0], false, 1);
  assert.ok(unsnappedZero >= 0.5, `expected clamped positive radius, got ${unsnappedZero}`);

  // Stage-1 preview with initial r=0 must resolve to non-zero proportional radius
  const previewR = resolveSlotPreviewRadius(a, b, 0);
  assert.ok(previewR > 0, `expected non-zero stage-1 preview radius, got ${previewR}`);

  // Layer summary for slot displays real length × width (2 * r), never '44.4×0'
  const slotShape: SketchShape = { kind: 'slot', a, b, r: 5.9 };
  const entries = classifySketchLayerItems([slotShape]);
  assert.equal(entries.length, 1);
  assert.equal(entries[0]!.glyph, 'slot');
  assert.equal(entries[0]!.summaryText, '44.4×11.8');

  // Reopened 4-point stadium polygon is also restored to native slot with real 2*r width
  const stadiumPoly: SketchShape = {
    kind: 'polygon',
    closed: true,
    points: [
      [0, -6],
      [44.4, -6],
      [44.4, 6],
      [0, 6],
    ],
    bulges: [0, 1, 0, 1],
  };
  const restored = restoreNativeSlotShape(stadiumPoly);
  assert.equal(restored?.kind, 'slot');
  const polyEntries = classifySketchLayerItems([stadiumPoly]);
  assert.equal(polyEntries[0]!.glyph, 'slot');
  assert.equal(polyEntries[0]!.summaryText, '44.4×12');
});

test('#684: H/V badges only appear on truly horizontal/vertical segments and stay clear of length labels', () => {
  // Truly horizontal and vertical segments pass within 1° tolerance
  assert.equal(isSegmentHorizontal([0, 0], [50, 0]), true);
  assert.equal(isSegmentHorizontal([0, 0], [50, 0.4]), true); // ~0.46°
  assert.equal(isSegmentVertical([0, 0], [0, 50]), true);
  assert.equal(isSegmentVertical([0, 0], [0.4, 50]), true);

  // Diagonal lines and sloped polygon edges are rejected even if stale hv metadata declares 'H' or 'V'
  assert.equal(resolveVerifiedHvBadgeKind([0, 0], [30, 18], 'H'), null);
  assert.equal(resolveVerifiedHvBadgeKind([0, 0], [30, 18], 'V'), null);
  assert.equal(resolveVerifiedHvBadgeKind([0, 0], [30, 18], null), null);
  assert.equal(resolveVerifiedHvBadgeKind([0, 0], [10, 2], 'H'), null); // ~11.3°
  assert.equal(resolveVerifiedHvBadgeKind([0, 0], [0, 0], 'H'), null); // zero-length degenerate

  // Valid horizontal/vertical segments resolve cleanly
  assert.equal(resolveVerifiedHvBadgeKind([0, 0], [40, 0], 'H'), 'H');
  assert.equal(resolveVerifiedHvBadgeKind([0, 0], [0, 40], 'V'), 'V');

  // Badge screen position stays clear of midpoint length label (which sits at my - 14..22 above segment)
  const [hx, hy] = computeHvBadgeScreenPosition([100, 200], [260, 200], 'H');
  const midX = 180;
  const midY = 200;
  const lengthPillY = midY - 18;
  assert.ok(Math.abs(hy - lengthPillY) >= 24, `H badge Y (${hy}) too close to length pill Y (${lengthPillY})`);
  assert.ok(Math.abs(hx - midX) >= 20, `H badge X (${hx}) should shift off-center on long horizontal segment`);

  const [vx, vy] = computeHvBadgeScreenPosition([200, 100], [200, 260], 'V');
  assert.ok(vx - 200 >= 16, `V badge X (${vx}) should offset right of vertical segment`);
  assert.ok(vy - 180 >= 16, `V badge Y (${vy}) should offset below midpoint on tall vertical segment`);
});

test('#632: Ellipse tool label is localized in KO/EN and Undo emptying sketch clears stale Ellipse tool', () => {
  const tKo = makeTranslator('ko');
  const tEn = makeTranslator('en');

  // Every tool in TOOLS has a localized key in SKETCH_TOOL_LABEL_KEYS (including Ellipse & Centre arc)
  for (const item of TOOLS) {
    const key = SKETCH_TOOL_LABEL_KEYS[item.label];
    assert.ok(key, `SKETCH_TOOL_LABEL_KEYS missing entry for tool label "${item.label}"`);
    assert.ok(tKo(key).length > 0);
    assert.ok(tEn(key).length > 0);
  }
  assert.equal(tKo(SKETCH_TOOL_LABEL_KEYS.Ellipse!), '타원');
  assert.equal(tEn(SKETCH_TOOL_LABEL_KEYS.Ellipse!), 'Ellipse');

  // Undo removing the ellipse resets tool from 'ellipse' to 'select' so right panel title never stays '스케치 · Ellipse'
  const basePlane = { kind: 'xy' as const, origin: [0, 0, 0] as [number, number, number], normal: [0, 0, 1] as [number, number, number], x: [1, 0, 0] as [number, number, number], y: [0, 1, 0] as [number, number, number] };
  const withEllipse: SketchState = {
    plane: basePlane,
    tool: 'ellipse',
    shape: {
      kind: 'polygon',
      closed: true,
      points: [[16.5, 0], [0, 7.7], [-16.5, 0], [0, -7.7]],
      ellipse: { center: [0, 0], rx: 16.5, ry: 7.7, angle: 0 },
    },
    done: [],
    picked: [],
    editDim: null,
  };
  const afterUndoRaw: SketchState = {
    ...withEllipse,
    shape: null,
    done: [],
  };
  const finalizedUndo = finalizeSketchReplayState(withEllipse, afterUndoRaw, false);
  assert.equal(finalizedUndo.tool, 'select');
  assert.deepEqual(finalizedUndo.picked, []);
  assert.equal(finalizedUndo.editDim, null);

  // Redo preserves restored state
  const finalizedRedo = finalizeSketchReplayState(finalizedUndo, withEllipse, true);
  assert.equal(finalizedRedo.tool, 'ellipse');
});

test('#655: Model Tree rows wire onContextMenu across body, body-step, sketch, plane, and skeleton rows', () => {
  const bodyRowsSrc = fs.readFileSync(path.join(ROOT, 'src/ui/BodyBrowserRows.tsx'), 'utf8');
  const geomRowsSrc = fs.readFileSync(path.join(ROOT, 'src/ui/BrowserGeometryRows.tsx'), 'utf8');
  const browserSrc = fs.readFileSync(path.join(ROOT, 'src/ui/ModelBrowser.tsx'), 'utf8');
  const leftPanelSrc = fs.readFileSync(path.join(ROOT, 'src/app/controllers/StudioLeftPanel.tsx'), 'utf8');

  // Body & step rows attach context menu handler on both outer row div and inner button
  assert.match(bodyRowsSrc, /onContextMenu=\{handleBodyContextMenu\}/);
  assert.match(bodyRowsSrc, /onContextMenu=\{handleStepContextMenu\}/);

  // ConstructionPlaneRow, SkeletonRow, SketchRow all support onContextMenu
  assert.match(geomRowsSrc, /ConstructionPlaneRow[\s\S]*?onContextMenu=\{handleContextMenu\}/);
  assert.match(geomRowsSrc, /SkeletonRow[\s\S]*?onContextMenu=\{handleContextMenu\}/);
  assert.match(geomRowsSrc, /SketchRow[\s\S]*?onContextMenu=\{handleContextMenu\}/);

  // ModelBrowser wires openStepMenu to plane & skeleton rows; StudioLeftPanel wires skeleton onContextMenu
  assert.match(browserSrc, /ConstructionPlaneRow[\s\S]*?onContextMenu=\{geometry\.bodies\.changes\.openStepMenu\}/);
  assert.match(browserSrc, /SkeletonRow[\s\S]*?onContextMenu=\{geometry\.skeletons\.onContextMenu \?\? geometry\.bodies\.changes\.openStepMenu\}/);
  assert.match(leftPanelSrc, /skeletons:\s*\{[\s\S]*?onContextMenu:\s*\(event,\s*index\)\s*=>[\s\S]*?setHistoryMenu/);
});

test('#670: section plane labels & grid spacing badges format using active document unit (mm / in / cm / m)', () => {
  assert.equal(normalizeLengthUnit('inch'), 'in');
  assert.equal(normalizeLengthUnit('in'), 'in');
  assert.equal(normalizeLengthUnit('cm'), 'cm');
  assert.equal(normalizeLengthUnit('m'), 'm');
  assert.equal(normalizeLengthUnit('mm'), 'mm');
  assert.equal(normalizeLengthUnit(undefined), 'mm');

  // Section offset -41.5 mm -> '-41.5 mm' in mm, '-1.63 in' in inch, '-4.15 cm' in cm, '-0.042 m' in m
  assert.equal(formatLengthInUnit(-41.5, 'mm'), '-41.5 mm');
  assert.equal(formatLengthInUnit(-41.5, 'inch'), '-1.63 in');
  assert.equal(formatLengthInUnit(-41.5, 'cm'), '-4.15 cm');
  assert.equal(formatLengthInUnit(-41.5, 'm'), '-0.042 m');

  // Round-trip displayUnitToMm / mmToDisplayUnit
  assert.ok(Math.abs(displayUnitToMm(mmToDisplayUnit(-41.5, 'inch'), 'inch') - (-41.5)) < 1e-9);

  // Grid step 1 mm -> '1 mm' in mm, '0.039 in' in inch (never hardcoded 'mm')
  assert.equal(formatGridStepInUnit(1, 'mm'), '1 mm');
  const inchGrid = formatGridStepInUnit(1, 'inch');
  assert.ok(inchGrid.endsWith(' in'), `expected inch suffix for grid step, got "${inchGrid}"`);
  assert.ok(!inchGrid.includes('mm'), `inch grid step must not contain mm: "${inchGrid}"`);

  // Section drag handle formatter respects active unit
  const box = { min: [-50, -50, -50] as [number, number, number], max: [50, 50, 50] as [number, number, number] };
  const plane = middlePlane('y', box);
  const handlesMm = sectionHandles({ mode: 'plane', planes: [plane] }, box, () => {}, 'mm');
  const handlesIn = sectionHandles({ mode: 'plane', planes: [plane] }, box, () => {}, 'inch');
  assert.equal(handlesMm[0]!.format(-41.5), '-41.5 mm');
  assert.equal(handlesIn[0]!.format(-41.5), '-1.63 in');

  // i18n gridSnap.on no longer hardcodes 'mm'
  const tKo = makeTranslator('ko');
  const tEn = makeTranslator('en');
  assert.equal(tKo('viewport.gridSnap.on', { step: formatGridStepInUnit(1, 'inch') }), `격자 ${inchGrid}`);
  assert.equal(tEn('viewport.gridSnap.on', { step: formatGridStepInUnit(1, 'inch') }), `Grid ${inchGrid}`);
});

test('#723: Sheet Metal ribbon Bend button resolves localized label under icon (굽힘 / Bend)', () => {
  const tKo = makeTranslator('ko');
  const tEn = makeTranslator('en');

  const sheetGroups = DOMAIN_RIBBON_GROUPS.sheet;
  const bendGroup = sheetGroups.find(g => g.label === 'Bend');
  assert.ok(bendGroup?.items, 'Sheet Metal ribbon must have Bend group with split items');
  const bendSplit = bendGroup!.items!.find(
    (item): item is Exclude<typeof item, string> => typeof item !== 'string' && item.id === 'sheet-bend-split',
  );
  assert.ok(bendSplit, 'Sheet Metal Bend group must include sheet-bend-split');
  assert.equal(bendSplit!.primaryId, 'sheet-bend');

  const bendCmd = commands.find(c => c.id === 'sheet-bend');
  assert.ok(bendCmd, 'sheet-bend command must exist in command catalog');
  assert.equal(localizedRibbonLabel(bendCmd!, tKo), '굽힘');
  assert.equal(localizedRibbonLabel(bendCmd!, tEn), 'Bend');

  // Verify ModelTools passes stacked to SplitToolButton so ToolButton renders .tool-btn-label under the icon
  const modelToolsSrc = fs.readFileSync(path.join(ROOT, 'src/ui/ModelTools.tsx'), 'utf8');
  assert.match(modelToolsSrc, /<SplitToolButton[\s\S]*?stacked[\s\S]*?displayLabel=\{stacked \? localizedRibbonLabel\(primary, t\) : undefined\}|displayLabel=\{stacked \? localizedRibbonLabel\(primary, t\) : undefined\}[\s\S]*?<SplitToolButton[\s\S]*?stacked/);
});
