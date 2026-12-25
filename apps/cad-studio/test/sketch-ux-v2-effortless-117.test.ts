import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { emptyDoc, withNode } from '@barocss/cad-model/doc';
import { evaluatePart } from '@barocss/cad-model/engine';
import type { SketchShape } from '@barocss/cad-model/sketch';
import {
  applyInstantPostDrawSize,
  applyPolygonAllCornerRadius,
  applyRectCornerRadius,
  canCaptureInstantPostDrawSizing,
  computeRectObjectCornerHandles,
  formatLiveDrawSizeLabel,
  readShapeCornerRadius,
  resolvePostDrawSketchTransition,
  resolveSketchContextHint,
  resolveSmartAutoRegionProfile,
} from '../src/sketch/sketchUxV2.ts';
import { enMessages as enJson } from '../src/i18n/locales/index.js';
import { koMessages as koJson } from '../src/i18n/locales/index.js';
import { findMissingI18nKeys, t } from '../src/i18n/studioI18n.ts';
import { autoMatchCarveSlots, buildCarvePresetDoc, buildCarveSolidDoc } from '../src/app/carveSolidModel.ts';

test('#117 auto-select & auto-return to Select (V) after primitive draw while preserving Pen & Shift/Lock', () => {
  for (const origin of ['rectangle-finish', 'circle-finish', 'slot-finish', 'arc-finish', 'centre-arc-finish', 'text-place']) {
    const res = resolvePostDrawSketchTransition({
      origin,
      tool: 'rectangle',
      canvasVectorMode: null,
      shiftKey: false,
      toolLocked: false,
    });
    assert.equal(res.shouldReturnToSelect, true, `${origin} should return to Select (V)`);
    assert.equal(res.nextTool, 'select');
    assert.equal(res.nextCanvasMode, 'select');
  }

  // Pen stays active for continuous multi-stroke drawing
  const penRes = resolvePostDrawSketchTransition({
    origin: 'rectangle-finish',
    tool: 'polygon',
    canvasVectorMode: 'pen',
  });
  assert.equal(penRes.shouldReturnToSelect, false);
  assert.equal(penRes.nextCanvasMode, 'pen');

  // Holding Shift on finish OR Lock-Tool keeps draw tool active
  const shiftRes = resolvePostDrawSketchTransition({
    origin: 'rectangle-finish',
    tool: 'rectangle',
    canvasVectorMode: null,
    shiftKey: true,
    toolLocked: false,
  });
  assert.equal(shiftRes.shouldReturnToSelect, false);
  assert.equal(shiftRes.nextTool, 'rectangle');
  assert.equal(shiftRes.allowInstantSizing, true);

  const lockRes = resolvePostDrawSketchTransition({
    origin: 'circle-finish',
    tool: 'circle',
    canvasVectorMode: null,
    shiftKey: false,
    toolLocked: true,
  });
  assert.equal(lockRes.shouldReturnToSelect, false);
  assert.equal(lockRes.nextTool, 'circle');
  assert.equal(lockRes.allowInstantSizing, true);
});

test('#117 whisper-quiet 1-line live contextual action hints match every mode in EN & KO', () => {
  const cases = [
    { input: { tool: 'select' as const, canvasVectorMode: 'select' as const, selectedCount: 0, isPathEditing: false }, en: 'marquee', ko: '다중선택' },
    { input: { tool: 'select' as const, canvasVectorMode: 'select' as const, selectedCount: 1, isPathEditing: false }, en: 'duplicate', ko: '복제' },
    { input: { tool: 'select' as const, canvasVectorMode: 'select' as const, selectedCount: 1, isPathEditing: true }, en: 'Smooth/Sharp', ko: '곡선↔직선' },
    { input: { tool: 'polygon' as const, canvasVectorMode: 'pen' as const, selectedCount: 0, isPathEditing: false }, en: 'Click start to close', ko: '시작점 클릭 닫기' },
    { input: { tool: 'select' as const, canvasVectorMode: 'paint-bucket' as const, selectedCount: 0, isPathEditing: false }, en: '3D Extrude', ko: '3D 돌출' },
  ];

  for (const c of cases) {
    const enHint = resolveSketchContextHint({ ...c.input, locale: 'en' });
    const koHint = resolveSketchContextHint({ ...c.input, locale: 'ko' });
    assert.ok(enHint.includes(c.en), `EN hint "${enHint}" should include "${c.en}"`);
    assert.ok(koHint.includes(c.ko), `KO hint "${koHint}" should include "${c.ko}"`);
    assert.ok(!enHint.includes('\n') && !koHint.includes('\n'), 'Action hint must remain strictly 1 line');
  }
});

