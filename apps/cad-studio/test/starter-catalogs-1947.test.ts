import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDoc, starterDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { commands, type Ctx } from '@barocss/cad-model/app';
import { classifyCommandPrereq } from '../src/app/commandPrereq';
import {
  catalogKindForCommand,
  loadAllStarterCatalogs,
  loadStarterCatalogKind,
  missingStarterCatalogKinds,
  starterCommandForPrereq,
  type StarterCatalogKind,
} from '../src/app/starterCatalogs';
import { launchStudioCommand } from '../src/app/studioCommandLaunch';

const cmd = (id: string) => commands.find(c => c.id === id)!;

test('#1947 every starter catalog kind validates cleanly and unlocks ribbon commands', () => {
  const allKinds: StarterCatalogKind[] = ['fastener-sizes', 'mounts', 'bearings', 'orings', 'drives', 'connectors', 'rings'];
  assert.deepEqual(missingStarterCatalogKinds(emptyDoc()), allKinds);

  for (const kind of allKinds) {
    const res = loadStarterCatalogKind(emptyDoc(), kind);
    assert.ok('doc' in res, `loadStarterCatalogKind(${kind}) failed: ${'error' in res ? res.error : ''}`);
  }

  const base = starterDoc();
  const loaded = loadAllStarterCatalogs(base);
  assert.ok('doc' in loaded, `loadAllStarterCatalogs failed: ${'error' in loaded ? loaded.error : ''}`);
  assert.equal(loaded.loaded.length, 7);
  assert.deepEqual(missingStarterCatalogKinds(loaded.doc), []);

  const ev = evaluateDoc(loaded.doc, 0);
  assert.ok(ev.ok);
  const topFace = ev.bodies[0].mesh.faces.findIndex(f => f.exact?.kind === 'plane' && f.exact.n[2] > 0.9);
  const faceCtx: Ctx = { doc: loaded.doc, bodies: ev.bodies, selection: { faces: [{ body: 0, face: topFace }], edges: [], bodies: [] } };

  for (const id of ['pulley', 'sprocket', 'coupling', 'fastener', 'oring-gland', 'connector']) {
    const avail = cmd(id).available(faceCtx);
    assert.equal(avail.ok, true, `${id} should be available after loading starter catalogs: ${avail.ok ? '' : avail.reason}`);
  }
});

test('#1947 classifyCommandPrereq recognizes fastener sizes as library prerequisite and maps commands', () => {
  const fastenerAvail = cmd('fastener').available({ doc: emptyDoc(), bodies: [], selection: { faces: [], edges: [], bodies: [] } });
  assert.equal(fastenerAvail.ok, false);
  const prereq = classifyCommandPrereq(fastenerAvail.ok ? '' : fastenerAvail.reason);
  assert.equal(prereq.kind, 'library');
  assert.equal(prereq.badge, 'Lib');
  assert.equal(catalogKindForCommand('fastener'), 'fastener-sizes');
  assert.equal(catalogKindForCommand('pulley'), 'drives');
  assert.equal(catalogKindForCommand('oring-gland'), 'orings');
  assert.equal(catalogKindForCommand('connector'), 'connectors');
  assert.equal(catalogKindForCommand('bearing'), 'bearings');
});

test('#1947 launchStudioCommand offers 1-click starter catalog load and cross-domain starter actions', () => {
  const doc = starterDoc();
  const ev = evaluateDoc(doc, 0);
  assert.ok(ev.ok);
  const ctx: Ctx = { doc, bodies: ev.bodies, selection: { faces: [], edges: [], bodies: [] } };

  const notices: Array<{ title: string; action?: { label: string; run(): void } }> = [];
  const loadedKinds: StarterCatalogKind[] = [];
  const launchedStarters: string[] = [];

  const runBlocked = (id: string) =>
    launchStudioCommand(cmd(id), undefined, {
      model: { doc, evaluated: doc, ctx, selection: ctx.selection, bodies: ev.bodies, unavailable: false, fresh: true, busy: false, nativeVertexReady: false, hasPlacedSelection: false },
      owner: { begin: () => 1, canChangeDocument: () => true, canUseEarlierCut: () => false, cutIntent: () => null, canStartLinkedInset: () => true },
      view: {
        closePalette: () => {},
        closeWorkspaceDrafts: () => {},
        notice: n => notices.push(n),
        clearInputNotice: () => {},
        onStartSketch: () => launchedStarters.push('sketch'),
        onOpenLibrary: () => launchedStarters.push('library'),
        onLoadStarterCatalog: kind => loadedKinds.push(kind),
        onStartCommandId: nextId => launchedStarters.push(nextId),
      },
      entry: {
        derived: () => { throw new Error('unused'); },
        switchHeldCage: () => false,
        sketch: () => {},
        sketch3D: () => {},
        steps: () => {},
        cut: () => {},
        interference: () => {},
        cage: () => {},
        measureReady: () => false,
        measure: () => {},
        immediate: () => {},
        feature: () => { throw new Error('unused'); },
        select: () => {},
        activate: () => {},
      },
    });

  // 1. Pulley on empty doc -> 1-click "Load sample drives"
  assert.equal(runBlocked('pulley'), false);
  assert.equal(notices.at(-1)?.action?.label, 'Load sample drives');
  notices.at(-1)?.action?.run();
  assert.deepEqual(loadedKinds, ['drives']);

  // 2. Sheet flange on non-sheet solid -> 1-click "Create Sheet profile"
  assert.equal(runBlocked('sheet-flange'), false);
  assert.equal(notices.at(-1)?.action?.label, 'Create Sheet profile');
  notices.at(-1)?.action?.run();
  assert.equal(launchedStarters.at(-1), 'sheet-profile');

  // 3. SubD Edit cage on non-SubD solid -> 1-click "Create SubD box"
  assert.equal(runBlocked('subd-edit'), false);
  assert.equal(notices.at(-1)?.action?.label, 'Create SubD box');
  notices.at(-1)?.action?.run();
  assert.equal(launchedStarters.at(-1), 'subd-box');

  // 4. Fill with a lattice before hollow -> 1-click "Hollow part first"
  assert.equal(runBlocked('lattice'), false);
  assert.equal(notices.at(-1)?.action?.label, 'Hollow part first');
  notices.at(-1)?.action?.run();
  assert.equal(launchedStarters.at(-1), 'hollow');

  // 5. Gusset with no frame -> 1-click "Create Frame first"
  assert.equal(starterCommandForPrereq('gusset', 'Pick the two members of a frame the gusset joins.')?.commandId, 'frame');
});

