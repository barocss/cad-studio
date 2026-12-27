import test from 'node:test';
import assert from 'node:assert/strict';
import { offsetShape } from '@barocss/cad-model/sketch';
import type { SketchShape } from '../src/viewport/Viewport';
import { applyOffsetMagnitude, localizeSketchOffsetError, parseOffsetMagnitude, offsetRecoveryMessage, OFFSET_MAGNITUDE_ERROR, OFFSET_INSTANCES_ERROR } from '../src/app/sketchOffsetDistance';
import { t as studioT } from '../src/i18n/studioI18n';

test('positive magnitudes include small offsets; invalid text never reaches the application', () => {
  for (const raw of ['', ' ', '0', '-2', 'NaN', 'Infinity', '1e999']) {
    assert.equal(parseOffsetMagnitude(raw), null);
    assert.equal(applyOffsetMagnitude(raw, 'out', () => assert.fail('invalid magnitude must not apply')), OFFSET_MAGNITUDE_ERROR);
  }
  for (const raw of ['0.05', '2', '1e-3']) {
    assert.equal(parseOffsetMagnitude(raw), Number(raw));
    const signed: number[] = [];
    applyOffsetMagnitude(raw, 'out', n => { signed.push(n); return undefined; });
    applyOffsetMagnitude(raw, 'in', n => { signed.push(n); return undefined; });
    assert.deepEqual(signed, [Number(raw), -Number(raw)]);
  }
});
test('actual rectangle collapse refuses unchanged source; smaller magnitude recovers', () => {
  const source: SketchShape = { kind: 'rectangle', a: [10, 10], b: [30, 22] }, before = structuredClone(source);
  let accepted: SketchShape | null = null;
  const apply = (n: number) => {
    const result = offsetShape(source, n);
    if ('error' in result) return offsetRecoveryMessage(result.error);
    accepted = result.shape; return undefined;
  };
  const refused = applyOffsetMagnitude('6', 'in', apply);
  assert.match(refused!, /Reduce Offset distance/); assert.equal(accepted, null); assert.deepEqual(source, before);
  assert.equal(applyOffsetMagnitude('2', 'in', apply), undefined);
  assert.deepEqual(accepted, { kind: 'rectangle', a: [12, 12], b: [28, 20] });
  assert.equal(applyOffsetMagnitude('0.05', 'out', apply), undefined);
  assert.deepEqual(accepted, { kind: 'rectangle', a: [9.95, 9.95], b: [30.05, 22.05] });
});
test('small circle offsets remain supported; collapse preserves source and advice is not duplicated', () => {
  const circle: SketchShape = { kind: 'circle', c: [0, 0], r: 5 }, before = structuredClone(circle);
  assert.deepEqual(offsetShape(circle, 0.05), { shape: { ...circle, r: 5.05 } });
  assert.ok('error' in offsetShape(circle, -5)); assert.deepEqual(circle, before);
  const message = 'That offset turns the outline inside out: use a smaller one.';
  assert.equal(offsetRecoveryMessage(message), message);
});
test('localizeSketchOffsetError translates offset validation and collapse errors to Korean & English (#1369)', () => {
  const tKo = (key: Parameters<typeof studioT>[1], params?: Parameters<typeof studioT>[2]) => studioT('ko', key, params);
  const tEn = (key: Parameters<typeof studioT>[1], params?: Parameters<typeof studioT>[2]) => studioT('en', key, params);

  const rectKo = localizeSketchOffsetError('Offset inward collapses the rectangle. Reduce Offset distance and try again.', tKo);
  assert.match(rectKo, /사각형/);
  assert.doesNotMatch(rectKo, /Offset inward collapses/);

  const posKo = localizeSketchOffsetError(OFFSET_MAGNITUDE_ERROR, tKo);
  assert.match(posKo, /양수 거리/);
  assert.doesNotMatch(posKo, /Enter a positive distance/);

  const instKo = localizeSketchOffsetError(OFFSET_INSTANCES_ERROR, tKo);
  assert.match(instKo, /1~64/);

  const unknownKo = localizeSketchOffsetError('Unknown parameter “gap”. Define it in Parameters or enter a number.', tKo);
  assert.match(unknownKo, /gap/);
  assert.match(unknownKo, /매개변수/);

  const rectEn = localizeSketchOffsetError('Offset inward collapses the rectangle. Reduce Offset distance and try again.', tEn);
  assert.match(rectEn, /Offset inward collapses the rectangle/);
});

