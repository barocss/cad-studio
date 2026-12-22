import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { commandById, type Ctx, type Selection } from '@barocss/cad-model/app';
import { emptyDoc, rectanglePart, withIds, withNode, type StudioDoc } from '@barocss/cad-model/doc';
import { defaultDrawing } from '@barocss/cad-model/drawing';
import { captureSignatures, evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import { xyPlane } from '@barocss/cad-model/sketch';
import {
  cutPatternSourceLabel,
  earlierRectangularCutSource,
  featurePatternSourceFieldKey,
  savedCutPatternSource,
  savedCutPatternSourceIndex,
  selectedCutPatternSource,
} from '../src/app/cutPatternSource';
import { commandLaunchContext, prepareCutPatternLaunch } from '../src/app/commandLaunchContext';
import { contextualActionChips } from '../src/app/modelRail';
import { studioCommandAvailability } from '../src/app/starterCatalogs';
import { isFeaturePatternTargetKind } from '@barocss/cad-model/doc';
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
    assert.deepEqual(earlierRectangularCutSource(bodyCtx, 'circular-feature-pattern', 2), { node: 2, side: 'solid' });
    assert.equal(earlierRectangularCutSource(bodyCtx, 'curve-feature-pattern', 2), undefined);
  });

  it('#1211: 3D boss-face/boss-edge picking & History earlier raised-boss selection resolve consuming Union across Linear/Rectangular/Circular Feature Patterns', () => {
    const filletCmd = commandById('fillet')!;
    const linearCmd = commandById('linear-feature-pattern')!;
    const rectCmd = commandById('rectangular-feature-pattern')!;
    const circularCmd = commandById('circular-feature-pattern')!;

    // Base plate (n0, n1) + raised boss (n2, n3) -> Union (n4) -> downstream Fillet (n5)
    let doc = withIds(withNode(emptyDoc(), { kind: 'sketch', profile: 'rectangle', min: [-40, -25], max: [40, 25] }));
    doc = withIds(withNode(doc, { kind: 'extrude', sketch: 0, height: 10 }));
    doc = withIds(withNode(doc, { kind: 'sketch', profile: 'circle', center: [-20, -10], radius: 4 }));
    doc = withIds(withNode(doc, { kind: 'extrude', sketch: 2, height: 18 }));
    doc = withIds(withNode(doc, { kind: 'union', left: { node: 1, side: 'solid' }, right: { node: 3, side: 'solid' } }));
    let bodies = evalBodies(doc);
    const baseOuterEdge = bodies[0].mesh.edges.findIndex(e => e.straight && e.names.some(n => /^n1\./.test(n)));
    assert.ok(baseOuterEdge >= 0, 'Expected straight base outer edge for downstream fillet');
    doc = withIds(filletCmd.build!(makeCtx(doc, bodies, { faces: [], edges: [{ body: 0, edge: baseOuterEdge }], bodies: [] }), {
      ...filletCmd.defaults!(makeCtx(doc, bodies, { faces: [], edges: [{ body: 0, edge: baseOuterEdge }], bodies: [] })),
      r: 2,
    }));
    doc = captureSignatures(doc, bodies);
    bodies = evalBodies(doc);
    const baselineVol = bodies[0].volume ?? 0;

    // 1. 3D boss-face pick (n3.top / n3.*) resolves to consuming Union (n4)
    const bossFaceIdx = bodies[0].mesh.faces.findIndex(f => /(^|\+)n3\./.test(f.name));
    assert.ok(bossFaceIdx >= 0, 'Expected raised-boss face with n3.* name');
    const faceCtx = makeCtx(doc, bodies, { faces: [{ body: 0, face: bossFaceIdx }], edges: [], bodies: [] });
    assert.equal(selectedCutPatternSource(faceCtx), 4);
    assert.equal(cutPatternSourceLabel(doc.nodes, 4), 'Union (n4)');
    assert.equal(featurePatternSourceFieldKey(doc.nodes, 4, 'hud'), 'hud.featureSource');
    assert.equal(featurePatternSourceFieldKey(doc.nodes, 4, 'nodeEditor'), 'nodeEditor.featureSource');
    assert.equal(studioT('en', 'hud.featureSource'), 'Feature source');
    assert.equal(studioT('ko', 'hud.featureSource'), '피처 원본');
    assert.equal(studioT('en', 'nodeEditor.featureSource'), 'Feature source');
    assert.equal(studioT('ko', 'nodeEditor.featureSource'), '피처 원본');

    const faceChips = contextualActionChips(faceCtx, true).map(c => c.command.id);
    assert.ok(faceChips.includes('linear-feature-pattern'), 'Boss face pick must surface Linear Feature Pattern chip');
    assert.ok(faceChips.includes('circular-feature-pattern'), 'Boss face pick must surface Circular Feature Pattern chip');

    for (const cmd of [linearCmd, rectCmd, circularCmd]) {
      assert.equal(studioCommandAvailability(cmd, faceCtx).ok, true, `${cmd.id} must be available on 3D boss-face pick`);
    }

    // Build & evaluate Linear Feature Pattern from 3D boss-face pick
    const linearDoc = linearCmd.build!(faceCtx, { axis: 'x', spacing: 15, count: 3 });
    const linearNode = linearDoc.nodes.at(-1)!;
    assert.equal(linearNode.kind, 'linear-feature-pattern');
    assert.deepEqual(linearNode.source, { node: 4, side: 'solid' });
    assert.equal(savedCutPatternSourceIndex(linearNode), 4);
    assert.equal(savedCutPatternSource(linearNode, linearDoc.nodes), 'Union (n4)');
    const linearBodies = evalBodies(linearDoc);
    assert.ok((linearBodies[0].volume ?? 0) > baselineVol + 50, 'Patterned raised bosses must increase solid volume');

    // Build & evaluate Rectangular Feature Pattern from 3D boss-face pick
    const rectDoc = rectCmd.build!(faceCtx, { axis: 'x', spacing: 15, count: 2, axis2: 'y', spacing2: 15, count2: 2 });
    const rectNode = rectDoc.nodes.at(-1)!;
    assert.equal(rectNode.kind, 'rectangular-feature-pattern');
    assert.deepEqual(rectNode.source, { node: 4, side: 'solid' });
    assert.equal(savedCutPatternSource(rectNode, rectDoc.nodes), 'Union (n4)');
    const rectBodies = evalBodies(rectDoc);
    assert.ok((rectBodies[0].volume ?? 0) > baselineVol + 100, 'Rectangular patterned raised bosses must increase solid volume');

    // Build & evaluate Circular Feature Pattern from 3D boss-face pick
    const circDoc = circularCmd.build!(faceCtx, { axis: 'z', count: 4, span: 360, px: 0, py: 0, pz: 0 });
    const circNode = circDoc.nodes.at(-1)!;
    assert.equal(circNode.kind, 'circular-feature-pattern');
    assert.deepEqual(circNode.source, { node: 4, side: 'solid' });
    assert.equal(savedCutPatternSource(circNode, circDoc.nodes), 'Union (n4)');
    const circBodies = evalBodies(circDoc);
    assert.ok((circBodies[0].volume ?? 0) > baselineVol + 100, 'Circular patterned raised bosses must increase solid volume');

    // 2. 3D boss-edge pick (n3.*) also resolves to consuming Union (n4)
    const bossEdgeIdx = bodies[0].mesh.edges.findIndex(e => e.names.some(n => /(^|\|)n3\./.test(n)));
    assert.ok(bossEdgeIdx >= 0, 'Expected raised-boss edge with n3.* name');
    const edgeCtx = makeCtx(doc, bodies, { faces: [], edges: [{ body: 0, edge: bossEdgeIdx }], bodies: [] });
    assert.equal(selectedCutPatternSource(edgeCtx), 4);
    for (const cmd of [linearCmd, rectCmd, circularCmd]) {
      assert.equal(studioCommandAvailability(cmd, edgeCtx).ok, true, `${cmd.id} must be available on 3D boss-edge pick`);
    }
    const edgeChips = contextualActionChips(edgeCtx, true).map(c => c.command.id);
    assert.ok(edgeChips.includes('linear-feature-pattern'), 'Boss edge pick must surface Linear Feature Pattern chip');
    assert.ok(edgeChips.includes('circular-feature-pattern'), 'Boss edge pick must surface Circular Feature Pattern chip');

    // 3. History selection of earlier raised boss (n4 union) forwards source through prepareCutPatternLaunch & commandLaunchContext
    const bodySelection: Selection = { faces: [], edges: [], bodies: [0] };
    const bodyCtx = makeCtx(doc, bodies, bodySelection);
    for (const cmd of [linearCmd, rectCmd, circularCmd]) {
      assert.deepEqual(earlierRectangularCutSource(bodyCtx, cmd.id, 4), { node: 4, side: 'solid' });
      const prepared = prepareCutPatternLaunch({
        command: cmd,
        ctx: bodyCtx,
        doc,
        selection: bodySelection,
        intent: { doc, selection: bodySelection, index: 4 },
        canUseEarlier: true,
      });
      assert.ok('source' in prepared && prepared.source?.node === 4, `${cmd.id} prepareCutPatternLaunch must forward union n4`);
      const launchCtx = commandLaunchContext({
        command: cmd,
        ctx: bodyCtx,
        doc,
        shownDoc: doc,
        selection: bodySelection,
        hasDirectSelection: false,
        nativePlaneReady: false,
        snapStep: 1,
        cutSource: prepared.source,
      });
      assert.equal(studioCommandAvailability(cmd, launchCtx).ok, true, `${cmd.id} must be available with forwarded History boss source`);
    }
    assert.equal(earlierRectangularCutSource(bodyCtx, 'curve-feature-pattern', 4), undefined);
    assert.equal(isFeaturePatternTargetKind('profile-relief'), true);
    assert.equal(featurePatternSourceFieldKey([{ kind: 'difference', parent: { node: 0, side: 'solid' }, tool: { node: 1, side: 'solid' } }], 0, 'hud'), 'hud.cutSource');
    assert.equal(featurePatternSourceFieldKey([{ kind: 'difference', parent: { node: 0, side: 'solid' }, tool: { node: 1, side: 'solid' } }], 0, 'nodeEditor'), 'nodeEditor.cutSource');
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
