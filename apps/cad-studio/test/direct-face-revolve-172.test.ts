import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { starterDoc, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc } from '@barocss/cad-model/engine';
import type { Ctx } from '@barocss/cad-model/app';
import { STUDIO_REVOLVE_COMMAND } from '../src/app/directFaceRevolve';
import { classifyCommandPrereq } from '../src/app/commandPrereq';
import { contextualActionChips } from '../src/app/modelRail';
import { buildSweepFromSelectedEdges } from '../src/app/selectionFirstEdgeActions';
import { SelectionInspector } from '../src/ui/SelectionInspector';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { STUDIO_LOCALE_STORAGE_KEY } from '../src/i18n/studioI18n';
import { enMessages as enLocale } from '../src/i18n/locales/index.js';
import { koMessages as koLocale } from '../src/i18n/locales/index.js';
function withMockLocale<T>(locale: 'en' | 'ko', fn: () => T): T {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const store = new Map<string, string>([[STUDIO_LOCALE_STORAGE_KEY, locale]]);
  (globalThis as Record<string, unknown>).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    },
  };
  try {
    return fn();
  } finally {
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
  }
}

function ctxFor(doc: StudioDoc, faceIndex: number | null): Ctx {
  const ev = evaluateDoc(doc);
  assert.equal(ev.ok, true, `base doc failed evaluation: ${JSON.stringify(ev)}`);
  return {
    doc,
    bodies: ev.bodies,
    selection: {
      faces: faceIndex === null ? [] : [{ body: 0, face: faceIndex }],
      edges: [],
      bodies: [],
    },
  };
}

function meshVolume(positions: ArrayLike<number>, indices: ArrayLike<number>): number {
  let vol = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3;
    const b = indices[i + 1] * 3;
    const c = indices[i + 2] * 3;
    const ax = positions[a], ay = positions[a + 1], az = positions[a + 2];
    const bx = positions[b], by = positions[b + 1], bz = positions[b + 2];
    const cx = positions[c], cy = positions[c + 1], cz = positions[c + 2];
    vol += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
  }
  return Math.abs(vol);
}

test('#172: Ribbon prereq badge for Revolve is Sk/F when nothing is selected', () => {
  const ctx = ctxFor(starterDoc(), null);
  const avail = STUDIO_REVOLVE_COMMAND.available(ctx);
  assert.equal(avail.ok, false);
  const prereq = classifyCommandPrereq(avail.reason);
  assert.equal(prereq.badge, 'Sk/F');
  assert.equal(prereq.kind, 'sketch-or-face');
});

test('#172: Curved face is refused cleanly and excluded from Revolve contextual chip', () => {
  const doc = starterDoc();
  const ev = evaluateDoc(doc);
  assert.equal(ev.ok, true);
  const curvedFace = ev.bodies[0].mesh.faces.findIndex(f => f.kind === 'curved');
  assert.ok(curvedFace >= 0, 'starterDoc must have a curved hole face');

  const ctx = ctxFor(doc, curvedFace);
  const avail = STUDIO_REVOLVE_COMMAND.available(ctx);
  assert.equal(avail.ok, false);
  assert.match(avail.reason, /flat face/i);

  const chips = contextualActionChips(ctx, true);
  assert.equal(chips.some(c => c.command.id === 'revolve'), false);
});

