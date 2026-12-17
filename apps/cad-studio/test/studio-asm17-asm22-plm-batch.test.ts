import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, withNode, type PartInstance, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import { encodeStudioFile, readStudioFile } from '@barocss/cad-model/engine/container';
import { makeVersion, makeVersions } from '@barocss/cad-model/versions/log';
import {
  clearLastSavedSnapshot,
  clearRecovery,
  offerRecovery,
  readLastSavedSnapshot,
  settleRecovery,
  writeLastSavedSnapshot,
  writeRecovery,
} from '../src/app/recovery';
import { countDocumentSolids, formatBcadSaveToast } from '../src/files/exportToastFormat';
import { STUDIO_COMMANDS } from '../src/app/commands/commandRegistry';
import { StudioNoticeStack } from '../src/ui/StudioNoticeStack';
import {
  activateNamedDisplayStateOnDoc,
  saveNamedDisplayStateOnDoc,
} from '../src/app/v0524DocumentStates';
import {
  DesignTableCsvValidationError,
  exportRowsToCsv,
  importRowsFromCsv,
  parseDesignTableCsvChecked,
} from '../src/ui/designTablePanelModel';
import { DesignTablePanel } from '../src/ui/DesignTablePanel';
import {
  derivePlmCheckInPayload,
  derivePlmPartId,
  incrementRevisionLabel,
} from '../src/storage/plmCheckInDerivation';
import { PlmVaultPanel } from '../src/ui/PlmVaultPanel';

class MemoryStorage {
  map = new Map<string, string>();
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, v); }
  removeItem(k: string) { this.map.delete(k); }
}

function makeBoxDoc(w = 40, d = 30, h = 10): StudioDoc {
  let doc = emptyDoc();
  const s = withNode(doc, { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [w, d] });
  doc = withNode(s, { kind: 'extrude', sketch: s.nodes.length - 1, height: h });
  return doc;
}

function makeInstance(id: string, name: string, x: number, extra?: Partial<PartInstance>): PartInstance {
  return {
    id,
    name,
    doc: makeBoxDoc(20, 20, 10),
    position: [x, 0, 0],
    rotation: [0, 0, 0],
    ...extra,
  };
}

// ============================================================================
// #754 (ASM-17): Post-save return path, toast solid count, Open/Ctrl+O, Display State restore
// ============================================================================

test('#754 post-save return snapshot survives clearRecovery and offers saved doc on reload', () => {
  const storage = new MemoryStorage();
  (globalThis as unknown as { localStorage: MemoryStorage }).localStorage = storage;

  const assemblyDoc: StudioDoc = {
    ...makeBoxDoc(50, 40, 10),
    instances: [
      makeInstance('inst-1', 'Flange A', 0),
      makeInstance('inst-2', 'Flange B', 60),
    ],
    mates: [
      {
        id: 'mate-1',
        kind: 'coincident',
        a: { part: 'inst-1', face: 'f0' },
        b: { part: 'inst-2', face: 'f1' },
      } as unknown as NonNullable<StudioDoc['mates']>[number],
    ],
  };

  // Simulate local save: unsaved recovery is cleared, last-saved return snapshot is written
  assert.equal(writeRecovery('AssemblyWork', assemblyDoc), 'ok');
  clearRecovery();
  assert.equal(writeLastSavedSnapshot('AssemblyWork', assemblyDoc), 'ok');

  // Reloading Studio calls offerRecovery() -> returns the last-saved document with kind='saved'
  const offered = offerRecovery();
  assert.ok(offered !== null, 'expected saved return snapshot to be offered');
  assert.equal(offered.kind, 'saved');
  assert.equal(offered.fileName, 'AssemblyWork');
  assert.equal(offered.doc.instances?.length, 2);
  assert.equal(offered.doc.mates?.length, 1);

  // StudioNoticeStack renders the saved return-path banner cleanly
  const html = renderToStaticMarkup(
    React.createElement(StudioNoticeStack, {
      doc: assemblyDoc,
      recovery: offered,
      notice: null,
      restoreRecovery: () => {},
      discardRecovery: () => {},
      children: null,
    }),
  );
  assert.match(html, /data-recovery-kind="saved"/);
  assert.match(html, /AssemblyWork/);

  // Unsaved crash recovery takes priority over last-saved snapshot when both exist
  const newerUnsaved = makeBoxDoc(80, 20, 12);
  assert.equal(writeRecovery('UnsavedEdit', newerUnsaved), 'ok');
  const offeredUnsaved = offerRecovery();
  assert.equal(offeredUnsaved?.fileName, 'UnsavedEdit');
  assert.notEqual(offeredUnsaved?.kind, 'saved');

  // Settling clears both offered unsaved and last-saved snapshots
  settleRecovery();
  assert.equal(readLastSavedSnapshot(), null);
  assert.equal(offerRecovery(), null);
  clearLastSavedSnapshot();
});

