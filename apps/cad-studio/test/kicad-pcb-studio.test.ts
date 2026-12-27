import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import {
  importKicadPcbDocument,
  setKicadPcbLayerVisibility,
  setKicadPcbXRay,
} from '@barocss/cad-model/assembly';
import { emptyDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { isImportedFile } from '../src/files/importedFile';
import { buildKicadPcbOverlayDrawings } from '../src/viewport/pcbOverlay';
import { KicadPcbPanel } from '../src/ui/KicadPcbPanel';

const SAMPLE_PCB = `(kicad_pcb (version 20240108) (generator "pcbnew")
  (general (thickness 1.6))
  (title_block (title "Studio Carrier") (rev "2.1"))
  (layers
    (0 "F.Cu" signal)
    (1 "In1.Cu" power)
    (2 "In2.Cu" signal)
    (31 "B.Cu" signal)
    (37 "F.Silkscreen" user "F.SilkS")
    (44 "Edge.Cuts" user)
  )
  (net 1 "GND")
  (net 2 "+3V3")
  (gr_rect (start 0 0) (end 50 35) (layer "Edge.Cuts") (width 0.12))
  (gr_text "REV \${REVISION}" (at 25 5 0) (layer "F.SilkS") (effects (font (size 1.2 1.2))))
  (footprint "MountingHole:M3" (layer "F.Cu") (at 4 4)
    (property "Reference" "MH1" (at 0 0))
    (pad "1" np_thru_hole circle (at 0 0) (size 3.2 3.2) (drill 3.2) (layers "*.Cu"))
  )
  (footprint "Connector:Cast" (layer "F.Cu") (at 0 18)
    (property "Reference" "J1" (at 1 0))
    (property "castellated" "yes")
    (pad "1" thru_hole oval (at 0 0) (size 1.5 1.8) (drill 1.0) (layers "*.Cu"))
  )
  (segment (start 10 15) (end 30 15) (width 0.35) (layer "F.Cu") (net 2))
  (segment (start 10 20) (end 30 20) (width 0.5) (layer "In1.Cu") (net 2))
  (segment (start 10 25) (end 30 25) (width 0.45) (layer "In2.Cu") (net 1))
  (via (at 10 15) (size 0.9) (drill 0.4) (layers "F.Cu" "B.Cu") (net 2))
)`;

test('isImportedFile recognizes .kicad_pcb files cleanly', () => {
  assert.equal(isImportedFile('sensor_board.kicad_pcb'), true);
  assert.equal(isImportedFile('BOARD.KICAD_PCB'), true);
  assert.equal(isImportedFile('model.step'), true);
});

test('buildKicadPcbOverlayDrawings generates copper/silk overlays and responds to visibility toggles & instances', () => {
  const { doc } = importKicadPcbDocument(SAMPLE_PCB, { fileName: 'studio_carrier.kicad_pcb' });
  const drawings = buildKicadPcbOverlayDrawings(doc);
  assert.ok(drawings.some(d => d.name === 'pcb:base:F.Cu:mesh'));
  assert.ok(drawings.some(d => d.name === 'pcb:base:In1.Cu:mesh'));
  assert.ok(drawings.some(d => d.name === 'pcb:base:In2.Cu:mesh'));
  assert.ok(drawings.some(d => d.name === 'pcb:base:B.Cu:mesh'));
  assert.ok(drawings.some(d => d.name.startsWith('pcb:base:F.SilkS')));

  const hiddenIn1 = setKicadPcbLayerVisibility(doc, 'In1.Cu', false);
  const drawingsNoIn1 = buildKicadPcbOverlayDrawings(hiddenIn1);
  assert.ok(!drawingsNoIn1.some(d => d.name === 'pcb:base:In1.Cu:mesh'));

  const xrayDoc = setKicadPcbXRay(doc, true);
  assert.equal(xrayDoc.bodies?.[xrayDoc.pcb!.boardBodyKey]?.opacity, 0.24);

  // Nested PCB placed inside an outer assembly also emits transformed overlay drawings
  const outer: StudioDoc = {
    ...emptyDoc(),
    instances: [{ id: 'pcb1', name: 'PCB Sub', doc, position: [10, 20, 5], rotation: [0, 0, 90] }],
  };
  const outerDrawings = buildKicadPcbOverlayDrawings(outer);
  assert.ok(outerDrawings.some(d => d.name === 'pcb:pcb1:F.Cu:mesh'));
});

test('KicadPcbPanel renders title, revision badge, X-Ray, layer toggles, drill toggles, and reload trigger', () => {
  const { doc } = importKicadPcbDocument(SAMPLE_PCB, { fileName: 'studio_carrier.kicad_pcb' });
  const html = renderToStaticMarkup(createElement(KicadPcbPanel, {
    doc,
    onVisualChange: () => {},
    onModelCommit: () => {},
    onNotice: () => {},
  }));
  assert.match(html, /Studio Carrier/);
  assert.match(html, /REV 2\.1/);
  assert.match(html, /X-Ray Inner Cu/);
  assert.match(html, /Reload \.kicad_pcb/);
  assert.match(html, /pcb-layer-In1\.Cu/);
  assert.match(html, /pcb-drill-cast/);
});

test('Wave 19B (#1500): IDF (.emn/.emp/.idf) import + Auto-Enclosure (generatePcbEnclosureDraft) + PCB–Enclosure Fit Check + height override', async () => {
  const { isImportedFile } = await import('../src/files/importedFilePredicates');
  const { importIdfPcbDocument } = await import('../src/files/idfPcbImport');
  const {
    buildAutoEnclosureFromPcb,
    runPcbEnclosureFitCheckForDoc,
    updatePcbComponentHeight,
  } = await import('../src/app/pcbEnclosureActions');

  assert.equal(isImportedFile('carrier.emn'), true);
  assert.equal(isImportedFile('carrier.emp'), true);
  assert.equal(isImportedFile('carrier.idf'), true);

  const idfSource = [
    '.HEADER',
    'BOARD_FILE 3.0 "TestCAD" 2026/01/01.00:00:00 1',
    'IDF_Carrier_v1 MM',
    '.END_HEADER',
    '.BOARD_OUTLINE',
    '1.6',
    '0 0 0 0',
    '0 60 0 0',
    '0 60 40 0',
    '0 0 40 0',
    '.END_BOARD_OUTLINE',
    '.DRILLED_HOLES',
    '3.2 4 4 NPTH BOARD PIN',
    '3.2 56 4 NPTH BOARD PIN',
    '3.2 4 36 NPTH BOARD PIN',
    '3.2 56 36 NPTH BOARD PIN',
    '.END_DRILLED_HOLES',
    '.PLACEMENT',
    'QFP32 STM32F4 U1',
    '30 20 0 0 TOP PLACED',
    'USB_C USB_C_CONN J1',
    '18 4 0 0 TOP PLACED',
    '.END_PLACEMENT',
    '.PLACE_KEEPOUT',
    'TOP 8.0',
    '0 10 10 0',
    '0 20 10 0',
    '0 20 20 0',
    '0 10 20 0',
    '.END_PLACE_KEEPOUT',
  ].join('\n');

  const idf = importIdfPcbDocument(idfSource, { fileName: 'IDF_Carrier_v1.emn' });
  assert.equal(idf.widthMM, 60);
  assert.equal(idf.heightMM, 40);
  assert.equal(idf.thicknessMM, 1.6);
  assert.equal(idf.holes.length, 4);
  assert.equal(idf.components.length, 2);
  assert.equal(idf.keepouts.length, 1);
  assert.ok(idf.doc.pcb);

  const updated = updatePcbComponentHeight(idf.doc, 'U1', 7.5);
  assert.equal(updated.pcb?.components.find(c => c.refdes === 'U1')?.heightMM, 7.5);

  const draft = buildAutoEnclosureFromPcb(updated.pcb!);
  assert.ok(draft.standoffs.length >= 4, 'auto-enclosure must generate mounting standoffs');
  assert.ok(draft.cutouts.length >= 1, 'auto-enclosure must generate connector cutouts for J1');
  const fit = runPcbEnclosureFitCheckForDoc(draft.doc, draft.fitSpec);
  assert.ok(fit.fitStatus === 'pass' || fit.fitStatus === 'fail' || fit.fitStatus === 'untested');
});

test('Wave 23A (#1525, #1718): Auto-Enclosure builds parametric solid body preserving 3D PCB + components, avoids duplicates, and Fit Check evaluates real PASS + clearance', async () => {
  const { importIdfPcbDocument } = await import('../src/files/idfPcbImport');
  const { evaluateDoc } = await import('@barocss/cad-model/engine');
  const {
    AUTO_ENCLOSURE_BODY_KEY,
    AUTO_ENCLOSURE_INSTANCE_NAME,
    buildAutoEnclosureDocForPcb,
    readAutoEnclosureParamsFromDoc,
    runPcbEnclosureFitCheckForDoc,
    summarizeFitReportClearanceMM,
  } = await import('../src/app/pcbEnclosureActions');

  const idfSource = [
    '.HEADER',
    'BOARD_FILE 3.0 "TestCAD" 2026/01/01.00:00:00 1',
    'Sensor_Carrier_4L MM',
    '.END_HEADER',
    '.BOARD_OUTLINE',
    '1.6',
    '0 0 0 0',
    '0 60 0 0',
    '0 60 40 0',
    '0 0 40 0',
    '.END_BOARD_OUTLINE',
    '.DRILLED_HOLES',
    '3.2 4 4 NPTH BOARD PIN',
    '3.2 56 4 NPTH BOARD PIN',
    '3.2 4 36 NPTH BOARD PIN',
    '.END_DRILLED_HOLES',
    '.PLACEMENT',
    'QFP32 STM32F4 U1',
    '30 20 0 0 TOP PLACED',
    'USB_C USB_C_CONN J1',
    '18 4 0 0 TOP PLACED',
    '.END_PLACEMENT',
  ].join('\n');

  const idf = importIdfPcbDocument(idfSource, { fileName: 'Sensor_Carrier_4L.emn' });
  const beforeNodeCount = idf.doc.nodes.length;
  const beforeInstIds = (idf.doc.instances ?? []).map(i => i.id);
  assert.ok(beforeNodeCount > 0, 'loaded PCB must have board nodes');
  assert.equal(beforeInstIds.length, 2, 'loaded PCB must have U1 and J1 component instances');

  // Fit check BEFORE enclosure generation remains UNTESTED (no enclosure solid exists yet)
  const merged = buildAutoEnclosureDocForPcb(idf.doc);
  const fitBefore = runPcbEnclosureFitCheckForDoc(idf.doc, merged.fitSpec);
  assert.equal(fitBefore.fitStatus, 'untested', 'PCB-only doc without enclosure must report untested');

  // Auto-enclosure MUST append parametric solid nodes alongside PCB board and preserve U1/J1 instances (#1718)
  assert.ok(merged.doc.nodes.length > beforeNodeCount, 'parametric enclosure nodes must be appended to timeline');
  assert.ok(merged.doc.pcb, 'doc.pcb metadata must be preserved');
  assert.ok(AUTO_ENCLOSURE_BODY_KEY in merged.doc.outputs, 'Enclosure_Base must be a root solid body in doc.outputs');
  assert.equal(merged.doc.bodies?.[AUTO_ENCLOSURE_BODY_KEY]?.name, AUTO_ENCLOSURE_INSTANCE_NAME);
  assert.equal(
    (merged.doc.instances ?? []).some(i => i.id === AUTO_ENCLOSURE_BODY_KEY),
    false,
    'Enclosure_Base must NOT be a static assembly instance',
  );
  const mergedIds = (merged.doc.instances ?? []).map(i => i.id);
  for (const prevId of beforeInstIds) {
    assert.ok(mergedIds.includes(prevId), `existing PCB component ${prevId} must be preserved`);
  }
  const ev = evaluateDoc(merged.doc, 1, 4, false);
  assert.ok(ev.ok && ev.bodies.length === 2, 'merged doc must evaluate to PCB board + Enclosure_Base solid bodies');
  const encBody = ev.bodies.find(b => b.key === AUTO_ENCLOSURE_BODY_KEY);
  assert.ok(encBody && encBody.mesh.faces.filter(f => f.kind === 'plane').length >= 10, 'Enclosure_Base must expose pickable planar outer faces');

  // Re-running auto-enclosure must replace enclosure nodes cleanly without duplicating bodies
  const merged2 = buildAutoEnclosureDocForPcb(merged.doc, { wallThicknessMM: 3.0 });
  assert.equal(merged2.doc.nodes.length, merged.doc.nodes.length, 're-running auto-enclosure must replace existing enclosure nodes');
  assert.equal(merged2.doc.instances?.length, beforeInstIds.length);
  assert.equal(readAutoEnclosureParamsFromDoc(merged2.doc)?.wallThicknessMM, 3.0);

  // Fit check WITH both PCB and Enclosure_Base evaluates actual clearance & returns PASS (not UNTESTED)
  const fitAfter = runPcbEnclosureFitCheckForDoc(merged.doc, merged.fitSpec);
  assert.equal(fitAfter.fitStatus, 'pass', `expected PASS fit status, got ${fitAfter.fitStatus}`);
  assert.equal(fitAfter.summary.clashes, 0);
  assert.ok(fitAfter.assemblyPairs.length >= 3, 'must evaluate board + U1 + J1 against Enclosure_Base');
  const minClr = summarizeFitReportClearanceMM(fitAfter);
  assert.ok(minClr !== null && Number.isFinite(minClr) && minClr >= 0, `expected finite min clearance mm, got ${minClr}`);
});

test('Wave 24B (#1566, #1718): commitStudioModel commits parametric Auto-Enclosure atomically and supports clean Undo/Redo with full 3D mesh', async () => {
  const { importKicadPcbDocument } = await import('@barocss/cad-model/assembly');
  const { evaluateDoc } = await import('@barocss/cad-model/engine');
  const { AUTO_ENCLOSURE_BODY_KEY, buildAutoEnclosureDocForPcb } = await import('../src/app/pcbEnclosureActions');
  const { commitStudioModel } = await import('../src/state/studioModelCommit');
  const { describeHistoryAction } = await import('../src/state/studioHistoryControls');

  const kicadSample = '(kicad_pcb (version 20240108) (general (thickness 1.6)) (layers (0 "F.Cu" signal) (31 "B.Cu" signal) (44 "Edge.Cuts" user)) (gr_rect (start 0 0) (end 60 40) (layer "Edge.Cuts")))';
  const built = importKicadPcbDocument(kicadSample, { fileName: 'Sensor_Carrier_4L.kicad_pcb', includeParametricComponents: true });
  assert.equal(Object.keys(built.doc.outputs).length, 0, 'importKicadPcbDocument leaves root doc.outputs empty');
  const ev = evaluateDoc(built.doc, 1, 4, false);
  assert.ok(ev.ok && ev.bodies.length > 0, 'PCB board must evaluate to a 3D solid body');

  const merged = buildAutoEnclosureDocForPcb(built.doc);

  let retired = false;
  let committedDoc = built.doc;
  const ok = commitStudioModel({
    next: merged.doc,
    mode: { capture: false, whole: false, authored: true, keepLater: true },
    source: { doc: built.doc, marker: null, bodies: ev.bodies, evaluated: () => built.doc },
    changes: {
      canChangeDocument: () => true,
      pushUndo: () => {},
      setDoc: next => { committedDoc = next; return true; },
      setMarker: () => {},
      setDirty: () => {},
      setEditNode: () => {},
      retireBodies: () => { retired = true; },
      setSelection: () => {},
      setToast: () => {},
    },
  });
  assert.equal(ok, true);
  assert.equal(retired, false, 'commitStudioModel must NOT retire bodies when outputs are populated');
  assert.ok(committedDoc.nodes.length > built.doc.nodes.length);
  assert.ok(AUTO_ENCLOSURE_BODY_KEY in committedDoc.outputs);
  assert.equal(describeHistoryAction(built.doc, committedDoc, 'ko'), 'PCB 자동 인클로저');
  assert.equal(describeHistoryAction(built.doc, committedDoc, 'en'), 'PCB Auto-Enclosure');

  // Redo / re-evaluation of committedDoc must restore BOTH PCB and Enclosure 3D meshes cleanly
  const redoEv = evaluateDoc(committedDoc, 1, 4, false);
  assert.ok(redoEv.ok && redoEv.bodies.length === 2, 'Redo must evaluate both PCB board and Enclosure_Base meshes');
  for (const b of redoEv.bodies) {
    assert.ok(b.mesh.positions.length > 0 && b.mesh.indices.length > 0, `body ${b.key} must have non-empty 3D mesh`);
  }
});

test('#1702 importIdfPcbDocument preserves circular/polygon/arc outlines, cuts 3D drilled holes & cutouts, and parses IDF 2.0/3.0 BOTTOM placements', async () => {
  const { importIdfPcbDocument } = await import('../src/files/idfPcbImport');
  const { evaluateDoc } = await import('@barocss/cad-model/engine');

  // 1. Circular IDF 2.0 board (2-record 360° circle: center (25, 25), radius 20 mm) + 2 drilled Ø4 holes + IDF 2.0 4-token BOTTOM placement
  const circularIdf = [
    '.HEADER',
    'BOARD_FILE 2.0 "TestECAD" 2026/01/01.00:00:00 1',
    'Round_Sensor MM',
    '.END_HEADER',
    '.BOARD_OUTLINE',
    '1.6',
    '0 25 25 0',
    '0 45 25 360.0',
    '.END_BOARD_OUTLINE',
    '.DRILLED_HOLES',
    '4.0 15 25 NPTH BOARD MTG',
    '4.0 35 25 NPTH BOARD MTG',
    '.END_DRILLED_HOLES',
    '.PLACEMENT',
    'SOT23 REGULATOR U2',
    '12.5 20.0 90.0 BOTTOM',
    'QFN16 MCU U1',
    '30.0 25.0 180.0 BOTTOM PLACED',
    '.END_PLACEMENT',
  ].join('\n');

  const circ = importIdfPcbDocument(circularIdf, { fileName: 'Round_Sensor.emn' });
  assert.equal(circ.widthMM, 40, 'circular board width must equal 2*R = 40 mm (not fake 60 mm)');
  assert.equal(circ.heightMM, 40, 'circular board height must equal 2*R = 40 mm');
  const circSketch = circ.doc.nodes[0];
  assert.equal(circSketch.kind, 'sketch');
  assert.equal(circSketch.profile, 'loop');

  const circEv = evaluateDoc(circ.doc, 1, 4, false);
  assert.ok(circEv.ok && circEv.bodies.length === 1, 'circular IDF board must evaluate to a valid 3D B-Rep solid');
  const expectedCircVol = (Math.PI * 20 * 20 - 2 * Math.PI * 2 * 2) * 1.6;
  assert.ok(
    Math.abs((circEv.bodies[0].volume ?? 0) - expectedCircVol) < 1e-2,
    `circular board volume must match pi*20^2 - 2*pi*2^2 times 1.6 (${expectedCircVol.toFixed(3)}), got ${circEv.bodies[0].volume}`,
  );

  // Verify IDF 2.0 4-token and 5-token BOTTOM placement rotation & side
  const u2 = circ.components.find(c => c.refdes === 'U2');
  const u1 = circ.components.find(c => c.refdes === 'U1');
  assert.ok(u2 && u1);
  assert.equal(u2.rotationDeg, 90, 'IDF 2.0 4-token rotationDeg must be preserved');
  assert.equal(u2.side, 'BOTTOM', 'IDF 2.0 4-token side must be BOTTOM');
  assert.equal(u1.rotationDeg, 180, 'IDF 2.0 5-token (with PLACED) rotationDeg must be preserved');
  assert.equal(u1.side, 'BOTTOM', 'IDF 2.0 5-token (with PLACED) side must be BOTTOM');

  const u2Inst = (circ.doc.instances ?? []).find(i => i.id === 'pcb_comp_U2');
  assert.ok(u2Inst, 'U2 instance must exist');
  assert.equal(u2Inst.rotation[2], 90);
  assert.ok(u2Inst.position[2] < 0, 'BOTTOM component instance must be positioned below z=0');
  const u2Meta = circ.doc.pcb?.components.find(c => c.refdes === 'U2');
  assert.equal(u2Meta?.side, 'B.Cu');
  assert.equal(u2Meta?.angleDeg, 90);

  // 2. L-shaped IDF 3.0 board with 90° arc corner + internal cutout loop (label 1) + drilled hole + IDF 3.0 BOTTOM placement with Z offset
  const lShapeIdf = [
    '.HEADER',
    'BOARD_FILE 3.0 "TestECAD" 2026/01/01.00:00:00 1',
    'L_Board_Cutout MM',
    '.END_HEADER',
    '.BOARD_OUTLINE',
    'ECAD',
    '2.0',
    '0 0 0 0',
    '0 60 0 0',
    '0 60 20 0',
    '0 30 20 0',
    '0 30 30 0',
    '0 20 40 90',
    '0 0 40 0',
    '0 0 0 0',
    '1 5 5 0',
    '1 15 5 0',
    '1 15 15 0',
    '1 5 15 0',
    '1 5 5 0',
    '.END_BOARD_OUTLINE',
    '.DRILLED_HOLES',
    '6.0 45 10 NPTH BOARD MTG',
    '.END_DRILLED_HOLES',
    '.PLACEMENT',
    'SOIC8 SENSOR U3',
    '40 10 0.5 45.0 BOTTOM PLACED',
    '.END_PLACEMENT',
  ].join('\n');

  const lRes = importIdfPcbDocument(lShapeIdf, { fileName: 'L_Board_Cutout.emn' });
  const lEv = evaluateDoc(lRes.doc, 1, 4, false);
  assert.ok(lEv.ok && lEv.bodies.length === 1, 'L-shaped IDF board with arc, cutout, and drill hole must evaluate cleanly');
  // Area: 60x20 (1200) + 30x20 (600) - corner fillet (10*10 - pi*10^2/4) - 10x10 cutout (100) - pi*3^2 hole
  const expectedLArea = 1200 + 600 - (100 - Math.PI * 25) - 100 - Math.PI * 9;
  const expectedLVol = expectedLArea * 2.0;
  assert.ok(
    Math.abs((lEv.bodies[0].volume ?? 0) - expectedLVol) < 1e-2,
    `L-shape volume must match exact analytic area*thickness (${expectedLVol.toFixed(3)}), got ${lEv.bodies[0].volume}`,
  );
  const u3 = lRes.components.find(c => c.refdes === 'U3');
  assert.ok(u3);
  assert.equal(u3.rotationDeg, 45);
  assert.equal(u3.side, 'BOTTOM');
  const u3Inst = (lRes.doc.instances ?? []).find(i => i.id === 'pcb_comp_U3');
  assert.ok(u3Inst && Math.abs(u3Inst.position[2] - (-3.5)) < 1e-6, 'IDF 3.0 BOTTOM component Z offset must shift below z=0');
});

test('#1718 KiCad keepout zones, grounded PCB components, and C1 ceiling-collision Fit Check FAIL after height override', async () => {
  const { readFileSync } = await import('node:fs');
  const {
    buildKicadBoardStudioDoc,
    evaluateKicadPcbSource,
  } = await import('../../../packages/studio-plugin-labs-cae-showcase/src/ui/kicadPcbPanelModel');
  const {
    buildAutoEnclosureDocForPcb,
    buildAutoEnclosureFromPcb,
    runPcbEnclosureFitCheckForDoc,
    updatePcbComponentHeight,
  } = await import('../src/app/pcbEnclosureActions');

  const kicadWithKeepoutAndC1 = `(kicad_pcb (version 20240108) (generator "pcbnew")
    (general (thickness 1.6))
    (title_block (title "Sensor Carrier 4L") (rev "2.1"))
    (layers (0 "F.Cu" signal) (31 "B.Cu" signal) (44 "Edge.Cuts" user) (49 "F.Fab" user))
    (gr_rect (start 100 100) (end 160 140) (layer "Edge.Cuts") (width 0.12))
    (footprint "MountingHole:M3" (layer "F.Cu") (at 104 104)
      (property "Reference" "MH1" (at 0 0))
      (pad "1" np_thru_hole circle (at 0 0) (size 3.2 3.2) (drill 3.2) (layers "*.Cu"))
    )
    (footprint "Package_QFP:LQFP-32" (layer "F.Cu") (at 130 120 0)
      (property "Reference" "U1" (at 0 -5))
      (property "Value" "STM32F4" (at 0 5))
      (fp_rect (start -4 -4) (end 4 4) (layer "F.Fab") (width 0.12))
      (pad "1" smd rect (at -4.2 -1.5) (size 1.2 0.5) (layers "F.Cu" "F.Mask"))
    )
    (footprint "Capacitor_THT:CP_Radial_D10" (layer "F.Cu") (at 145 120 0)
      (property "Reference" "C1" (at 0 -5))
      (property "Value" "CAP_1000uF" (at 0 5))
      (fp_rect (start -4 -4) (end 4 4) (layer "F.Fab") (width 0.12))
      (pad "1" thru_hole circle (at -2 0) (size 1.6 1.6) (drill 0.8) (layers "*.Cu" "*.Mask"))
    )
    (zone (layers "F.Cu")
      (keepout (tracks not_allowed) (vias not_allowed) (copperpour not_allowed))
      (polygon (pts (xy 105 105) (xy 118 105) (xy 118 118) (xy 105 118)))
    )
  )`;

  // 1. Parse keepout zone in summary & 2D diagram
  const evalRes = evaluateKicadPcbSource(kicadWithKeepoutAndC1);
  assert.equal(evalRes.valid, true);
  assert.equal(evalRes.keepoutCount, 1, 'KiCad keepout zone must be counted');
  assert.equal(evalRes.diagram.keepouts.length, 1, 'KiCad keepout zone must appear in 2D SVG diagram');

  // 2. Build 3D StudioDoc: keepout volume created in doc.references.keepouts and components are grounded
  const built = buildKicadBoardStudioDoc(evalRes, { componentHeightOverrides: { C1: 16 } });
  assert.equal(built.keepoutCount, 1);
  assert.equal(built.doc.references?.keepouts.length, 1, 'keepout volume must populate doc.references.keepouts');
  assert.equal(built.doc.references?.keepouts[0]?.frame.origin[2], 1.6, 'F.Cu keepout must sit above PCB top z=1.6');
  assert.ok(
    (built.doc.instances ?? []).every(inst => inst.grounded === true),
    'imported PCB component instances must be grounded (no unconstrained -6 DOF warning)',
  );

  // 3. Auto-Enclosure + Fit Check passes at C1=16mm and includes keepout pair
  const enc = buildAutoEnclosureDocForPcb(built.doc);
  const fitPass = runPcbEnclosureFitCheckForDoc(enc.doc, enc.fitSpec);
  assert.equal(fitPass.fitStatus, 'pass', `expected PASS at C1=16mm, got ${fitPass.fitStatus}`);
  assert.ok(
    fitPass.assemblyPairs.some(p => p.aPath === 'pcb_keepout_1' && p.status === 'clear'),
    'keepout zone must be evaluated in PCB–Enclosure Fit Check',
  );

  // 4. Updating C1 height to 50mm (piercing enclosure ceiling) MUST immediately report FAIL
  const tallDoc = updatePcbComponentHeight(enc.doc, 'C1', 50);
  const freshFitSpec = buildAutoEnclosureFromPcb(tallDoc.pcb!).fitSpec;
  const fitFail = runPcbEnclosureFitCheckForDoc(tallDoc, freshFitSpec);
  assert.equal(fitFail.fitStatus, 'fail', 'C1=50mm piercing enclosure ceiling MUST return FAIL (never stale PASS)');
  assert.ok(fitFail.summary.clashes >= 1);
  assert.ok(
    fitFail.assemblyPairs.some(p => p.status === 'overlap' && /ceiling/i.test(p.reason)),
    'fit check pair must report enclosure ceiling height violation for C1',
  );

  // 5. Verify App.tsx clears interferenceHighlights on c.docGeneration change (New Document / switch)
  const { resolve } = await import('node:path');
  const appSrc = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.match(
    appSrc,
    /useEffect\(\(\)\s*=>\s*\{\s*setInterferenceHighlights\(null\);[\s\S]*?\},\s*\[c\.docGeneration\]\)/,
    'App.tsx must clear interferenceHighlights on c.docGeneration change',
  );
});

test('#1742 Real 3-step Undo/Redo round-trip: Blank -> Load 3D PCB -> Auto-Enclosure -> 1st Undo (PCB+U1/J1 intact) -> 1st Redo (PCB+Enclosure restored)', async () => {
  const { emptyDoc } = await import('@barocss/cad-model/doc');
  const { evaluateDoc } = await import('@barocss/cad-model/engine');
  const {
    AUTO_ENCLOSURE_BODY_KEY,
    buildAutoEnclosureDocForPcb,
    hasAutoEnclosureSolid,
  } = await import('../src/app/pcbEnclosureActions');
  const {
    KICAD_BOARD_PRESETS,
    buildKicadBoardStudioDoc,
    evaluateKicadPcbSource,
  } = await import('../../../packages/studio-plugin-labs-cae-showcase/src/ui/kicadPcbPanelModel');
  const { commitStudioModel } = await import('../src/state/studioModelCommit');
  const { adoptStudioDocument, canChangeStudioDocument } = await import('../src/state/studioDocumentAdoption');
  const { createWorkOwnership, invalidateWork, settleWorkReservation } = await import('../src/state/workOwnership');
  const { describeHistoryAction } = await import('../src/state/studioHistoryControls');

  type Doc = ReturnType<typeof emptyDoc>;
  let doc: Doc = emptyDoc();
  const docNow = { current: doc };
  const evaluatedRef = { current: doc };
  const markerNow: { current: number | null } = { current: null };
  const workOwnership = { current: createWorkOwnership<Doc, Doc>() };
  const workCompletion: { current: object | null } = { current: null };
  const replacement: { current: null } = { current: null };
  const undoFor: { current: import('../src/state/studioDocumentAdoption').StudioDocumentUndo | null } = { current: null };
  const shownVariant: { current: string | null } = { current: null };
  const discardRoute = { current: () => {} };
  const routeAcceptedHandoff = { current: null };
  const clipboard = { current: null };
  const referenceProblems = { current: new WeakMap() };
  let undoStack: import('../src/state/workOwnership').WorkHistory<Doc>[] = [];
  let redoStack: import('../src/state/workOwnership').WorkHistory<Doc>[] = [];
  let bodies: ReturnType<typeof evaluateDoc> extends { ok: true; bodies: infer B } ? B : never = [] as never;

  const commitReal = (next: Doc, capture: boolean, whole: boolean, authored: boolean): boolean => {
    const acceptanceScope = workOwnership.current.scope;
    const owner = {
      doc,
      docNow,
      acceptanceScope,
      replacement,
      workOwnership,
      workCompletion,
      undoFor,
      setToast: () => {},
    };
    const ok = commitStudioModel({
      next,
      mode: { capture, whole, authored, keepLater: true },
      source: { doc, marker: markerNow.current, bodies, evaluated: () => evaluatedRef.current },
      changes: {
        canChangeDocument: () => canChangeStudioDocument(owner),
        pushUndo: () => {
          undoFor.current = {
            entry: { doc: docNow.current, marker: markerNow.current },
            scope: acceptanceScope,
            base: doc,
            beforeInput: evaluatedRef.current,
          };
        },
        setDoc: (candidate, isWhole) => adoptStudioDocument(
          owner,
          {
            edit: { shownVariant, discardRoute, routeAcceptedHandoff },
            history: {
              clipboard,
              clearBodyClipboard: () => {},
              setUndo: upd => { undoStack = typeof upd === 'function' ? upd(undoStack) : upd; },
              setRedo: upd => { redoStack = typeof upd === 'function' ? upd(redoStack) : upd; },
            },
            install: {
              referenceProblems,
              setDocState: nextDoc => { doc = nextDoc; },
            },
          },
          candidate,
          isWhole,
        ),
        setMarker: m => { markerNow.current = m; },
        setDirty: () => {},
        setEditNode: () => {},
        retireBodies: () => { bodies = [] as never; },
        setSelection: () => {},
        setToast: () => {},
      },
    });
    if (ok) {
      const ev = evaluateDoc(doc, 1, 4, false);
      assert.ok(ev.ok, 'committed doc must evaluate cleanly');
      bodies = ev.bodies as never;
      evaluatedRef.current = doc;
      workOwnership.current = settleWorkReservation(workOwnership.current, doc, evaluatedRef.current);
      // Mark work finished as worker completion does
      workOwnership.current = { ...workOwnership.current, reservation: null, run: null };
    }
    return ok;
  };

  // Step 1: Load 3D PCB Solid (Sensor_Carrier_4L + U1 + J1)
  const evalRes = evaluateKicadPcbSource(KICAD_BOARD_PRESETS[0]!.source);
  const builtPcb = buildKicadBoardStudioDoc(evalRes);
  assert.equal(commitReal(builtPcb.doc, true, false, false), true, 'Step 1 PCB load commit must succeed');
  const pcbDocSnapshot = doc;
  assert.equal(undoStack.length, 1, 'undo stack must contain initial blank doc');
  assert.equal(bodies.length, 1, 'PCB load must produce 1 board solid body');
  assert.equal((doc.instances ?? []).length, 2, 'PCB load must preserve U1 and J1 instances');
  assert.equal(hasAutoEnclosureSolid(doc), false);

  // Step 2: Auto-Generate PCB Enclosure (Sensor_Carrier_4L + Enclosure_Base + U1 + J1)
  const encDraft = buildAutoEnclosureDocForPcb(doc);
  assert.equal(commitReal(encDraft.doc, true, false, true), true, 'Step 2 Auto-Enclosure commit must succeed');
  const encDocSnapshot = doc;
  assert.equal(undoStack.length, 2, 'Auto-Enclosure MUST push its own atomic undo step (stack depth 2)');
  assert.equal(redoStack.length, 0);
  assert.equal(bodies.length, 2, 'Auto-Enclosure must produce 2 solid bodies (PCB + Enclosure_Base)');
  assert.ok(AUTO_ENCLOSURE_BODY_KEY in doc.outputs);
  assert.equal(hasAutoEnclosureSolid(doc), true);

  // Step 3: 1st Undo -> removes ONLY Enclosure_Base, preserving Sensor_Carrier_4L + U1 & J1
  const undoEntry = undoStack.at(-1)!;
  assert.equal(describeHistoryAction(undoEntry.doc, doc, 'ko'), 'PCB 자동 인클로저');
  assert.equal(describeHistoryAction(undoEntry.doc, doc, 'en'), 'PCB Auto-Enclosure');
  workOwnership.current = invalidateWork(workOwnership.current);
  redoStack = [...redoStack, { doc, marker: markerNow.current }];
  undoStack = undoStack.slice(0, -1);
  doc = undoEntry.doc;
  docNow.current = doc;
  const evAfterUndo = evaluateDoc(doc, 1, 4, false);
  assert.ok(evAfterUndo.ok);
  assert.equal(doc, pcbDocSnapshot, '1st Undo must restore exact PCB doc snapshot');
  assert.equal(evAfterUndo.bodies.length, 1, '1st Undo must leave Sensor_Carrier_4L solid intact');
  assert.equal((doc.instances ?? []).length, 2, '1st Undo must preserve U1 and J1 component instances');
  assert.equal(hasAutoEnclosureSolid(doc), false, '1st Undo must remove Enclosure_Base');
  assert.equal(undoStack.length, 1, 'blank doc must still remain on undo stack');
  assert.equal(redoStack.length, 1, '1st Undo must populate redo stack with Enclosure doc (Redo MUST stay enabled)');

  // Step 4: 1st Redo -> restores exact PCB + Enclosure_Base cleanly
  const redoEntry = redoStack.at(-1)!;
  assert.equal(describeHistoryAction(doc, redoEntry.doc, 'ko'), 'PCB 자동 인클로저');
  workOwnership.current = invalidateWork(workOwnership.current);
  undoStack = [...undoStack, { doc, marker: markerNow.current }];
  redoStack = redoStack.slice(0, -1);
  doc = redoEntry.doc;
  docNow.current = doc;
  const evAfterRedo = evaluateDoc(doc, 1, 4, false);
  assert.ok(evAfterRedo.ok);
  assert.equal(doc, encDocSnapshot, '1st Redo must restore exact Enclosure doc snapshot');
  assert.equal(evAfterRedo.bodies.length, 2, '1st Redo must restore BOTH Sensor_Carrier_4L and Enclosure_Base');
  assert.equal((doc.instances ?? []).length, 2, '1st Redo must preserve U1 and J1 component instances');
  assert.equal(hasAutoEnclosureSolid(doc), true);
  assert.equal(redoStack.length, 0);
  assert.equal(undoStack.length, 2);
});

test('#2056 PCB auto-enclosure wall edit history label, KicadPcbPanel Undo sync, and KicadPcbSection overwrite guard', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const { describeHistoryAction } = await import('../src/state/studioHistoryControls');
  const { buildAutoEnclosureDocForPcb } = await import('../src/app/pcbEnclosureActions');
  const { buildKicadBoardStudioDoc, evaluateKicadPcbSource } = await import(
    '../../../packages/studio-plugin-labs-cae-showcase/src/ui/kicadPcbPanelModel'
  );

  const sampleKicad = `(kicad_pcb (version 20240108) (generator "pcbnew")
    (general (thickness 1.6))
    (title_block (title "Sensor Carrier 4L") (rev "2.1"))
    (layers (0 "F.Cu" signal) (31 "B.Cu" signal) (44 "Edge.Cuts" user))
    (gr_rect (start 0 0) (end 60 40) (layer "Edge.Cuts") (width 0.12))
  )`;
  const built = buildKicadBoardStudioDoc(evaluateKicadPcbSource(sampleKicad));
  const enc24 = buildAutoEnclosureDocForPcb(built.doc, { wallThicknessMM: 2.4 }).doc;
  const enc40 = buildAutoEnclosureDocForPcb(enc24, { wallThicknessMM: 4.0 }).doc;

  assert.equal(describeHistoryAction(enc24, enc40, 'ko'), 'PCB 인클로저 편집');
  assert.equal(describeHistoryAction(enc40, enc24, 'ko'), 'PCB 인클로저 편집');
  assert.equal(describeHistoryAction(enc24, enc40, 'en'), 'Edit PCB enclosure');

  const panelSrc = readFileSync(resolve(process.cwd(), 'src/ui/KicadPcbPanel.tsx'), 'utf8');
  assert.match(panelSrc, /useEffect\(\(\)\s*=>\s*\{\s*setWallMM\(savedWall\)/);

  const sectionSrc = readFileSync(
    resolve(process.cwd(), '../../packages/studio-plugin-labs-cae-showcase/src/ui/KicadPcbSection.tsx'),
    'utf8',
  );
  assert.match(sectionSrc, /data-kicad-overwrite-confirm="true"/);
  assert.match(sectionSrc, /commitBuiltPcb\(true\)/);
  assert.match(sectionSrc, /commitBuiltPcb\(false\)/);
});