test('#117 Object-Mode Rectangle 4-corner vs Option+Drag 1-corner rounding + Corner R sync', () => {
  const rect: Extract<SketchShape, { kind: 'rectangle' }> = {
    kind: 'rectangle',
    a: [-25, -15],
    b: [25, 15],
  };
  const handles = computeRectObjectCornerHandles(rect);
  assert.equal(handles.length, 4);
  for (const h of handles) {
    // Strictly inside rectangle bounds so handles never collide with outer 8-handle scale box
    assert.ok(h.handlePoint[0] > -25 && h.handlePoint[0] < 25);
    assert.ok(h.handlePoint[1] > -15 && h.handlePoint[1] < 15);
  }
  assert.equal(readShapeCornerRadius(rect), 0);

  // Default drag rounds ALL 4 corners simultaneously
  const allFour = applyRectCornerRadius(rect, 5);
  assert.equal(allFour.ok, true);
  if (!allFour.ok) return;
  assert.equal(allFour.cornerCount, 4);
  assert.equal(allFour.shape.kind, 'polygon');
  if (allFour.shape.kind === 'polygon') {
    const arcCount = (allFour.shape.bulges ?? []).filter(b => Math.abs(b) > 1e-4).length;
    assert.equal(arcCount, 4, 'All 4 corners should become circular arcs');
    const measured = readShapeCornerRadius(allFour.shape);
    assert.ok(measured !== null && Math.abs(measured - 5) < 0.2, `Expected Corner R ~5 mm, got ${measured}`);
  }

  // Option+Drag rounds ONLY that 1 corner
  const single = applyRectCornerRadius(rect, 6, 2);
  assert.equal(single.ok, true);
  if (!single.ok) return;
  assert.equal(single.cornerCount, 1);
  assert.equal(single.shape.kind, 'polygon');
  if (single.shape.kind === 'polygon') {
    const arcCount = (single.shape.bulges ?? []).filter(b => Math.abs(b) > 1e-4).length;
    assert.equal(arcCount, 1, 'Option+Drag must round strictly 1 corner');
    // Rounding remaining sharp corners via Transform Corner R works cleanly
    const restRounded = applyPolygonAllCornerRadius(single.shape, 3);
    assert.equal(restRounded.ok, true);
  }
});

test('#117 One-Click Smart Auto-Region Extrude resolves overlapping Rect + Circle cleanly into 3D B-Rep', () => {
  const rect: SketchShape = { kind: 'rectangle', a: [-20, -15], b: [20, 15], ids: ['r1'] };
  const circ: SketchShape = { kind: 'circle', c: [15, 0], r: 12, ids: ['c1'] };

  const resolved = resolveSmartAutoRegionProfile([rect, circ], {});
  assert.equal(resolved.ok, true, 'Overlapping Rect + Circle must auto-resolve instead of refusing');
  if (!resolved.ok) return;
  assert.equal(resolved.autoResolvedOverlap, true);

  let doc = withNode(emptyDoc(), resolved.node);
  doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 15 });
  const ev = evaluatePart(doc, 0);
  assert.equal(ev.ok, true, 'Auto-resolved overlapping profile must evaluate to a real 3D solid');
  if (ev.ok) {
    assert.equal(ev.bodies.length, 1);
    assert.ok((ev.bodies[0].volume ?? 0) > 10000, 'Extruded union volume should exceed base rect/circle volume');
  }
});

