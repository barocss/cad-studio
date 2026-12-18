import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  resolveAssemblyRibbonCommands,
  resolveManufactureRibbonCommands,
  resolveSimulateRibbonCommands,
} from '../src/utils/workspaceRibbonContext.ts';
import {
  saveWorkspaceContext,
  transitionWorkspaceContext,
} from '../src/utils/workspaceRoundTripContext.ts';
import { resolveWorkspaceEmptyStateCopy } from '../src/utils/assemblyEmptyStateCopy.ts';

describe('workspaceRibbonContext', () => {
  it('switches manufacture ribbon commands per sub-tab and highlights exact active tool in assembly', () => {
    const camCommands = resolveManufactureRibbonCommands('cam', 'cam.toolpath');
    assert.ok(camCommands.some((c) => c.id === 'cam.toolpath' && c.active));
    assert.ok(!camCommands.some((c) => c.id === 'print.slice'));

    const costCommands = resolveManufactureRibbonCommands('cost');
    assert.ok(costCommands.some((c) => c.id === 'cost.quote'));

    const simCommands = resolveSimulateRibbonCommands('sim.solve');
    assert.ok(simCommands.some((c) => c.id === 'sim.load'));
    assert.ok(simCommands.some((c) => c.id === 'sim.solve' && c.active));

    const mateRibbon = resolveAssemblyRibbonCommands('mate');
    assert.equal(mateRibbon.find((c) => c.id === 'asm.mate')?.active, true);
    assert.equal(mateRibbon.find((c) => c.id === 'asm.joint')?.active, false);

    const alignRibbon = resolveAssemblyRibbonCommands('align');
    assert.equal(alignRibbon.find((c) => c.id === 'asm.align')?.active, true);
    assert.equal(alignRibbon.find((c) => c.id === 'asm.bom')?.active, false);
    assert.equal(alignRibbon.find((c) => c.id === 'asm.bom')?.tier, 'advanced');
  });
});

describe('workspaceRoundTripContext', () => {
  it('restores assembly document, modal simulation study, and render tab across round trips', () => {
    let store = saveWorkspaceContext({}, 'assembly', {
      documentId: 'asm-6',
      selectedIds: ['inst-1'],
      activeInspectorTab: 'mates',
    });

    const toDesign = transitionWorkspaceContext({
      store,
      from: 'assembly',
      to: 'design',
      currentSnapshot: {
        documentId: 'asm-6',
        selectedIds: ['inst-1'],
        activeInspectorTab: 'mates',
      },
    });
    assert.equal(toDesign.shouldClearForeignInspector, true);
    assert.equal(toDesign.restoredContext, null);

    const backToAsm = transitionWorkspaceContext({
      store: toDesign.store,
      from: 'design',
      to: 'assembly',
      currentSnapshot: {
        documentId: 'part-1',
        selectedIds: ['face-top'],
        activeInspectorTab: 'face-inspector',
      },
    });
    assert.equal(backToAsm.restoredContext?.documentId, 'asm-6');
    assert.deepEqual(backToAsm.restoredContext?.selectedIds, ['inst-1']);
    assert.equal(backToAsm.restoredContext?.activeInspectorTab, 'mates');
    assert.equal(backToAsm.shouldClearForeignInspector, false);

    store = saveWorkspaceContext(backToAsm.store, 'simulate', {
      documentId: 'part-1',
      selectedIds: [],
      activeInspectorTab: 'study',
      simulationStudyType: 'modal',
      simulationLoadDirection: 'z',
    });
    const backToSim = transitionWorkspaceContext({
      store,
      from: 'design',
      to: 'simulate',
      currentSnapshot: {
        documentId: 'part-1',
        selectedIds: [],
        activeInspectorTab: 'features',
      },
    });
    assert.equal(backToSim.restoredContext?.simulationStudyType, 'modal');
    assert.equal(backToSim.restoredContext?.simulationLoadDirection, 'z');
  });
});

describe('assemblyEmptyStateCopy', () => {
  it('shows assembly-first insert part actions instead of part studio sketch copy', () => {
    const ko = resolveWorkspaceEmptyStateCopy('assembly', 'ko');
    assert.equal(ko.title, '빈 어셈블리');
    assert.equal(ko.primaryActionLabel, '부품 삽입');
    assert.equal(ko.primaryActionCommandId, 'assembly.insert-part');
    assert.match(ko.canvasHint, /부품 삽입/);

    const en = resolveWorkspaceEmptyStateCopy('assembly', 'en');
    assert.equal(en.primaryActionLabel, 'Insert Part');
    assert.equal(en.secondaryActionLabel, 'Open Library');
  });
});
