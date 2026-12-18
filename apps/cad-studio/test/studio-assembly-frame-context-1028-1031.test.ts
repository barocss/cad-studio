import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { FaceTable, MateKind } from '@barocss/cad-model/assembly';
import type { StudioDoc } from '@barocss/cad-model/doc';
import {
  filterCompatibleFaceEntries,
  localizeJointProblemMessage,
  localizeLinkMassIssueMessage,
  mateKindAcceptsOriginPlane,
  resolveUnifiedMateKinds,
} from '../src/assembly/mateUx';
import {
  buildStandardWeldmentCutListCsv,
  extractSceneFrameMembers,
} from '../src/ui/FrameStandardCatalogSection';
import { resolveBomDisplayItemName } from '../src/ui/BomPanel';
import {
  createDefaultDocumentTabs,
  resolveActiveDocumentTabContext,
  selectDocumentTab,
} from '../src/app/documentTabs';

const STUDIO_ROOT = resolve(import.meta.dirname, '..');

test('#1028: concentric/gear/slot filter out planes & hide origin planes', () => {
  const table = {
    'origin:xy': { kind: 'plane' },
    'n1.top': { kind: 'plane' },
    'n1.bore1': { kind: 'cylinder', radius: 5, outer: false },
    'n1.slot1': { kind: 'slot', length: 24, slotKind: 'straight' },
  } as unknown as FaceTable;
  const all = Object.keys(table);

  assert.equal(mateKindAcceptsOriginPlane('coincident'), true);
  assert.equal(mateKindAcceptsOriginPlane('concentric'), false);
  assert.equal(mateKindAcceptsOriginPlane('gear'), false);
  assert.equal(mateKindAcceptsOriginPlane('slot'), false);

  const concentric = filterCompatibleFaceEntries(all, table, 'concentric');
  assert.equal(concentric.usedFallback, false);
  assert.deepEqual(concentric.entries, ['n1.bore1']);

  const slot = filterCompatibleFaceEntries(all, table, 'slot');
  assert.equal(slot.usedFallback, false);
  assert.deepEqual(slot.entries, ['n1.bore1', 'n1.slot1']);

  const onlyPlanesTable = { 'n1.top': { kind: 'plane' } } as unknown as FaceTable;
  const fallback = filterCompatibleFaceEntries(['n1.top'], onlyPlanesTable, 'concentric');
  assert.equal(fallback.usedFallback, true);
  assert.deepEqual(fallback.entries, ['n1.top']);
});

test('#1028: resolveUnifiedMateKinds keeps edit dropdown aligned with creatable kinds', () => {
  const allKinds: MateKind[] = ['coincident', 'concentric', 'distance', 'angle', 'fastened', 'lock', 'gear', 'slot'];
  const unified = resolveUnifiedMateKinds(allKinds, ['concentric', 'gear'], 'coincident');
  assert.equal(unified[0], 'coincident');
  assert.equal(unified[1], 'concentric');
  assert.equal(unified[2], 'gear');
  assert.equal(unified.includes('lock'), false);
  assert.equal(unified.includes('slot'), true);
  assert.deepEqual(resolveUnifiedMateKinds(allKinds, [], 'lock'), ['lock']);
});

test('#1028: joint NOT_CONNECTED & massless errors localize cleanly without raw English', () => {
  const koAssemble = JSON.parse(
    readFileSync(resolve(STUDIO_ROOT, 'src/i18n/locales/ko/assemble.json'), 'utf8'),
  ) as Record<string, string>;
  const t = (key: string, vars?: Record<string, string | number>) => {
    let out = koAssemble[key] ?? key;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v));
    }
    return out;
  };

  const notConnected = localizeJointProblemMessage(
    { code: 'NOT_CONNECTED', message: 'Link Arm is not connected', parts: ['p2'] },
    id => (id === 'p2' ? '링크 암' : id),
    t,
  );
  assert.ok(notConnected.includes('링크 암'));
  assert.ok(!/not connected/i.test(notConnected));

  const massless = localizeLinkMassIssueMessage(
    { code: 'NO_BODY', message: 'base part is massless' },
    '베이스 파트',
    false,
    t,
  );
  assert.ok(massless.includes('베이스 파트'));
  assert.ok(!/massless/i.test(massless));
});

test('#1028 & #1029: live preview wiring and in-place clash highlight without panel replacement', () => {
  const useAssemblySrc = readFileSync(resolve(STUDIO_ROOT, 'src/assembly/useAssembly.ts'), 'utf8');
  assert.match(useAssemblySrc, /applyDraft\(\): boolean/);
  assert.match(useAssemblySrc, /clearSecondPick\(\): void/);
  assert.match(useAssemblySrc, /stagePick\(ref: MateRef\): void/);
  assert.match(useAssemblySrc, /addPick\(p, true\)/);

  const matePanelSrc = readFileSync(resolve(STUDIO_ROOT, 'src/ui/MatePanel.tsx'), 'utf8');
  assert.match(matePanelSrc, /data-mate-preview-ready="true"/);
  assert.match(matePanelSrc, /data-mate-apply="true"/);
  assert.match(matePanelSrc, /data-mate-repick="true"/);
  assert.match(matePanelSrc, /onPick=\{assembly\.stagePick\}/);

  const sdkSectionSrc = readFileSync(resolve(STUDIO_ROOT, 'src/ui/AssemblySdkInspectorSection.tsx'), 'utf8');
  assert.match(sdkSectionSrc, /data-sdk-clash-active=/);
  assert.match(sdkSectionSrc, /data-sdk-clash-detail="true"/);
  assert.match(sdkSectionSrc, /data-sdk-clash-clear="true"/);
  const pairFnMatch = /const handleSelectPair = [\s\S]*?\n  \};/.exec(sdkSectionSrc);
  assert.ok(pairFnMatch, 'handleSelectPair must exist');
  assert.ok(!pairFnMatch[0].includes('onSelectInstance'), 'handleSelectPair must not replace panel via onSelectInstance');

  const measureSrc = readFileSync(resolve(STUDIO_ROOT, 'src/ui/MeasurementInspector.tsx'), 'utf8');
  assert.match(measureSrc, /data-clash-active=/);
});

