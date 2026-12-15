import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { commands, type Ctx } from '@barocss/cad-model/app';
import { emptyDoc, starterDoc, withNode, type ModelNode, type SurfaceEmbossNode } from '@barocss/cad-model/doc';
import { evaluateDoc, exportStudioStep } from '@barocss/cad-model/engine';
import { wrapCombineCommand } from '../src/app/combineCommand';
import { formatStepExportToast } from '../src/files/exportToastFormat';
import { createStepPreparation } from '../src/files/stepExportPreparation';
import { StepExportPanel } from '../src/files/StepExportPanel';
import type { ModelExportController } from '../src/files/useModelExports';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { STUDIO_LOCALE_STORAGE_KEY, type StudioLocale } from '../src/i18n/studioI18n';
import { FilletTypeFields } from '../src/ui/FilletTypeFields';
import { ViewportStatusBar } from '../src/ui/ViewportStatusBar';
import { NodeEditor } from '../src/ui/NodeEditor';
import {
  formatNumericDraft,
  NumericDraftInput,
  patchSurfaceEmbossNode,
  setExtrudeEndCondition,
  setFilletContinuity,
  setFilletCorner,
  setHoleFarSeat,
  stepNumericDraft,
  TierAKernelControls,
  validateNumericDraft,
} from '../src/ui/TierAKernelControls';

