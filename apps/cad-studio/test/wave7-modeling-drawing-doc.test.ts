import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { commandById, type Ctx, type Selection } from '@barocss/cad-model/app';
import { emptyDoc, rectanglePart, withIds, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { defaultDrawing } from '@barocss/cad-model/drawing';
import { captureSignatures, evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import { xyPlane } from '@barocss/cad-model/sketch';
import { cutPatternSourceLabel, earlierRectangularCutSource, selectedCutPatternSource } from '../src/app/cutPatternSource';
import { createStudioDocumentEntryActions, studioDocHasAuthoredContent } from '../src/app/studioDocumentEntryActions';
import type { StudioNotice } from '../src/app/studioNotice';
import { checkDrawingI18nParity } from '../src/i18n/drawingPanelsI18n';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import { t as studioT } from '../src/i18n/studioI18n';
import { DrawingBodyScopeControls } from '../src/ui/drawing/DrawingBodyScopeControls';
import { resolveInitialDrawingSettings, translateDrawingCanvasMessage } from '../src/ui/drawing/initialDrawingScope';
import { localizeExtraValidationHint, localizeExtraValidationTitle } from '../src/ui/FeatureFailureNotice';

function evalBodies(doc: StudioDoc): BodyResult[] {
  const res = evaluateDoc(doc, 1);
  assert.equal(res.ok, true, res.ok ? '' : `${res.error.title}: ${res.error.detail}`);
  if (!res.ok) throw new Error(res.error.detail);
  return res.bodies;
}

function makeCtx(doc: StudioDoc, bodies: BodyResult[], selection: Selection): Ctx {
  return { doc, bodies, selection, plane: xyPlane };
}

describe('Wave 7 Studio modeling, drawing scope & document safety (#649, #696, #614, #606, #616, #660, #618, #653)', () => {
  it('#616: selectedCutPatternSource & earlierRectangularCutSource resolve earlier Hole face picks and tree intent after Fillet', () => {
    const holeCmd = commandById('hole')!;
    const filletCmd = commandById('fillet')!;
    let doc = withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [0, 0], max: [80, 36] });
    doc = withNode(doc, { kind: 'extrude', sketch: 0, height: 12 });
    let bodies = evalBodies(doc);
    const topFace = bodies[0].mesh.faces.findIndex(f => f.kind === 'plane' && f.normal[2] > 0.99);
    doc = holeCmd.build!(makeCtx(doc, bodies, { faces: [{ body: 0, face: topFace }] }), {
      ...holeCmd.defaults!(makeCtx(doc, bodies, { faces: [{ body: 0, face: topFace }] })),
      d: 6,
      end: 'through',
    });
    bodies = evalBodies(doc);
    const outerEdge = bodies[0].mesh.edges.findIndex(e => e.straight && e.names.some(n => /side/.test(n)));
    doc = filletCmd.build!(makeCtx(doc, bodies, { edges: [{ body: 0, edge: outerEdge }] }), {
      ...filletCmd.defaults!(makeCtx(doc, bodies, { edges: [{ body: 0, edge: outerEdge }] })),
      r: 2,
    });
    doc = captureSignatures(doc, bodies);
    bodies = evalBodies(doc);

    const holeWallIdx = bodies[0].mesh.faces.findIndex(f => f.exact?.kind === 'cylinder' && Math.abs((f.radius ?? 0) - 3) < 0.05);
    assert.ok(holeWallIdx >= 0);

    const faceCtx = makeCtx(doc, bodies, { faces: [{ body: 0, face: holeWallIdx }], edges: [], bodies: [] });
    const srcIdx = selectedCutPatternSource(faceCtx);
    assert.equal(srcIdx, 2);
    assert.match(cutPatternSourceLabel(doc.nodes, srcIdx) ?? '', /Hole/i);

    const bodyCtx = makeCtx(doc, bodies, { faces: [], edges: [], bodies: [0] });
    assert.deepEqual(earlierRectangularCutSource(bodyCtx, 'linear-feature-pattern', 2), { node: 2, side: 'solid' });
    assert.deepEqual(earlierRectangularCutSource(bodyCtx, 'rectangular-feature-pattern', 2), { node: 2, side: 'solid' });
    assert.equal(earlierRectangularCutSource(bodyCtx, 'curve-feature-pattern', 2), undefined);
  });

  it('#660 & #618: resolveInitialDrawingSettings defaults pure-assembly / bought-element docs to assembly and mixed solid+SubD docs to native body scope', () => {
    assert.deepEqual(checkDrawingI18nParity(), { ok: true, missingInKo: [], extraInKo: [] });

    // 1. Truly empty part stays default part scope and preserves exact English empty string while localizing Korean
    const empty = emptyDoc();
    assert.equal(resolveInitialDrawingSettings(undefined, empty, []).scope, undefined);
    assert.equal(translateDrawingCanvasMessage('en', 'There is no body to draw.'), 'There is no body to draw.');
    assert.equal(translateDrawingCanvasMessage('ko', 'There is no body to draw.'), '도면에 투영할 바디가 없습니다.');
    assert.equal(translateDrawingCanvasMessage('ko', 'Projecting views…'), '뷰 투영 중…');

    // 2. Pure assembly (0 base outputs, >=1 placed instances) auto-defaults to assembly scope (#660)
    const partA = withIds(rectanglePart(40, 20, 10));
    const pureAssy: StudioDoc = {
      ...emptyDoc(),
      instances: [{ id: 'p1', name: 'Base', doc: partA, at: [0, 0, 0] }],
    };
    assert.deepEqual(resolveInitialDrawingSettings(undefined, pureAssy, []).scope, { kind: 'assembly' });
    // Explicit saved part scope is never overridden
    assert.deepEqual(
      resolveInitialDrawingSettings({ ...defaultDrawing(), scope: { kind: 'part' } }, pureAssy, []).scope,
      { kind: 'part' },
    );

    // 3. Mixed 1 native Extrude solid + 1 SubD/mesh body auto-defaults to single native body scope (#618)
    const extrudeBodies = evalBodies(partA);
    const fakeSubdBody: BodyResult = {
      ...extrudeBodies[0],
      key: 'b99',
      family: 'mesh',
      ref: undefined,
    };
    const mixedSettings = resolveInitialDrawingSettings(undefined, partA, [extrudeBodies[0], fakeSubdBody]);
    assert.deepEqual(mixedSettings.scope, {
      kind: 'part',
      body: { key: 'b1', feature: 'n1', kind: 'extrude' },
    });

    // 4. Two native Extrude solids keep whole-part default so existing multi-solid part workflows stay unchanged
    let twoExtrudeDoc = partA;
    twoExtrudeDoc = withNode(twoExtrudeDoc, { kind: 'sketch', profile: 'rectangle', min: [50, 0], max: [70, 20] });
    twoExtrudeDoc = withIds(withNode(twoExtrudeDoc, { kind: 'extrude', sketch: 2, height: 10 }));
    const twoExtrudeBodies = evalBodies(twoExtrudeDoc);
    assert.equal(resolveInitialDrawingSettings(undefined, twoExtrudeDoc, twoExtrudeBodies).scope, undefined);

    // 5. DrawingBodyScopeControls preserves exact English buttons & aria-labels while localizing Korean
    const state = {
      owner: {},
      doc: partA,
      ready: true,
      choices: [{ key: 'b1', feature: 'n1', kind: 'extrude' as const }],
    };
    const enHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: 'en' },
        createElement(DrawingBodyScopeControls, {
          state,
          sourceDoc: partA,
          settings: mixedSettings,
          onChange: () => true,
          onRefused: () => {},
          onChanged: () => {},
        }),
      ),
    );
    assert.match(enHtml, /Use whole base part/);
    assert.match(enHtml, /Use body for drawing/);
    assert.match(enHtml, /aria-label="Drawing native body"/);

    const koHtml = renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: 'ko' },
        createElement(DrawingBodyScopeControls, {
          state,
          sourceDoc: partA,
          settings: mixedSettings,
          onChange: () => true,
          onRefused: () => {},
          onChanged: () => {},
        }),
      ),
    );
    assert.match(koHtml, /전체 기본 파트 사용/);
    assert.match(koHtml, /이 바디만 도면에 사용/);
    assert.match(koHtml, /aria-label="Drawing native body"/);
  });

  it('#653: New part publishes localized 1-click Undo recovery notice when replacing authored work while preserving unrelated refusals', () => {
    const templateDoc = withIds(rectanglePart(30, 20, 10));
    assert.equal(studioDocHasAuthoredContent(emptyDoc()), false);
    assert.equal(studioDocHasAuthoredContent(templateDoc), true);

    let currentDoc: StudioDoc = templateDoc;
    let currentName = 'Bracket-01';
    let currentNotice: StudioNotice | null = null;
    let undoCount = 0;

    const actions = createStudioDocumentEntryActions({
      sessionBlocked: () => false,
      switchWhenReady: fn => fn(),
      replace: next => {
        currentDoc = next;
        currentName = 'Untitled';
        currentNotice = null;
        return true;
      },
      drafts: { cage: () => null, feature: () => null },
      template: { setFileName: name => { currentName = name; }, fit: () => {} },
      versions: { open: false, toggle: () => {}, cancelCandidateReview: () => {} },
      beforeNewPart: () => ({
        hadContent: studioDocHasAuthoredContent(currentDoc),
        fileName: currentName,
        preserveNotice: currentNotice && !currentNotice.bodyCopy && !currentNotice.documentOpen ? currentNotice : null,
      }),
      onNewPartReplaced: prev => {
        if (prev.preserveNotice) {
          currentNotice = prev.preserveNotice;
          return;
        }
        if (!prev.hadContent) return;
        currentNotice = {
          title: studioT('ko', 'doc.newPartRecovery.title'),
          hint: studioT('ko', 'doc.newPartRecovery.hint', { name: prev.fileName }),
          detail: '',
          documentOpen: true,
          action: {
            label: studioT('ko', 'doc.newPartRecovery.restore'),
            run: () => { undoCount++; },
          },
        };
      },
    });

    actions.newPart();
    assert.equal(currentDoc.nodes.length, 0);
    assert.equal(currentNotice?.title, '새 파트를 시작했습니다');
    assert.match(currentNotice?.hint ?? '', /Bracket-01/);
    assert.equal(currentNotice?.action?.label, '이전 문서 복원');
    currentNotice?.action?.run();
    assert.equal(undoCount, 1);

    // Unrelated refusal notice survives New part (D571 contract)
    currentDoc = templateDoc;
    const unrelatedRefusal: StudioNotice = { title: 'Could not open this file', hint: 'it is not JSON', detail: '' };
    currentNotice = unrelatedRefusal;
    actions.newPart();
    assert.equal(currentNotice, unrelatedRefusal);
  });

  it('#696: FeatureFailureNotice localizes Louver footprint overflow title and hint in Korean', () => {
    assert.equal(
      localizeExtraValidationTitle('Louver footprint exceeds sheet face', 'ko'),
      '루버 형상이 판금 면 범위를 벗어났습니다',
    );
    assert.equal(
      localizeExtraValidationHint(
        'Reduce louver length/width/count, or offset center X/Y away from cutouts and edges.',
        'ko',
      ),
      '루버 길이·너비·개수를 줄이거나 중심 X/Y 위치를 구멍 및 모서리에서 안쪽으로 이동하세요.',
    );
  });
});