test('#1030: extractSceneFrameMembers expands FrameNode segments with inline MemberSection & computes BOM CSV', () => {
  const doc = {
    nodes: [
      {
        kind: 'frame',
        section: { kind: 'rect-tube', width: 40, height: 40, wall: 3 },
        corners: { default: 'mitre' },
        points: {
          p0: [0, 0, 0],
          p1: [1000, 0, 0],
          p2: [1000, 600, 0],
          p3: [0, 600, 0],
          p4: [0, 0, 800],
          p5: [1000, 0, 800],
          p6: [1000, 600, 800],
          p7: [0, 600, 800],
        },
        segments: [
          { id: 'leg1', from: 'p0', to: 'p4' },
          { id: 'leg2', from: 'p1', to: 'p5' },
          { id: 'leg3', from: 'p2', to: 'p6' },
          { id: 'leg4', from: 'p3', to: 'p7' },
          { id: 'rail1', from: 'p4', to: 'p5' },
          { id: 'rail2', from: 'p6', to: 'p7' },
          { id: 'cross1', from: 'p5', to: 'p6', section: { kind: 'rect-tube', width: 60, height: 40, wall: 3 } },
          { id: 'cross2', from: 'p7', to: 'p4', section: { kind: 'rect-tube', width: 60, height: 40, wall: 3 } },
        ],
      },
    ],
  } as unknown as StudioDoc;

  const rows = extractSceneFrameMembers(doc, []);
  assert.equal(rows.length, 3);
  const legRow = rows.find(r => r.code === 'SHS 40x40x3' && r.lengthMm === 800);
  const railRow = rows.find(r => r.code === 'SHS 40x40x3' && r.lengthMm === 1000);
  const crossRow = rows.find(r => r.code === 'RHS 60x40x3' && r.lengthMm === 600);
  assert.equal(legRow?.quantity, 4);
  assert.equal(railRow?.quantity, 2);
  assert.equal(crossRow?.quantity, 2);

  const summary = buildStandardWeldmentCutListCsv(rows);
  assert.equal(summary.itemCount, 8);
  assert.equal(summary.totalLengthMm, 4 * 800 + 2 * 1000 + 2 * 600);
  assert.ok(summary.totalMassKg > 15, `expected positive steel mass, got ${summary.totalMassKg}`);
  assert.ok(summary.csv.includes('SHS 40x40x3'));
  assert.ok(summary.csv.includes('RHS 60x40x3'));
});

test('#1031: BOM stale Bracket-01 bleed guard & active document tab context reconciliation', () => {
  const emptyAssemblyDoc = {
    nodes: [],
    instances: [{ id: 'p1', name: 'Housing', doc: { nodes: [] } }],
  } as unknown as StudioDoc;

  const resolved = resolveBomDisplayItemName(
    { item: 'Bracket-01', parts: ['base'] },
    { doc: emptyAssemblyDoc, docName: 'Motor Gearbox', basePartLabel: 'Base part' },
  );
  assert.equal(resolved.label, 'Motor Gearbox');

  const tabs = createDefaultDocumentTabs('2026-01-01T00:00:00Z');
  const misaligned = resolveActiveDocumentTabContext(tabs, 'Motor Gearbox', 'Assemble');
  assert.equal(misaligned.documentName, 'Motor Gearbox');
  assert.equal(misaligned.isWorkspaceAligned, false);
  assert.equal(misaligned.recommendedTabId, 'tab-assembly-1');

  const alignedTabs = selectDocumentTab(tabs, 'tab-assembly-1');
  const aligned = resolveActiveDocumentTabContext(alignedTabs, 'Motor Gearbox', 'Assemble');
  assert.equal(aligned.isWorkspaceAligned, true);
  assert.equal(aligned.activeTab.id, 'tab-assembly-1');

  const bomPanelSrc = readFileSync(resolve(STUDIO_ROOT, 'src/ui/BomPanel.tsx'), 'utf8');
  assert.match(bomPanelSrc, /data-bom-doc-context="true"/);
  const sdkPanelSrc = readFileSync(resolve(STUDIO_ROOT, 'src/ui/AssemblySdkInspectorSection.tsx'), 'utf8');
  assert.match(sdkPanelSrc, /data-sdk-assembly-doc-context="true"/);
});

test('EN/KO assemble.json key parity and 40KB budget', () => {
  const enRaw = readFileSync(resolve(STUDIO_ROOT, 'src/i18n/locales/en/assemble.json'), 'utf8');
  const koRaw = readFileSync(resolve(STUDIO_ROOT, 'src/i18n/locales/ko/assemble.json'), 'utf8');
  assert.ok(Buffer.byteLength(enRaw, 'utf8') < 40 * 1024);
  assert.ok(Buffer.byteLength(koRaw, 'utf8') < 40 * 1024);
  const enKeys = Object.keys(JSON.parse(enRaw) as Record<string, string>).sort();
  const koKeys = Object.keys(JSON.parse(koRaw) as Record<string, string>).sort();
  assert.deepEqual(koKeys, enKeys);
});
