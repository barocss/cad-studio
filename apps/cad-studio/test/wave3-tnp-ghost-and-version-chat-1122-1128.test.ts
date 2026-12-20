import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { NativeSelect } from '@barocss/studio-ui/native-select';
import {
  buildTnpGhostTargets,
  resolveActiveTnpViewportSelection,
} from '../src/app/tnpGhostOverlay';
import {
  rebindAllNeedsReviewItems,
  type TnpReviewQueueItem,
} from '../src/app/tnpReviewQueue';
import {
  buildStudioTurnContext,
  checkStudioTurnContext,
  formatStudioContextPrompt,
} from '../src/chat/studioTurnContext';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { findMissingI18nKeys, t as studioT } from '../src/i18n/studioI18n';
import type { ProjectStore, StoreEntry, StoreFile } from '../src/storage/store';
import {
  computeVersionRestoreProvenance,
  readVersionChatIndex,
  readVersionChatSnapshot,
  resolveVersionChatStatus,
  writeVersionChatSnapshot,
} from '../src/storage/versionChatContext';
import { AssemblySdkInspectorSection } from '../src/ui/AssemblySdkInspectorSection';
import { TnpReviewPopover } from '../src/ui/TnpReviewPopover';

const STUDIO_ROOT = resolve(import.meta.dirname, '..');