test('#172: Bracket-01 flat side face → 90° Join elbow evaluates cleanly on real B-Rep kernel', () => {
  const doc = starterDoc();
  const baseEval = evaluateDoc(doc);
  assert.equal(baseEval.ok, true);
  const baseVol = meshVolume(baseEval.bodies[0].mesh.positions, baseEval.bodies[0].mesh.indices);
  const sideFace = baseEval.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.name.includes('side'));
  assert.ok(sideFace >= 0, 'starterDoc must have a planar side face');

  const ctx = ctxFor(doc, sideFace);
  assert.equal(STUDIO_REVOLVE_COMMAND.available(ctx).ok, true);

  const chips = contextualActionChips(ctx, true);
  assert.equal(chips.some(c => c.command.id === 'revolve'), true);

  const defaults = STUDIO_REVOLVE_COMMAND.defaults!(ctx);
  assert.equal(defaults.axis, 'edge');
  assert.equal(defaults.deg, 90);
  assert.equal(defaults.op, 'join');

  const fields = STUDIO_REVOLVE_COMMAND.fields!(ctx, defaults);
  const opField = fields.find(f => f.key === 'op' && f.kind === 'choice');
  assert.ok(opField && opField.kind === 'choice');
  assert.deepEqual(
    opField.options.map(o => o.value),
    ['join', 'new', 'cut', 'intersect'],
  );

  const handles = STUDIO_REVOLVE_COMMAND.handles!(ctx, defaults);
  assert.ok(handles.some(h => h.key === 'deg'), 'Revolve face preview must expose interactive angle handle');

  const built = STUDIO_REVOLVE_COMMAND.build!(ctx, defaults);
  const nextEval = evaluateDoc(built);
  assert.equal(nextEval.ok, true, `unexpected eval error: ${JSON.stringify(nextEval)}`);
  assert.equal(nextEval.bodies.length, 1);
  const nextVol = meshVolume(nextEval.bodies[0].mesh.positions, nextEval.bodies[0].mesh.indices);
  assert.ok(nextVol > baseVol, `90° Join elbow must increase volume (${nextVol} > ${baseVol})`);
});

test('#172: Bracket-01 holed top face → Revolve Join & New Body succeed cleanly', () => {
  const doc = starterDoc();
  const baseEval = evaluateDoc(doc);
  assert.equal(baseEval.ok, true);
  const topFace = baseEval.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.name.includes('top'));
  assert.ok(topFace >= 0, 'starterDoc must have planar top face with hole');

  const ctx = ctxFor(doc, topFace);
  const defaults = STUDIO_REVOLVE_COMMAND.defaults!(ctx);
  assert.equal(defaults.axis, 'edge');

  const joined = STUDIO_REVOLVE_COMMAND.build!(ctx, { ...defaults, op: 'join', deg: 90 });
  const joinEval = evaluateDoc(joined);
  assert.equal(joinEval.ok, true, `holed top join failed: ${JSON.stringify(joinEval)}`);
  assert.equal(joinEval.bodies.length, 1);

  const newBody = STUDIO_REVOLVE_COMMAND.build!(ctx, { ...defaults, op: 'new', deg: 180 });
  const newEval = evaluateDoc(newBody);
  assert.equal(newEval.ok, true, `holed top new body failed: ${JSON.stringify(newEval)}`);
  assert.equal(newEval.bodies.length, 2);
});

test('#172: Circular cylinder cap uses strictly exterior default offset axis with zero pinch', () => {
  const cylDoc: StudioDoc = {
    version: 1,
    parameters: {},
    nodes: [
      { kind: 'sketch', profile: 'circle', center: [0, 0], radius: 10 },
      { kind: 'extrude', sketch: 0, height: 20 },
    ],
  };
  const baseEval = evaluateDoc(cylDoc);
  assert.equal(baseEval.ok, true, `cylDoc eval failed: ${JSON.stringify(baseEval)}`);
  const baseVol = meshVolume(baseEval.bodies[0].mesh.positions, baseEval.bodies[0].mesh.indices);
  const capFace = baseEval.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane');
  assert.ok(capFace >= 0, 'cylinder must have planar cap face');

  const ctx = ctxFor(cylDoc, capFace);
  const defaults = STUDIO_REVOLVE_COMMAND.defaults!(ctx);
  assert.equal(defaults.axis, 'y');
  assert.ok(Number(defaults.axisOffset) < -10, `expected exterior axisOffset < -10, got ${defaults.axisOffset}`);

  const built = STUDIO_REVOLVE_COMMAND.build!(ctx, defaults);
  const nextEval = evaluateDoc(built);
  assert.equal(nextEval.ok, true, `circular cap revolve failed: ${JSON.stringify(nextEval)}`);
  assert.equal(nextEval.bodies.length, 1);
  const nextVol = meshVolume(nextEval.bodies[0].mesh.positions, nextEval.bodies[0].mesh.indices);
  assert.ok(nextVol > baseVol, `circular cap revolve must increase volume (${nextVol} > ${baseVol})`);
});