test('Unexploded sketch text exposes extrudable glyph regions (#1425) & Center Arc precision Enter commits 270° (#1436)', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const { fontFromBytes } = await import('@barocss/cad-model/api');
  const { pinBlobs } = await import('@barocss/cad-model/doc');
  const { createSketchTextShape, detectSketchRegions } = await import('@barocss/cad-model/sketch');
  const { registerDefaultCadExtensions } = await import('@barocss/cad-worker');
  const { expandSketchShapesForRegions, hasAutoExtrudableRegion } = await import('../src/sketch/sketchUxV2');
  const { applyPrecisionKey, constrainCentreArcByPrecision, createPrecisionDrawState } = await import('../src/sketch/precisionDrawInput');

  registerDefaultCadExtensions();
  const fontBytes = readFileSync(resolve(process.cwd(), 'public/fonts/ABeeZee-Regular.ttf'));
  const font = await fontFromBytes(new Uint8Array(fontBytes), { filename: 'ABeeZee-Regular.ttf' });
  const release = pinBlobs([font.blob]);
  try {
    const textShape: SketchShape = createSketchTextShape({ at: [0, 0], text: 'CAD', size: 12, font });
    const expanded = expandSketchShapesForRegions([textShape]);
    assert.ok(expanded.length >= 3, 'Unexploded "CAD" text should expand into closed glyph polygons');
    assert.ok(detectSketchRegions(expanded).length >= 3, 'Expanded text glyphs should produce extrudable regions');
    assert.equal(hasAutoExtrudableRegion([textShape]), true);
  } finally {
    release();
  }

  // Center Arc 270° precision typing + Enter commit
  let st = createPrecisionDrawState('arc-sweep');
  for (const ch of ['2', '7', '0']) {
    const step = applyPrecisionKey(st, ch, `Digit${ch}`, {}, false);
    assert.equal(step.handled, true);
    st = step.state;
  }
  const commit = applyPrecisionKey(st, 'Enter', 'Enter', {}, false);
  assert.equal(commit.handled, true);
  assert.equal(commit.action, 'commit');
  const constrained = constrainCentreArcByPrecision([0, 0], [10, 0], 1, [10, 0], commit.state);
  assert.ok(Math.abs((constrained.sweepRad * 180) / Math.PI - 270) < 1e-4, 'Center arc should commit exact 270° major arc');
});

test('#2059 parametric linked sketch offset propagates rectangle resize, KO Sketch · outline label, and tool exclusivity guards', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const { addSketchOffset, syncSketchOffsets } = await import('@barocss/cad-model/sketch');
  const { formatTreeFeatureLabel } = await import('../src/i18n/fieldsRibbonI18n');

  // 1. Linked rectangle offset expands automatically when source width resizes 40 -> 50 mm
  const rect: SketchShape = { kind: 'rectangle', a: [0, 0], b: [40, 30] };
  const added = addSketchOffset([rect], undefined, undefined, 0, { distance: 2, side: 'out' }, {});
  assert.equal(added.ok, true);
  if (!added.ok) throw new Error('expected ok');
  assert.equal(added.shapes.length, 2);
  const resized = { ...added.shapes[0]!, b: [50, 30] as [number, number] };
  const synced = syncSketchOffsets([resized, added.shapes[1]!], added.offsets, {}, { pruneMissingSources: true, skipProfileCheck: true });
  assert.equal(synced.ok, true);
  if (!synced.ok) throw new Error('expected ok');
  assert.deepEqual(synced.shapes[1], {
    kind: 'rectangle',
    a: [-2, -2],
    b: [52, 32],
    ids: ['e5', 'e6', 'e7', 'e8'],
    offsetOf: 'off1',
  });

  // 2. KO header/edit label translates middle-dot `Sketch · outline` and uppercase `SKETCH · OUTLINE`
  assert.equal(formatTreeFeatureLabel('Sketch · outline', 'ko'), '스케치 · 외곽선');
  assert.equal(formatTreeFeatureLabel('SKETCH · OUTLINE', 'ko'), '스케치 · 외곽선');

  // 3. Tool exclusivity & DOF total-scope badge guards
  const dockSrc = readFileSync(resolve(process.cwd(), 'src/ui/SketchToolDock.tsx'), 'utf8');
  assert.match(dockSrc, /prevSketchToolRef/);
  const cornerSrc = readFileSync(resolve(process.cwd(), 'src/ui/sketchDock/SketchDockCornerAndTransformPills.tsx'), 'utf8');
  assert.match(cornerSrc, /data-sketch-fillet-pill-close="true"[\s\S]*?onChangeCanvasMode\(null\)/);
  const overlaySrc = readFileSync(resolve(process.cwd(), 'src/ui/CanvasVectorNetworkOverlay.tsx'), 'utf8');
  assert.match(overlaySrc, /applyLinkedOrDirectOffset/);
  const panelSrc = readFileSync(resolve(process.cwd(), 'src/ui/SketchPanel.tsx'), 'utf8');
  assert.match(panelSrc, /data-sketch-dof-scope="total"/);
});