test('#117 100% Unified KO/EN Sketch Dictionary parity & instant post-draw sizing', () => {
  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `i18n parity failed: missing=${parity.missingInTarget.join(',')} empty=${parity.emptyInTarget.join(',')}`);

  // Verify required KO Sketch dictionary entries
  assert.equal(t('ko', 'sketch.dock.select'), '선택');
  assert.equal(t('ko', 'sketch.dock.pen'), '펜');
  assert.equal(t('ko', 'sketch.dock.shapes'), '도형');
  assert.equal(t('ko', 'sketch.dock.bend'), '굽히기');
  assert.equal(t('ko', 'sketch.dock.bucket'), '면채우기');
  assert.equal(t('ko', 'sketch.dock.dim'), '치수');
  assert.equal(t('ko', 'sketch.dock.modify'), '수정');
  assert.equal(t('ko', 'sketch.dock.trace'), '이미지');
  assert.equal(t('ko', 'sketch.dock.sym'), '대칭');
  assert.equal(t('ko', 'sketch.transform.title'), '변환');
  assert.equal(t('ko', 'sketch.regions.title'), '영역');
  assert.equal(t('ko', 'sketch.booleans.title'), '2D 불리언');
  assert.equal(t('ko', 'sketch.panel.settings'), '스케치 설정');
  assert.equal(t('ko', 'sketch.transform.flipH'), '가로 반전');
  assert.equal(t('ko', 'sketch.transform.flipV'), '세로 반전');
  assert.equal(t('ko', 'sketch.transform.dup'), '복제');

  // Instant post-draw sizing + live cursor size pill
  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [10, 10] };
  assert.equal(formatLiveDrawSizeLabel(rect), '10 × 10 mm');
  const sizedRect = applyInstantPostDrawSize(rect, 40, 24);
  assert.ok(sizedRect && sizedRect.kind === 'rectangle');
  if (sizedRect?.kind === 'rectangle') {
    assert.equal(sizedRect.b[0] - sizedRect.a[0], 40);
    assert.equal(sizedRect.b[1] - sizedRect.a[1], 24);
  }
  const circ: SketchShape = { kind: 'circle', c: [5, 5], r: 8 };
  assert.equal(formatLiveDrawSizeLabel(circ), 'Ø 16 mm');
  const sizedCirc = applyInstantPostDrawSize(circ, 32);
  assert.ok(sizedCirc && sizedCirc.kind === 'circle' && sizedCirc.r === 16);
});

test('#121 JSON locale packs (en.json / ko.json) have 100% key parity & zero inline locale===ko maps in src/ui/', () => {
  const enKeys = Object.keys(enJson).sort();
  const koKeys = Object.keys(koJson).sort();
  assert.deepEqual(koKeys, enKeys, 'ko.json keys must deeply match en.json keys');
  for (const key of koKeys) {
    assert.ok(String((koJson as Record<string, string>)[key]).trim().length > 0, `ko.json["${key}"] must not be empty`);
  }

  const uiDir = path.resolve(process.cwd(), 'src/ui');
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
        const src = fs.readFileSync(full, 'utf8');
        if (/locale\s*[!=]==?\s*['"]ko['"]/.test(src)) {
          offenders.push(path.relative(uiDir, full));
        }
      }
    }
  };
  walk(uiDir);
  assert.deepEqual(offenders, [], `Found inline locale === "ko" checks in src/ui/: ${offenders.join(', ')}`);
});