test('#754 toast solid count accurately includes non-suppressed assembly instances', () => {
  const baseDoc = makeBoxDoc(40, 30, 10);
  const evalBase = evaluateDoc(baseDoc, 1);
  assert.equal(evalBase.ok, true);
  if (!evalBase.ok) assert.fail('Expected base evaluation ok');

  const assemblyDoc: StudioDoc = {
    ...baseDoc,
    instances: [
      makeInstance('inst-a', 'Pin A', 0),
      makeInstance('inst-b', 'Pin B', 30),
      makeInstance('inst-sup', 'Suppressed Pin', 60, { suppressed: true }),
    ],
  };

  // Fallback counting without instanceBodies map still counts 1 base + 2 active instances = 3
  assert.equal(countDocumentSolids(assemblyDoc, evalBase.bodies), 3);

  // Counting with evaluated instanceBodies map counts exact evaluated bodies per active instance
  const instEval = evaluateDoc(makeBoxDoc(10, 10, 10), 1);
  assert.equal(instEval.ok, true);
  if (!instEval.ok) assert.fail('Expected instance eval ok');
  const instanceBodies = new Map<string, { bodies: readonly BodyResult[] }>([
    ['inst-a', { bodies: instEval.bodies }],
    ['inst-b', { bodies: [...instEval.bodies, ...instEval.bodies] }], // 2-body sub-part
    ['inst-sup', { bodies: instEval.bodies }], // suppressed -> excluded
  ]);
  assert.equal(countDocumentSolids(assemblyDoc, evalBase.bodies, instanceBodies), 4);

  // Assembly with 0 base bodies and 2 instances reports 2 solids (not 0!)
  const instancesOnly: StudioDoc = {
    ...emptyDoc(),
    instances: [makeInstance('inst-1', 'Part 1', 0), makeInstance('inst-2', 'Part 2', 40)],
  };
  const count = countDocumentSolids(instancesOnly, []);
  assert.equal(count, 2);
  const koToast = formatBcadSaveToast({ fileName: 'asm.bcad', bytes: 76_000, solidCount: count, locale: 'ko' });
  assert.match(koToast.hint, /솔리드 2개/);
  const enToast = formatBcadSaveToast({ fileName: 'asm.bcad', bytes: 76_000, solidCount: count, locale: 'en' });
  assert.match(enToast.hint, /2 solids/);
});

test('#754 .bcad round-trip preserves instances/mates and Ctrl+O (general.open) is registered', async () => {
  const doc: StudioDoc = {
    ...makeBoxDoc(30, 30, 10),
    instances: [makeInstance('i1', 'Mount', 0), makeInstance('i2', 'Cover', 35)],
    mates: [
      {
        id: 'm1',
        kind: 'coincident',
        a: { part: 'i1', face: 'top' },
        b: { part: 'i2', face: 'bottom' },
      } as unknown as NonNullable<StudioDoc['mates']>[number],
    ],
  };
  const encoded = encodeStudioFile(doc);
  const decoded = await readStudioFile(encoded);
  assert.equal(decoded.doc.instances?.length, 2);
  assert.equal(decoded.doc.mates?.length, 1);

  // Verify general.open is registered globally and bound to Mod+O
  const openCmd = STUDIO_COMMANDS.find((c) => c.id === 'general.open');
  assert.ok(openCmd, 'general.open command must be registered');
  assert.equal(openCmd.globalInInput, true);
  const barocssKeymap = JSON.parse(
    readFileSync(resolve(process.cwd(), 'src/app/commands/keymaps/barocss.json'), 'utf8'),
  ) as { overrides: Record<string, string[]> };
  assert.deepEqual(barocssKeymap.overrides['general.open'], ['Mod+O']);
});