function makeMockBody(): BodyResult {
  return {
    key: 'b0',
    volume: 1000,
    area: 600,
    bounds: { min: [0, 0, 0], max: [10, 10, 10] },
    mesh: {
      positions: new Float32Array([0, 0, 10, 10, 0, 10, 10, 10, 10]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      faceOfVertex: new Float32Array([0, 0, 0]),
      indices: new Uint32Array([0, 1, 2]),
      faces: [
        {
          index: 0,
          id: 'f0',
          name: 'n1.top',
          kind: 'plane',
          normal: [0, 0, 1],
          centroid: [5, 5, 10],
          area: 100,
        },
        {
          index: 1,
          id: 'f1',
          name: 'n1.side0',
          kind: 'plane',
          normal: [1, 0, 0],
          centroid: [10, 5, 5],
          area: 100,
        },
      ],
      edgeLines: new Float32Array([0, 0, 10, 10, 0, 10, 10, 0, 10, 10, 10, 10]),
      edgeOfSegment: new Float32Array([0, 1]),
      edges: [
        {
          index: 0,
          faces: [0, 1],
          a: [0, 0, 10],
          b: [10, 0, 10],
          straight: true,
          axis: 'x',
          names: ['n1.top|n1.side0'],
        },
        {
          index: 1,
          faces: [0, 1],
          a: [10, 0, 10],
          b: [10, 10, 10],
          straight: true,
          axis: 'y',
          names: ['n1.top|n1.side1'],
        },
      ],
      bounds: { min: [0, 0, 0], max: [10, 10, 10] },
    },
  };
}

function makeMemoryStore(failOnChatWrite = false): ProjectStore {
  const files = new Map<string, Uint8Array>();
  let tagCounter = 1;
  return {
    kind: 'browser',
    name: 'test-proj',
    async list(prefix = ''): Promise<StoreEntry[]> {
      return [...files.keys()]
        .filter(p => !prefix || p.startsWith(prefix))
        .map(path => ({ path, size: files.get(path)!.byteLength }));
    },
    async read(path: string): Promise<StoreFile | null> {
      const bytes = files.get(path);
      return bytes ? { bytes, tag: `t-${bytes.byteLength}` } : null;
    },
    async write(path: string, bytes: Uint8Array): Promise<StoreFile> {
      if (failOnChatWrite && path.includes('/chat-contexts/')) {
        throw new Error('Simulated storage quota exceeded');
      }
      const copy = new Uint8Array(bytes);
      files.set(path, copy);
      return { bytes: copy, tag: `t-${tagCounter++}` };
    },
    async remove(path: string): Promise<void> {
      files.delete(path);
    },
  };
}

test('#1122 TNP 3D ghost highlight targets, auto-preview selection, and 1-click batch auto-reattach', () => {
  const doc: StudioDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [10, 10] },
      { kind: 'extrude', sketch: 0, height: 10 },
      { kind: 'fillet', parent: { node: 1, side: 'solid' }, edges: ['n1.missing_edge'], radius: 2 },
      { kind: 'shell', parent: { node: 2, side: 'solid' }, open: ['n1.missing_face'], thickness: 1 },
    ],
    outputs: { b0: { node: 3, side: 'solid' } },
  };
  const body = makeMockBody();
  const items: TnpReviewQueueItem[] = [
    {
      id: '2:edge:n1.missing_edge',
      node: 2,
      kind: 'edge',
      originalRef: 'n1.missing_edge',
      status: 'needs-review',
      resolvedRef: null,
      layer: 'L3-topokey-v2',
      confidence: 0.84,
      margin: 0.19,
      candidates: ['n1.top|n1.side0', 'n1.top|n1.side1'],
      reason: 'Split edge rematch',
    },
    {
      id: '3:face:n1.missing_face',
      node: 3,
      kind: 'face',
      originalRef: 'n1.missing_face',
      status: 'needs-review',
      resolvedRef: null,
      layer: 'L3-topokey-v2',
      confidence: 0.79,
      margin: 0.14,
      candidates: ['n1.top'],
      reason: 'Cap face rematch',
    },
  ];

  const ghosts = buildTnpGhostTargets({
    doc,
    bodies: [body],
    tnpItems: items,
    tnpOpen: true,
    hoveredCandidate: null,
  });
  assert.equal(ghosts.length, 2);
  assert.equal(ghosts[0]!.entityKind, 'edge');
  assert.equal(ghosts[0]!.candidateRef, 'n1.top|n1.side0');
  assert.equal(ghosts[0]!.isPrimary, true);
  assert.equal(ghosts[0]!.segments.length, 1);
  assert.deepEqual(ghosts[0]!.anchor, [5, 0, 10]);
  assert.equal(ghosts[0]!.reattachAction?.kind, 'tnp-item');

  assert.equal(ghosts[1]!.entityKind, 'face');
  assert.equal(ghosts[1]!.candidateRef, 'n1.top');
  assert.deepEqual(ghosts[1]!.anchor, [5, 5, 10]);
  assert.equal(ghosts[1]!.segments.length, 2);

  const autoSel = resolveActiveTnpViewportSelection({
    bodies: [body],
    tnpItems: items,
    tnpOpen: true,
    hoveredSelection: null,
  });
  assert.deepEqual(autoSel, { faces: [], edges: [{ body: 0, edge: 0 }], bodies: [] });

  const batch = rebindAllNeedsReviewItems(doc, items);
  assert.deepEqual(batch.reboundIds, ['2:edge:n1.missing_edge', '3:face:n1.missing_face']);
  assert.deepEqual(
    (batch.doc.nodes[2] as Extract<StudioDoc['nodes'][number], { kind: 'fillet' }>).edges,
    ['n1.top|n1.side0'],
  );
  assert.deepEqual(
    (batch.doc.nodes[3] as Extract<StudioDoc['nodes'][number], { kind: 'shell' }>).open,
    ['n1.top'],
  );

  const popoverHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(TnpReviewPopover, {
        doc,
        items,
        onHoverCandidate: () => {},
        onRebindCandidate: () => {},
        onAutoReattachAllNeedsReview: () => {},
        onDismiss: () => {},
      }),
    ),
  );
  assert.match(popoverHtml, /data-tnp-reattach-all="true"/);
  assert.match(popoverHtml, /Auto-reattach all/);
  assert.match(popoverHtml, /data-tnp-auto-reattach="n1\.top\|n1\.side0"/);
  assert.match(popoverHtml, /Auto-reattach:/);
  assert.equal(studioT('ko', 'tnpReview.autoReattachAll'), '모두 자동 재연결');
  assert.equal(studioT('ko', 'tnpReview.autoReattachBtn', { ref: '상단 면' }), '자동 재연결: 상단 면');
});

