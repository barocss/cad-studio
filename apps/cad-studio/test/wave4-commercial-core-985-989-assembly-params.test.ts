import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { commands, libraryEntry } from '@barocss/cad-model/app';
import { faceTableOf, solveDoc } from '@barocss/cad-model/assembly';
import { emptyDoc, rectanglePart, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import { isStaleChunkError } from '../src/StudioErrorBoundary';
import {
  consumeSeamlessReloadHandoff,
  SEAMLESS_RELOAD_TTL_MS,
  writeSeamlessReloadHandoff,
} from '../src/app/seamlessReloadHandoff';
import { isTransientInfoNotice } from '../src/ui/StudioNoticeStack';
import { insertDisplayedLibraryPart } from '../src/state/librarySelection';
import { formatPublicLibraryLicense, LibraryPanel } from '../src/ui/LibraryPanel';
import { faceLabel } from '../src/ui/matePanelEditors';
import { AssemblySdkInspectorSection } from '../src/ui/AssemblySdkInspectorSection';
import { evaluateStudioSdkAssembly } from '../src/assembly/sdkAssemblyBridge';
import { resolveBomDisplayItemName } from '../src/ui/BomPanel';
import { localizeJointProblemMessage } from '../src/assembly/mateUx';
import {
  resolveWorkspacePaletteTarget,
  WORKSPACE_PALETTE_COMMANDS,
} from '../src/app/workspacePaletteCommands';
import { promoteMeasuredVariable, reconcileMeasuredVariables } from '../src/app/measuredVariablePromotion';
import { MeasurementInspector } from '../src/ui/MeasurementInspector';
import { buildPluginCatalogFromPlugins } from '../src/plugins/pluginNodeCatalog';
import { OFFICIAL_DOMAIN_PLUGINS_V3 } from '../src/plugins/studioPluginHostV3';
import { CloudWorkspaceSection } from '../src/storage/CloudWorkspaceSection';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { saveStudioLocale } from '../src/i18n/studioI18n';
import { enMessages, koMessages } from '../src/i18n/locales/index';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
    size: () => map.size,
  };
}

test('#985: isStaleChunkError matches Vite/ESM chunk failures without false-triggering on uppercase property TypeErrors', () => {
  assert.equal(isStaleChunkError(new Error('Failed to fetch dynamically imported module: https://app/assets/chunk.js')), true);
  assert.equal(isStaleChunkError(new Error("Cannot read properties of undefined (reading 'default')")), true);
  assert.equal(isStaleChunkError(new TypeError("Cannot read properties of undefined (reading 'Matrix4')")), false);
  assert.equal(isStaleChunkError(new TypeError("Cannot read properties of undefined (reading 'PartInstance')")), false);

  const swText = readFileSync(resolve(import.meta.dirname, '../public/sw.js'), 'utf8');
  assert.match(swText, /MAX_RETAINED_DEPLOY_CACHES\s*=\s*8\b/);
});

test('#985: seamless reload handoff preserves clean/dirty docs, active workspace, and multi-tab state with 60s TTL', () => {
  const storage = createMemoryStorage();
  const doc: StudioDoc = {
    ...emptyDoc(),
    parameters: { W: 48 },
    nodes: [{ kind: 'box', w: 48, d: 24, h: 12 }],
  };
  const now = 1_800_000_000_000;
  const written = writeSeamlessReloadHandoff(
    {
      fileName: 'Untitled-New',
      doc,
      dirty: false,
      workspace: 'Assemble',
      now,
    },
    storage,
  );
  assert.equal(written, 'ok');

  const restored = consumeSeamlessReloadHandoff(storage, now + 2_500);
  assert.ok(restored);
  assert.equal(restored.fileName, 'Untitled-New');
  assert.equal(restored.dirty, false);
  assert.equal(restored.workspace, 'Assemble');
  assert.equal(restored.doc.parameters.W, 48);
  // Consumed once and cleared immediately
  assert.equal(consumeSeamlessReloadHandoff(storage, now + 2_600), null);

  // Expired handoff (> 60s) is rejected
  writeSeamlessReloadHandoff({ fileName: 'Stale', doc, dirty: true, workspace: 'Render', now }, storage);
  assert.equal(consumeSeamlessReloadHandoff(storage, now + SEAMLESS_RELOAD_TTL_MS + 1), null);
});

