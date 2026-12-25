import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyDoc, starterDoc, withNode } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { describeHistoryAction } from '../src/state/studioHistoryControls';
import { readUnifiedConfigurationRows, syncRowsToDocDesignTable } from '../src/ui/designTablePanelModel';
import {
  applyMasterConfigToDerivedDoc,
  DERIVED_MIRROR_OPTIONS,
  DERIVED_SCALE_PRESETS,
  formatDerivedPartError,
  readDerivedLinkStatuses,
  resolveMasterDocsForDerivedLinks,
  runBreakDerivedLink,
  runDeriveFromMaster,
  runSyncDerivedLink,
  summarizeDerivedLinkTransform,
} from '../src/ui/derivedPartPanelModel';

test('DerivedPartPanel model derives mirrored/scaled child part, inspects status, syncs & breaks link cleanly', () => {
  assert.equal(DERIVED_MIRROR_OPTIONS.length, 4);
  assert.ok(DERIVED_SCALE_PRESETS.includes(1.02));

  const master = starterDoc();
  const res = runDeriveFromMaster(master, {
    masterId: 'master_1',
    masterLabel: 'Bracket Master',
    mirror: 'yz',
    scale: 1.02,
    translateX: 0,
    includeParameters: true,
    insertIntoCurrent: false,
  });

  assert.equal(res.doc.derivedLinks?.length, 1);
  assert.equal(res.link.masterId, 'master_1');
  assert.ok(summarizeDerivedLinkTransform(res.link).includes('Mirror YZ'));
  assert.ok(summarizeDerivedLinkTransform(res.link).includes('1.02×'));

  // Derived child evaluates cleanly with ~1.02^3 volume scaling
  const masterEval = evaluateDoc(master, 1, 6, false);
  const childEval = evaluateDoc(res.doc, 2, 6, false);
  assert.equal(masterEval.ok, true);
  assert.equal(childEval.ok, true);
  if (masterEval.ok && childEval.ok) {
    const ratio = (childEval.bodies[0].volume ?? 0) / (masterEval.bodies[0].volume ?? 1);
    assert.ok(Math.abs(ratio - Math.pow(1.02, 3)) < 0.01, `expected ~1.0612 volume ratio, got ${ratio}`);
  }

  // Link status is up-to-date against master snapshot
  const statuses = readDerivedLinkStatuses(res.doc, { master_1: master });
  assert.equal(statuses.length, 1);
  assert.equal(statuses[0].status, 'up-to-date');

  // Sync returns unchanged when master hasn't changed
  const synced = runSyncDerivedLink(res.doc, master, res.link.id);
  assert.equal(synced.changed, false);

  // Break link preserves geometry while removing derivedLinks metadata
  const broken = runBreakDerivedLink(res.doc, res.link.id);
  assert.equal(broken.derivedLinks, undefined);
  const brokenEval = evaluateDoc(broken, 3, 6, false);
  assert.equal(brokenEval.ok, true);
});

test('Derived child part preserves master Design Table configurations, switches master configs & reports accurate Undo label (#1675)', () => {
  const base = starterDoc();
  const baseParams = { ...base.parameters, arm_len: 80, width: 36 };
  let master = { ...base, parameters: baseParams };
  master = syncRowsToDocDesignTable(
    master,
    [
      { name: 'Config A', parameters: { ...baseParams, arm_len: 80, width: 36 } },
      { name: 'Config B', parameters: { ...baseParams, arm_len: 130, width: 36 } },
    ],
    'Config A',
  );

  const derived = runDeriveFromMaster(master, {
    masterId: 'master_cfg',
    masterLabel: 'Active Master',
    mirror: 'yz',
    scale: 1,
    translateX: 0,
    includeParameters: true,
    insertIntoCurrent: false,
  });

  // Design table must NOT collapse to a single Baseline row
  const childRows = readUnifiedConfigurationRows(derived.doc);
  assert.deepEqual(childRows.map((r) => r.name), ['Config A', 'Config B']);

  // Switching master configuration updates derived child parameters & activeConfigurationId
  const cfgB = childRows.find((r) => r.name === 'Config B')!;
  const switched = applyMasterConfigToDerivedDoc(derived.doc, master, derived.link.id, cfgB);
  assert.equal(switched.doc.parameters.arm_len, 130);
  const activeRow = switched.doc.designTable?.rows.find(
    (r) => r.rowId === switched.doc.designTable?.activeConfigurationId,
  );
  assert.equal(activeRow?.name, 'Config B');

  // Undo/Redo action label must say Derive Child Part (하위 파트 파생), NEVER "필렛 R3 삭제"
  assert.equal(describeHistoryAction(master, derived.doc, 'ko'), '하위 파트 파생');
  assert.equal(describeHistoryAction(master, derived.doc, 'en'), 'Derive Child Part');
});