test('#1128 Version chat context persistence, rewind/branch restore, legacy & failure visibility, and first-turn prompt notice', async () => {
  const docA: StudioDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [20, 20] },
      { kind: 'extrude', sketch: 0, height: 10 },
    ],
    outputs: { b0: { node: 1, side: 'solid' } },
  };
  const docB: StudioDoc = {
    ...docA,
    nodes: [
      ...docA.nodes,
      { kind: 'fillet', parent: { node: 1, side: 'solid' }, edges: ['n1.top|n1.side0'], radius: 2 },
    ],
    outputs: { b0: { node: 2, side: 'solid' } },
  };

  const store = makeMemoryStore(false);
  const savedA = await writeVersionChatSnapshot(
    store,
    'part.bcad',
    'v1',
    'Version A',
    {
      messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Create 20x20x10 box' }] }],
      turns: ['Create 20x20x10 box'],
      attachments: [
        {
          id: 'att-1',
          kind: 'selection',
          entityKind: 'face',
          entityName: 'n1.top',
          label: 'Top face',
        },
      ],
      sessionId: 'cli-sess-a',
    },
    '2026-12-21T00:00:00Z',
  );
  assert.equal(savedA.ok, true);

  const index = await readVersionChatIndex(store, 'part.bcad');
  assert.equal(resolveVersionChatStatus('v1', index), 'saved');
  assert.equal(resolveVersionChatStatus('v0-legacy', index), 'legacy-missing');

  const snapshotA = await readVersionChatSnapshot(store, 'part.bcad', 'v1');
  assert.ok(snapshotA);
  assert.deepEqual(snapshotA.turns, ['Create 20x20x10 box']);
  assert.equal(snapshotA.attachments.length, 1);

  // Restore A from B in 'restore' mode -> drops B's 2nd turn and presupposes only A!
  const restoredPoint = computeVersionRestoreProvenance({
    receipt: {
      versionId: 'v1',
      versionLabel: 'Version A',
      requestedMode: 'restore',
      savedStatus: 'saved',
      snapshot: snapshotA,
    },
    beforeDoc: docB,
    restoredDoc: docA,
    beforeTurnsCount: 2,
  });
  assert.equal(restoredPoint.provenance.chatMode, 'restored-context');
  assert.equal(restoredPoint.provenance.discardedTurns, 1);
  assert.deepEqual(restoredPoint.nextTurns, ['Create 20x20x10 box']);
  assert.equal(restoredPoint.nextAttachments.length, 1);

  // Restore A from B in 'branch' mode -> clean branched thread!
  const branchedPoint = computeVersionRestoreProvenance({
    receipt: {
      versionId: 'v1',
      versionLabel: 'Version A',
      requestedMode: 'branch',
      savedStatus: 'saved',
      snapshot: snapshotA,
    },
    beforeDoc: docB,
    restoredDoc: docA,
    beforeTurnsCount: 2,
  });
  assert.equal(branchedPoint.provenance.chatMode, 'branched-fresh');
  assert.deepEqual(branchedPoint.nextTurns, []);
  assert.deepEqual(branchedPoint.nextMessages, []);

  // Legacy version without chat context -> explicit legacy-empty-context!
  const legacyPoint = computeVersionRestoreProvenance({
    receipt: {
      versionId: 'v0-legacy',
      versionLabel: 'Legacy v0',
      requestedMode: 'restore',
      savedStatus: 'legacy-missing',
      snapshot: null,
    },
    beforeDoc: docB,
    restoredDoc: docA,
    beforeTurnsCount: 2,
  });
  assert.equal(legacyPoint.provenance.chatMode, 'legacy-empty-context');
  assert.deepEqual(legacyPoint.nextTurns, []);

  // Storage failure when writing chat sidecar -> explicitly marked 'save-failed', never silent!
  const failingStore = makeMemoryStore(true);
  const failedSave = await writeVersionChatSnapshot(
    failingStore,
    'part.bcad',
    'v2',
    'Version B',
    { messages: [], turns: ['Add fillet'], attachments: [] },
    '2026-12-21T00:05:00Z',
  );
  assert.equal(failedSave.ok, false);
  assert.equal(failedSave.entry.status, 'save-failed');
  assert.equal(resolveVersionChatStatus('v2', failedSave.index), 'save-failed');

  // First-turn StudioTurnContext validation & prompt formatting
  const turnCtx = buildStudioTurnContext({
    doc: docA,
    bodies: [],
    fresh: true,
    busy: false,
    sketch: null,
    drawing: false,
    rendering: false,
    camera: null,
    section: null,
    selection: { faces: [], edges: [], bodies: [] },
    instanceSelection: [],
    directSelection: [],
    workerFailure: null,
    activeCommand: null,
    editNode: null,
    versionRestore: {
      versionId: restoredPoint.provenance.versionId,
      versionLabel: restoredPoint.provenance.versionLabel,
      chatMode: restoredPoint.provenance.chatMode,
      discardedTurns: restoredPoint.provenance.discardedTurns,
      discardedSummary: restoredPoint.provenance.discardedSummary,
    },
  });
  assert.equal(checkStudioTurnContext(turnCtx), null);
  const promptBlock = formatStudioContextPrompt(turnCtx);
  assert.match(promptBlock, /Version restore notice: Document restored to "Version A" \(v1; chat=restored-context\)/);
  assert.match(promptBlock, /1 turn\(s\) dropped/);
});