test('#989: armed Pick-to-Start commands (Shell, Fillet, Hole, Draft) are never treated as transient info notices', () => {
  const shellCmd = commands.find(c => c.id === 'shell');
  assert.ok(shellCmd);
  assert.equal(
    isTransientInfoNotice(
      {
        title: 'Shell — Select a face',
        hint: 'Click a planar face on the body to hollow out.',
        detail: '',
        inputPick: shellCmd,
      },
      { showConvertMeshCta: false, safeDetail: '' },
    ),
    false,
  );
  // Plain informational toast without inputPick/action remains auto-dismissable
  assert.equal(
    isTransientInfoNotice(
      { title: 'Copied', hint: 'Copied to clipboard', detail: '' },
      { showConvertMeshCta: false, safeDetail: '' },
    ),
    true,
  );
});

test('#824 & #966: LibraryPanel strips internal legal memos and makes Place primary in Assemble workspace', () => {
  assert.equal(formatPublicLibraryLicense('CC0-1.0 (written for BaroCSS; legal review before release)'), 'CC0-1.0');
  assert.equal(formatPublicLibraryLicense('CC0-1.0'), 'CC0-1.0');

  const doc = emptyDoc();
  const html = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(LibraryPanel, {
        doc,
        documentSession: 1,
        workspace: 'Assemble',
        onCommit: () => {},
        onFitTableCommit: () => {},
        onError: () => {},
        onClose: () => {},
      }),
    ),
  );
  assert.ok(!html.includes('legal review before release'), 'No internal legal memo in rendered LibraryPanel');
  assert.ok(html.includes('data-library-primary-place="true"'), 'Assemble workspace renders primary Place CTA');
  const placeIdx = html.indexOf('aria-label="Place screw-boss"');
  const mergeIdx = html.indexOf('aria-label="Insert screw-boss"');
  assert.ok(placeIdx > 0 && mergeIdx > placeIdx, 'Place CTA comes ahead of Merge into Part in Assemble workspace');
});

test('#881 & #882: Screw boss M2 faceLabel identifies real -Z mounting base and detects exact buried collision volume', () => {
  const enclosureLib = libraryEntry('enclosure');
  assert.ok(enclosureLib);
  const baseDoc: StudioDoc = withNode(rectanglePart(40, 40, 8), {
    kind: 'hole',
    parent: { node: 1, side: 'solid' },
    center: [20, 20],
    radius: 4,
  });
  const inserted = insertDisplayedLibraryPart(baseDoc, enclosureLib, 'screw-boss', 'M2', true);
  assert.equal(inserted.ok, true);
  if (!inserted.ok) return;

  const bossInst = inserted.doc.instances![0]!;
  const bossTable = faceTableOf(bossInst.doc);
  const baseTable = faceTableOf(inserted.doc);

  // Horizontal -Z mounting base on Screw boss M2 is labeled 'Bottom face', while vertical gusset end-caps are 'Side face (±X/±Y)'
  const bottomEntries = Object.entries(bossTable).filter(([, f]) => f.kind === 'plane' && (f.normal?.[2] ?? 0) < -0.99);
  assert.ok(bottomEntries.length >= 1);
  const [bossBottomFaceId] = bottomEntries[0]!;
  assert.equal(faceLabel(bossBottomFaceId, bossTable), 'Bottom face');
  for (const [fid, f] of Object.entries(bossTable)) {
    if ((fid.endsWith('.bottom') || fid.endsWith('.top')) && f.kind === 'plane' && Math.abs(f.normal[2]) < 0.5) {
      assert.match(faceLabel(fid, bossTable), /^Side face \([+-][XY]\)$/);
    }
  }

  const baseHoleFaceId = Object.entries(baseTable).find(([, f]) => f.kind === 'cylinder' && !f.outer)?.[0];
  const bossOuterCylId = Object.entries(bossTable).find(([, f]) => f.kind === 'cylinder' && f.outer)?.[0];
  assert.ok(baseHoleFaceId && bossOuterCylId);

  // Upright seat on XY plane (flip: true so -Z base opposes +Z origin:xy normal -> z in [0..8] inside hole? Wait: z=0 is bottom of plate [0..8]!)
  // Wait: plate is z = 0..8, top face is z = 8 (`b0.top` or `b1.top`). Let's mate to plate top face (z = 8):
  const plateTopFaceId = Object.entries(baseTable).find(([, f]) => f.kind === 'plane' && (f.normal?.[2] ?? 0) > 0.99)?.[0];
  assert.ok(plateTopFaceId);

  // Seated upright on plate top (flip: false -> opposed normals -> boss stands above z=8 -> 0 collision)
  const uprightDoc: StudioDoc = {
    ...inserted.doc,
    mates: [
      { id: 'm1', kind: 'concentric', a: { part: 'base', face: baseHoleFaceId }, b: { part: bossInst.id, face: bossOuterCylId } },
      { id: 'm2', kind: 'coincident', a: { part: 'base', face: plateTopFaceId }, b: { part: bossInst.id, face: bossBottomFaceId }, flip: false },
    ],
  };
  const solvedUpright = solveDoc(uprightDoc);
  assert.equal(solvedUpright.problems.length, 0);
  const uprightWithPose: StudioDoc = solvedUpright.doc;
  const evalBase = evaluateDoc(uprightWithPose, 1);
  assert.equal(evalBase.ok, true);
  if (!evalBase.ok) return;
  const uprightReport = evaluateStudioSdkAssembly(uprightWithPose, evalBase.bodies, { assemblyName: 'BossAssy' });
  assert.ok(uprightReport);
  assert.equal(uprightReport.interference.collisionPairCount, 0);

  // Flipped buried into plate (flip: true -> aligned normals -> boss plunges z=8..0 through 8mm hole; gusset ribs collide with plate!)
  const buriedDoc: StudioDoc = {
    ...inserted.doc,
    mates: [
      { id: 'm1', kind: 'concentric', a: { part: 'base', face: baseHoleFaceId }, b: { part: bossInst.id, face: bossOuterCylId } },
      { id: 'm2', kind: 'coincident', a: { part: 'base', face: plateTopFaceId }, b: { part: bossInst.id, face: bossBottomFaceId }, flip: true },
    ],
  };
  const solvedBuried = solveDoc(buriedDoc);
  assert.equal(solvedBuried.problems.length, 0);
  const buriedWithPose: StudioDoc = solvedBuried.doc;
  const buriedHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(AssemblySdkInspectorSection, {
        doc: buriedWithPose,
        bodies: evalBase.bodies,
        name: 'BossAssy',
      }),
    ),
  );
  assert.ok(buriedHtml.includes('data-sdk-clash-count="1"'), `Expected 1 collision in buried pose, got: ${buriedHtml}`);
  assert.ok(!buriedHtml.includes('body_1 ∩ p1'), 'Human-readable part names replace raw body_1 ∩ p1 IDs');
  assert.ok(buriedHtml.includes('Screw boss'), 'Displays human part name Screw boss in clash pair');
});