test('QA Wave 15D (#676, #622, #667): surface-patch sheet-face guidance, sheet-plate multi-region KO/EN error, and mould pull CTA', async () => {
  const { studioCommandAvailability } = await import('../src/app/starterCatalogs');
  const { commandBuildFailure } = await import('../src/state/commandBuildFailure');
  const { loadStudioLocale, saveStudioLocale } = await import('../src/i18n/studioI18n');
  const { commands } = await import('@barocss/cad-model/app');
  const { refusal } = await import('@barocss/cad-model/engine');
  const fs = await import('node:fs');
  const path = await import('node:path');

  const prevLocale = loadStudioLocale();
  try {
    // #676: surface-patch on a sheet face must return explicit sheet-face edge guidance (never promise face-click works on sheet faces)
    saveStudioLocale('ko');
    const patchCmd = commands.find(c => c.id === 'surface-patch')!;
    const sheetBody = {
      key: 'b0',
      topology: { kind: 'sheet' as const },
      mesh: { faces: [{ kind: 'plane' as const, index: 0, normal: [0, 0, 1], centroid: [0, 0, 0] }], edges: [] },
    };
    const patchAvail = studioCommandAvailability(patchCmd, {
      doc: emptyDoc(),
      bodies: [sheetBody as never],
      selection: { bodies: [], edges: [], faces: [{ body: 0, face: 0 }] },
    });
    assert.equal(patchAvail.ok, false);
    if (!patchAvail.ok) {
      assert.match(patchAvail.reason, /열린 곡면|경계 모서리/);
    }

    // #622: sheet-plate on a multi-region sketch blocks with clear localized KO guidance AND translates kernel CAPABILITY refusal
    const sheetPlateCmd = commands.find(c => c.id === 'sheet-plate')!;
    const multiRegionDoc = emptyDoc();
    multiRegionDoc.nodes = [
      {
        kind: 'sketch',
        profile: 'rectangle',
        min: [0, 0],
        max: [60, 20],
        regions: [[{ kind: 'line', start: [70, 0], end: [90, 0] }, { kind: 'line', start: [90, 0], end: [80, 15] }, { kind: 'line', start: [80, 15], end: [70, 0] }]],
      } as never,
    ];
    const plateAvail = studioCommandAvailability(sheetPlateCmd, {
      doc: multiRegionDoc,
      bodies: [],
      selection: { bodies: [], edges: [], faces: [], sketches: [0] },
    });
    assert.equal(plateAvail.ok, false);
    if (!plateAvail.ok) {
      assert.match(plateAvail.reason, /단일 닫힌 영역/);
    }

    const plateErr = commandBuildFailure('sheet-plate', refusal('CAPABILITY', 'n1 · no matching history step'));
    assert.match(plateErr.title, /단일 닫힌 영역/);
    assert.match(plateErr.hint, /단일 닫힌 영역/);
    assert.doesNotMatch(plateErr.title, /The kernel could not build this/i);

    // #667: ManufactureWorkspacePanel mould tab explains pull-direction prerequisite and renders 1-click auto-set +Z CTA
    const mfgSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../src/ui/ManufactureWorkspacePanel.tsx'), 'utf8');
    assert.match(mfgSrc, /data-mfg-mould-pull-hint="true"/);
    assert.match(mfgSrc, /data-mfg-mould-auto-pull="true"/);
    assert.match(mfgSrc, /mfg\.mould\.pullRequiredHint/);
    assert.match(mfgSrc, /mfg\.mould\.autoSetPullZ/);
  } finally {
    saveStudioLocale(prevLocale);
  }
});
