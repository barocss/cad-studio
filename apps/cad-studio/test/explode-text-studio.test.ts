import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { commands, type Ctx } from '@barocss/cad-model/app';
import { emptyDoc, pinBlobs } from '@barocss/cad-model/doc';
import {
  createSketchTextShape,
  explodeSketchDraftText,
  textShapePreviewOutlines,
  xyPlane,
  type SketchState,
} from '@barocss/cad-model/sketch';
import { FontUpload } from '../src/app/fontUpload';
import { TOOLS, switchTool } from '../src/app/sketchControls';
import { createDraftHistory, draftHistoryState, restoreDraftHistory } from '../src/sketch/draftHistory';
import { commandIconName } from '../src/ui/commandIcons';
import { paletteList } from '../src/ui/paletteList';
import { sketchStatus } from '../src/ui/sketchSettledStatus';

const FONT_PATH = resolve(import.meta.dirname, 'fixtures/fonts/abeezee/ABeeZee-Regular.ttf');

async function loadTestFont() {
  const bytes = new Uint8Array(readFileSync(FONT_PATH));
  const session = {};
  const uploader = new FontUpload();
  const font = await uploader.load(session, {
    name: 'ABeeZee-Regular.ttf',
    size: bytes.byteLength,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  });
  assert.ok(font, 'fixture font loaded');
  return { font, release: () => uploader.sync(null) };
}

test('Studio registers Text sketch tool, icon aliases, palette availability, and status feedback', async t => {
  const textTool = TOOLS.find(item => item.tool === 'text');
  assert.ok(textTool, 'TOOLS includes text');
  assert.equal(textTool.key, 'G');
  assert.equal(textTool.label, 'Text');
  assert.equal(textTool.icon, 'cad-sk-text');
  assert.equal(commandIconName('explode-text', 'missing'), 'cad-explode-text');

  const { font, release } = await loadTestFont();
  t.after(release);

  const textShape = createSketchTextShape({ text: 'AB8O', font, size: 12, at: [2, 4] });
  const status = sketchStatus(textShape, null, 'text');
  assert.equal(status.warn, false);
  assert.match(status.text, /AB8O/);

  const ctx: Ctx = { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } };
  const withTextRows = paletteList('explode', ctx, commands, { hasGeometry: true, hasText: true });
  const explodeWithText = withTextRows.find(row => row.c.id === 'explode-text');
  assert.ok(explodeWithText);
  assert.equal(explodeWithText.a.ok, true);

  const withoutTextRows = paletteList('explode', ctx, commands, { hasGeometry: true, hasText: false });
  const explodeWithoutText = withoutTextRows.find(row => row.c.id === 'explode-text');
  assert.ok(explodeWithoutText);
  assert.equal(explodeWithoutText.a.ok, false);

  const draft: SketchState = { tool: 'text', shape: textShape, done: [], plane: xyPlane() };
  const switched = switchTool(draft, 'select');
  assert.equal(switched.shape, null);
  assert.equal(switched.done?.length, 1);
  assert.equal(switched.done?.[0].kind, 'text');
});

test('Studio DraftHistory restores sketch text entity from exploded curves in a single undo step', async t => {
  const { font, release } = await loadTestFont();
  t.after(release);

  const doc = emptyDoc();
  const textShape = createSketchTextShape({ text: 'AB8O', font, size: 12, at: [0, 0] });
  const before: SketchState = { tool: 'text', shape: textShape, done: [], plane: xyPlane() };
  const exploded = explodeSketchDraftText(before);
  assert.ok(!('error' in exploded));
  assert.equal(exploded.explodedCount, 1);
  assert.ok(exploded.shapes.length >= 8);

  const after: SketchState = { ...exploded.state, tool: 'select', picked: [], editDim: null };
  const history = createDraftHistory();
  history.push(draftHistoryState(doc, before), draftHistoryState(doc, after));

  const undoTarget = history.undo(draftHistoryState(doc, after));
  assert.ok(undoTarget);
  const undone = restoreDraftHistory(after, undoTarget);
  assert.equal(undone.shape?.kind, 'text');
  assert.equal(undone.done?.length ?? 0, 0);

  const redoTarget = history.redo(draftHistoryState(doc, undone));
  assert.ok(redoTarget);
  const redone = restoreDraftHistory(undone, redoTarget);
  assert.equal(redone.shape?.kind, 'polygon');
  assert.equal(redone.done?.length, exploded.shapes.length - 1);
});