test('#346: Direct face Revolve op labels, steps, refusals & Sk/F prereq classification work in KO', () => {
  const doc = starterDoc();
  const baseEval = evaluateDoc(doc);
  assert.equal(baseEval.ok, true);
  if (!baseEval.ok) return;
  const curvedFace = baseEval.bodies[0].mesh.faces.findIndex(f => f.kind === 'curved');
  const sideFace = baseEval.bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.name.includes('side'));
  assert.ok(curvedFace >= 0 && sideFace >= 0);

  withMockLocale('ko', () => {
    // 1. Empty selection -> KO refusal AND still classifies as sketch-or-face ('Sk/F')
    const emptyAvail = STUDIO_REVOLVE_COMMAND.available(ctxFor(doc, null));
    assert.equal(emptyAvail.ok, false);
    if (!emptyAvail.ok) {
      assert.equal(emptyAvail.reason, '회전할 평면 면 또는 완성된 스케치를 선택하세요.');
      const prereq = classifyCommandPrereq(emptyAvail.reason);
      assert.equal(prereq.kind, 'sketch-or-face');
      assert.equal(prereq.badge, 'Sk/F');
    }

    // 2. Curved face -> KO refusal AND classifies as flat-face ('Flat')
    const curvedAvail = STUDIO_REVOLVE_COMMAND.available(ctxFor(doc, curvedFace));
    assert.equal(curvedAvail.ok, false);
    if (!curvedAvail.ok) {
      assert.equal(curvedAvail.reason, '평면 면을 선택하세요. 곡면은 회전 기준 평면이 없습니다.');
      const prereq = classifyCommandPrereq(curvedAvail.reason);
      assert.equal(prereq.kind, 'flat-face');
      assert.equal(prereq.badge, 'Flat');
    }

    // 3. Planar side face -> KO op choices & KO steps
    const ctx = ctxFor(doc, sideFace);
    const defaults = STUDIO_REVOLVE_COMMAND.defaults!(ctx);
    assert.equal(defaults.edgeName, '면 경계');
    const fields = STUDIO_REVOLVE_COMMAND.fields!(ctx, defaults);
    const opField = fields.find(f => f.key === 'op' && f.kind === 'choice');
    assert.ok(opField && opField.kind === 'choice');
    assert.deepEqual(
      opField.options.map(o => o.label),
      ['바디에 합치기', '새 바디', '바디에서 컷', '바디와 교집합'],
    );
    const steps = STUDIO_REVOLVE_COMMAND.steps!(ctx, defaults);
    assert.equal(steps[0]?.label, '프로파일');
    assert.equal(steps[0]?.text, `면 ${sideFace + 1}`);
    assert.equal(steps[1]?.label, '회전축');
    assert.equal(steps[1]?.text, '모서리 면 경계 · 경계');
  });
});