test('NativeSelect custom chevron parity, AssemblySdkInspectorSection Radix Select, and EN/KO i18n parity', () => {
  const parity = findMissingI18nKeys('en', 'ko');
  assert.equal(parity.ok, true, `EN/KO parity mismatch: ${JSON.stringify(parity)}`);

  const nativeHtml = renderToStaticMarkup(
    createElement(NativeSelect, { 'aria-label': 'Sample', defaultValue: 'a' }, createElement('option', { value: 'a' }, 'A')),
  );
  assert.match(nativeHtml, /data-slot="native-select"/);
  assert.match(nativeHtml, /appearance-none/);
  assert.match(nativeHtml, /background-image:url\(/);

  const partDoc: StudioDoc = {
    format: 'barocss-cad-model',
    schema: 3,
    units: 'mm',
    parameters: {},
    nodes: [
      { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [10, 10] },
      { kind: 'extrude', sketch: 0, height: 10 },
    ],
    outputs: { b0: { node: 1, side: 'solid' } },
  };
  const asmDoc: StudioDoc = {
    ...partDoc,
    instances: [
      { id: 'p1', name: 'Block A', doc: partDoc, position: [0, 0, 0], rotation: [0, 0, 0] },
      { id: 'p2', name: 'Block B', doc: partDoc, position: [20, 0, 0], rotation: [0, 0, 0] },
    ],
  };
  const asmHtml = renderToStaticMarkup(
    createElement(
      StudioLocaleProvider,
      null,
      createElement(AssemblySdkInspectorSection, {
        doc: asmDoc,
        bodies: [makeMockBody()],
        name: 'AsmTest',
      }),
    ),
  );
  assert.match(asmHtml, /data-sdk-bom-mode/);
  assert.match(asmHtml, /role="combobox"/);
  assert.doesNotMatch(asmHtml, /<select(?!\s+aria-hidden="true")/);

  // Verify zero inline locale checks in newly created/edited UI files
  for (const rel of [
    'src/app/tnpGhostOverlay.ts',
    'src/storage/versionChatContext.ts',
    'src/ui/TnpReviewPopover.tsx',
    'src/storage/VersionsPanel.tsx',
  ]) {
    const content = readFileSync(resolve(STUDIO_ROOT, rel), 'utf8');
    assert.doesNotMatch(content, /locale\s*===\s*['"]ko['"]/);
  }
});