test('#117 Carve 3-View Solid replaces prior carved body cleanly instead of appending duplicates', () => {
  const first = buildCarvePresetDoc('ergonomic-mouse');
  const slots = autoMatchCarveSlots(first.doc);
  const initialNodeCount = first.doc.nodes.length;

  // Re-clicking Carve 3-View Solid with crisp edges replaces in-place (zero duplicate bodies)
  const second = buildCarveSolidDoc(first.doc, { ...slots, softFilletRadius: 0 });
  assert.equal(second.ok, true);
  if (!second.ok) return;
  assert.equal(second.doc.nodes.length, initialNodeCount, 'Re-carving must replace prior carve chain instead of appending');
  const ev2 = evaluatePart(second.doc, 0);
  assert.equal(ev2.ok, true);
  if (ev2.ok) {
    assert.equal(ev2.bodies.length, 1, 'Document must contain strictly 1 carved solid body');
  }

  // Re-clicking again with a different Soft-Carve Fillet R also replaces cleanly
  const third = buildCarveSolidDoc(second.doc, { ...slots, softFilletRadius: 1.5 });
  assert.equal(third.ok, true);
  if (!third.ok) return;
  const ev3 = evaluatePart(third.doc, 0);
  assert.equal(ev3.ok, true);
  if (ev3.ok) {
    assert.equal(ev3.bodies.length, 1, 'Re-carving with Soft-Carve Fillet must still yield strictly 1 solid body');
  }
});

test('#587 instant post-draw numeric sizing captures digits even when draw tool stays locked (rectangle/circle/slot)', () => {
  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [25, 15] };
  const circ: SketchShape = { kind: 'circle', c: [10, 10], r: 12 };
  const slot: SketchShape = { kind: 'slot', a: [0, 0], b: [30, 0], r: 6 };
  const shapes: SketchShape[] = [rect, circ, slot];

  // Tool-locked right after dragging a rectangle: sketch.tool remains 'rectangle', NOT 'select'
  assert.equal(canCaptureInstantPostDrawSizing('rectangle', 0, shapes, false), true);
  assert.equal(canCaptureInstantPostDrawSizing('select', 0, shapes, false), true);
  assert.equal(canCaptureInstantPostDrawSizing('circle', 1, shapes, false), true);
  assert.equal(canCaptureInstantPostDrawSizing('slot', 2, shapes, false), true);
  // Blocked when a new drag is actively pending or when instantSizingIndex is null
  assert.equal(canCaptureInstantPostDrawSizing('rectangle', 0, shapes, true), false);
  assert.equal(canCaptureInstantPostDrawSizing('rectangle', null, shapes, false), false);
  assert.equal(canCaptureInstantPostDrawSizing('polygon', 0, shapes, false), false);

  // Slot finish also enables allowInstantSizing
  const slotFinish = resolvePostDrawSketchTransition({
    origin: 'slot-finish',
    tool: 'slot',
    canvasVectorMode: null,
    toolLocked: true,
  });
  assert.equal(slotFinish.allowInstantSizing, true);

  // Typing 60 -> Tab -> 40 -> Enter updates newly drawn rectangle to 60 x 40 mm
  const resizedRect = applyInstantPostDrawSize(rect, 60, 40);
  assert.ok(resizedRect && resizedRect.kind === 'rectangle');
  if (resizedRect?.kind === 'rectangle') {
    assert.equal(resizedRect.b[0] - resizedRect.a[0], 60);
    assert.equal(resizedRect.b[1] - resizedRect.a[1], 40);
  }

  // Slot instant sizing updates length and width symmetrically
  const resizedSlot = applyInstantPostDrawSize(slot, 50, 16);
  assert.ok(resizedSlot && resizedSlot.kind === 'slot');
  if (resizedSlot?.kind === 'slot') {
    const len = Math.hypot(resizedSlot.b[0] - resizedSlot.a[0], resizedSlot.b[1] - resizedSlot.a[1]);
    assert.equal(len, 50);
    assert.equal(resizedSlot.r, 8);
  }

  // Non-positive instant sizing values are rejected (#627)
  assert.equal(applyInstantPostDrawSize(rect, 0, 40), null);
  assert.equal(applyInstantPostDrawSize(rect, 60, -10), null);
  assert.equal(applyInstantPostDrawSize(circ, 0), null);
  assert.equal(applyInstantPostDrawSize(slot, -5, 10), null);
});