test('#754 clicking an active saved Display State restores body, instance visibility, and shading mode', () => {
  let doc: StudioDoc = {
    ...makeBoxDoc(40, 20, 10),
    bodies: { 'body-0': { hidden: false, color: '#3b82f6' } },
    instances: [
      makeInstance('inst-1', 'Cover', 0, { hidden: true }),
      makeInstance('inst-2', 'Base', 30, { hidden: false }),
    ],
  };

  // Save display state with Cover hidden and wireframe shading
  const saved = saveNamedDisplayStateOnDoc(doc, 'Internal View', { displayMode: 'wireframe' });
  doc = saved.doc;
  assert.equal(doc.activeDisplayStateId, saved.state.id);

  // User manually shows Cover and hides Base while activeDisplayStateId is still saved.state.id
  doc = {
    ...doc,
    bodies: { 'body-0': { hidden: true } },
    instances: doc.instances!.map((i) => ({ ...i, hidden: i.id === 'inst-2' })),
  };

  // Clicking the saved display state again activates saved.state.id (must NOT toggle to null!)
  const restored = activateNamedDisplayStateOnDoc(doc, saved.state.id);
  assert.equal(restored.doc.activeDisplayStateId, saved.state.id);
  assert.equal(restored.displayMode, 'wireframe');
  assert.equal(restored.doc.bodies?.['body-0']?.hidden, false);
  assert.equal(restored.doc.bodies?.['body-0']?.color, '#3b82f6');
  assert.equal(restored.doc.instances?.find((i) => i.id === 'inst-1')?.hidden, true);
  assert.equal(restored.doc.instances?.find((i) => i.id === 'inst-2')?.hidden, undefined);

  // Verify ViewDisplayControls always activates state.id on click
  const controlsSrc = readFileSync(resolve(process.cwd(), 'src/ui/ViewDisplayControls.tsx'), 'utf8');
  assert.match(controlsSrc, /activateNamedDisplayStateOnDoc\(doc,\s*state\.id\)/);
  assert.doesNotMatch(controlsSrc, /activateNamedDisplayStateOnDoc\(doc,\s*isActive \? null : state\.id\)/);
});

// ============================================================================
// #759 (ASM-22): Configuration Table CSV External Round-Trip & Coded Rejection
// ============================================================================

test('#759 CSV round-trip preserves rows, parameter values, metadata, and $STATE@feature suppression states', () => {
  const originalRows = [
    {
      name: 'Standard',
      partNumber: 'PN-100',
      material: 'Aluminum 6061',
      densityGPerCm3: 2.7,
      parameters: { length: 80, width: 40, thickness: 6 },
      suppressed: { hole1: false, fillet1: false },
    },
    {
      name: 'Lightweight',
      partNumber: 'PN-101',
      material: 'Aluminum 6061',
      densityGPerCm3: 2.7,
      parameters: { length: 65, width: 32, thickness: 4.5 },
      suppressed: { hole1: true, fillet1: false },
    },
    {
      name: 'Blank, "Raw"',
      parameters: { length: 80, width: 40, thickness: 6 },
      suppressed: { hole1: true, fillet1: true },
    },
  ];

  // Round-trip including UTF-8 BOM (as exported by external spreadsheet tools)
  const csv = `\uFEFF${exportRowsToCsv(originalRows)}`;
  const parsed = parseDesignTableCsvChecked(csv);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) assert.fail(`Expected valid CSV, got ${parsed.error.code}: ${parsed.error.message}`);

  assert.equal(parsed.rows.length, 3);
  assert.deepEqual(parsed.rows[0].parameters, originalRows[0].parameters);
  assert.deepEqual(parsed.rows[0].suppressed, { hole1: false, fillet1: false });
  assert.equal(parsed.rows[0].partNumber, 'PN-100');
  assert.equal(parsed.rows[0].material, 'Aluminum 6061');
  assert.equal(parsed.rows[0].densityGPerCm3, 2.7);

  assert.deepEqual(parsed.rows[1].parameters, originalRows[1].parameters);
  assert.deepEqual(parsed.rows[1].suppressed, { hole1: true, fillet1: false });

  assert.equal(parsed.rows[2].name, 'Blank, "Raw"');
  assert.deepEqual(parsed.rows[2].suppressed, { hole1: true, fillet1: true });
});