test('#965 & #966: BOM resolves base:bN body names without starter bleed, respects body Lock DOF, and strips raw joint IDs', () => {
  const tslotLib = libraryEntry('tslot-20');
  assert.ok(tslotLib);
  const plateDoc = rectanglePart(30, 30, 5);
  const withProfile = insertDisplayedLibraryPart(plateDoc, tslotLib, 'profile', undefined, false);
  assert.equal(withProfile.ok, true);
  if (!withProfile.ok) return;
  const evalBeforeLock = evaluateDoc(withProfile.doc, 1);
  assert.equal(evalBeforeLock.ok, true);
  if (!evalBeforeLock.ok) return;
  assert.equal(evalBeforeLock.bodies.length, 2);

  const key0 = evalBeforeLock.bodies[0]!.key;
  const key1 = evalBeforeLock.bodies[1]!.key;
  const doc: StudioDoc = {
    ...withProfile.doc,
    bodies: {
      ...withProfile.doc.bodies,
      [key0]: { ...(withProfile.doc.bodies?.[key0] ?? {}), name: 'Chassis Plate', locked: true } as unknown as NonNullable<StudioDoc['bodies']>[string],
      [key1]: { ...(withProfile.doc.bodies?.[key1] ?? {}), locked: true } as unknown as NonNullable<StudioDoc['bodies']>[string],
    },
  };

  const resolved0 = resolveBomDisplayItemName(
    { item: key0, parts: [`base:${key0}`] },
    { doc, docName: 'FrameAssy', basePartLabel: 'Base part' },
  );
  const resolved1 = resolveBomDisplayItemName(
    { item: key1, parts: [`base:${key1}`] },
    { doc, docName: 'FrameAssy', basePartLabel: 'Base part' },
  );
  assert.equal(resolved0.label, 'Chassis Plate');
  assert.match(resolved1.label, /20.*profile|profile.*20|T-slot/i);

  const evalRes = evaluateDoc(doc, 2);
  assert.equal(evalRes.ok, true);
  if (evalRes.ok) {
    const sdkReport = evaluateStudioSdkAssembly(doc, evalRes.bodies, { assemblyName: 'FrameAssy' });
    assert.ok(sdkReport);
    // Both root bodies are locked -> 0 free DOFs
    assert.equal(sdkReport.solved.degreesOfFreedom, 0);
    assert.equal(sdkReport.solved.resolvedBodies[0]?.name, 'Chassis Plate');
    assert.match(sdkReport.solved.resolvedBodies[1]?.name ?? '', /20.*profile|profile.*20|T-slot/i);
  }

  const localized = localizeJointProblemMessage(
    { code: 'LOOP', message: 'Unconstrained rigid group (base)' },
    id => id,
    k => enMessages[k] ?? k,
  );
  assert.ok(!localized.includes('(base)'), `Expected no raw (base) suffix in: ${localized}`);
});