test('5-op overlapping sketch chain (Rectangle + Circle + Offset + Mirror + Fillet) preserves authored primitives across Finish -> Re-edit (#1557)', async () => {
  const { resolveSmartAutoRegionProfile } = await import('../src/sketch/sketchUxV2');
  const { captureAuthoredSketchSource, restoreAuthoredSketchSource } = await import('../src/sketch/authoredSketchSource');
  const { evaluateDoc } = await import('@barocss/cad-model/engine');

  // Rectangle 40x25 with top-left R3 fillet + Circle Ø18 on right edge + Offset Ø22 (with offsetOf) + Mirrored Circle Ø22
  const shapes: SketchShape[] = [
    {
      kind: 'polygon',
      closed: true,
      points: [[-20, -12.5], [20, -12.5], [20, 12.5], [-17, 12.5], [-20, 9.5]],
      bulges: [0, 0, 0, Math.tan(Math.PI / 8), 0],
      ids: ['rect-fillet-0'],
    },
    { kind: 'circle', c: [20, 0], r: 9, ids: ['circle-1'] },
    { kind: 'circle', c: [20, 0], r: 11, ids: ['circle-2'], offsetOf: 'off-1' } as SketchShape,
    { kind: 'circle', c: [-20, 0], r: 11, ids: ['circle-3'] },
  ];

  const smart = resolveSmartAutoRegionProfile(shapes, {}, { allowNested: true });
  assert.equal(smart.ok, true, 'overlapping 5-op chain must resolve cleanly');
  if (!smart.ok) return;
  assert.equal(smart.autoResolvedOverlap, true);

  const authoredSource = captureAuthoredSketchSource(shapes, smart.node, { autoResolvedOverlap: smart.autoResolvedOverlap });
  assert.ok(authoredSource, 'authored source primitives must be captured when overlapping shapes are merged');
  assert.equal(authoredSource.shapes.length, 4);

  // Verify the sketch node with authoredSource evaluates cleanly through the CAD kernel & Extrude
  const sketchNode = { ...smart.node, authoredSource } as Parameters<typeof restoreAuthoredSketchSource>[0];
  const evalRes = evaluateDoc(
    {
      format: 'barocss-cad-model',
      schema: 3,
      units: 'mm',
      parameters: {},
      nodes: [
        sketchNode,
        { kind: 'extrude', sketch: 0, height: 8 },
      ],
    },
    0,
  );
  assert.equal(evalRes.ok, true, `SketchNode with authoredSource must evaluate cleanly: ${evalRes.ok ? '' : evalRes.error.detail}`);
  if (evalRes.ok) {
    assert.ok(evalRes.bodies.length >= 1 && (evalRes.bodies[0].volume ?? 0) > 1000);
  }

  // Reopen restores all 4 original primitives & offsetOf metadata instead of 2 baked polygons
  const restored = restoreAuthoredSketchSource(sketchNode, { shape: null, done: [] });
  assert.equal(restored.restored, true);
  const allRestored = [...(restored.done ?? []), ...(restored.shape ? [restored.shape] : [])];
  assert.equal(allRestored.length, 4, 'must restore all 4 original primitives');
  assert.equal(allRestored.filter(s => s.kind === 'circle').length, 3, 'all 3 circles must remain native circles');
  assert.equal(
    allRestored.some(s => 'offsetOf' in s && (s as { offsetOf?: string }).offsetOf === 'off-1'),
    true,
    'associative offsetOf metadata must survive Finish -> Re-edit',
  );
});