test('Studio DraftHistory and preview treat Korean NFD identically to NFC and restore original NFD text on one-step undo', async t => {
  const bytes = new Uint8Array(readFileSync(resolve(import.meta.dirname, 'fixtures/fonts/nanum-gothic/NanumGothic-Regular.ttf')));
  const uploader = new FontUpload();
  const font = await uploader.load({}, {
    name: 'NanumGothic-Regular.ttf',
    size: bytes.byteLength,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  });
  assert.ok(font, 'Nanum Gothic fixture loaded');
  t.after(() => uploader.sync(null));

  const nfc = '한글';
  const nfd = nfc.normalize('NFD');
  const nfcShape = createSketchTextShape({ text: nfc, font, size: 14, at: [8, 12], tolerance: 0.02 });
  const nfdShape = createSketchTextShape({ text: nfd, font, size: 14, at: [8, 12], tolerance: 0.02 });
  assert.deepEqual(textShapePreviewOutlines(nfdShape), textShapePreviewOutlines(nfcShape));

  const doc = emptyDoc();
  const nfcExploded = explodeSketchDraftText({ tool: 'text', shape: nfcShape, done: [], plane: xyPlane() });
  const beforeNfd: SketchState = { tool: 'text', shape: nfdShape, done: [], plane: xyPlane() };
  const nfdExploded = explodeSketchDraftText(beforeNfd);
  assert.ok(!('error' in nfcExploded) && !('error' in nfdExploded));
  assert.deepEqual(nfdExploded.shapes, nfcExploded.shapes);
  assert.deepEqual(nfdExploded.cubicCurves, nfcExploded.cubicCurves);

  const afterNfd: SketchState = { ...nfdExploded.state, tool: 'select', picked: [], editDim: null };
  const history = createDraftHistory();
  history.push(draftHistoryState(doc, beforeNfd), draftHistoryState(doc, afterNfd));
  const undoTarget = history.undo(draftHistoryState(doc, afterNfd));
  assert.ok(undoTarget);
  const undone = restoreDraftHistory(afterNfd, undoTarget);
  assert.equal(undone.shape?.kind, 'text');
  if (undone.shape?.kind === 'text') {
    assert.equal(undone.shape.text, nfd);
  }
});


test('#1571 Sketch Text detects Korean/CJK characters, renders canvas fallback when font lacks glyphs, and exits on Escape', async () => {
  const { containsCjkOrKorean, SKETCH_TEXT_FALLBACK_FONT_FAMILY } = await import('../src/app/defaultSketchFont');
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');

  assert.equal(containsCjkOrKorean('한글 테스트'), true);
  assert.equal(containsCjkOrKorean('ㄱㄴㄷ'), true);
  assert.equal(containsCjkOrKorean('漢字'), true);
  assert.equal(containsCjkOrKorean('CAD 2026'), false);
  assert.match(SKETCH_TEXT_FALLBACK_FONT_FAMILY, /Noto Sans KR|Pretendard/);

  const overlaySrc = readFileSync(resolve(import.meta.dirname, '../src/viewport/sketchOverlay.tsx'), 'utf8');
  assert.match(overlaySrc, /data-sketch-text-fallback="canvas"/, 'sketchOverlay must render SVG canvas text fallback when vector glyph path is empty');

  const sectionSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/SketchTextSection.tsx'), 'utf8');
  assert.match(sectionSrc, /event\.key === 'Escape' && !event\.nativeEvent\.isComposing/, 'SketchTextSection must handle Escape when not IME composing');
  assert.match(sectionSrc, /onExitTextTool\?\.\(\)/, 'Escape must exit the text tool cleanly');
  assert.match(sectionSrc, /data-sketch-text-glyph-warning="true"/, 'SketchTextSection must show missing-glyph warning for CJK on default font');
});

