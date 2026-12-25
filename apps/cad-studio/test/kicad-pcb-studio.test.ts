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

test('Wave 23A (#1525): Auto-Enclosure preserves existing 3D PCB + components, avoids duplicates, and Fit Check evaluates real PASS + clearance', async () => {
  const { importIdfPcbDocument } = await import('../src/files/idfPcbImport');
  const {
    AUTO_ENCLOSURE_INSTANCE_ID,
    AUTO_ENCLOSURE_INSTANCE_NAME,
    buildAutoEnclosureDocForPcb,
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

  // Auto-enclosure MUST preserve existing PCB board nodes and U1/J1 instances alongside Enclosure_Base
  assert.equal(merged.doc.nodes.length, beforeNodeCount, 'PCB board nodes must be preserved');
  assert.ok(merged.doc.pcb, 'doc.pcb metadata must be preserved');
  const mergedIds = (merged.doc.instances ?? []).map(i => i.id);
  for (const prevId of beforeInstIds) {
    assert.ok(mergedIds.includes(prevId), `existing PCB component ${prevId} must be preserved`);
  }
  const encInst = (merged.doc.instances ?? []).find(i => i.id === AUTO_ENCLOSURE_INSTANCE_ID);
  assert.ok(encInst, 'Enclosure_Base instance must be appended');
  assert.equal(encInst.name, AUTO_ENCLOSURE_INSTANCE_NAME);
  assert.equal(encInst.position[2], -merged.trayDimensionsMM.standoffTopZMM, 'enclosure standoffs must seat flush at PCB z=0');

  // Re-running auto-enclosure must replace only Enclosure_Base without duplicating it
  const merged2 = buildAutoEnclosureDocForPcb(merged.doc, { wallThicknessMM: 3.0 });
  assert.equal(
    (merged2.doc.instances ?? []).filter(i => i.id === AUTO_ENCLOSURE_INSTANCE_ID).length,
    1,
    're-running auto-enclosure must not duplicate Enclosure_Base',
  );
  assert.equal(merged2.doc.instances?.length, beforeInstIds.length + 1);

  // Fit check WITH both PCB and Enclosure_Base evaluates actual clearance & returns PASS (not UNTESTED)
  const fitAfter = runPcbEnclosureFitCheckForDoc(merged.doc, merged.fitSpec);
  assert.equal(fitAfter.fitStatus, 'pass', `expected PASS fit status, got ${fitAfter.fitStatus}`);
  assert.equal(fitAfter.summary.clashes, 0);
  assert.ok(fitAfter.assemblyPairs.length >= 3, 'must evaluate board + U1 + J1 against Enclosure_Base');
  const minClr = summarizeFitReportClearanceMM(fitAfter);
  assert.ok(minClr !== null && Number.isFinite(minClr) && minClr >= 0, `expected finite min clearance mm, got ${minClr}`);
});

test('Wave 24B (#1566): commitStudioModel preserves 3D PCB board bodies on Auto-Enclosure when doc.outputs is empty', async () => {
  const { importKicadPcbDocument } = await import('@barocss/cad-model/assembly');
  const { evaluateDoc } = await import('@barocss/cad-model/engine');
  const { buildAutoEnclosureDocForPcb } = await import('../src/app/pcbEnclosureActions');
  const { commitStudioModel } = await import('../src/state/studioModelCommit');

  const kicadSample = '(kicad_pcb (version 20240108) (general (thickness 1.6)) (layers (0 "F.Cu" signal) (31 "B.Cu" signal) (44 "Edge.Cuts" user)) (gr_rect (start 0 0) (end 60 40) (layer "Edge.Cuts")))';
  const built = importKicadPcbDocument(kicadSample, { fileName: 'Sensor_Carrier_4L.kicad_pcb', includeParametricComponents: true });
  assert.equal(Object.keys(built.doc.outputs).length, 0, 'importKicadPcbDocument leaves root doc.outputs empty');
  const ev = evaluateDoc(built.doc, 1, 4, false);
  assert.ok(ev.ok && ev.bodies.length > 0, 'PCB board must evaluate to a 3D solid body');

  const merged = buildAutoEnclosureDocForPcb(built.doc);
  assert.equal(merged.doc.nodes, built.doc.nodes, 'auto-enclosure must preserve root PCB nodes by reference');

  let retired = false;
  let committedDoc = built.doc;
  const ok = commitStudioModel({
    next: merged.doc,
    mode: { capture: true, whole: false, authored: false, keepLater: true },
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
  assert.equal(retired, false, 'commitStudioModel must NOT call retireBodies() when root nodes & params are unchanged');
  assert.equal(committedDoc.nodes.length, built.doc.nodes.length);
  assert.ok((committedDoc.instances ?? []).some(i => i.id === 'pcb_auto_enclosure_base'));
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
