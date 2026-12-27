import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { rectanglePart, type StudioDoc } from '@barocss/cad-model/doc';
import { MeshSender } from '@barocss/cad-model/engine/meshWire';
import { evaluateDoc, type EvalResult } from '@barocss/cad-model/engine';
import { EngineClient } from '../src/engine/client';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { DrawingMetadata } from '../src/ui/drawing/DrawingMetadata';
import { DetailsList } from '../src/ui/drawing/DetailsList';
import { BreaksList } from '../src/ui/drawing/BreaksList';
import { BreakViewControl } from '../src/ui/drawing/BreakViewControl';
import { DEFAULT_PROJECTION_BREAK_VIEW } from '../src/ui/drawing/projectionSheetBridge';
import enSheet from '../src/i18n/locales/en/sheet.json';
import koSheet from '../src/i18n/locales/ko/sheet.json';

const SAMPLE_EVAL = evaluateDoc(rectanglePart(10, 10, 10), 1);
assert.ok(SAMPLE_EVAL.ok && SAMPLE_EVAL.bodies.length > 0);
const SAMPLE_BODY = SAMPLE_EVAL.bodies[0]!;

class FakeEvalWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string; preventDefault(): void }) => unknown) | null = null;
  onmessageerror: ((event: object) => unknown) | null = null;
  sent: Array<Record<string, unknown>> = [];
  terminated = 0;
  private sender = new MeshSender();

  postMessage(message: Record<string, unknown>) {
    this.sent.push(message);
  }

  terminate() {
    this.terminated++;
  }

  replyEvaluate(reqId: number, revision: number, bodyKey: string) {
    const raw: EvalResult = {
      ok: true,
      revision,
      wallTime: 0.42,
      bodies: [{ ...SAMPLE_BODY, key: bodyKey }],
    };
    const packed = this.sender.pack('evaluate', raw);
    this.onmessage?.({ data: { id: reqId, result: packed.result, nativeMass: [] } });
  }
}

function makeDocStep(width: number, depth: number, height: number, extraParam?: number): StudioDoc {
  const base = rectanglePart(width, depth, height);
  return extraParam === undefined
    ? base
    : { ...base, parameters: { ...(base.parameters ?? {}), wallThickness: extraParam } };
}

test('EngineClient LRU eval cache serves Undo/Redo in < 5ms with zero redundant worker calls and invalidates on param/node change', async () => {
  const workers: FakeEvalWorker[] = [];
  const client = new EngineClient({
    evalCacheSize: 12,
    createWorker: () => {
      const w = new FakeEvalWorker();
      workers.push(w);
      return w as unknown as Worker;
    },
  });

  try {
    const step1 = makeDocStep(40, 30, 20);
    const step2 = makeDocStep(40, 30, 25);
    const step3 = makeDocStep(40, 30, 25, 2);
    const step4 = makeDocStep(40, 30, 25, 3);
    const steps = [step1, step2, step3, step4];

    // Initial forward edits: each evaluates once in the worker.
    for (let i = 0; i < steps.length; i++) {
      const p = client.evaluate(steps[i], i + 1);
      const worker = workers[0]!;
      assert.equal(worker.sent.length, i + 1);
      const reqId = worker.sent[i]!.id as number;
      worker.replyEvaluate(reqId, i + 1, `body-step-${i + 1}`);
      const res = await p;
      assert.ok(res && res.ok);
      assert.equal(res.revision, i + 1);
      assert.equal(res.bodies[0]?.key, `body-step-${i + 1}`);
    }

    const worker = workers[0]!;
    assert.equal(worker.sent.length, 4);

    // Simulate Undo x2 (step3 -> step2) then Redo x2 (step3 -> step4).
    const replaySequence: Array<{ doc: StudioDoc; expectedKey: string; rev: number }> = [
      { doc: step3, expectedKey: 'body-step-3', rev: 5 },
      { doc: step2, expectedKey: 'body-step-2', rev: 6 },
      { doc: step3, expectedKey: 'body-step-3', rev: 7 },
      { doc: step4, expectedKey: 'body-step-4', rev: 8 },
    ];

    const t0 = performance.now();
    for (const item of replaySequence) {
      const hit = await client.evaluate(item.doc, item.rev);
      assert.ok(hit && hit.ok);
      assert.equal(hit.revision, item.rev);
      assert.equal(hit.wallTime, 0);
      assert.equal(hit.bodies[0]?.key, item.expectedKey);
    }
    const elapsedMs = performance.now() - t0;
    assert.equal(worker.sent.length, 4, 'Undo/Redo must not send redundant worker evaluations');
    assert.ok(elapsedMs < 5, `Undo/Redo 4x cache round-trip took ${elapsedMs.toFixed(2)}ms (expected < 5ms)`);

    // Synchronous fast-path (used by useStudioModelEvaluation to skip busy flash).
    const syncHit = client.tryCachedEvaluate(step2, 9);
    assert.ok(syncHit && syncHit.ok);
    assert.equal(syncHit.revision, 9);
    assert.equal(syncHit.bodies[0]?.key, 'body-step-2');
    assert.equal(worker.sent.length, 4);

    // Parameter change invalidates cache and hits the worker.
    const changedParam = makeDocStep(40, 30, 25, 4);
    const pChanged = client.evaluate(changedParam, 10);
    assert.equal(worker.sent.length, 5, 'Changed parameter must miss cache and invoke worker');
    worker.replyEvaluate(worker.sent[4]!.id as number, 10, 'body-param-4');
    const changedRes = await pChanged;
    assert.ok(changedRes && changedRes.ok && changedRes.bodies[0]?.key === 'body-param-4');

    // Node geometry change invalidates cache and hits the worker.
    const changedNode = makeDocStep(45, 30, 25, 3);
    const pNode = client.evaluate(changedNode, 11);
    assert.equal(worker.sent.length, 6, 'Changed node must miss cache and invoke worker');
    worker.replyEvaluate(worker.sent[5]!.id as number, 11, 'body-node-45');
    const nodeRes = await pNode;
    assert.ok(nodeRes && nodeRes.ok && nodeRes.bodies[0]?.key === 'body-node-45');
  } finally {
    client.dispose();
  }
});

