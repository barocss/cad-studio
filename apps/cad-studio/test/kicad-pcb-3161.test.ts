import assert from 'node:assert/strict';
import test from 'node:test';
import { checkBrep } from '@barocss/cad';
import { snapshotOf } from '@barocss/cad-model/engine';
import {
  KICAD_BOARD_PRESETS,
  buildKicadBoardStudioDoc,
  evaluateKicadPcbSource,
  sanitizePcbBoardName,
} from '@barocss/studio-plugin-labs-cae-showcase/ui/kicadPcbPanelModel';

test('Native KiCad .kicad_pcb Importer (#3161): parses presets, encodes GLB & builds watertight 3D PCB solids', () => {
  for (const preset of KICAD_BOARD_PRESETS) {
    const ev = evaluateKicadPcbSource(preset.source);
    assert.equal(ev.valid, true, `preset ${preset.id} parse error: ${ev.error}`);
    assert.equal(ev.boardBrepValid, true, `preset ${preset.id} board B-Rep invalid`);
    assert.ok(ev.widthMM >= 30 && ev.heightMM >= 20);
    assert.ok(ev.trackCount >= 3);
    assert.ok(ev.viaCount >= 2);
    assert.ok(ev.holeCount >= 3);
    assert.ok(ev.glbBytes > 1000, `preset ${preset.id} GLB bytes too small: ${ev.glbBytes}`);

    const built = buildKicadBoardStudioDoc(ev);
    assert.ok(built.volumeMM3 > 500, `preset ${preset.id} volume: ${built.volumeMM3}`);
    assert.ok(built.faceCount >= 6);

    const snap = snapshotOf(built.doc);
    const breps = Object.values(snap.outputs).map((o) => o.brep);
    assert.equal(breps.length, 1);
    const checked = checkBrep(breps[0]);
    assert.equal(checked.valid, true, checked.issues.join('; '));
  }

  // Invalid S-expr fails gracefully
  const bad = evaluateKicadPcbSource('(not_a_kicad_file)');
  assert.equal(bad.valid, false);
  assert.ok(bad.error !== null);
});

test('Wave 19B (#1500, #1501): preserves Korean PCB title, renders gr_rect cutouts as rects, and includes 3D components with height override', () => {
  assert.equal(sanitizePcbBoardName('테스트_한글기판_v1'), '테스트_한글기판_v1');

  const preset = KICAD_BOARD_PRESETS[0];
  const koreanSource = preset.source.replace('Sensor Carrier 4L', '테스트_한글기판_v1');
  const ev = evaluateKicadPcbSource(koreanSource);
  assert.equal(ev.valid, true);
  assert.ok(ev.diagram.cutouts.length >= 1, 'Edge.Cuts gr_rect cutout must appear in diagram.cutouts, not circular holes');
  assert.equal(ev.diagram.cutouts[0].kind, 'rect');

  const built = buildKicadBoardStudioDoc(ev, { componentHeightOverrides: { U1: 6.5 } });
  assert.equal(built.boardName, '테스트_한글기판_v1');
  assert.ok(built.doc.pcb, 'built PCB doc must populate doc.pcb for main inspector');
  assert.ok((built.doc.instances?.length ?? 0) >= 2, 'built 3D PCB must include parsed U1/J1 component instances');
  const u1Comp = built.doc.pcb!.components.find((c) => c.refdes === 'U1');
  assert.ok(u1Comp, 'U1 component must exist in doc.pcb');
  assert.equal(u1Comp!.heightMM, 6.5, 'component height override must apply to U1');
});