function withLocale<T>(locale: StudioLocale, fn: () => T): T {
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

describe('v0.5.22 Tier-A Core Kernel Studio UI wiring (Step B)', () => {
  it('1. Combine Cut Clearance Offset (#3867): HUD field, real B-Rep cut clearance & KO label', () => {
    const d0 = starterDoc();
    const sIdx = d0.nodes.length;
    const baseDoc = withNode(
      withNode(d0, { kind: 'sketch', profile: 'rectangle', min: [8, 8], max: [20, 20] }),
      { kind: 'extrude', sketch: sIdx, height: 14, from: -3 },
    );
    const ev = evaluateDoc(baseDoc);
    assert.equal(ev.ok, true);
    if (!ev.ok) throw new Error('baseDoc failed');
    assert.equal(ev.bodies.length, 2, 'Expected 2 solid bodies for Combine Cut');
    const ctx: Ctx = { doc: baseDoc, bodies: ev.bodies, selection: { faces: [], edges: [], bodies: [0, 1] } };
    const diffBase = commands.find(c => c.id === 'difference');
    assert.ok(diffBase, 'difference command must exist');
    const wrapped = wrapCombineCommand(diffBase);

    const fieldsEn = wrapped.fields!(ctx, { op: 'difference', target: '0', tool: '1', offset: 0 });
    const offsetFieldEn = fieldsEn.find(f => f.key === 'offset');
    assert.ok(offsetFieldEn, 'Combine must expose offset field');
    assert.equal(offsetFieldEn.label, 'Clearance offset');
    assert.equal(offsetFieldEn.when?.({ op: 'difference' }), true);
    assert.equal(offsetFieldEn.when?.({ op: 'union' }), false);

    const offsetFieldKo = withLocale('ko', () => wrapped.fields!(ctx, { op: 'difference', target: '0', tool: '1', offset: 0 }).find(f => f.key === 'offset'));
    assert.equal(offsetFieldKo?.label, '여유 오프셋');

    const docZero = wrapped.build(ctx, { op: 'difference', target: '0', tool: '1', offset: 0 });
    const docClear = wrapped.build(ctx, { op: 'difference', target: '0', tool: '1', offset: 1 });
    const lastClear = docClear.nodes.at(-1);
    assert.equal(lastClear?.kind, 'difference');
    if (lastClear?.kind === 'difference') {
      assert.equal(lastClear.offset, 1);
    }

    const evZero = evaluateDoc(docZero);
    const evClear = evaluateDoc(docClear);
    assert.equal(evZero.ok, true);
    assert.equal(evClear.ok, true);
    if (evZero.ok && evClear.ok) {
      assert.ok(evClear.bodies[0].volume < evZero.bodies[0].volume - 100, '1 mm clearance offset must remove measurably more material');
    }
  });

  it('2. Extrude To Next & Through-Hole Far-Side Seat (#3866): real B-Rep mutations & EN/KO controls', () => {
    const extNode: Extract<ModelNode, { kind: 'extrude' }> = {
      kind: 'extrude',
      sketch: 0,
      height: 12,
    };
    const toNext = setExtrudeEndCondition(extNode, 'to-next');
    assert.equal(toNext.to, 'next');
    assert.equal(toNext.height, undefined);
    const backDist = setExtrudeEndCondition(toNext, 'distance', 15);
    assert.equal(backDist.to, undefined);
    assert.equal(backDist.height, 15);

    const extKoHtml = withLocale('ko', () =>
      renderToStaticMarkup(
        createElement(
          StudioLocaleProvider,
          null,
          createElement(TierAKernelControls, { node: toNext, parameters: {}, onPatch: () => {} }),
        ),
      ),
    );
    assert.ok(extKoHtml.includes('종료 조건'));
    assert.ok(extKoHtml.includes('다음 면까지'));
    assert.ok(extKoHtml.includes('data-extrude-end="to-next"'));

    // Through-Hole Far-Side Counterbore real B-Rep evaluation on starterDoc!
    const doc0 = starterDoc();
    const holeIdx = doc0.nodes.findIndex(n => n.kind === 'hole');
    assert.ok(holeIdx >= 0, 'starterDoc must contain a through-hole');
    const origHole = doc0.nodes[holeIdx] as Extract<ModelNode, { kind: 'hole' }>;
    const farHole = setHoleFarSeat(origHole, 'counterbore', doc0.parameters, { diameter: 14, depth: 2 });
    assert.deepEqual(farHole.far, { type: 'counterbore', diameter: 14, depth: 2 });

    const docFar = { ...doc0, nodes: doc0.nodes.map((n, i) => (i === holeIdx ? farHole : n)) };
    const evOrig = evaluateDoc(doc0);
    const evFar = evaluateDoc(docFar);
    assert.equal(evOrig.ok, true);
    assert.equal(evFar.ok, true);
    if (evOrig.ok && evFar.ok) {
      assert.ok(evFar.bodies[0].volume < evOrig.bodies[0].volume - 50, 'Far-side counterbore must remove real material on far face');
    }

    const farCsink = setHoleFarSeat(farHole, 'countersink', doc0.parameters, { diameter: 12, angle: 90 });
    assert.deepEqual(farCsink.far, { type: 'countersink', diameter: 12, angle: 90 });
    const farNone = setHoleFarSeat(farCsink, 'none', doc0.parameters);
    assert.equal(farNone.far, undefined);

    const holeKoHtml = withLocale('ko', () =>
      renderToStaticMarkup(
        createElement(
          StudioLocaleProvider,
          null,
          createElement(TierAKernelControls, { node: farHole, parameters: {}, onPatch: () => {} }),
        ),
      ),
    );
    assert.ok(holeKoHtml.includes('반대쪽 시트'));
    assert.ok(holeKoHtml.includes('카운터보어'));
    assert.ok(holeKoHtml.includes('카운터싱크'));
  });

  it('3. Fillet G1/G2 Curvature & Ball/G2 Smooth Corner (#3865): real B-Rep evaluation & EN/KO controls', () => {
    const baseBox = withNode(
      withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [30, 30] }),
      { kind: 'extrude', sketch: 0, height: 20 },
    );
    const evBox = evaluateDoc(baseBox);
    assert.equal(evBox.ok, true);
    if (!evBox.ok) throw new Error('box failed');
    const firstEdge = evBox.bodies[0].mesh.edges[0].names[0];
    const filletG1: Extract<ModelNode, { kind: 'fillet' }> = {
      kind: 'fillet',
      parent: { node: 1, side: 'solid' },
      edges: [firstEdge],
      radius: 3,
    };
    const filletG2 = setFilletContinuity(filletG1, 'g2');
    assert.equal(filletG2.continuity, 'g2');
    assert.equal(filletG2.corner, undefined);

    const evG2 = evaluateDoc(withNode(baseBox, filletG2));
    assert.equal(evG2.ok, true, 'G2 fillet must evaluate to a valid B-Rep solid');

    // Selecting G2 Smooth corner on a 3-edge corner reconciles continuity back to circular cleanly
    const cornerEdges = [
      'n1.bottom|n1.side0',
      'n1.bottom|n1.side3',
      'n1.side0|n1.side3',
    ];
    const filletCornerG2 = setFilletCorner({ ...filletG2, edges: cornerEdges }, 'g2');
    assert.equal(filletCornerG2.corner, 'g2');
    assert.equal(filletCornerG2.continuity, undefined);
    const evCornerG2 = evaluateDoc(withNode(baseBox, filletCornerG2));
    assert.equal(evCornerG2.ok, true, '3-edge G2 Smooth corner fillet must evaluate to a valid B-Rep solid');

    const backG1 = setFilletCorner(setFilletContinuity(filletCornerG2, 'g1'), 'ball');
    assert.equal(backG1.continuity, undefined);
    assert.equal(backG1.corner, undefined);

    const typeHtml = renderToStaticMarkup(
      createElement(FilletTypeFields, { type: 'edge', mode: 'constant', continuity: 'g2', fixed: true }),
    );
    assert.ok(typeHtml.includes('Curvature (G2)'));

    const filletKoHtml = withLocale('ko', () =>
      renderToStaticMarkup(
        createElement(
          StudioLocaleProvider,
          null,
          createElement(TierAKernelControls, { node: { ...filletG2, edges: cornerEdges }, parameters: {}, onPatch: () => {} }),
        ),
      ),
    );
    assert.ok(filletKoHtml.includes('연속성'));
    assert.ok(filletKoHtml.includes('G2 곡률'));
    assert.ok(filletKoHtml.includes('G2 부드럽게'));
  });

  it('4. Curved Emboss Wrap (Equidistant) + Tangent Chain + X/Y/Rot° (#3909): serializer defaults & EN/KO controls', () => {
    const emboss: SurfaceEmbossNode = {
      kind: 'surface-emboss',
      parent: { node: 0, side: 'solid' },
      faces: ['cyl.side0'],
      mode: 'emboss',
      depth: 2,
      projection: 'along-direction',
    };
    const wrapped = patchSurfaceEmbossNode(emboss, {
      projection: 'wrap',
      tangentChain: true,
      offsetX: 4,
      offsetY: -2,
      rotationDeg: 15,
    });
    assert.equal(wrapped.projection, 'wrap');
    assert.equal(wrapped.tangentChain, true);
    assert.equal(wrapped.offsetX, 4);
    assert.equal(wrapped.offsetY, -2);
    assert.equal(wrapped.rotationDeg, 15);

    const reset = patchSurfaceEmbossNode(wrapped, {
      tangentChain: false,
      offsetX: 0,
      offsetY: 0,
      rotationDeg: 0,
    });
    assert.equal('tangentChain' in reset, false);
    assert.equal('offsetX' in reset, false);
    assert.equal('offsetY' in reset, false);
    assert.equal('rotationDeg' in reset, false);

    const embossKoHtml = withLocale('ko', () =>
      renderToStaticMarkup(
        createElement(
          StudioLocaleProvider,
          null,
          createElement(TierAKernelControls, { node: wrapped, parameters: {}, onPatch: () => {} }),
        ),
      ),
    );
    assert.ok(embossKoHtml.includes('등거리 래핑'));
    assert.ok(embossKoHtml.includes('G1 연속 면'));
    assert.ok(embossKoHtml.includes('오프셋 X'));
    assert.ok(embossKoHtml.includes('회전'));
  });

  it('5. Verified STEP Round-Trip Feedback (#3731): exportStudioStep verification flows into StepExportPanel & toast', async () => {
    const doc = starterDoc();
    const step = exportStudioStep(doc, { name: 'Bracket-01', verify: true });
    assert.ok(step.verification?.ok, 'exportStudioStep with verify: true must report ok=true on starterDoc');

    let latestPreview: ModelExportController['stepPreview'] = null;
    let downloadedVerification: typeof step.verification;
    const prep = createStepPreparation({
      current: () => ({
        doc,
        shown: doc,
        evaluated: doc,
        name: 'Bracket-01',
        fresh: true,
        hasBody: true,
        hasMeshes: false,
        hasVisibleMeshes: false,
      }),
      step: async () => step,
      changed: v => { latestPreview = v; },
      notice: () => {},
      download: (_bytes, _name, _doc, verification) => {
        downloadedVerification = verification;
      },
    });
    await prep.prepare('auto', 'all');
    assert.equal(latestPreview?.stage, 'ready');
    assert.equal(latestPreview?.verification?.ok, true);

    const controller = {
      editablePreview: null,
      stepPreview: latestPreview,
      clearStepAsk: () => {},
      exportStepFile: async () => {},
      downloadStep: () => prep.download(),
    } as unknown as ModelExportController;

    const panelEn = withLocale('en', () =>
      renderToStaticMarkup(createElement(StudioLocaleProvider, null, createElement(StepExportPanel, { controller }))),
    );
    assert.ok(panelEn.includes('data-step-verified-roundtrip="passed"'));
    assert.ok(panelEn.includes('Verified Round-Trip'));

    const panelKo = withLocale('ko', () =>
      renderToStaticMarkup(createElement(StudioLocaleProvider, null, createElement(StepExportPanel, { controller }))),
    );
    assert.ok(panelKo.includes('왕복 검증 완료'));
    assert.ok(panelKo.includes('STEP 내보내기'));
    assert.ok(panelKo.includes('프로파일 및 연속성 참고'));
    assert.ok(panelKo.includes('>내보내기<'));

    // Verify engine.worker.ts passes verify: true to exportStudioStep so live Bracket-01 STEP export surfaces verification!
    const workerPath = resolve(
      process.cwd().endsWith('cad-studio')
        ? '../../packages/barocss-cad-worker/src/engine.worker.ts'
        : 'packages/barocss-cad-worker/src/engine.worker.ts',
    );
    const workerSrc = readFileSync(workerPath, 'utf8');
    assert.match(workerSrc, /exportStudioStep\([^)]*verify:\s*true/);

    prep.download();
    assert.equal(downloadedVerification?.ok, true);

    const toastEn = formatStepExportToast({
      fileName: 'Bracket-01.step',
      bytes: step.text.length,
      solidCount: 1,
      verification: downloadedVerification,
      locale: 'en',
    });
    assert.ok(toastEn.hint.includes('Verified Round-Trip'));

    const toastKo = formatStepExportToast({
      fileName: 'Bracket-01.step',
      bytes: step.text.length,
      solidCount: 1,
      verification: downloadedVerification,
      locale: 'ko',
    });
    assert.ok(toastKo.hint.includes('왕복 검증 완료'));
  });

  it('6. ViewportStatusBar repeat pill localizes 3D sketch -> 3D 스케치 in KO (#1097)', () => {
    const doc = starterDoc();
    const htmlKo = withLocale('ko', () =>
      renderToStaticMarkup(
        createElement(
          StudioLocaleProvider,
          null,
          createElement(ViewportStatusBar, {
            doc,
            bodies: [],
            shownBodies: [],
            selection: { faces: [], edges: [], bodies: [] },
            ortho: false,
            modelUnavailable: false,
            busy: false,
            slow: false,
            fresh: true,
            lastMs: 12,
            hasInstances: false,
            viewportInstances: [],
            instanceEntries: new Map(),
            placedBusy: false,
            quickMeasurementEnabled: false,
            cursorSink: { current: null },
            compactNav: true,
            repeatCommand: {
              target: { kind: 'command', commandId: 'sketch3d', label: '3D sketch', icon: 'polyline' },
              shortcut: 'Shift+R',
              onRepeat: () => {},
            },
          }),
        ),
      ),
    );
    assert.ok(htmlKo.includes('<span>3D 스케치</span>'), `Expected KO repeat pill 3D 스케치 in: ${htmlKo}`);
    assert.ok(htmlKo.includes('title="3D 스케치 반복 ('), `Expected KO repeat tooltip in: ${htmlKo}`);
    assert.ok(htmlKo.includes('aria-label="3D 스케치 반복 ('), `Expected KO repeat aria-label in: ${htmlKo}`);
    assert.equal(htmlKo.includes('Repeat 3D 스케치'), false, 'Repeat tooltip must not mix EN Repeat prefix in KO');
  });

  it('7. NumericDraftInput (#363): buffered text-draft validation, stepping & surface-emboss Apply wiring', () => {
    const posRule = { exclusiveMin: 0, step: 0.5 } as const;
    const angleRule = { exclusiveMin: 1, exclusiveMax: 179, step: 5 } as const;
    const signedRule = { step: 1 } as const;

    // Non-numeric / incomplete sign-only strings never commit on blur/Enter
    for (const invalid of ['', ' ', '-', '.', 'abc', 'Infinity', 'NaN']) {
      assert.equal(validateNumericDraft(invalid, signedRule), null, `expected null for "${invalid}"`);
    }
    // Positive rule: 0 / 0. / -1 rejected on commit, 0.5 accepted
    assert.equal(validateNumericDraft('0', posRule), null);
    assert.equal(validateNumericDraft('0.', posRule), null);
    assert.equal(validateNumericDraft('-1', posRule), null);
    assert.equal(validateNumericDraft('0.5', posRule), 0.5);
    assert.equal(validateNumericDraft('14.25', posRule), 14.25);

    // Countersink angle rule: 1 / 179 / 180 rejected, 120 accepted
    assert.equal(validateNumericDraft('1', angleRule), null);
    assert.equal(validateNumericDraft('179', angleRule), null);
    assert.equal(validateNumericDraft('180', angleRule), null);
    assert.equal(validateNumericDraft('120', angleRule), 120);
    assert.equal(validateNumericDraft('82', angleRule), 82);

    // Signed offsets & rotation accept negatives and 0
    assert.equal(validateNumericDraft('-5', signedRule), -5);
    assert.equal(validateNumericDraft('0', signedRule), 0);
    assert.equal(validateNumericDraft('-45.5', { step: 5 }), -45.5);

    // Step helper preserves bounds cleanly
    assert.equal(stepNumericDraft('90', 90, 1, angleRule), 95);
    assert.equal(stepNumericDraft('175', 175, 1, angleRule), null);
    assert.equal(stepNumericDraft('0.5', 0.5, -1, posRule), null);
    assert.equal(stepNumericDraft('0', 0, -1, signedRule), -1);
    assert.equal(formatNumericDraft(-5), '-5');

    // Rendered inputs use type="text" + inputMode="decimal" (never raw type="number" snap-back)
    const draftHtml = renderToStaticMarkup(
      createElement(NumericDraftInput, {
        value: 90,
        rule: angleRule,
        ariaLabel: 'Far angle',
        dataAttr: { 'data-hole-far-angle': 'true' },
        onCommit: () => {},
      }),
    );
    assert.ok(draftHtml.includes('type="text"'));
    assert.ok(draftHtml.includes('inputMode="decimal"'));
    assert.ok(draftHtml.includes('value="90"'));

    const doc0 = starterDoc();
    const holeIdx = doc0.nodes.findIndex(n => n.kind === 'hole');
    const origHole = doc0.nodes[holeIdx] as Extract<ModelNode, { kind: 'hole' }>;
    const farCsink = setHoleFarSeat(origHole, 'countersink', doc0.parameters, { diameter: 12, angle: 90 });
    const holeControlsHtml = renderToStaticMarkup(
      createElement(StudioLocaleProvider, null, createElement(TierAKernelControls, { node: farCsink, parameters: {}, onPatch: () => {} })),
    );
    assert.equal(holeControlsHtml.includes('type="number"'), false, 'Hole far-seat inputs must use buffered text draft inputs');
    assert.ok(holeControlsHtml.includes('data-hole-far-angle="true"'));

    const embossNode: SurfaceEmbossNode = {
      kind: 'surface-emboss',
      parent: { node: 0, side: 'solid' },
      faces: ['cyl.side0'],
      mode: 'emboss',
      depth: 2,
      projection: 'wrap',
    };
    const embossEditorHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        null,
        createElement(NodeEditor, {
          nodes: [embossNode],
          index: 0,
          parameters: {},
          onApply: () => {},
          onClose: () => {},
          onRefuse: () => {},
        }),
      ),
    );
    assert.equal(embossEditorHtml.includes('type="number"'), false, 'Surface emboss inputs must use buffered text draft inputs');
    assert.equal(embossEditorHtml.includes('This feature has no editable dimensions.'), false, 'Surface emboss must not display empty editable notice');
    assert.ok(embossEditorHtml.includes('>Apply<'), 'Surface emboss NodeEditor must expose Apply button');
    assert.ok(embossEditorHtml.includes('>Reset<'), 'Surface emboss NodeEditor must expose Reset button');
  });
});