test('EngineClient LRU cache evicts oldest entries cleanly, supersedes in-flight evals on hit, and clears on restart()', async () => {
  const workers: FakeEvalWorker[] = [];
  const client = new EngineClient({
    evalCacheSize: 2,
    createWorker: () => {
      const w = new FakeEvalWorker();
      workers.push(w);
      return w as unknown as Worker;
    },
  });

  try {
    const docA = makeDocStep(10, 10, 10);
    const docB = makeDocStep(20, 10, 10);
    const docC = makeDocStep(30, 10, 10);
    const docD = makeDocStep(40, 10, 10);

    const evalDoc = async (doc: StudioDoc, rev: number, key: string) => {
      const p = client.evaluate(doc, rev);
      const w = workers.at(-1)!;
      w.replyEvaluate(w.sent.at(-1)!.id as number, rev, key);
      return p;
    };

    await evalDoc(docA, 1, 'A');
    await evalDoc(docB, 2, 'B');
    assert.equal(workers[0]!.sent.length, 2);

    // Touch A so B becomes least-recently-used, then insert C (evicts B, keeps A & C).
    const hitA = await client.evaluate(docA, 3);
    assert.ok(hitA && hitA.ok && hitA.bodies[0]?.key === 'A');
    assert.equal(workers[0]!.sent.length, 2);

    await evalDoc(docC, 4, 'C');
    assert.equal(workers[0]!.sent.length, 3);

    // A is still cached; B was evicted.
    assert.ok(client.tryCachedEvaluate(docA, 5)?.bodies[0]?.key === 'A');
    assert.equal(client.tryCachedEvaluate(docB, 6), null);

    // Start an in-flight slow evaluation for D, then Undo to cached A before D finishes:
    // D's late reply must be superseded (return null).
    const slowD = client.evaluate(docD, 7);
    const slowReqId = workers[0]!.sent.at(-1)!.id as number;
    const undoA = client.tryCachedEvaluate(docA, 8);
    assert.ok(undoA && undoA.bodies[0]?.key === 'A');
    workers[0]!.replyEvaluate(slowReqId, 7, 'D');
    assert.equal(await slowD, null, 'In-flight worker reply must be superseded by cached Undo hit');

    // restart() clears the LRU cache cleanly.
    assert.equal(client.restart(), true);
    assert.equal(client.tryCachedEvaluate(docA, 9), null, 'restart() must clear eval cache');
  } finally {
    client.dispose();
  }
});