test('#759 malformed CSV inputs are rejected with structured error codes', () => {
  const cases: readonly { readonly name: string; readonly csv: string; readonly expectedCode: string }[] = [
    { name: 'empty', csv: '   \n  ', expectedCode: 'CSV_EMPTY' },
    { name: 'unclosed quote', csv: 'Configuration,width\n"Broken,40', expectedCode: 'CSV_UNCLOSED_QUOTE' },
    { name: 'missing Configuration column', csv: 'Name,width\nBase,40', expectedCode: 'CSV_MISSING_CONFIGURATION_COLUMN' },
    { name: 'duplicate header', csv: 'Configuration,width,WIDTH\nBase,40,50', expectedCode: 'CSV_DUPLICATE_HEADER' },
    { name: 'no rows', csv: 'Configuration,width\n', expectedCode: 'CSV_NO_ROWS' },
    { name: 'duplicate configuration name', csv: 'Configuration,width\nBase,40\nbase,50', expectedCode: 'CSV_DUPLICATE_CONFIGURATION' },
    { name: 'invalid density', csv: 'Configuration,Density_g_cm3\nBase,-2.7', expectedCode: 'CSV_INVALID_DENSITY' },
    { name: 'invalid suppression token', csv: 'Configuration,$STATE@hole1\nBase,MAYBE', expectedCode: 'CSV_INVALID_SUPPRESSION_STATE' },
    { name: 'non-numeric parameter', csv: 'Configuration,width\nBase,abc', expectedCode: 'CSV_INVALID_NUMBER' },
  ];

  for (const tc of cases) {
    const res = parseDesignTableCsvChecked(tc.csv);
    assert.equal(res.ok, false, `Case "${tc.name}" must fail`);
    if (res.ok) continue;
    assert.equal(res.error.code, tc.expectedCode, `Case "${tc.name}" code mismatch`);

    assert.throws(
      () => importRowsFromCsv(tc.csv),
      (err: unknown) => err instanceof DesignTableCsvValidationError && err.code === tc.expectedCode,
      `importRowsFromCsv must throw DesignTableCsvValidationError(${tc.expectedCode})`,
    );
  }

  // DesignTablePanel renders cleanly without third-party trademarks
  const panelHtml = renderToStaticMarkup(
    React.createElement(DesignTablePanel, {
      doc: makeBoxDoc(),
      onApplyDoc: () => {},
    }),
  );
  assert.match(panelHtml, /data-cad-panel="design-table"/);
  const panelSrc = readFileSync(resolve(process.cwd(), 'src/ui/DesignTablePanel.tsx'), 'utf8');
  assert.match(panelSrc, /data-cad-action="design-table-csv-download"/);
  assert.match(panelSrc, /data-cad-action="design-table-csv-upload"/);
});

// ============================================================================
// #762 (P2): PLM Check-In Auto-Derivation (Zero Hardcoding)
// ============================================================================