test('#1760: Derived Part is searchable in Ctrl+K Command Palette in both KO (파생 파트) and EN (Derived)', async () => {
  const { DERIVED_PART_COMMAND, PALETTE_EXTRA } = await import('../src/app/studioConstants');
  const { localizedCommandTooltipLabel } = await import('../src/ui/commandI18n');
  const { t: studioT } = await import('../src/i18n/studioI18n');
  const entry = PALETTE_EXTRA.find(c => c.id === DERIVED_PART_COMMAND.id);
  assert.ok(entry, 'DERIVED_PART_COMMAND must be registered in PALETTE_EXTRA');
  assert.ok(entry.keywords?.includes('파생'), 'must match Korean search query "파생"');
  assert.ok(entry.keywords?.toLowerCase().includes('derived'), 'must match English search query "Derived"');
  const koT = ((key: Parameters<typeof studioT>[1], vars?: Parameters<typeof studioT>[2]) => studioT('ko', key, vars)) as Parameters<typeof localizedCommandTooltipLabel>[1];
  assert.equal(localizedCommandTooltipLabel(entry, koT, 'ko'), '파생 파트');
});

test('#1780: same-document linked copy tracks live master edits, syncs cleanly, and config switch does not pollute host parameters', async () => {
  const { t: studioT } = await import('../src/i18n/studioI18n');
  let master = emptyDoc();
  master = {
    ...master,
    parameters: { width_mm: 60 },
  };
  master = withNode(master, { kind: 'box', size: [60, 40, 20], origin: [0, 0, 0] });
  master = syncRowsToDocDesignTable(
    master,
    [
      { id: 'r1', name: 'Compact', params: { width_mm: 60 } },
      { id: 'r2', name: 'SolidHeavy', params: { width_mm: 90 } },
    ],
    'Compact',
  );

  // Insert linked copy into current document (selfMaster === true)
  const inserted = runDeriveFromMaster(master, {
    masterId: 'master_self',
    masterLabel: 'Active Master',
    mirror: 'yz',
    scale: 1.5,
    translateX: 80,
    includeParameters: true,
    insertIntoCurrent: true,
  });
  assert.equal(inserted.link.selfMaster, true);

  // Edit master parameter in the same document: 60 -> 75
  const editedDoc = {
    ...inserted.doc,
    parameters: { ...inserted.doc.parameters, width_mm: 75 },
  };
  const resolvedMasters = resolveMasterDocsForDerivedLinks(editedDoc, { master_self: master });
  assert.equal(resolvedMasters.master_self, editedDoc, 'selfMaster link must resolve against live doc');
  const statuses = readDerivedLinkStatuses(editedDoc, resolvedMasters);
  assert.equal(statuses[0]?.status, 'out-of-date', 'editing master parameter must flip selfMaster link to out-of-date');

  // Sync updates derived link against live doc without losing master parameters
  const synced = runSyncDerivedLink(editedDoc, resolvedMasters.master_self, inserted.link.id);
  assert.equal(synced.changed, true);
  assert.equal(synced.doc.parameters.width_mm, 75);

  // Switching master configuration on selfMaster link must NOT overwrite host doc parameters or active config
  const solidHeavy = readUnifiedConfigurationRows(synced.doc).find((r) => r.name === 'SolidHeavy')!;
  const switched = applyMasterConfigToDerivedDoc(synced.doc, synced.doc, inserted.link.id, solidHeavy);
  assert.equal(switched.doc.parameters.width_mm, 75, 'host master width_mm must NOT be polluted to 90');
  const hostActiveRow = switched.doc.designTable?.rows.find(
    (r) => r.rowId === switched.doc.designTable?.activeConfigurationId,
  );
  assert.equal(hostActiveRow?.name, 'Compact', 'host active configuration must remain Compact');

  // Localized error & transform summary
  const koT = (key: Parameters<typeof studioT>[1], vars?: Record<string, string | number>) => studioT('ko', key, vars);
  assert.equal(formatDerivedPartError(new Error('Scale factor must be a positive number.'), koT as never), '배율은 0보다 큰 양수여야 합니다.');
  assert.equal(summarizeDerivedLinkTransform(inserted.link, koT as never), 'YZ 미러 · 1.5× · X 오프셋 80 mm');
});