test('Drawing Korean (ko) i18n renders localized Drawing number, Circle/Rect, Add break, Preview safe break, and Break View heading', () => {
  // 100% EN/KO key parity in sheet.json
  const enKeys = Object.keys(enSheet).sort();
  const koKeys = Object.keys(koSheet).sort();
  assert.deepEqual(koKeys, enKeys, 'en/sheet.json and ko/sheet.json must have identical keys');

  const wrapKo = (node: ReturnType<typeof createElement>) =>
    renderToStaticMarkup(createElement(StudioLocaleProvider, { initialLocale: 'ko', children: node }));

  const metaHtml = wrapKo(
    createElement(DrawingMetadata, {
      settings: { size: 'A4', projection: 'third', views: ['front'], hidden: true, dimensions: [], titleBlock: { template: 'basic' } },
      onChange: () => {},
      onRefused: () => {},
    }),
  );
  assert.match(metaHtml, /도면 번호/);
  assert.doesNotMatch(metaHtml, />Drawing number</);

  const detailsHtml = wrapKo(
    createElement(DetailsList, {
      settings: { size: 'A4', projection: 'third', views: ['front'], hidden: true, dimensions: [] },
      sheet: null,
      layout: null,
      onChange: () => {},
      onRemove: () => {},
      crop: { owner: {}, ready: true, annotated: new Set(), apply: () => null },
      detailShape: 'circle',
      setDetailShape: () => {},
    }),
  );
  assert.match(detailsHtml, />원형</);
  assert.match(detailsHtml, />사각형</);
  assert.doesNotMatch(detailsHtml, />Circle</);
  assert.doesNotMatch(detailsHtml, />Rect</);

  const breaksHtml = wrapKo(
    createElement(BreaksList, {
      settings: { size: 'A4', projection: 'third', views: ['front'], hidden: true, dimensions: [] },
      views: null,
      onChange: () => {},
      onRefused: () => {},
    }),
  );
  assert.match(breaksHtml, />파단 추가</);
  assert.match(breaksHtml, />안전 파단 미리보기</);
  assert.doesNotMatch(breaksHtml, />Add break</);
  assert.doesNotMatch(breaksHtml, />Preview safe break</);

  const breakViewHtml = wrapKo(
    createElement(BreakViewControl, {
      views: null,
      value: DEFAULT_PROJECTION_BREAK_VIEW,
      onChange: () => {},
    }),
  );
  assert.match(breakViewHtml, /파단 뷰 \(ISO 128-24\)/);
  assert.doesNotMatch(breakViewHtml, /Break View \(ISO 128-24\)/);
});