test('#762 derivePlmCheckInPayload derives partId, revision, mass, cost, BOM children, and ECO gates from real doc', () => {
  const partDoc = makeBoxDoc(50, 40, 10); // 20,000 mm³ = 20 cm³ -> ~54.0 g in aluminum (2.7 g/cm³)
  const docWithAssembly: StudioDoc = {
    ...partDoc,
    instances: [
      makeInstance('inst-1', 'Bearing Cap', 0, { linked: { path: 'Bearing-Cap.bcad', version: 'C' } } as Partial<PartInstance>),
      makeInstance('inst-2', 'Bearing Cap', 40, { linked: { path: 'Bearing-Cap.bcad', version: 'C' } } as Partial<PartInstance>),
      makeInstance('inst-3', 'Spacer', 80),
    ],
    mates: [
      {
        id: 'mate-cap-1',
        kind: 'coincident',
        a: { part: 'inst-1', face: 'f0' },
        b: { part: 'inst-3', face: 'f1' },
      } as unknown as NonNullable<StudioDoc['mates']>[number],
    ],
  };

  let log = makeVersions(partDoc, { at: '2026-12-16T00:00:00.000Z', name: 'Initial' });
  log = makeVersion(log, docWithAssembly, { at: '2026-12-16T01:00:00.000Z', name: 'Added instances' }).log;

  // 1. Fresh check-in with no vault history derives ASM-GEARBOX-HOUSING, rev B from 2 VersionLog entries, real mass/cost & BOM children
  const derived = derivePlmCheckInPayload({
    doc: docWithAssembly,
    activePartName: 'Gearbox-Housing.bcad',
    versionLog: log,
    author: 'k.park',
    assemblyInterferenceCount: 0,
  });

  assert.equal(derived.partId, 'ASM-GEARBOX-HOUSING');
  assert.equal(derived.revision, 'B');
  assert.equal(derived.parentRevision, undefined);
  assert.equal(derived.name, 'Gearbox-Housing');
  assert.equal(derived.author, 'k.park');
  assert.equal(derived.processCategory, 'assembly');
  assert.ok(derived.unitMassG > 50, `expected derived mass > 50g, got ${derived.unitMassG}`);
  assert.ok(derived.unitCostUsd > 0, `expected derived cost > 0, got ${derived.unitCostUsd}`);
  assert.notEqual(derived.unitMassG, 43.2);
  assert.notEqual(derived.unitCostUsd, 13.9);
  assert.deepEqual(derived.linkedDrawingIds, []);
  assert.deepEqual(derived.linkedSimIds, []);
  assert.deepEqual(derived.linkedMateIds, ['mate-cap-1']);
  assert.deepEqual(derived.children, [
    { partId: 'PRT-BEARING-CAP', revision: 'C', qty: 2 },
    { partId: 'PRT-SPACER', revision: 'A', qty: 1 },
  ]);
  assert.deepEqual(derived.gateChecks, {
    brepValid: true,
    dfmCriticalCount: 0,
    assemblyInterferenceCount: 0,
  });

  // 2. When vault already has rev B for ASM-GEARBOX-HOUSING, next check-in increments to C with parentRevision B
  const nextDerived = derivePlmCheckInPayload({
    doc: docWithAssembly,
    activePartName: 'Gearbox-Housing.bcad',
    vaultRevisions: [
      {
        partId: 'ASM-GEARBOX-HOUSING',
        revision: 'B',
        name: 'Gearbox-Housing',
        unitMassG: derived.unitMassG,
        state: 'RELEASED',
        children: [],
        approvers: [],
        requiredApprovals: 1,
      },
    ],
  });
  assert.equal(nextDerived.revision, 'C');
  assert.equal(nextDerived.parentRevision, 'B');

  // 3. Revision increment edge cases
  assert.equal(incrementRevisionLabel('A'), 'B');
  assert.equal(incrementRevisionLabel('Z'), 'AA');
  assert.equal(incrementRevisionLabel('R2'), 'R3');
  assert.equal(derivePlmPartId('Valve-Plate.bcad', false), 'PRT-VALVE-PLATE');

  // 4. PlmVaultPanel source has zero hardcoded demo values and renders derived readout
  const plmSrc = readFileSync(resolve(process.cwd(), 'src/ui/PlmVaultPanel.tsx'), 'utf8');
  for (const forbidden of ['PRT-BRACKET-01', 'Motor Mount Bracket', "'alice'", "'lead-eng'", '43.2', '13.9', 'DWG-BRACKET-01', 'SIM-FEA-01']) {
    assert.equal(plmSrc.includes(forbidden), false, `PlmVaultPanel.tsx must not contain hardcoded ${forbidden}`);
  }

  const plmHtml = renderToStaticMarkup(
    React.createElement(PlmVaultPanel, {
      baseUrl: 'http://127.0.0.1:52099',
      doc: partDoc,
      activePartName: 'Servo-Flange.bcad',
      author: 'm.lee',
    }),
  );
  assert.match(plmHtml, /value="PRT-SERVO-FLANGE"/);
  assert.match(plmHtml, /value="A"/);
  assert.match(plmHtml, /data-plm-derived-summary="true"/);
  assert.match(plmHtml, /B-Rep OK/);
});

test('#754 EN/KO recovery return-path i18n keys exist and remain synchronized', async () => {
  const { STUDIO_I18N_DICTIONARY, findMissingI18nKeys } = await import('../src/i18n/studioI18n');
  for (const key of ['recovery.savedTitle', 'recovery.savedHint', 'recovery.reopen'] as const) {
    assert.ok(STUDIO_I18N_DICTIONARY.en[key]?.trim().length > 0, `Missing EN key: ${key}`);
    assert.ok(STUDIO_I18N_DICTIONARY.ko[key]?.trim().length > 0, `Missing KO key: ${key}`);
  }
  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `EN/KO i18n parity drift: ${JSON.stringify(parity)}`);
});