test('#344: Edge Pipe/Sweep errors, toast keys & SelectionInspector edge buttons localize in KO + 100% key parity', () => {
  const doc = starterDoc();
  const baseEval = evaluateDoc(doc);
  assert.equal(baseEval.ok, true);
  if (!baseEval.ok) return;
  const bodies = baseEval.bodies;

  withMockLocale('ko', () => {
    const emptyErr = buildSweepFromSelectedEdges(doc, bodies, [], { profileKind: 'circle', diameterMm: 8, wallMm: 0 });
    assert.equal(emptyErr.ok, false);
    if (!emptyErr.ok) assert.equal(emptyErr.reason, '먼저 3D 모서리를 1개 이상 선택하세요.');

    const invalidErr = buildSweepFromSelectedEdges(doc, bodies, [{ body: 99, edge: 0 }], { profileKind: 'circle', diameterMm: 8, wallMm: 0 });
    assert.equal(invalidErr.ok, false);
    if (!invalidErr.ok) assert.equal(invalidErr.reason, '선택한 모서리에서 유효한 곡선을 추출할 수 없습니다.');

    // Pick two disconnected straight edges (no shared endpoints)
    const straightIndices: number[] = [];
    for (let i = 0; i < bodies[0].mesh.edges.length; i++) {
      const e = bodies[0].mesh.edges[i];
      if (!e.straight) continue;
      if (straightIndices.length === 0) {
        straightIndices.push(i);
      } else {
        const prev = bodies[0].mesh.edges[straightIndices[0]];
        const near = (p: readonly number[], q: readonly number[]) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 0.05;
        if (!near(e.a, prev.a) && !near(e.a, prev.b) && !near(e.b, prev.a) && !near(e.b, prev.b)) {
          straightIndices.push(i);
          break;
        }
      }
    }
    assert.equal(straightIndices.length, 2, 'starterDoc must have two disconnected straight edges');
    const disconnErr = buildSweepFromSelectedEdges(
      doc,
      bodies,
      [{ body: 0, edge: straightIndices[0] }, { body: 0, edge: straightIndices[1] }],
      { profileKind: 'circle', diameterMm: 8, wallMm: 0 },
    );
    assert.equal(disconnErr.ok, false);
    if (!disconnErr.ok) assert.equal(disconnErr.reason, '선택한 모서리는 끝과 끝이 이어진 단일 경로여야 합니다.');

    // SelectionInspector single-edge buttons render in KO
    const html = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(SelectionInspector, {
          model: { doc, evaluated: doc, bodies, fresh: true, busy: false, massReady: true },
          selection: { bodies: [], faces: [], edges: [{ body: 0, edge: straightIndices[0] }], vertices: [] },
          materialSettings: { material: 'steel', setMaterial: () => undefined },
          display: { showBox: false, setShowBox: () => undefined, inertiaAt: 'centre', setInertiaAt: () => undefined },
          changes: {
            commit: () => true,
            setSelection: () => undefined,
            edgesToCurves: () => undefined,
            edgePipe: () => undefined,
            edgeSweep: () => undefined,
            editEdgeSourceSketch: () => undefined,
            loadBendTable: async () => undefined,
            setFlatView: () => undefined,
            setCutListView: () => undefined,
            separate: () => undefined,
          },
        }),
      ),
    );
    assert.ok(html.includes('>파이프 Ø8<'));
    assert.ok(html.includes('>스윕<'));
    assert.ok(html.includes('>원본 스케치 편집<'));
    assert.ok(html.includes('>곡선으로 복사<'));
    assert.ok(!html.includes('>Pipe Ø8<'));
    assert.ok(!html.includes('>Edit Source Sketch<'));
    assert.ok(!html.includes('>As a curve<'));
  });

  // Verify useStudioSessionController createSweepFromSelectedEdges wires i18n keys
  const controllerSrc = readFileSync(
    resolve(import.meta.dirname, '../src/app/controllers/useStudioSessionController.ts'),
    'utf8',
  );
  assert.ok(controllerSrc.includes("studioT(locale, 'edgeAction.pipeFailedTitle')"));
  assert.ok(controllerSrc.includes("studioT(locale, 'edgeAction.pipeCreatedTitle')"));
  assert.ok(controllerSrc.includes("studioT(locale, 'edgeAction.pipeCreatedHint')"));
  assert.ok(controllerSrc.includes("studioT(locale, 'pill.action.edit3DPath')"));
  assert.ok(!controllerSrc.includes("title: 'Could not sweep selected edge(s)'"));
  assert.ok(!controllerSrc.includes("title: 'Edge Pipe / Sweep Created'"));

  assert.deepEqual(Object.keys(enLocale).sort(), Object.keys(koLocale).sort(), 'en.json and ko.json must have 100% key parity');
});