test('Wave 24B (#1564): Modelled helix bolt preserves fastenerHistoryEdit, Undo->Redo body evaluation, bearing starter rows 6000-6003, and coaxial hole snap', async () => {
  const { commands, fastenerHistoryEdit } = await import('@barocss/cad-model/app');
  const { emptyDoc } = await import('@barocss/cad-model/doc');
  const sizesSample = (await import('@barocss/cad-model/samples/rows/fastener-sizes.json', { with: { type: 'json' } })).default;
  const { describeHistoryAction } = await import('../src/state/studioHistoryControls');
  const { STARTER_BEARING_ROWS } = await import('../src/app/starterCatalogs');
  const { resolveCoaxialHoleSnap } = await import('../src/app/holePlaneAngleEdit');

  // 1. Modelled helix bolt parametric metadata & re-edit + Undo->Redo evaluation
  const boxCmd = commands.find(c => c.id === 'box')!;
  const fCmd = commands.find(c => c.id === 'fastener')!;
  let doc0: StudioDoc = { ...emptyDoc(), fastenerSizes: sizesSample as unknown as StudioDoc['fastenerSizes'] };
  const initCtx = { doc: doc0, bodies: [], selection: { faces: [], edges: [], vertices: [], bodies: [] } };
  doc0 = boxCmd.build(initCtx, boxCmd.defaults!(initCtx));
  const ev0 = evaluateDoc(doc0, 1, 4, false);
  assert.ok(ev0.ok && ev0.bodies.length === 1);

  const fCtx = { doc: doc0, bodies: ev0.bodies, selection: { faces: [], edges: [], vertices: [], bodies: [] } };
  const doc1 = fCmd.build(fCtx, { ...fCmd.defaults!(fCtx), model: 'modelled' });
  const ev1 = evaluateDoc(doc1, 2, 4, false);
  assert.ok(ev1.ok && ev1.bodies.length === 2, 'Modelled helix bolt must evaluate to 2nd solid body');

  const lastIdx = doc1.nodes.length - 1;
  assert.equal(doc1.nodes[lastIdx]?.kind, 'thread');
  const histEdit = fastenerHistoryEdit(lastIdx, doc1.nodes, doc1);
  assert.ok(histEdit, 'Modelled helix bolt must remain re-editable via fastenerHistoryEdit');

  // Undo (doc0) -> Redo (doc1) must restore both bodies cleanly
  const evUndo = evaluateDoc(doc0, 3, 4, false);
  assert.ok(evUndo.ok && evUndo.bodies.length === 1);
  const evRedo = evaluateDoc(doc1, 4, 4, false);
  assert.ok(evRedo.ok && evRedo.bodies.length === 2, 'Redo must restore Modelled helix bolt solid body');
  const redoLabelKo = describeHistoryAction(doc0, doc1, 'ko');
  assert.notEqual(redoLabelKo, '변경', 'Redo label for Modelled bolt must not degrade to generic "변경"');

  // 2. Starter bearing rows include 6000, 6001, 6002, 6003 (Ø10/Ø12/Ø15/Ø17)
  const bearingIds = new Set(STARTER_BEARING_ROWS.map(r => r.id));
  for (const id of ['608', '6000', '6001', '6002', '6003', '6204', '6205']) {
    assert.ok(bearingIds.has(id), `STARTER_BEARING_ROWS must include ISO bearing ${id}`);
  }

  // 3. Coaxial hole snap resolves circular edge / cylindrical face center + top Z
  const holeCmd = commands.find(c => c.id === 'hole')!;
  const topFaceIdx = ev0.bodies[0]!.mesh.faces.findIndex(f => f.normal[2] > 0.9);
  const hCtx = { doc: doc0, bodies: ev0.bodies, selection: { faces: [{ body: 0, face: topFaceIdx }], edges: [], vertices: [], bodies: [] } };
  const docWithHole = holeCmd.build(hCtx, { ...holeCmd.defaults!(hCtx), d: 6.6, x: 10.9, y: 12.7 });
  const evWithHole = evaluateDoc(docWithHole, 5, 4, false);
  assert.ok(evWithHole.ok && evWithHole.bodies.length === 1);
  const circEdgeIdx = evWithHole.bodies[0]!.mesh.edges.findIndex(e => !!e.nativeCircle && Math.abs(e.nativeCircle.centre[2] - 16) < 0.5);
  assert.ok(circEdgeIdx >= 0, 'top circular hole edge must exist');
  const snap = resolveCoaxialHoleSnap(
    { bodies: evWithHole.bodies, selection: { faces: [], edges: [{ body: 0, edge: circEdgeIdx }], vertices: [], bodies: [] } },
  );
  assert.ok(snap, 'resolveCoaxialHoleSnap must snap to circular hole edge');
  assert.ok(Math.abs(snap.x - 10.9) < 0.1 && Math.abs(snap.y - 12.7) < 0.1 && Math.abs(snap.z - 16) < 0.1);
});

test('#2031: drawing undo labels distinguish datum target, GD&T frame, and annotation from dimension', async () => {
  const { emptyDoc } = await import('@barocss/cad-model/doc');
  const { describeHistoryAction } = await import('../src/state/studioHistoryControls');
  const baseDoc = emptyDoc();
  const targetDoc = {
    ...baseDoc,
    drawing: {
      datumTargets: [{ id: 'dt1', datum: 'A', number: 1, view: 'front', place: [10, 10], point: { edge: 'e1', end: 'start' } }],
    },
  } as unknown as StudioDoc;
  assert.equal(describeHistoryAction(baseDoc, targetDoc, 'ko'), '데이텀 타깃');
  assert.equal(describeHistoryAction(baseDoc, targetDoc, 'en'), 'datum target');

  const frameDoc = {
    ...baseDoc,
    drawing: {
      frames: [{ id: 'f1', view: 'front', kind: 'perpendicularity', tolerance: 0.1, datums: ['A'], place: [20, 20] }],
    },
  } as unknown as StudioDoc;
  assert.equal(describeHistoryAction(baseDoc, frameDoc, 'ko'), '기하공차 프레임');
  assert.equal(describeHistoryAction(baseDoc, frameDoc, 'en'), 'GD&T frame');

  const noteDoc = {
    ...baseDoc,
    drawing: {
      annotations: [{ id: 'a1', view: 'front', text: 'Ra 1.6', place: [30, 30] }],
    },
  } as unknown as StudioDoc;
  assert.equal(describeHistoryAction(baseDoc, noteDoc, 'ko'), '도면 주석');
  assert.equal(describeHistoryAction(baseDoc, noteDoc, 'en'), 'drawing annotation');
});