test('#2030: 3D Text supports planar face placement (top + side), Emboss/Engrave/Separate solid, onPick, KO localization, and no b2 Undo flash', async () => {
  const { builtinFontSource, withNode } = await import('@barocss/cad-model/doc');
  const { evaluateDoc } = await import('@barocss/cad-model/engine');
  const { withStudioCommands } = await import('../src/app/directFaceRevolve');
  const { formatTreeFeatureLabel } = await import('../src/i18n/fieldsRibbonI18n');

  const textCmd = withStudioCommands(commands).find(c => c.id === 'text');
  assert.ok(textCmd, 'studio-wrapped text command exists');

  const boxCmd = commands.find(c => c.id === 'box')!;
  const boxDoc = boxCmd.build!(
    { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } },
    { w: 40, d: 30, h: 20, x: 0, y: 0, z: 0 },
  );
  const boxEv = evaluateDoc(boxDoc, 0);
  assert.equal(boxEv.ok, true);
  const boxVol = boxEv.bodies[0]!.volume!;
  const topFaceIdx = boxEv.bodies[0]!.mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.99);
  const frontFaceIdx = boxEv.bodies[0]!.mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[1] < -0.99);
  assert.ok(topFaceIdx >= 0 && frontFaceIdx >= 0);

  const fontJson = JSON.stringify(builtinFontSource());
  const topFaceCtx: Ctx = {
    doc: boxDoc,
    bodies: boxEv.bodies,
    selection: { faces: [{ body: 0, face: topFaceIdx }], edges: [], bodies: [] },
  };
  const defaults = textCmd.defaults!(topFaceCtx);
  assert.equal(defaults.placement, 'face', 'pre-selected planar face must default placement to face');
  assert.equal(defaults.mode, 'emboss');

  // 1. Emboss on top face (+Z) adds exact positive volume
  const embossDoc = textCmd.build!(topFaceCtx, {
    ...defaults,
    text: 'CAD',
    font: fontJson,
    size: 8,
    height: 2,
    tolerance: 0.05,
    tracking: 0,
    mode: 'emboss',
  });
  const embossEv = evaluateDoc(embossDoc, 0);
  assert.equal(embossEv.ok, true);
  assert.equal(embossEv.bodies.length, 1);
  assert.ok(embossEv.bodies[0]!.volume! > boxVol + 20, 'Emboss on top face must add solid volume');

  // 2. Engrave on top face (+Z) removes exact symmetric volume
  const engraveDoc = textCmd.build!(topFaceCtx, {
    ...defaults,
    text: 'CAD',
    font: fontJson,
    size: 8,
    height: 2,
    tolerance: 0.05,
    tracking: 0,
    mode: 'engrave',
  });
  const engraveEv = evaluateDoc(engraveDoc, 0);
  assert.equal(engraveEv.ok, true);
  assert.equal(engraveEv.bodies.length, 1);
  assert.ok(engraveEv.bodies[0]!.volume! < boxVol - 20, 'Engrave on top face must remove solid volume');
  const added = embossEv.bodies[0]!.volume! - boxVol;
  const removed = boxVol - engraveEv.bodies[0]!.volume!;
  assert.ok(Math.abs(added - removed) < 1e-4, `Emboss (+${added}) and Engrave (-${removed}) must be symmetric`);

  // 3. onPick switches cleanly to front side face (-Y) and engraves into the side face
  const pickedFront = textCmd.onPick!(
    { doc: boxDoc, bodies: boxEv.bodies, selection: { faces: [], edges: [], bodies: [] } },
    { ...defaults, placement: 'origin' },
    { face: { body: 0, face: frontFaceIdx }, edge: null },
  );
  assert.ok(pickedFront && !('error' in pickedFront));
  assert.equal(pickedFront.placement, 'face');
  const sideEngraveDoc = textCmd.build!(
    { doc: boxDoc, bodies: boxEv.bodies, selection: { faces: [], edges: [], bodies: [] } },
    {
      ...pickedFront,
      text: 'A',
      font: fontJson,
      size: 8,
      height: 2,
      tolerance: 0.05,
      tracking: 0,
      mode: 'engrave',
    },
  );
  const sideEngraveEv = evaluateDoc(sideEngraveDoc, 0);
  assert.equal(sideEngraveEv.ok, true);
  assert.equal(sideEngraveEv.bodies.length, 1);
  assert.ok(sideEngraveEv.bodies[0]!.volume! < boxVol - 5, 'Side-face engrave must cut into the box');

  // 4. Separate solid mode on top face rests above z=20 without merging into box
  const solidOnFaceDoc = textCmd.build!(topFaceCtx, {
    ...defaults,
    text: 'A',
    font: fontJson,
    size: 8,
    height: 2,
    tolerance: 0.05,
    tracking: 0,
    mode: 'solid',
  });
  const solidOnFaceEv = evaluateDoc(solidOnFaceDoc, 0);
  assert.equal(solidOnFaceEv.ok, true);
  assert.equal(solidOnFaceEv.bodies.length, 2);
  const textBody = solidOnFaceEv.bodies[1]!;
  assert.ok(textBody.mesh.bounds.min[2] >= 19.99, 'Separate solid text on top face must start at z=20, not z=0');

  // 5. Origin mode remains 100% backward compatible at z=0
  const originDoc = textCmd.build!(
    { doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } },
    { text: 'A', font: fontJson, size: 8, height: 2, tolerance: 0.05, tracking: 0, placement: 'origin' },
  );
  const originEv = evaluateDoc(originDoc, 0);
  assert.equal(originEv.ok, true);
  assert.equal(originEv.bodies.length, 1);
  assert.ok(Math.abs(originEv.bodies[0]!.mesh.bounds.min[2]) < 1e-4);

  // 6. Ctrl+K '각인' and 'engrave' find 3D Text + KO localization for `Text · CAD` + no b2 flash in BodyBrowserRows
  const koHits = paletteList('각인', topFaceCtx, commands, undefined, 'ko');
  assert.ok(koHits.some(r => r.c.id === 'text'), 'Ctrl+K "각인" must surface 3D Text');
  const enHits = paletteList('engrave', topFaceCtx, commands, undefined, 'en');
  assert.ok(enHits.some(r => r.c.id === 'text'), 'Ctrl+K "engrave" must surface 3D Text');
  assert.equal(formatTreeFeatureLabel('Text · CAD', 'ko'), '텍스트 · CAD');

  const bodyRowsSrc = readFileSync(resolve(import.meta.dirname, '../src/ui/BodyBrowserRows.tsx'), 'utf8');
  assert.match(bodyRowsSrc, /doc\.nodes\[bNodeIdx\]\s*\?\s*doc\s*:\s*evaluated\.nodes\[bNodeIdx\]/, 'Stale !fresh rows must fall back to evaluated/namesDoc when Undo drops bNodeIdx');
  assert.doesNotMatch(bodyRowsSrc, /aria-label=\{`Delete \$\{name\}`\}/, 'Delete body button aria-label must be localized');

  // 7. Oblique 45° planar face: offsetX/offsetY displacement aligns with handles() & frame.xAxis / frame.yAxis
  const chamferedDoc = withNode(boxDoc, {
    kind: 'chamfer',
    parent: { node: 1, side: 'solid' },
    edges: ['n1.side0|n1.top'],
    distance: 10,
  });
  const chEv = evaluateDoc(chamferedDoc, 0);
  assert.equal(chEv.ok, true);
  const obliqueFaceIdx = chEv.bodies[0]!.mesh.faces.findIndex(
    f => f.kind === 'plane' && Math.abs(f.normal[1] + Math.SQRT1_2) < 1e-2 && Math.abs(f.normal[2] - Math.SQRT1_2) < 1e-2,
  );
  assert.ok(obliqueFaceIdx >= 0, '45° chamfer face must exist');
  const obliqueCtx: Ctx = {
    doc: chamferedDoc,
    bodies: chEv.bodies,
    selection: { faces: [{ body: 0, face: obliqueFaceIdx }], edges: [], bodies: [] },
  };
  const oblDefaults = textCmd.defaults!(obliqueCtx);
  const oblBase = textCmd.build!(obliqueCtx, {
    ...oblDefaults,
    text: 'A',
    font: fontJson,
    size: 4,
    height: 1,
    tolerance: 0.05,
    tracking: 0,
    mode: 'solid',
    offsetX: 0,
    offsetY: 0,
  });
  const oblShifted = textCmd.build!(obliqueCtx, {
    ...oblDefaults,
    text: 'A',
    font: fontJson,
    size: 4,
    height: 1,
    tolerance: 0.05,
    tracking: 0,
    mode: 'solid',
    offsetX: 10,
    offsetY: 0,
  });
  const oblBaseEv = evaluateDoc(oblBase, 0);
  const oblShiftedEv = evaluateDoc(oblShifted, 0);
  assert.equal(oblBaseEv.ok, true);
  assert.equal(oblShiftedEv.ok, true);
  const centerOf = (b: { mesh: { bounds: { min: readonly number[]; max: readonly number[] } } }) => [
    (b.mesh.bounds.min[0] + b.mesh.bounds.max[0]) / 2,
    (b.mesh.bounds.min[1] + b.mesh.bounds.max[1]) / 2,
    (b.mesh.bounds.min[2] + b.mesh.bounds.max[2]) / 2,
  ];
  const c0 = centerOf(oblBaseEv.bodies[1]!);
  const c1 = centerOf(oblShiftedEv.bodies[1]!);
  const h0 = textCmd.handles!(obliqueCtx, { ...oblDefaults, height: 1, offsetX: 0, offsetY: 0 })[0]!.at;
  const h1 = textCmd.handles!(obliqueCtx, { ...oblDefaults, height: 1, offsetX: 10, offsetY: 0 })[0]!.at;
  const geomDelta = [c1[0] - c0[0], c1[1] - c0[1], c1[2] - c0[2]];
  const handleDelta = [h1[0] - h0[0], h1[1] - h0[1], h1[2] - h0[2]];
  const deltaErr = Math.hypot(geomDelta[0] - handleDelta[0], geomDelta[1] - handleDelta[1], geomDelta[2] - handleDelta[2]);
  assert.ok(deltaErr < 1e-3, `Oblique face offsetX=+10 geometry delta ${JSON.stringify(geomDelta)} must match handle delta ${JSON.stringify(handleDelta)} (err=${deltaErr})`);
  assert.ok(Math.abs(geomDelta[0] - 10) < 1e-3 && Math.abs(geomDelta[1]) < 1e-3 && Math.abs(geomDelta[2]) < 1e-3, 'offsetX=+10 on 45° front-top face must move purely along +X');
  void withNode;
});