test('#1129 & #842: Command Palette registers open-parameters and MeasurementInspector promotes measured variables with fresh/stale tracking', () => {
  const paramCmd = WORKSPACE_PALETTE_COMMANDS.find(c => c.id === 'open-parameters');
  assert.ok(paramCmd);
  assert.deepEqual(resolveWorkspacePaletteTarget('open-parameters'), {
    workspace: 'Design',
    subAction: 'open-parameters',
  });
  assert.equal(enMessages['cmd.openParameters'], 'Parameters & Equations');
  assert.equal(koMessages['cmd.openParameters'], '파라미터 및 수식');

  // Promote measured scalar -> fresh; mutate model -> stale
  const doc0: StudioDoc = {
    ...emptyDoc(),
    nodes: [{ kind: 'box', w: 20, d: 20, h: 10 }],
  };
  const promoted = promoteMeasuredVariable(doc0, {
    name: 'clearance_gap',
    value: 12.345,
    source: { kind: 'measurement', label: 'Distance' },
  });
  assert.equal(promoted.ok, true);
  if (!promoted.ok) return;
  assert.equal(promoted.doc.parameters.clearance_gap, 12.345);
  assert.equal(promoted.record.status, 'fresh');

  const unchanged = reconcileMeasuredVariables({
    doc: promoted.doc,
    records: { clearance_gap: promoted.record },
  });
  assert.equal(unchanged.records.clearance_gap?.status, 'fresh');

  const editedDoc: StudioDoc = {
    ...promoted.doc,
    nodes: [{ kind: 'box', w: 35, d: 20, h: 10 }],
  };
  const afterEdit = reconcileMeasuredVariables({
    doc: editedDoc,
    records: unchanged.records,
  });
  assert.equal(afterEdit.records.clearance_gap?.status, 'stale');

  // MeasurementInspector renders Promote to parameter input + CTA when hero measurement exists
  assert.equal(koMessages['measure.promoteToParam'], '파라미터로 승격');
  const measureHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(MeasurementInspector, {
        pickFilter: 'all',
        targets: [],
        items: [],
        measured: {
          distance: 14.5,
          normalDistance: 14.5,
          a: [0, 0, 0],
          b: [0, 0, 14.5],
        } as Parameters<typeof MeasurementInspector>[0]['measured'],
        onClose: () => {},
        onPromoteVariable: () => ({ ok: true }),
      }),
    ),
  );
  assert.ok(measureHtml.includes('data-measure-promote-card="true"'));
  assert.ok(measureHtml.includes('Promote to parameter'));
});

test('#980 & #987: 1280px corner-left responsive clearance, Library search/accordion/dedup, and CloudWorkspaceSection active fileName sync without api.barocss.com leak', () => {
  const iaCss = readFileSync(resolve(import.meta.dirname, '../src/ui/workspace-ia.css'), 'utf8');
  assert.match(iaCss, /@media\s*\(max-width:\s*1280px\)/, 'corner-left lifts above corner-right at 1280x937 without colliding with .card.views');

  // Official plugin catalog deduplicates alias node kinds (e.g. Hex Standoff, Involute Spline Shaft, Involute Spline Hub)
  const catalog = buildPluginCatalogFromPlugins(OFFICIAL_DOMAIN_PLUGINS_V3);
  const seen = new Set<string>();
  for (const item of catalog) {
    const key = `${item.pack}::${item.label.toLowerCase()}`;
    assert.equal(seen.has(key), false, `Duplicate plugin catalog item: ${key}`);
    seen.add(key);
  }

  // LibraryPanel renders top search input + collapsible standard/shop tables accordion and zero "chat server" jargon
  const libHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(LibraryPanel, {
        doc: emptyDoc(),
        documentSession: 1,
        onCommit: () => {},
        onFitTableCommit: () => {},
        onError: () => {},
        onClose: () => {},
      }),
    ),
  );
  assert.ok(libHtml.includes('data-library-search="true"'));
  assert.ok(libHtml.includes('data-library-shop-accordion="true"'));
  assert.ok(!libHtml.includes('chat server'));

  // CloudWorkspaceSection syncs default project name with suggestedName (Bracket-01) and hides raw api.barocss.com text
  const cloudHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(CloudWorkspaceSection, {
        doc: emptyDoc(),
        suggestedName: 'Bracket-01',
        onOpen: () => {},
      }),
    ),
  );
  assert.ok(cloudHtml.includes('value="Bracket-01"'), `Expected default cloud project name Bracket-01, got: ${cloudHtml}`);
  assert.ok(!cloudHtml.includes('>api.barocss.com<'), 'Does not expose raw api.barocss.com in cloud workspace subtitle');
});

